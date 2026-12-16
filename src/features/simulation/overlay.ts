import type { EdgeOverlay, NodeOverlay, VirtualEdge } from '@/core/shell/overlayStore'
import { getEngine, type SimulationResult } from './engine'
import { formatRps } from './format'
import { t } from './i18n'

/** An error cause counts for the badge once it hits this share of a node's requests. */
const BADGE_ERROR_SHARE = 0.01

/**
 * What the canvas paints for tick `index` (REQ-004.11): per node a status, a utilisation and a
 * badge in words (`82 % CPU`, `Throttled`); per edge the rate and whether it is animated.
 * The status is only a colour hint for the canvas, which pairs it with an icon: the badge is the word.
 */
export function buildOverlay(
  result: SimulationResult,
  index: number,
): {
  nodes: Record<string, NodeOverlay>
  edges: Record<string, EdgeOverlay>
  virtualEdges: VirtualEdge[]
} {
  const engine = getEngine()
  const base = engine.overlayAt(result, index)
  const frame = engine.frameAt(result, index)
  if (!frame) return base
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
    nodes[id] = { ...overlay, status, badge }
  }
  const edges: Record<string, EdgeOverlay> = {}
  for (const [id, e] of Object.entries(base.edges)) {
    edges[id] = { ...e, label: formatRps(e.rps ?? 0) }
  }
  // REQ-009.4: telemetry flows of observability agents, drawn as virtual edges.
  return { nodes, edges, virtualEdges: base.virtualEdges }
}
