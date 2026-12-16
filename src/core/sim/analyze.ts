import type { Explanation, LessonRef } from '../rules/types'
import { assume } from './constants'
import { SATURATED_ABOVE } from './engine'
import { ex } from './kinds/common'
import {
  type Assumption,
  ERROR_CAUSES,
  type ErrorCause,
  type ErrorRates,
  type NodeSeries,
  type SimulationResult,
  zeroErrors,
} from './types'

/** A node counts as failing when this share of its arrivals fail (`assumed`). */
export const FAILURE_ERROR_RATE = 0.01

export interface FirstFailure {
  nodeId: string
  nodeName: string
  nodeType: string
  /** Simulated seconds at the end of the tick where the failure first shows. */
  atS: number
  tick: number
  signal: 'errors' | 'saturation' | 'blocked'
  cause?: ErrorCause
  /** The limit that was hit (key of `NodeSeries.limits`), when a model named one. */
  limitId?: string
  metric: {
    label: string
    /** Utilisation of the binding limit when it failed, 0..1. */
    utilisation: number
    /** The limit's value and where it comes from, when the model cites one. */
    limitValue?: number | string | boolean
    limitUnit?: string
    docUrl?: string
    assumed?: boolean
  }
  /** Plain-words summary, e.g. "web: CPU at 100 %, its queue grew, requests timed out". */
  summary: string
  explanation: Explanation
  what?: Explanation
  why?: Explanation
  lesson: LessonRef
}

export interface NodeSummary {
  nodeId: string
  name: string
  type: string
  peakUtilisation: number
  peakQueue: number
  peakLatencyP99: number
  /** Requests lost over the run, by cause. */
  errors: ErrorRates
  firstFailureAtS?: number
}

export interface AnalysisTotals {
  offered: number
  served: number
  errors: ErrorRates
  errorRate: number
  peakServedPerS: number
  peakLatencyP99: number
}

export type Verdict = 'healthy' | 'degraded' | 'failed'

export interface AnalysisReport {
  firstFailure: FirstFailure | null
  nodes: NodeSummary[]
  totals: AnalysisTotals
  verdict: Verdict
  /** Every constant the run used, each with its source URL or `assumed` (REQ-004.15). */
  assumptions: Assumption[]
}

const EFFECT: Record<ErrorCause, string> = {
  timeout: 'requests timed out',
  throttle: 'requests were throttled (HTTP 429)',
  http5xx: 'requests failed with 5xx errors',
  blocked: 'requests were blocked before they arrived',
}

function totalErrors(node: NodeSeries, i: number): number {
  let s = 0
  for (const c of ERROR_CAUSES) s += node.errors[c][i] ?? 0
  return s
}

function dominantCause(node: NodeSeries, i: number): ErrorCause | undefined {
  let best: ErrorCause | undefined
  let max = 0
  for (const c of ERROR_CAUSES) {
    const v = node.errors[c][i] ?? 0
    if (v > max) {
      max = v
      best = c
    }
  }
  return best
}

interface Candidate {
  nodeId: string
  tick: number
  signal: FirstFailure['signal']
  errorFraction: number
  order: number
}

function nodeCandidate(node: NodeSeries, order: number): Candidate | undefined {
  for (let i = 0; i < node.arrival.length; i++) {
    const arrival = node.arrival[i] ?? 0
    if (arrival <= 0) continue
    const errorFraction = totalErrors(node, i) / arrival
    // A consumer behind a queue that runs at its limit is the design working: the backlog waits
    // in the queue. It still fails when it is down or when requests error.
    const sat = (node.state[i] === 'saturated' && !node.buffered) || node.state[i] === 'down'
    if (errorFraction >= FAILURE_ERROR_RATE || sat) {
      return {
        nodeId: node.id,
        tick: i,
        signal: errorFraction >= FAILURE_ERROR_RATE ? 'errors' : 'saturation',
        errorFraction,
        order,
      }
    }
  }
  return undefined
}

