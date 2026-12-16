import type { JsonObject } from '../../json'
import { assume, cite, citeSetting, DOCS } from '../constants'
import type {
  ConstantUse,
  EntryVerdict,
  ModelContext,
  ModelInstance,
  SimEventDraft,
  SimModel,
  StepInput,
  StepOutput,
  TargetView,
} from '../types'
import { bool, ex, fixedLatency, limit, num } from './common'

export interface LoadBalancerParams {
  /** Requests per second the balancer can carry (`assumed`: AWS publishes none). */
  capacityRps: number
  /** Cross-zone load balancing: spread over all targets, not per zone first. */
  crossZone: boolean
  idleTimeoutS: number
  healthCheck: {
    intervalS: number
    timeoutS: number
    unhealthyThreshold: number
    healthyThreshold: number
  }
  baseLatencyMs: number
}

export const LB_DEFAULTS = {
  capacityRps: 2_000_000,
  idleTimeoutS: 60,
  intervalS: 30,
  timeoutS: 5,
  unhealthyThreshold: 2,
  healthyThreshold: 5,
  baseLatencyMs: 1,
} as const

/** Reads a load balancer's settings from a node's config (keys in TRD-004 section 6). */
export function loadBalancerParams(config: JsonObject): LoadBalancerParams {
  return {
    capacityRps: num(config, 'capacityRps', LB_DEFAULTS.capacityRps),
    crossZone: bool(config, 'crossZone', true),
    idleTimeoutS: num(config, 'idleTimeoutSeconds', LB_DEFAULTS.idleTimeoutS),
    healthCheck: {
      intervalS: num(config, 'healthCheckIntervalSeconds', LB_DEFAULTS.intervalS),
      timeoutS: num(config, 'healthCheckTimeoutSeconds', LB_DEFAULTS.timeoutS),
      unhealthyThreshold: Math.max(
        1,
        Math.floor(num(config, 'unhealthyThreshold', LB_DEFAULTS.unhealthyThreshold)),
      ),
      healthyThreshold: Math.max(
        1,
        Math.floor(num(config, 'healthyThreshold', LB_DEFAULTS.healthyThreshold)),
      ),
    },
    baseLatencyMs: LB_DEFAULTS.baseLatencyMs,
  }
}

interface TargetHealth {
  healthy: boolean
  fails: number
  passes: number
}

/**
 * A load balancer (REQ-004.8): spreads requests over healthy targets in its enabled zones, takes a
 * target out after `unhealthyThreshold` failed checks, puts it back after `healthyThreshold`
 * passes, and sends to every target when none is healthy (fail open). Declares the idle timeout as
 * the entry-point timeout (REQ-004.5).
 */
export class LoadBalancer {
  readonly params: LoadBalancerParams
  private readonly health = new Map<string, TargetHealth>()
  private nextCheck: number
  private failOpenAnnounced = false

  constructor(
    params: LoadBalancerParams,
    private readonly targetIds: string[],
  ) {
    this.params = params
    this.nextCheck = params.healthCheck.intervalS
    for (const id of targetIds) this.health.set(id, { healthy: true, fails: 0, passes: 0 })
  }

  isHealthy(nodeId: string): boolean {
    return this.health.get(nodeId)?.healthy ?? true
  }

  constants(): ConstantUse[] {
    const p = this.params
    return [
      citeSetting(
        'lb.idle-timeout',
        'Connection idle timeout',
        p.idleTimeoutS,
        60,
        DOCS.albIdleTimeout,
        {
          unit: 's',
          note: 'Default 60 s; it is the timeout of requests entering through this load balancer.',
        },
      ),
      citeSetting(
        'lb.health-interval',
        'Health check interval',
        p.healthCheck.intervalS,
        30,
        DOCS.albHealthChecks,
        { unit: 's' },
      ),
      citeSetting(
        'lb.health-timeout',
        'Health check timeout',
        p.healthCheck.timeoutS,
        5,
        DOCS.albHealthChecks,
        { unit: 's' },
      ),
      citeSetting(
        'lb.unhealthy-threshold',
        'Failed checks before a target is taken out',
        p.healthCheck.unhealthyThreshold,
        2,
        DOCS.albHealthChecks,
      ),
      citeSetting(
        'lb.healthy-threshold',
        'Passed checks before a target is put back',
        p.healthCheck.healthyThreshold,
        5,
        DOCS.albHealthChecks,
      ),
      cite(
        'lb.fail-open',
        'Sends to all targets when every target is unhealthy',
        'yes',
        DOCS.albHealthChecks,
      ),
      cite(
        'lb.lcu-bytes',
        'LCU: processed bytes',
        1,
        'https://aws.amazon.com/elasticloadbalancing/pricing/',
        {
          unit: 'GB per hour per LCU',
          note: 'Billing unit, shown as a metric; the simulation does not cap on it.',
        },
      ),
      assume(
        'lb.capacity',
        'Request rate the load balancer can carry',
        p.capacityRps,
        'AWS publishes no request-rate ceiling for an Application Load Balancer (it scales with load); this is a generous placeholder.',
        { unit: 'req/s' },
      ),
      assume(
        'lb.base-latency',
        'Latency added by the load balancer',
        p.baseLatencyMs,
        'AWS publishes no figure.',
        { unit: 'ms' },
      ),
    ]
  }

  limits() {
    return {
      'lb-capacity': limit(
        'lb-capacity',
        'Load balancer capacity',
        'request rate',
        'The load balancer is at the request rate this model assumes it can carry and answers 503.',
        'A load balancer scales with load, but not instantly and not without bound.',
        'lb.capacity',
      ),
    }
  }

