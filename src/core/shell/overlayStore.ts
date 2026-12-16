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
}

export interface EdgeOverlay {
  status?: OverlayStatus
  /** Requests per second flowing through, drives thickness and the label. */
  rps?: number
  animated?: boolean
  label?: string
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
  set: (patch: {
    nodes?: Record<string, NodeOverlay>
    edges?: Record<string, EdgeOverlay>
    virtualEdges?: VirtualEdge[]
  }) => void
  clear: () => void
}

export const useOverlayStore = create<OverlayState>()((set) => ({
  nodes: {},
  edges: {},
  virtualEdges: [],
  set: (patch) => set((s) => ({ ...s, ...patch })),
  clear: () => set({ nodes: {}, edges: {}, virtualEdges: [] }),
}))