function describeFailure(result: SimulationResult, c: Candidate): FirstFailure {
  const node = result.nodes[c.nodeId] as NodeSeries
  const i = c.tick
  const atS = result.time[i] ?? 0

  // The limit that caused the first errors (or, with none, the one limit the node declares).
  const hits = Object.entries(node.firstHits).sort((a, b) => a[1].t - b[1].t)
  const limitId =
    hits[0]?.[0] ??
    (Object.keys(node.limits).length === 1 ? Object.keys(node.limits)[0] : undefined)
  const info = limitId ? node.limits[limitId] : undefined
  // A node that is only saturated so far has no errors yet: its first limit tells what will follow.
  const cause: ErrorCause | undefined =
    c.signal === 'blocked'
      ? 'blocked'
      : (dominantCause(node, i) ?? (limitId ? node.firstHits[limitId]?.cause : undefined))
  const constant = info?.constantId
    ? result.assumptions.find((a) => a.id === info.constantId && a.nodeIds.includes(node.id))
    : undefined

  const utilisation = node.utilisation[i] ?? 0
  const pct = Math.round(Math.min(1, utilisation) * 100)
  const label = info?.metricLabel ?? node.metricLabel
  const queued = (node.queue[i] ?? 0) > 1
  const effect = cause ? EFFECT[cause] : 'it could not keep up'
  const queueText = queued ? ', its queue grew' : ''
  const summary = `${node.name}: ${label} at ${pct} %${queueText}, ${effect}`

  return {
    nodeId: node.id,
    nodeName: node.name,
    nodeType: node.type,
    atS,
    tick: i,
    signal: c.signal,
    cause,
    limitId,
    metric: {
      label,
      utilisation,
      limitValue: constant?.value,
      limitUnit: constant?.unit,
      docUrl: constant?.docUrl,
      assumed: constant?.assumed,
    },
    summary,
    explanation: ex('sim.firstFailure.summary', summary, {
      name: node.name,
      metric: label,
      pct,
      effect,
    }),
    what: info?.what,
    why: info?.why,
    lesson: info?.lesson ?? { lessonId: node.type, section: 'limits-and-quotas' },
  }
}

/** The first component to fail, when and why (REQ-004.13). `null` when nothing failed. */
export function findFirstFailure(result: SimulationResult): FirstFailure | null {
  const candidates: Candidate[] = []
  result.order.forEach((id, order) => {
    const node = result.nodes[id]
    const c = node ? nodeCandidate(node, order) : undefined
    if (c) candidates.push(c)
  })
  // A hop that stops traffic fails at the first tick any traffic reached it (REQ-004.3).
  for (const hop of result.blockedHops) {
    const edge = result.edges[hop.edgeId]
    const tick = edge?.blocked.findIndex((v) => v > 0) ?? -1
    // The hop can be something that is not a node of the traffic graph; the target stands in.
    const nodeId = result.nodes[hop.hopNodeId] ? hop.hopNodeId : hop.target
    if (tick >= 0 && result.nodes[nodeId]) {
      const order = result.order.indexOf(nodeId)
      candidates.push({ nodeId, tick, signal: 'blocked', errorFraction: 1, order })
    }
  }
  if (candidates.length === 0) return null
  candidates.sort(
    (a, b) =>
      // At the same tick the component nearest the clients wins: it is where a request is first
      // refused or held back, and what comes after it only sees what it let through.
      a.tick - b.tick ||
      a.order - b.order ||
      (a.signal === 'errors' ? 0 : 1) - (b.signal === 'errors' ? 0 : 1) ||
      b.errorFraction - a.errorFraction,
  )
  const first = candidates[0] as Candidate
  const failure = describeFailure(result, first)
  if (first.signal === 'blocked') {
    const hop = result.blockedHops.find(
      (h) => h.hopNodeId === first.nodeId || h.target === first.nodeId,
    )
    if (hop) {
      const kind = hop.via?.kind.replaceAll('-', ' ') ?? 'network rules'
      const summary = `${failure.nodeName}: traffic is blocked here by the ${kind}, so every request fails. ${hop.reason.fallback}`
      return {
        ...failure,
        cause: 'blocked',
        summary,
        explanation: ex('sim.firstFailure.blocked', summary, { name: failure.nodeName, kind }),
        what: hop.reason,
        lesson: {
          lessonId: hop.via?.kind === 'security-group' ? 'security-group' : failure.nodeType,
          section: 'common-mistakes',
        },
      }
    }
  }
  return failure
}

