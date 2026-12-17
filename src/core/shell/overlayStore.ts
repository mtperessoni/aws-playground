import { create } from 'zustand'

/**
 * Live status painted on the canvas by simulation, reachability and observability. Producers
 * write it; the canvas renders it. Nothing here is saved in the design file.
 */
export type OverlayStatus = 'ok' | 'warn' | 'fail'

export interface NodeOverlay {
  status: OverlayStatus
  /** 0..1+, shown as a saturation bar when present. */
  utilization?: number
  /** Short badge text, e.g. `82 % CPU` or `Pending`. */
  badge?: string
  /**
   * Where the trouble is: `bottleneck` marks the node whose own limit fails requests, `affected`
   * a node upstream of one, whose requests fail further down the path.
   */
  role?: 'bottleneck' | 'affected'
  /** The words of the role: `Bottleneck: connections`, `Affected by orders-db`. */
  flag?: string
  /**
   * How hard the node works, for its glow: `warm` from 70 % utilisation, `hot` from 90 %,
   * `critical` when it fails requests or is saturated, `down` when it serves nothing.
   */
  heat?: 'warm' | 'hot' | 'critical' | 'down'
  /** Lit by the request that walks the path at the start of a run. */
  traced?: boolean
}

/**
 * Requests drawn as dots travelling along an edge. A picture of the flow, not one dot per request:
 * the count grows with the rate, the trip slows as the target fills up, and the share of red dots
 * is the share of requests the target fails (they burst on arrival) or a blocked hop stops (they
 * stop halfway).
 */
export interface EdgeParticles {
  /** Dots on the edge at once, 1 to 6. */
  count: number
  /** Seconds one dot takes from source to target. */
  durS: number
  /** 0..1, rounded to quarters: share of dots the target fails. */
  failShare: number
  /** 0..1, rounded to quarters: share of dots a blocked hop stops. */
  blockedShare: number
}

/** A problem of one edge in words: a short line on the edge, the detail when hovered. */
export interface EdgeIssueText {
  text: string
  detail?: string
  /** The node to bring into view when the learner asks where the problem is. */
  focusNodeId?: string
}

export interface EdgeOverlay {
  status?: OverlayStatus
  /** Requests per second flowing through, drives thickness and the label. */
  rps?: number
  animated?: boolean
  label?: string
  particles?: EdgeParticles
  /** The hop the path walk is crossing now: one bright dot travels it once. */
  pulse?: boolean
  /** Why the requests of this edge stop (a blocked hop of a run). */
  issue?: EdgeIssueText
}

/** An edge that exists only while an overlay is active (e.g. telemetry to a vendor backend). */
export interface VirtualEdge {
  id: string
  source: string
  /** A node id, or an `external:<name>` pseudo node the canvas draws outside AWS. */
  target: string
  kind: 'telemetry' | 'info'
  label?: string
  animated?: boolean
}

interface OverlayState {
  nodes: Record<string, NodeOverlay>
  edges: Record<string, EdgeOverlay>
  virtualEdges: VirtualEdge[]
  /** The producer froze its clock (a paused run): moving pictures on the canvas hold still. */
  paused: boolean
  set: (patch: {
    nodes?: Record<string, NodeOverlay>
    edges?: Record<string, EdgeOverlay>
    virtualEdges?: VirtualEdge[]
    paused?: boolean
  }) => void
  clear: () => void
}

export const useOverlayStore = create<OverlayState>()((set) => ({
  nodes: {},
  edges: {},
  virtualEdges: [],
  paused: false,
  set: (patch) => set((s) => ({ ...s, ...patch })),
  clear: () => set({ nodes: {}, edges: {}, virtualEdges: [], paused: false }),
}))
