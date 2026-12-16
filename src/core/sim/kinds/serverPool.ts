import type { JsonObject } from '../../json'
import { assume, cite, DOCS, ec2Constants, ec2Spec } from '../constants'
import { overheadConstants, overheadShare } from '../extensions'
import { type FluidQueueState, fluidQueueStep } from '../math/fluidQueue'
import type {
  ConstantUse,
  EntryVerdict,
  HostOverhead,
  LimitInfo,
  ModelContext,
  ModelInstance,
  SimEventDraft,
  SimModel,
  StepInput,
  StepOutput,
} from '../types'
import { ex, limit, num, str } from './common'

export const CPU_MODES = ['unlimited', 'standard'] as const
export type CpuMode = (typeof CPU_MODES)[number]

export interface BurstParams {
  mode: CpuMode
  /** Baseline CPU per vCPU, a fraction of one vCPU. */
  baselinePerVcpu: number
  /** CPU credits each instance starts with (1 credit = one vCPU at 100 % for one minute). */
  initialCredits: number
}

export interface ServerPoolParams {
  instanceType: string
  /** Instances serving (for a fixed pool); an auto scaling group passes its own count each tick. */
  instances: number
  vcpu: number
  memoryGiB: number
  /** Sustained network bandwidth per instance, Gbps. */
  networkGbps: number
  burst?: BurstParams
  /** Scales the CPU time per request for this component (1 = as the profile says). */
  cpuMultiplier: number
  /**
   * Share of the host CPU taken by other things on it (observability agents, PRD-009), 0..1. The
   * requests get the rest. The module that adds the agent also adds the sourced constant.
   */
  cpuOverheadFraction: number
  /** Latency outside the CPU queue (network, runtime), ms. */
  baseLatencyMs: number
  /** Entry-point timeout this component declares, ms. */
  timeoutMs?: number
  /** Sourced numbers about the instance type (vCPU, memory, ...). */
  constants: ConstantUse[]
}

export const DEFAULT_BASE_LATENCY_MS = 1
/** Surplus and earned credit accounting window: 24 hours of earning (EC2 credit table). */
const CREDIT_WINDOW_MIN = 24 * 60

/** Reads the standard instance settings from a node's config (keys documented in TRD-004 section 6). */
export function instanceParams(
  config: JsonObject,
  opts: {
    instances?: number
    idPrefix?: string
    cpuMultiplier?: number
    cpuOverheadFraction?: number
    /** What agents on the host cost it (PRD-009): their CPU share lowers the capacity. */
    overhead?: HostOverhead
    timeoutMs?: number
  } = {},
): ServerPoolParams {
  const instanceType = typeof config.instanceType === 'string' ? config.instanceType : 't3.micro'
  const spec = ec2Spec(instanceType)
  const mode = str(config, 'cpuMode', CPU_MODES, 'unlimited')
  const constants = ec2Constants(instanceType, opts.idPrefix ?? 'ec2')
  const agents = opts.overhead ? overheadShare(opts.overhead, 'instance') : undefined
  if (opts.overhead) constants.push(...overheadConstants(opts.overhead))
  const burst =
    spec.baselinePerVcpu === undefined
      ? undefined
      : {
          mode,
          baselinePerVcpu: spec.baselinePerVcpu,
          initialCredits: num(config, 'initialCredits', mode === 'standard' ? 30 : 0),
        }
  if (burst) {
    constants.push(
      cite(`${opts.idPrefix ?? 'ec2'}.credit-mode`, 'T3 CPU credit mode', mode, DOCS.ec2Unlimited, {
        note: 'T3 instances launch in unlimited mode by default; standard mode drops to the baseline when credits run out.',
      }),
    )
    if (mode === 'standard') {
      constants.push(
        assume(
          `${opts.idPrefix ?? 'ec2'}.initial-credits`,
          'CPU credits at start of the run (per instance)',
          burst.initialCredits,
          'Launch credits for standard mode are not re-verified; the learner can set the balance.',
          { unit: 'credits', docUrl: DOCS.ec2Credits },
        ),
      )
    }
  }
  return {
    instanceType,
    instances: opts.instances ?? Math.max(0, Math.floor(num(config, 'instances', 1))),
    vcpu: spec.vcpu,
    memoryGiB: spec.memoryGiB,
    networkGbps: spec.networkGbps,
    burst,
    cpuMultiplier: opts.cpuMultiplier ?? 1,
    cpuOverheadFraction: Math.min(
      0.95,
      Math.max(0, (opts.cpuOverheadFraction ?? 0) + (agents?.cpuFraction ?? 0)),
    ),
    baseLatencyMs: num(config, 'baseLatencyMs', DEFAULT_BASE_LATENCY_MS),
    timeoutMs: opts.timeoutMs,
    constants,
  }
}

/**
 * A pool of identical instances: each vCPU serves one request at a time (M/M/c with c = vCPUs),
 * requests queue when arrivals pass the service rate and time out at the entry point's timeout
 * (REQ-004.4, .5, .20). Used by EC2 directly and by the auto scaling group.
 */
export class ServerPool {
  readonly params: ServerPoolParams
  private readonly queue: FluidQueueState = { backlog: 0 }
  private credits: number
  private surplus = 0
  private throttled = false

  constructor(params: ServerPoolParams) {
    this.params = params
    this.credits = params.burst?.initialCredits ?? 0
  }

  constants(): ConstantUse[] {
    return [
      ...this.params.constants,
      assume(
        'pool.queue-model',
        'Queueing model of a vCPU pool',
        'M/M/c, c = vCPUs',
        'Each vCPU serves one request at a time with exponential service time; AWS publishes no request capacity for EC2.',
      ),
      assume(
        'pool.base-latency',
        'Latency outside the CPU queue',
        this.params.baseLatencyMs,
        'Network and runtime time per request; AWS publishes no figure.',
        { unit: 'ms' },
      ),
    ]
  }