function summariseNodes(result: SimulationResult, failure: FirstFailure | null): NodeSummary[] {
  const dt = result.tickMs / 1000
  return result.order.flatMap((id) => {
    const n = result.nodes[id]
    if (!n) return []
    const errors = zeroErrors()
    for (const c of ERROR_CAUSES) errors[c] = n.errors[c].reduce((s, v) => s + v * dt, 0)
    const own = nodeCandidate(n, 0)
    return [
      {
        nodeId: id,
        name: n.name,
        type: n.type,
        peakUtilisation: Math.max(0, ...n.utilisation),
        peakQueue: Math.max(0, ...n.queue),
        peakLatencyP99: Math.max(0, ...n.latencyP99),
        errors,
        firstFailureAtS: own
          ? result.time[own.tick]
          : failure?.nodeId === id
            ? failure.atS
            : undefined,
      },
    ]
  })
}

/** Summarise a run: first failure, per-node peaks, end-to-end totals and the assumptions it used. */
export function analyze(result: SimulationResult): AnalysisReport {
  const dt = result.tickMs / 1000
  const firstFailure = findFirstFailure(result)
  const errors = zeroErrors()
  for (const c of ERROR_CAUSES) errors[c] = result.totals.errors[c].reduce((s, v) => s + v * dt, 0)
  const offered = result.totals.offered.reduce((s, v) => s + v * dt, 0)
  const served = result.totals.served.reduce((s, v) => s + v * dt, 0)
  const failed = ERROR_CAUSES.reduce((s, c) => s + errors[c], 0)
  const errorRate = offered > 0 ? failed / offered : 0
  const verdict: Verdict =
    !firstFailure && errorRate < FAILURE_ERROR_RATE
      ? 'healthy'
      : errorRate >= 0.5
        ? 'failed'
        : 'degraded'
  return {
    firstFailure,
    nodes: summariseNodes(result, firstFailure),
    totals: {
      offered,
      served,
      errors,
      errorRate,
      peakServedPerS: Math.max(0, ...result.totals.served),
      peakLatencyP99: Math.max(0, ...result.totals.latencyP99),
    },
    verdict,
    assumptions: assumptionsOf(result),
  }
}

/** Every constant the run used with its value and its source URL or `assumed` label (REQ-004.15). */
export function assumptionsOf(result: SimulationResult): Assumption[] {
  return [
    ...result.assumptions,
    {
      ...assume(
        'sim.failure-threshold',
        'A component counts as failing when this share of its requests fail, or it is saturated',
        FAILURE_ERROR_RATE,
        `Our reading of "first failure"; saturated means above ${SATURATED_ABOVE * 100} % of its limit.`,
        { unit: 'share of requests' },
      ),
      nodeIds: [],
      nodeType: 'engine',
    },
  ]
}

export interface Comparison {
  a: AnalysisReport
  b: AnalysisReport
  /** True when both runs used the same profile and seed, as REQ-004.14 requires. */
  sameConditions: boolean
  /** Which design held up better: fewer failed requests, then a later first failure. */
  better: 'a' | 'b' | 'tie'
  /** b minus a. */
  delta: {
    errorRate: number
    servedPerS: number
    peakLatencyP99: number
    firstFailureAtS: number | null
  }
}

/** Compare two runs of the same profile side by side (REQ-004.14). */
export function compareResults(a: SimulationResult, b: SimulationResult): Comparison {
  const ra = analyze(a)
  const rb = analyze(b)
  const sameConditions =
    a.seed === b.seed &&
    a.tickMs === b.tickMs &&
    JSON.stringify(a.profile) === JSON.stringify(b.profile)
  const fa = ra.firstFailure?.atS ?? Number.POSITIVE_INFINITY
  const fb = rb.firstFailure?.atS ?? Number.POSITIVE_INFINITY
  let better: Comparison['better'] = 'tie'
  if (Math.abs(ra.totals.errorRate - rb.totals.errorRate) > 1e-9) {
    better = ra.totals.errorRate < rb.totals.errorRate ? 'a' : 'b'
  } else if (fa !== fb) {
    better = fa > fb ? 'a' : 'b'
  }
  return {
    a: ra,
    b: rb,
    sameConditions,
    better,
    delta: {
      errorRate: rb.totals.errorRate - ra.totals.errorRate,
      servedPerS: rb.totals.peakServedPerS - ra.totals.peakServedPerS,
      peakLatencyP99: rb.totals.peakLatencyP99 - ra.totals.peakLatencyP99,
      firstFailureAtS: Number.isFinite(fa) && Number.isFinite(fb) ? fb - fa : null,
    },
  }
}
