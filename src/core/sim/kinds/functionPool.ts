import type { JsonObject } from '../../json'
import { assume, cite, citeSetting, DOCS } from '../constants'
import { overheadConstants, overheadShare } from '../extensions'
import { NO_CAPACITY_LOAD } from '../math/fluidQueue'
import type {
  ConstantUse,
  EntryVerdict,
  HostOverhead,
  LimitInfo,
  ModelContext,
  ModelInstance,
  SimModel,
  StepInput,
  StepOutput,
} from '../types'
import { fixedLatency, limit, num } from './common'

export interface FunctionParams {
  label: string
  memoryMB: number
  /** Concurrent executions the account may run per Region (default 1,000). */
  accountConcurrency: number
  /** Reserved concurrency of this function, when set: it is also the cap. */
  reservedConcurrency?: number
  /** Requests per second allowed per unit of concurrency (10). */
  rpsPerConcurrency: number
  /** New execution environments one function may add per window. */
  scaleStep: number
  scaleWindowS: number
  /** Platform time added to every invocation, ms. */
  overheadMs: number
  /** Environments kept initialised (they serve at once, without waiting for the scaling rate). */
  provisionedConcurrency: number
  /** The function's own timeout: a run longer than this fails, ms. */
  timeoutMs: number
  constants: ConstantUse[]
}

/** MB of memory that give a function the equivalent of one vCPU. */
export const LAMBDA_MB_PER_VCPU = 1769

/** Reads a function's settings from a node's config (keys in TRD-004 section 6). */
export function lambdaParams(config: JsonObject, overhead?: HostOverhead): FunctionParams {
  const configured = num(config, 'memoryMb', num(config, 'memoryMB', 128))
  // An extension or layer (an agent) takes its memory out of the function's memory size.
  const agentMb = overhead ? overheadShare(overhead, 'function').memoryMb : 0
  const memoryMB = Math.max(1, configured - agentMb)
  const timeoutS = num(config, 'timeoutSeconds', 900)
  const provisioned = Math.max(0, Math.floor(num(config, 'provisionedConcurrency', 0)))
  const accountConcurrency = num(config, 'accountConcurrency', 1000)
  const reserved =
    typeof config.reservedConcurrency === 'number' ? config.reservedConcurrency : undefined
  const overheadMs = 1
  return {
    label: 'Lambda',
    memoryMB,
    accountConcurrency,
    reservedConcurrency: reserved,
    rpsPerConcurrency: 10,
    scaleStep: 1000,
    scaleWindowS: 10,
    overheadMs,
    provisionedConcurrency: provisioned,
    timeoutMs: timeoutS * 1000,
    constants: [
      ...(overhead ? overheadConstants(overhead) : []),
      citeSetting(
        'lambda.concurrency',
        'Concurrent executions per Region (account default)',
        accountConcurrency,
        1000,
        DOCS.lambdaConcurrency,
        {
          unit: 'executions',
          note: 'Default 1,000 across all functions in a Region; can be raised.',
        },
      ),
      cite(
        'lambda.rps-per-concurrency',
        'Requests per second per unit of concurrency',
        10,
        DOCS.lambdaConcurrency,
        {
          unit: 'req/s',
          note: 'The request rate limit is 10 times the concurrency quota.',
        },
      ),
      cite(
        'lambda.scaling-rate',
        'Execution environments added per function per 10 s',
        1000,
        DOCS.lambdaConcurrency,
        {
          unit: 'environments',
        },
      ),
      cite(
        'lambda.memory-per-vcpu',
        'Memory that gives one vCPU',
        LAMBDA_MB_PER_VCPU,
        DOCS.lambdaMemory,
        {
          unit: 'MB',
          note: 'CPU grows in proportion to memory; the function runs slower below this size.',
        },
      ),
      assume(
        'lambda.overhead',
        'Platform overhead per invocation',
        overheadMs,
        'Warm start only; cold starts are not modelled.',
        { unit: 'ms' },
      ),
    ],
  }
}

/**
 * Lambda under load (REQ-004.6): throttles (429) above the concurrency cap, above the request rate
 * of 10 per unit of concurrency, and while the scaling rate is still adding environments.
 */
export class FunctionPool {
  readonly params: FunctionParams
  /** Environments the function may run now, before any pressure. */
  private allowedBase: number
  /** When demand first passed the allowance; scaling adds `scaleStep` per window from then on. */
  private pressureSince: number | undefined

  constructor(params: FunctionParams) {
    this.params = params
    this.allowedBase = Math.min(
      params.reservedConcurrency ?? params.accountConcurrency,
      Math.max(params.scaleStep, params.provisionedConcurrency),
    )
  }

