import type { NodeSeries, NodeState, SimulationResult } from './types'

export type Reduce = 'mean' | 'max' | 'min' | 'last'

function reduceBucket(values: readonly number[], from: number, to: number, how: Reduce): number {
  if (how === 'last') return values[to - 1] ?? 0
  let acc = how === 'max' ? Number.NEGATIVE_INFINITY : how === 'min' ? Number.POSITIVE_INFINITY : 0
  for (let i = from; i < to; i++) {
    const v = values[i] ?? 0
    if (how === 'max') acc = Math.max(acc, v)
    else if (how === 'min') acc = Math.min(acc, v)
    else acc += v
  }
  return how === 'mean' ? acc / (to - from) : acc
}

/** Ticks per bucket so that `length` values fit in at most `maxPoints` points. */
export function bucketSize(length: number, maxPoints: number): number {
  return Math.max(1, Math.ceil(length / Math.max(1, Math.floor(maxPoints))))
}

/**
 * Reduce a series to at most `maxPoints` points for a chart: `mean` for rates, `max` for peaks
 * (latency, queue, utilisation: a spike must not be averaged away).
 */
export function downsample(
  values: readonly number[],
  maxPoints: number,
  how: Reduce = 'mean',
): number[] {
  const size = bucketSize(values.length, maxPoints)
  if (size === 1) return [...values]
  const out: number[] = []
  for (let from = 0; from < values.length; from += size) {
    out.push(reduceBucket(values, from, Math.min(values.length, from + size), how))
  }
  return out
}

const RANK: Record<NodeState, number> = { healthy: 0, warm: 1, saturated: 2, down: 3 }

function downsampleStates(states: readonly NodeState[], size: number): NodeState[] {
  if (size === 1) return [...states]
  const out: NodeState[] = []
  for (let from = 0; from < states.length; from += size) {
    let worst: NodeState = 'healthy'
    for (let i = from; i < Math.min(states.length, from + size); i++) {
      const s = states[i] ?? 'healthy'
      if (RANK[s] > RANK[worst]) worst = s
    }
    out.push(worst)
  }
  return out
}

const PEAKS = new Set([
  'queue',
  'latencyMean',
  'latencyP50',
  'latencyP95',
  'latencyP99',
  'utilisation',
  'load',
])

/**
 * A result with every series cut to at most `maxPoints` points (buckets of `k` ticks, `tickMs`
 * scaled by `k`), for charting a long or fine-grained run. Peaks keep their maximum, rates their
 * mean, instance counts and capacity their last value, node states their worst. The analysis and
 * the playback controller work on it as on any result; events and the assumptions are untouched.
 */
export function downsampleResult(result: SimulationResult, maxPoints: number): SimulationResult {
  const size = bucketSize(result.ticks, maxPoints)
  if (size === 1) return result
  const mean = (v: readonly number[]) => downsample(v, maxPoints, 'mean')
  const nodes: Record<string, NodeSeries> = {}
  for (const [id, n] of Object.entries(result.nodes)) {
    const cut = (key: string, v: readonly number[]) =>
      downsample(v, maxPoints, PEAKS.has(key) ? 'max' : key === 'capacity' ? 'last' : 'mean')
    nodes[id] = {
      ...n,
      arrival: cut('arrival', n.arrival),
      served: cut('served', n.served),
      errors: {
        http5xx: cut('e', n.errors.http5xx),
        throttle: cut('e', n.errors.throttle),
        timeout: cut('e', n.errors.timeout),
        blocked: cut('e', n.errors.blocked),
      },
      queue: cut('queue', n.queue),
      latencyMean: cut('latencyMean', n.latencyMean),
      latencyP50: cut('latencyP50', n.latencyP50),
      latencyP95: cut('latencyP95', n.latencyP95),
      latencyP99: cut('latencyP99', n.latencyP99),
      utilisation: cut('utilisation', n.utilisation),
      load: cut('load', n.load),
      capacity: cut('capacity', n.capacity),
      instances: n.instances && {
        desired: downsample(n.instances.desired, maxPoints, 'last'),
        serving: downsample(n.instances.serving, maxPoints, 'last'),
        pending: downsample(n.instances.pending, maxPoints, 'last'),
        warming: downsample(n.instances.warming, maxPoints, 'last'),
      },
      quotas: Object.fromEntries(
        Object.entries(n.quotas).map(([k, q]) => [
          k,
          {
            limit: downsample(q.limit, maxPoints, 'last'),
            used: mean(q.used),
            throttled: mean(q.throttled),
          },
        ]),
      ),
      metrics: Object.fromEntries(Object.entries(n.metrics).map(([k, v]) => [k, mean(v)])),
      state: downsampleStates(n.state, size),
    }
  }
  const edges = Object.fromEntries(
    Object.entries(result.edges).map(([id, e]) => [
      id,
      { ...e, rate: mean(e.rate), blocked: mean(e.blocked) },
    ]),
  )
  const t = result.totals
  return {
    ...result,
    tickMs: result.tickMs * size,
    ticks: Math.ceil(result.ticks / size),
    time: downsample(result.time, maxPoints, 'last'),
    nodes,
    edges,
    telemetry: result.telemetry.map((f) => ({ ...f, kbPerS: mean(f.kbPerS) })),
    totals: {
      offered: mean(t.offered),
      served: mean(t.served),
      errors: {
        http5xx: mean(t.errors.http5xx),
        throttle: mean(t.errors.throttle),
        timeout: mean(t.errors.timeout),
        blocked: mean(t.errors.blocked),
      },
      latencyMean: downsample(t.latencyMean, maxPoints, 'max'),
      latencyP50: downsample(t.latencyP50, maxPoints, 'max'),
      latencyP95: downsample(t.latencyP95, maxPoints, 'max'),
      latencyP99: downsample(t.latencyP99, maxPoints, 'max'),
    },
  }
}
