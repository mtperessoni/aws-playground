import { explain } from '@/core/i18n'
import type {
  EdgeOverlay,
  EdgeParticles,
  NodeOverlay,
  VirtualEdge,
} from '@/core/shell/overlayStore'
import {
  blockedKindLabel,
  ERROR_CAUSES,
  type ErrorCause,
  type Frame,
  getEngine,
  type NodeSeries,
  type SimulationResult,
} from './engine'
import { formatRps } from './format'
import { t } from './i18n'

/** An error cause counts for the badge once it hits this share of a node's requests. */
const BADGE_ERROR_SHARE = 0.01

/**
 * A node is the bottleneck once its own limit fails this share of its requests, the same line the
 * first-failure report draws (`FAILURE_ERROR_RATE`, assumed).
 */
export const BOTTLENECK_ERROR_SHARE = 0.01

/** Utilisation where a node starts to glow amber, and where it glows red. */
const WARM_FROM = 0.7
const HOT_FROM = 0.9

/** Most dots on one edge, reached at 100 K req/s. */
export const MAX_PARTICLES = 6
/**
 * Most dots on the whole canvas: on a big design each busy edge gets fewer, so the browser does
 * not run thousands of animations at once.
 */
export const DOT_BUDGET = 240
/** Ticks the dots' count and speed average over. */
const SMOOTH_TICKS = 5

/** Mean of `series` over the `SMOOTH_TICKS` ticks ending at `index`. */
function smoothed(series: readonly number[] | undefined, index: number): number {
  if (!series) return 0
  const from = Math.max(0, index - SMOOTH_TICKS + 1)
  let sum = 0
  for (let i = from; i <= index; i++) sum += series[i] ?? 0
  return sum / (index - from + 1)
}
/** Seconds a dot takes to cross an edge whose target has room to spare. */
export const PARTICLE_BASE_S = 1.6
/** Utilisation of the target where the dots start to slow down. */
const SLOW_FROM = 0.6
/** Utilisation where they crawl (twice the base time): the engine's saturation line. */
const SLOW_FULL = 0.95

type Overlay = {
  nodes: Record<string, NodeOverlay>
  edges: Record<string, EdgeOverlay>
  virtualEdges: VirtualEdge[]
}

function sumErrors(n: Frame['nodes'][string]): number {
  let s = 0
  for (const c of ERROR_CAUSES) s += n.errors[c]
  return s
}

function dominantCause(n: Frame['nodes'][string]): ErrorCause | undefined {
  let best: ErrorCause | undefined
  let max = 0
  for (const c of ERROR_CAUSES) {
    if (n.errors[c] > max) {
      max = n.errors[c]
      best = c
    }
  }
  return best
}

const quarter = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 4) / 4

/**
 * Dots for an edge carrying `rate` req/s into a target at `utilisation`, of which the target fails
 * `failShare` and a blocked hop stops `blockedShare`. Values are bucketed (whole dots, 0.4 s steps,
 * quarters) so they change only when the picture should, and the animation does not restart every
 * tick.
 */
export function particlesFor(
  rate: number,
  utilisation: number,
  failShare: number,
  blockedShare: number,
  maxDots = MAX_PARTICLES,
): EdgeParticles | undefined {
  if (!(rate > 0)) return undefined
  const count = Math.min(maxDots, Math.max(1, 1 + Math.floor(Math.log10(Math.max(1, rate)))))
  const slow = Math.min(1, Math.max(0, (utilisation - SLOW_FROM) / (SLOW_FULL - SLOW_FROM)))
  const durS = Math.round((PARTICLE_BASE_S * (1 + slow)) / 0.4) * 0.4
  return {
    count,
    durS: Number(durS.toFixed(1)),
    failShare: quarter(failShare),
    blockedShare: quarter(blockedShare),
  }
}

/** The limit that fails the node's requests now, in the words the learner reads (`connections`). */
function bindingMetric(
  series: NodeSeries | undefined,
  cause: ErrorCause | undefined,
  clockS: number,
) {
  if (!series) return ''
  const hits = Object.entries(series.firstHits)
    .filter(([, h]) => h.t <= clockS + 1e-9 && (!cause || h.cause === cause))
    .sort((a, b) => a[1].t - b[1].t)
  const id = hits[0]?.[0]
  return (id ? series.limits[id]?.metricLabel : undefined) ?? series.metricLabel
}

export interface Trouble {
  /** Nodes whose own limit fails requests now, with the words of the flag. */
  bottlenecks: Map<string, string>
  /** Nodes upstream of a bottleneck: the id of the nearest one. */
  affected: Map<string, string>
}