  constants(): ConstantUse[] {
    return this.params.constants
  }

  limits(): Record<string, LimitInfo> {
    const p = this.params
    return {
      'lambda-timeout': limit(
        'lambda-timeout',
        'Lambda function timeout',
        'duration',
        'A run takes longer than the function timeout, so Lambda stops it and the request fails.',
        'A function has a maximum run time you set (default 3 s in the console); work that needs longer than that, at this memory size, never finishes.',
      ),
      'lambda-rps': limit(
        'lambda-rps',
        'Lambda request rate limit',
        'request rate',
        'Requests above 10 per second per unit of concurrency are throttled with 429, even when concurrency is free.',
        'Short functions finish so fast that concurrency alone would never stop a flood; Lambda also caps the request rate at ten times the concurrency quota.',
        'lambda.rps-per-concurrency',
      ),
      'lambda-concurrency': limit(
        'lambda-concurrency',
        `${p.label} concurrency`,
        'concurrency',
        'All concurrent executions are busy; further requests are throttled with 429.',
        'Concurrency is the requests in flight at once, requests per second times the duration; the Region has a fixed pool of it.',
        'lambda.concurrency',
      ),
      'lambda-scaling': limit(
        'lambda-scaling',
        'Lambda scaling rate',
        'concurrency',
        'The function is still adding execution environments (1,000 every 10 s), so extra requests are throttled for now.',
        'Lambda protects itself and your account from sudden jumps by limiting how fast one function may scale.',
        'lambda.scaling-rate',
      ),
    }
  }

  step(i: StepInput): StepOutput {
    const p = this.params
    const concLimit = p.reservedConcurrency ?? p.accountConcurrency
    const speed = Math.min(1, p.memoryMB / LAMBDA_MB_PER_VCPU)
    const durMs = i.work.cpuMs / Math.max(speed, 1e-6) + p.overheadMs
    const durS = durMs / 1000
    if (durMs > p.timeoutMs) {
      // Every invocation runs into the function's own timeout.
      return {
        served: 0,
        errors:
          i.arrival > 0 ? [{ cause: 'timeout', rate: i.arrival, limit: 'lambda-timeout' }] : [],
        queue: 0,
        latency: fixedLatency(p.timeoutMs),
        utilisation: 0,
        load: 0,
        capacity: 0,
      }
    }
    // Scaling starts when demand passes what is running, not when the run starts.
    const demand = i.arrival * durS
    const allowed =
      this.pressureSince === undefined
        ? this.allowedBase
        : Math.min(
            concLimit,
            this.allowedBase +
              p.scaleStep * Math.floor((i.t - this.pressureSince) / p.scaleWindowS),
          )
    if (demand > allowed) this.pressureSince ??= i.t
    else if (this.pressureSince !== undefined) {
      this.allowedBase = allowed
      this.pressureSince = undefined
    }
    const rpsCap = p.rpsPerConcurrency * concLimit
    const concCap = allowed / durS
    const capacity = Math.min(rpsCap, concCap)
    const served = Math.min(i.arrival, capacity)
    const throttled = i.arrival - served
    const limitId =
      rpsCap <= concCap
        ? 'lambda-rps'
        : allowed < concLimit
          ? 'lambda-scaling'
          : 'lambda-concurrency'
    const concUsed = served * durS
    return {
      served,
      errors: throttled > 0 ? [{ cause: 'throttle', rate: throttled, limit: limitId }] : [],
      queue: 0,
      latency: fixedLatency(durMs),
      utilisation: rpsCap > 0 ? Math.min(1, Math.max(served / rpsCap, concUsed / concLimit)) : 0,
      load: capacity > 0 ? i.arrival / capacity : i.arrival > 0 ? NO_CAPACITY_LOAD : 0,
      capacity,
      quotas: {
        concurrency: { limit: concLimit, used: concUsed, throttled: throttled * durS },
        requestRate: { limit: rpsCap, used: served, throttled },
      },
      metrics: { concurrency: concUsed },
      hostCounts: { environment: Math.max(1, Math.ceil(concUsed)) },
    }
  }
}

export interface FunctionModelOptions {
  type: string
  params: (ctx: ModelContext) => FunctionParams
  internetEntry?: (ctx: ModelContext) => EntryVerdict
}

export function functionPoolModel(opts: FunctionModelOptions): SimModel {
  return {
    type: opts.type,
    role: 'compute',
    internetEntry: opts.internetEntry,
    create(ctx): ModelInstance {
      const fn = new FunctionPool(opts.params(ctx))
      return {
        metricLabel: 'concurrency',
        constants: () => fn.constants(),
        limits: () => fn.limits(),
        step: (i) => fn.step(i),
      }
    },
  }
}