  private runChecks(i: StepInput, events: SimEventDraft[]): void {
    const hc = this.params.healthCheck
    // A tick longer than the interval runs every check that fell inside it.
    while (i.t + i.dt >= this.nextCheck - 1e-9) {
      this.nextCheck += hc.intervalS
      this.checkAll(i, events)
    }
  }

  private checkAll(i: StepInput, events: SimEventDraft[]): void {
    const hc = this.params.healthCheck
    for (const id of this.targetIds) {
      const h = this.health.get(id)
      const probe = i.probe(id)
      if (!h) continue
      // A health check is a request to the target: it passes when the target answers within the
      // timeout, so an overloaded or empty target fails it.
      const passes =
        !probe ||
        (probe.serving > 0 &&
          (probe.arrival <= 0 || (probe.served > 0 && probe.latencyMean <= hc.timeoutS * 1000)))
      if (passes) {
        h.passes++
        h.fails = 0
        if (!h.healthy && h.passes >= hc.healthyThreshold) {
          h.healthy = true
          events.push({
            kind: 'target-healthy',
            message: ex(
              'sim.event.target-healthy',
              'A target passed {{n}} health checks and is back in service.',
              { n: h.passes },
            ),
          })
        }
      } else {
        h.fails++
        h.passes = 0
        if (h.healthy && h.fails >= hc.unhealthyThreshold) {
          h.healthy = false
          events.push({
            kind: 'target-unhealthy',
            message: ex(
              'sim.event.target-unhealthy',
              'A target failed {{n}} health checks and was taken out of service.',
              { n: h.fails },
            ),
          })
        }
      }
    }
  }

  /** True when no target that has an instance in service is healthy: the balancer sends to all. */
  private isFailOpen(probe: StepInput['probe']): boolean {
    const all = this.targetIds.map((id) => ({ id, weight: probe(id)?.serving ?? 1 }))
    const eligible = all.some((x) => x.weight > 0) ? all.filter((x) => x.weight > 0) : all
    return eligible.length > 0 && eligible.every((x) => !this.isHealthy(x.id))
  }

  distribute(given: TargetView[]): Record<string, number> {
    // No target has an instance in service: the balancer still sends to all of them and each
    // answers (or fails) for itself.
    const targets = given.some((x) => x.weight > 0)
      ? given
      : given.map((x) => ({ ...x, weight: 1 }))
    const eligible = targets.filter((x) => x.weight > 0)
    const healthy = eligible.filter((x) => this.isHealthy(x.nodeId))
    const failOpen = healthy.length === 0 && eligible.length > 0
    const pool = failOpen ? eligible : healthy
    const shares: Record<string, number> = {}
    for (const x of given) shares[x.edgeId] = 0
    if (pool.length === 0) return shares
    if (this.params.crossZone) {
      const total = pool.reduce((s, x) => s + x.weight, 0)
      for (const x of pool) shares[x.edgeId] = x.weight / total
    } else {
      const zones = new Map<string, TargetView[]>()
      for (const x of pool) zones.set(x.az, [...(zones.get(x.az) ?? []), x])
      for (const members of zones.values()) {
        const zoneTotal = members.reduce((s, x) => s + x.weight, 0)
        for (const x of members) shares[x.edgeId] = x.weight / zoneTotal / zones.size
      }
    }
    return shares
  }

  step(i: StepInput): StepOutput {
    const p = this.params
    const events: SimEventDraft[] = []
    this.runChecks(i, events)
    const failedOpen = this.isFailOpen(i.probe)
    if (failedOpen && !this.failOpenAnnounced) {
      this.failOpenAnnounced = true
      events.push({
        kind: 'fail-open',
        message: ex(
          'sim.event.fail-open',
          'Every target is unhealthy, so the load balancer sends to all of them (fail open).',
        ),
      })
    }
    if (!failedOpen) this.failOpenAnnounced = false
    const served = Math.min(i.arrival, p.capacityRps)
    const refused = i.arrival - served
    const gbPerHour = (served * i.work.payloadKB * 1024 * 3600) / 1e9
    return {
      served,
      errors: refused > 0 ? [{ cause: 'http5xx', rate: refused, limit: 'lb-capacity' }] : [],
      queue: 0,
      latency: fixedLatency(p.baseLatencyMs),
      utilisation: Math.min(1, served / p.capacityRps),
      load: i.arrival / p.capacityRps,
      capacity: p.capacityRps,
      metrics: { lcu: gbPerHour },
      events,
    }
  }
}

export interface LoadBalancerModelOptions {
  type: string
  /** False for a Network Load Balancer: it does not time requests out, the client's timeout applies. */
  declaresTimeout?: boolean
  /** The listener port, for the security-group check of the edges into the balancer. */
  listenPort?: SimModel['listenPort']
  params: (ctx: ModelContext) => LoadBalancerParams
  internetEntry?: (ctx: ModelContext) => EntryVerdict
}

export function loadBalancerModel(opts: LoadBalancerModelOptions): SimModel {
  return {
    type: opts.type,
    role: 'loadBalancer',
    internetEntry: opts.internetEntry,
    listenPort: opts.listenPort,
    create(ctx): ModelInstance {
      const lb = new LoadBalancer(
        opts.params(ctx),
        ctx.downstream.map((d) => d.nodeId),
      )
      return {
        metricLabel: 'request rate',
        timeoutMs: opts.declaresTimeout === false ? undefined : lb.params.idleTimeoutS * 1000,
        constants: () => lb.constants(),
        limits: () => lb.limits(),
        step: (i) => lb.step(i),
        distribute: (targets) => lb.distribute(targets),
      }
    },
  }
}
