import type { JsonObject } from '../../json'
import { assume } from '../constants'
import type {
  ConstantUse,
  LimitInfo,
  ModelContext,
  ModelInstance,
  SimModel,
  StepInput,
  StepOutput,
} from '../types'
import { fixedLatency, limit, num } from './common'

export interface CacheParams {
  label: string
  nodes: number
  /** Operations per second one node answers (`assumed`). */
  opsPerNodePerS: number
  /** Share of reads the cache answers; `undefined` uses the load profile's ratio. */
  hitRatio: number | undefined
  baseLatencyMs: number
  constants: ConstantUse[]
}

/** Reads a cache's settings from a node's config (keys in TRD-004 section 6). */
export function cacheParams(config: JsonObject): CacheParams {
  const nodes = Math.max(1, Math.floor(num(config, 'nodeCount', num(config, 'nodes', 1))))
  const opsPerNodePerS = num(config, 'opsPerNode', 100_000)
  const hit =
    typeof config.hitRatio === 'number' ? Math.min(1, Math.max(0, config.hitRatio)) : undefined
  const baseLatencyMs = 0.5
  return {
    label: 'Cache',
    nodes,
    opsPerNodePerS,
    hitRatio: hit,
    baseLatencyMs,
    constants: [
      assume(
        'cache.ops-per-node',
        'Operations per second one cache node answers',
        opsPerNodePerS,
        'AWS publishes no request capacity for ElastiCache nodes; it depends on the workload. Order-of-magnitude placeholder.',
        { unit: 'ops/s' },
      ),
      assume(
        'cache.latency',
        'Cache latency',
        baseLatencyMs,
        'Sub-millisecond in-memory read; no exact figure from AWS.',
        { unit: 'ms' },
      ),
      assume(
        'cache.hit-ratio',
        'Cache hit ratio',
        hit ?? 'from the load profile',
        'Set by the learner (node setting or the load profile); it is a property of the workload, not of AWS.',
      ),
    ],
  }
}

/**
 * A cache the application consults before the database (cache-aside). Its hit ratio decides how
 * many reads reach the database; its own throughput is `nodes` times the per-node rate.
 */
export class Cache {
  readonly params: CacheParams
  private readonly profileHit: number
  constructor(params: CacheParams, profileHit: number) {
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
      'cache-ops': limit(
        'cache-ops',
        'Cache node throughput',
        'operations',
        'The cache nodes are at their throughput and further lookups fail.',
        'A cache node answers a limited number of operations per second; add nodes or shards to spread the load.',
        'cache.ops-per-node',
      ),
    }
  }

  step(i: StepInput): StepOutput {
    const p = this.params
    const capacity = p.nodes * p.opsPerNodePerS
    const served = Math.min(i.arrival, capacity)
    const failed = i.arrival - served
    return {
      served,
      errors: failed > 0 ? [{ cause: 'http5xx', rate: failed, limit: 'cache-ops' }] : [],
      queue: 0,
      latency: fixedLatency(p.baseLatencyMs),
      utilisation: Math.min(1, served / capacity),
      load: i.arrival / capacity,
      capacity,
      metrics: { hitRatio: this.hitRatio() },
    }
  }
}

export interface CacheModelOptions {
  type: string
  params: (ctx: ModelContext) => CacheParams
}

export function cacheModel(opts: CacheModelOptions): SimModel {
  return {
    type: opts.type,
    role: 'cache',
    create(ctx): ModelInstance {
      const cache = new Cache(opts.params(ctx), ctx.work.cacheHitRatio)
      return {
        metricLabel: 'operations',
        constants: () => cache.constants(),
        limits: () => cache.limits(),
        hitRatio: () => cache.hitRatio(),
        step: (i) => cache.step(i),
      }
    },
  }
}