  limits(): Record<string, LimitInfo> {
    const t = this.params.instanceType
    return {
      'cpu-capacity': limit(
        'cpu-capacity',
        `${t} vCPU capacity`,
        'CPU',
        'Arrivals passed the rate the vCPUs can serve: CPU is at 100 %, the queue grows and requests time out.',
        'A vCPU serves one request at a time, so once requests arrive faster than they finish the rest wait until the client gives up.',
        'ec2.vcpu',
      ),
      'cpu-baseline': limit(
        'cpu-baseline',
        `${t} baseline CPU (standard mode)`,
        'CPU',
        'CPU credits ran out, so the instance is held to its baseline CPU and requests queue and time out.',
        'In standard mode a burstable instance cannot burst without credits; unlimited mode would keep bursting and charge for it.',
        'ec2.baseline',
      ),
      'network-bandwidth': limit(
        'network-bandwidth',
        `${t} network bandwidth`,
        'network',
        'The instance network bandwidth is full, so requests queue and time out.',
        'Each instance size has a bandwidth ceiling; large payloads at high rates reach it before the CPU does.',
        'ec2.network',
      ),
      'no-instances': limit(
        'no-instances',
        'No instance in service',
        'instances',
        'No instance is serving, so every request fails.',
        'Nothing can answer until an instance is running and has passed its first health check.',
      ),
    }
  }

  /** Step one tick with `serving` instances in service. */
  step(i: StepInput, serving: number): StepOutput {
    const p = this.params
    const n = Math.max(0, Math.floor(serving))
    const events: SimEventDraft[] = []
    if (n === 0) {
      const lost = i.arrival + this.queue.backlog / i.dt
      this.queue.backlog = 0
      return {
        served: 0,
        errors: lost > 0 ? [{ cause: 'http5xx', rate: lost, limit: 'no-instances' }] : [],
        queue: 0,
        latency: { mean: 0, p50: 0, p95: 0, p99: 0 },
        utilisation: 0,
        load: i.arrival > 0 ? 1000 : 0,
        capacity: 0,
      }
    }
    const c = n * p.vcpu
    const cpuS = Math.max(i.work.cpuMs * p.cpuMultiplier, 0.01) / 1000
    const mu0 = 1 / cpuS

    // T3 standard mode without credits is held to the baseline (REQ-004.20).
    const b = p.burst
    const wasThrottled = this.throttled
    this.throttled = !!b && b.mode === 'standard' && this.credits <= 1e-9
    const speed = (this.throttled && b ? b.baselinePerVcpu : 1) * (1 - p.cpuOverheadFraction)
    if (this.throttled && !wasThrottled) {
      events.push({
        kind: 'credits-depleted',
        message: ex(
          'sim.event.credits-depleted',
          'CPU credits ran out; the instance is held to its baseline CPU.',
        ),
      })
    }
    let mu = mu0 * speed
    const netPerInstance = (p.networkGbps * 1e9) / 8 / (Math.max(i.work.payloadKB, 0.001) * 1024)
    const netLimited = c * mu > n * netPerInstance
    if (netLimited) mu = (n * netPerInstance) / c

    const fq = fluidQueueStep(this.queue, {
      c,
      mu,
      lambda: i.arrival,
      dt: i.dt,
      budgetS: i.budgetMs / 1000,
      extraS: p.baseLatencyMs / 1000,
    })

    // Credits: earn the baseline, spend the vCPUs actually busy (1 credit = 1 vCPU-minute).
    const metrics: Record<string, number> = {}
    if (b) {
      const processed = fq.utilisation * fq.capacity
      const busyVcpuPerInstance = (processed * cpuS) / n
      const earn = b.baselinePerVcpu * p.vcpu
      this.credits += ((earn - busyVcpuPerInstance) / 60) * i.dt
      if (this.credits < 0) {
        if (b.mode === 'unlimited') this.surplus += -this.credits
        this.credits = 0
      } else if (this.surplus > 0) {
        const pay = Math.min(this.surplus, this.credits)
        this.surplus -= pay
        this.credits -= pay
      }
      this.credits = Math.min(this.credits, earn * CREDIT_WINDOW_MIN)
      metrics.cpuCredits = this.credits
      if (b.mode === 'unlimited') metrics.cpuSurplusCredits = this.surplus
      metrics.cpuThrottled = this.throttled ? 1 : 0
    }

    const limitId = this.throttled
      ? 'cpu-baseline'
      : netLimited
        ? 'network-bandwidth'
        : 'cpu-capacity'
    return {
      served: fq.served,
      errors: fq.timeouts > 0 ? [{ cause: 'timeout', rate: fq.timeouts, limit: limitId }] : [],
      queue: fq.queue,
      latency: fq.latency,
      utilisation: fq.utilisation,
      load: fq.load,
      capacity: fq.capacity,
      metrics,
      hostCounts: { instance: n },
      events,
    }
  }
}

export interface ServerPoolModelOptions {
  type: string
  params: (ctx: ModelContext) => ServerPoolParams
  internetEntry?: (ctx: ModelContext) => EntryVerdict
}

/** A fixed pool of instances (EC2). */
export function serverPoolModel(opts: ServerPoolModelOptions): SimModel {
  return {
    type: opts.type,
    role: 'compute',
    internetEntry: opts.internetEntry,
    create(ctx): ModelInstance {
      const pool = new ServerPool(opts.params(ctx))
      return {
        metricLabel: 'CPU',
        timeoutMs: pool.params.timeoutMs,
        constants: () => pool.constants(),
        limits: () => pool.limits(),
        step: (i) => pool.step(i, pool.params.instances),
      }
    },
  }
}
