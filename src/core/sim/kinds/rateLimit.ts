import { assume, cite, citeSetting, DOCS } from '../constants'
import { NO_CAPACITY_LOAD } from '../math/fluidQueue'
import type {
  ConstantUse,
  EntryVerdict,
  LimitInfo,
  ModelContext,
  ModelInstance,
  SimEventDraft,
  SimModel,
  StepInput,
  StepOutput,
} from '../types'
import { ex, fixedLatency, limit } from './common'

export interface RateLimitParams {
  /** Name shown to the learner: `API Gateway`. */
  label: string
  /** Sustained requests per second the quota allows. */
  ratePerS: number
  /** Token-bucket capacity (the burst). */
  burst: number
  /** Latency this hop adds, ms. */
  baseLatencyMs: number
  /** Entry-point timeout the component declares, ms. */
  timeoutMs?: number
  /** Cited (or assumed) numbers: the rate, the burst, the timeout. */
  constants: ConstantUse[]
  /** The constants that hold the rate and the burst (for the limit's explanation). */
  rateConstantId: string
}

/**
 * A token bucket (REQ-004.17): `ratePerS` tokens per second refill a bucket of `burst`; a request
 * that finds no token is refused with 429. Starts full.
 */
export class TokenBucketGateway {
  readonly params: RateLimitParams
  private tokens: number
  private exhausted = false

  constructor(params: RateLimitParams) {
    this.params = params
    this.tokens = params.burst
  }

  constants(): ConstantUse[] {
    return [
      ...this.params.constants,
      assume(
        'gateway.base-latency',
        'Latency added by the gateway',
        this.params.baseLatencyMs,
        'AWS publishes no figure.',
        { unit: 'ms' },
      ),
    ]
  }

  limits(): Record<string, LimitInfo> {
    const p = this.params
    return {
      'throttle-quota': limit(
        'throttle-quota',
        `${p.label} throttle quota`,
        'request rate',
        `Requests above ${p.ratePerS.toLocaleString('en-US')} per second are refused with HTTP 429.`,
        'AWS limits the request rate per account and Region to protect the service; a token bucket allows a short burst above the rate.',
        p.rateConstantId,
      ),
    }
  }

  step(i: StepInput): StepOutput {
    const p = this.params
    const events: SimEventDraft[] = []
    const want = i.arrival * i.dt
    const available = this.tokens + p.ratePerS * i.dt
    const admitted = Math.min(want, available)
    this.tokens = Math.min(p.burst, available - admitted)
    const throttled = (want - admitted) / i.dt
    const served = admitted / i.dt
    if (throttled > 0 && !this.exhausted) {
      this.exhausted = true
      events.push({
        kind: 'quota-exhausted',
        message: ex(
          'sim.event.quota-exhausted',
          '{{label}} is throttling: requests above the quota get 429.',
          { label: p.label },
        ),
      })
    } else if (throttled <= 0) {
      this.exhausted = false
    }
    return {
      served,
      errors:
        throttled > 0 ? [{ cause: 'throttle', rate: throttled, limit: 'throttle-quota' }] : [],
      queue: 0,
      latency: fixedLatency(p.baseLatencyMs),
      utilisation: p.ratePerS > 0 ? Math.min(1, served / p.ratePerS) : 0,
      load: p.ratePerS > 0 ? i.arrival / p.ratePerS : i.arrival > 0 ? NO_CAPACITY_LOAD : 0,
      capacity: p.ratePerS,
      quotas: { throttle: { limit: p.ratePerS, used: served, throttled } },
      events,
    }
  }
}

export interface RateLimitModelOptions {
  type: string
  role?: 'gateway' | 'edge'
  params: (ctx: ModelContext) => RateLimitParams
  internetEntry?: (ctx: ModelContext) => EntryVerdict
}

export function rateLimitModel(opts: RateLimitModelOptions): SimModel {
  return {
    type: opts.type,
    role: opts.role ?? 'gateway',
    internetEntry: opts.internetEntry,
    create(ctx): ModelInstance {
      const gw = new TokenBucketGateway(opts.params(ctx))
      return {
        metricLabel: 'request rate',
        timeoutMs: gw.params.timeoutMs,
        constants: () => gw.constants(),
        limits: () => gw.limits(),
        step: (i) => gw.step(i),
      }
    },
  }
}

/** API Gateway's account defaults (REQ-004.17): 10,000 req/s with a 5,000 burst, 29 s integration timeout. */
export function apiGatewayParams(
  over: { ratePerS?: number; burst?: number; timeoutMs?: number } = {},
): RateLimitParams {
  const ratePerS = over.ratePerS ?? 10_000
  const burst = over.burst ?? 5000
  const timeoutMs = over.timeoutMs ?? 29_000
  return {
    label: 'API Gateway',
    ratePerS,
    burst,
    baseLatencyMs: 10,
    timeoutMs,
    rateConstantId: 'apigw.throttle-rps',
    constants: [
      citeSetting(
        'apigw.throttle-rps',
        'Account throttle quota per Region',
        ratePerS,
        10000,
        DOCS.apiGatewayQuotas,
        {
          unit: 'req/s',
          note: 'Default 10,000 req/s (2,500 in a few newer Regions); can be raised through Service Quotas.',
        },
      ),
      citeSetting(
        'apigw.burst',
        'Token bucket capacity (burst)',
        burst,
        5000,
        DOCS.apiGatewayQuotas,
        {
          unit: 'requests',
          note: 'Maximum bucket capacity of 5,000 requests; set by the service team, not adjustable.',
        },
      ),
      cite(
        'apigw.integration-timeout',
        'Integration timeout',
        timeoutMs / 1000,
        DOCS.apiGatewayExecution,
        {
          unit: 's',
          note: 'Up to 29 seconds for all integration types by default.',
        },
      ),
    ],
  }
}
