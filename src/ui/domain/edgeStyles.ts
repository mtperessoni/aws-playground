import type { CSSProperties } from 'react'

/**
 * Canvas edge kinds (stroke language):
 *  traffic    solid, neutral: a request path
 *  route      dashed, brand: a routing relation (route table to subnet, gateway)
 *  telemetry  dotted, violet: data sent to an observability backend
 *  blocked    short red dashes: a path the network rules stop
 */
export type EdgeKind = 'traffic' | 'route' | 'telemetry' | 'blocked'

export const EDGE_KINDS: { kind: EdgeKind; label: string; description: string }[] = [
  { kind: 'traffic', label: 'Traffic', description: 'A request path between two components' },
  { kind: 'route', label: 'Route', description: 'A routing relation (route table, gateway)' },
  { kind: 'telemetry', label: 'Telemetry', description: 'Metrics, logs and traces sent out' },
  { kind: 'blocked', label: 'Blocked', description: 'A path the network rules stop' },
]

/**
 * Inline SVG style for an edge path, built from the edge tokens. Use it (or the `ui-edge` class
 * with `data-kind`) so every edge on the canvas shares one stroke language.
 */
export function edgeStyle(kind: EdgeKind): CSSProperties {
  return {
    fill: 'none',
    strokeLinecap: 'round',
    stroke: `var(--edge-${kind})`,
    strokeWidth: `var(--edge-${kind}-width)`,
    strokeDasharray: `var(--edge-${kind}-dash)`,
  }
}
