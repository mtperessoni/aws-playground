import type { JsonObject } from '../../json'
import { assume, citeSetting, DOCS } from '../constants'
import type {
  ConstantUse,
  EntryVerdict,
  LimitInfo,
  ModelContext,
  ModelInstance,
  SimModel,
  StepInput,
  StepOutput,
} from '../types'
import { fixedLatency, limit, num } from './common'

export interface CdnParams {
  label: string
  /** Requests per second one distribution accepts. */
  capacityRps: number
  /** Share of requests the edge answers without going to the origin; `undefined` uses the profile. */
  hitRatio: number | undefined
  edgeLatencyMs: number
  constants: ConstantUse[]
}

/** Reads a CDN distribution's settings from a node's config (keys in TRD-004 section 6). */
export function cdnParams(config: JsonObject): CdnParams {
  const capacityRps = num(config, 'capacityRps', 250_000)
  const hit =
    typeof config.hitRatio === 'number' ? Math.min(1, Math.max(0, config.hitRatio)) : undefined
  const edgeLatencyMs = 20
  return {
    label: 'CloudFront',
    capacityRps,
    hitRatio: hit,
    edgeLatencyMs,
    constants: [
      citeSetting(
        'cdn.requests-per-second',
        'Requests per second per distribution (default quota)',
        capacityRps,
        250000,
        DOCS.cloudFrontQuotas,
        {
          unit: 'req/s',
          note: 'Can be raised by a support request.',
        },
      ),
      assume(
        'cdn.edge-latency',
        'Latency of a request the edge answers',
        edgeLatencyMs,
        'Nearest-edge round trip for the viewer; AWS publishes no figure.',
        { unit: 'ms' },
      ),
      assume(
        'cdn.hit-ratio',
        'Cache hit ratio',
        hit ?? 'from the load profile',
        'A property of the content and its cache headers, set by the learner.',
      ),
    ],
  }
}

/**
 * A CDN in front of an origin (CloudFront): the edge answers `hitRatio` of the requests itself and
 * only the misses reach the origin.
 */
export class Cdn {
  readonly params: CdnParams
  private readonly profileHit: number
  constructor(params: CdnParams, profileHit: number) {
    this.params = params
    this.profileHit = profileHit
  }

  hitRatio(): number {
    return this.params.hitRatio ?? this.profileHit
  }

  constants(): ConstantUse[] {
    return this.params.constants
  }

  limits(): Record<string, LimitInfo> {
    return {
      'cdn-rps': limit(
        'cdn-rps',
        'CloudFront request rate',
        'request rate',
        'The distribution is at its request-rate quota and refuses further requests.',
        'Each distribution has a default request-rate quota that you can raise with AWS.',
        'cdn.requests-per-second',
      ),
    }
  }

  step(i: StepInput): StepOutput {
    const p = this.params
    const served = Math.min(i.arrival, p.capacityRps)
    const refused = i.arrival - served
    return {
      served,
      forward: served * (1 - this.hitRatio()),
      errors: refused > 0 ? [{ cause: 'throttle', rate: refused, limit: 'cdn-rps' }] : [],
      queue: 0,
      latency: fixedLatency(p.edgeLatencyMs),
      utilisation: Math.min(1, served / p.capacityRps),
      load: i.arrival / p.capacityRps,
      capacity: p.capacityRps,
      metrics: { hitRatio: this.hitRatio() },
    }
  }
}

export interface CdnModelOptions {
  type: string
  params: (ctx: ModelContext) => CdnParams
  internetEntry?: (ctx: ModelContext) => EntryVerdict
}

export function cdnModel(opts: CdnModelOptions): SimModel {
  return {
    type: opts.type,
    role: 'edge',
    internetEntry: opts.internetEntry,
    create(ctx): ModelInstance {
      const cdn = new Cdn(opts.params(ctx), ctx.work.cacheHitRatio)
      return {
        metricLabel: 'request rate',
        constants: () => cdn.constants(),
        limits: () => cdn.limits(),
        hitRatio: () => cdn.hitRatio(),
        step: (i) => cdn.step(i),
      }
    },
  }
}