/**
 * Where the trouble is at tick `index`. A bottleneck fails requests with its own limit (each node
 * keeps its own error counters, ADR-0006) or is saturated or down; a node is affected when traffic
 * flows from it, through any number of hops, into a bottleneck, without a queue in between.
 */
export function troubleAt(result: SimulationResult, frame: Frame): Trouble {
  const bottlenecks = new Map<string, string>()
  for (const id of result.order) {
    const n = frame.nodes[id]
    const series = result.nodes[id]
    if (!n || !series || n.arrival <= 0) continue
    const share = sumErrors(n) / n.arrival
    const saturated = n.state === 'saturated' && !series.buffered
    if (n.state === 'down') {
      bottlenecks.set(id, t('sim.overlay.bottleneck', { what: t('sim.overlay.down') }))
    } else if (share >= BOTTLENECK_ERROR_SHARE || saturated) {
      const cause = share >= BOTTLENECK_ERROR_SHARE ? dominantCause(n) : undefined
      const what =
        cause === 'blocked'
          ? t('sim.overlay.blocked')
          : bindingMetric(series, cause, frame.clockS) || t('sim.overlay.failing')
      bottlenecks.set(id, t('sim.overlay.bottleneck', { what }))
    }
  }

  // Walk the edges backwards from every bottleneck: the first one to reach a node is its nearest.
  const incoming = new Map<string, string[]>()
  for (const [id, e] of Object.entries(result.edges)) {
    if (!((frame.edges[id]?.rate ?? 0) > 0)) continue
    const list = incoming.get(e.target) ?? []
    list.push(e.source)
    incoming.set(e.target, list)
  }
  const affected = new Map<string, string>()
  let wave = [...bottlenecks.keys()].map((id) => ({ id, by: id }))
  while (wave.length > 0) {
    const next: typeof wave = []
    for (const { id, by } of wave) {
      for (const up of incoming.get(id) ?? []) {
        if (bottlenecks.has(up) || affected.has(up)) continue
        // A queue holds the work for its consumer: what fails behind it never reaches the sender.
        if (result.nodes[up]?.role === 'queue') continue
        affected.set(up, by)
        next.push({ id: up, by })
      }
    }
    wave = next
  }
  return { bottlenecks, affected }
}

/**
 * What the canvas paints for tick `index` (REQ-004.11): per node a status, a utilisation, a badge
 * in words (`82 % CPU`, `Throttled`) and where the trouble is (`Bottleneck: connections`,
 * `Affected by orders-db`); per edge the rate, whether it is animated and the dots that picture the
 * requests on it. The status is only a colour hint for the canvas, which pairs it with an icon: the
 * badge and the flag are the words.
 */
export function buildOverlay(result: SimulationResult, index: number): Overlay {
  const engine = getEngine()
  const base = engine.overlayAt(result, index)
  const frame = engine.frameAt(result, index)
  if (!frame) return base
  const trouble = troubleAt(result, frame)
  const nodes: Record<string, NodeOverlay> = {}
  for (const [id, overlay] of Object.entries(base.nodes)) {
    const n = frame.nodes[id]
    const label = result.nodes[id]?.metricLabel ?? ''
    let badge = overlay.badge
    let status = overlay.status
    if (n) {
      const share = (v: number) => (n.arrival > 0 ? v / n.arrival : 0)
      if (n.state === 'down') {
        badge = t('sim.overlay.down')
      } else if (share(n.errors.throttle) >= BADGE_ERROR_SHARE) {
        badge = t('sim.overlay.throttled')
        status = 'fail'
      } else if (share(n.errors.timeout) >= BADGE_ERROR_SHARE) {
        badge = t('sim.overlay.timingOut')
        status = 'fail'
      } else if (share(n.errors.blocked) >= BADGE_ERROR_SHARE) {
        badge = t('sim.overlay.blocked')
        status = 'fail'
      } else if (share(n.errors.http5xx) >= BADGE_ERROR_SHARE) {
        badge = t('sim.overlay.failing')
        status = 'fail'
      } else if (!badge) {
        // The engine's own badge wins (a NAT gateway shows the telemetry it carries).
        const pct = Math.round(Math.min(1, n.utilisation) * 100)
        badge = `${pct} % ${label}`.trim()
      }
    }
    const bottleneck = trouble.bottlenecks.get(id)
    const by = trouble.affected.get(id)
    const role = bottleneck
      ? { role: 'bottleneck' as const, flag: bottleneck }
      : by
        ? {
            role: 'affected' as const,
            flag: t('sim.overlay.affected', { name: result.nodes[by]?.name ?? by }),
          }
        : null
    const heat: NodeOverlay['heat'] = !n
      ? undefined
      : n.state === 'down'
        ? 'down'
        : status === 'fail' || bottleneck
          ? 'critical'
          : n.utilisation >= HOT_FROM
            ? 'hot'
            : n.utilisation >= WARM_FROM
              ? 'warm'
              : undefined
    nodes[id] = { ...overlay, status, badge, ...role, ...(heat ? { heat } : {}) }
  }
  const edges: Record<string, EdgeOverlay> = {}
  const blockedHops = new Map(result.blockedHops.map((h) => [h.edgeId, h]))
  const busy = Object.values(frame.edges).filter((e) => e.rate > 0).length
  const maxDots =
    busy > DOT_BUDGET / MAX_PARTICLES ? Math.max(1, Math.floor(DOT_BUDGET / busy)) : MAX_PARTICLES
  for (const [id, e] of Object.entries(base.edges)) {
    const series = result.edges[id]
    const ef = frame.edges[id]
    const target = series ? frame.nodes[series.target] : undefined
    const rate = ef?.rate ?? 0
    const blockedShare = rate > 0 ? Math.min(1, (ef?.blocked ?? 0) / rate) : 0
    // Requests that cross the edge and then fail at the target, by its own limit.
    const failShare =
      target && target.arrival > 0
        ? Math.min(1, (sumErrors(target) - target.errors.blocked) / target.arrival)
        : 0
    // Count and speed follow the last few ticks, so a rate or a load that hovers at a step does
    // not flip the dots (and restart their animation) every tick.
    const particles = particlesFor(
      rate > 0 ? smoothed(series?.rate, index) : 0,
      series ? smoothed(result.nodes[series.target]?.utilisation, index) : 0,
      failShare * (1 - blockedShare),
      blockedShare,
      maxDots,
    )
    const hop = (ef?.blocked ?? 0) > 0 ? blockedHops.get(id) : undefined
    edges[id] = {
      ...e,
      label: formatRps(e.rps ?? 0),
      ...(particles ? { particles } : {}),
      ...(hop
        ? {
            issue: {
              text: t('sim.overlay.blockedBy', { kind: blockedKindLabel(hop.via) }),
              detail: explain(hop.reason),
              focusNodeId: hop.hopNodeId,
            },
          }
        : {}),
    }
  }
  // REQ-009.4: telemetry flows of observability agents, drawn as virtual edges.
  return { nodes, edges, virtualEdges: base.virtualEdges }
}

/** Milliseconds the path walk spends on each hop. */
export const HOP_MS = 600

/** How far each node is from the clients, in hops, along the edges that carry traffic. */
export function pathDepths(result: SimulationResult): Map<string, number> {
  const out = new Map<string, string[]>()
  const hasIn = new Set<string>()
  for (const e of Object.values(result.edges)) {
    if (!e.rate.some((v) => v > 0) && !e.blocked.some((v) => v > 0)) continue
    const list = out.get(e.source) ?? []
    list.push(e.target)
    out.set(e.source, list)
    hasIn.add(e.target)
  }
  const depth = new Map<string, number>()
  const roots = result.order.filter(
    (id) => result.nodes[id]?.role === 'source' || (!hasIn.has(id) && out.has(id)),
  )
  let wave = roots
  for (const id of wave) depth.set(id, 0)
  let d = 0
  while (wave.length > 0) {
    d++
    const next: string[] = []
    for (const id of wave) {
      for (const to of out.get(id) ?? []) {
        if (depth.has(to)) continue
        depth.set(to, d)
        next.push(to)
      }
    }
    wave = next
  }
  return depth
}

/** Steps of the path walk: one per hop, plus the first that lights the clients. */
export function pathSteps(result: SimulationResult): number {
  const depths = pathDepths(result)
  return depths.size === 0 ? 0 : Math.max(...depths.values()) + 1
}

/**
 * The path walk at `step` (REQ-004.11): before the load starts, one request walks from the
 * clients through every hop. Nodes up to `step` hops away are lit, and the edges leaving the
 * last lit ring carry the bright dot to the next one.
 */
export function buildPathOverlay(result: SimulationResult, step: number): Overlay {
  const depths = pathDepths(result)
  const nodes: Record<string, NodeOverlay> = {}
  for (const [id, d] of depths) if (d <= step) nodes[id] = { status: 'ok', traced: true }
  const edges: Record<string, EdgeOverlay> = {}
  for (const [id, e] of Object.entries(result.edges)) {
    const from = depths.get(e.source)
    const to = depths.get(e.target)
    if (from === step && to === step + 1) edges[id] = { pulse: true, animated: false }
  }
  return { nodes, edges, virtualEdges: [] }
}
