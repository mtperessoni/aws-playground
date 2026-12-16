import { getComponent } from '@/core/catalog/registry'
import type { Design, DesignEdge } from '@/core/design/schema'
import type { JsonObject } from '@/core/json'
import { evaluateDesign } from '@/core/rules/engine'
import { applyConnection, applyPlacement, type PlacementProposal } from '@/core/rules/proposals'
import type { Finding } from '@/core/rules/types'
import { edgeTypeFor } from '@/modules/network/model'
import { suggestedConfig } from '@/modules/network/placement'
import { isContainerType, subtreeIds } from './geometry'

/**
 * "What if" questions the canvas asks while a drag is in progress. They are `proposePlacement` and
 * `proposeConnection` from the rules engine, evaluated against one shared "before" so asking about
 * every container (or every node) costs one rule run each instead of two.
 */

function blockingAdded(before: Set<string>, after: Finding[]): Finding[] {
  return after.filter((f) => f.severity === 'block' && !before.has(f.key))
}

/** Settings a freshly dropped component starts with: its defaults plus what depends on the VPC. */
export function configForDrop(design: Design, type: string, parentId: string | null): JsonObject {
  const def = getComponent(type)
  return structuredClone({
    ...(def?.defaultConfig ?? {}),
    ...suggestedConfig(design, type, parentId),
  }) as JsonObject
}

export interface PlacementAnswer {
  allowed: boolean
  blocking: Finding[]
}

/** Would `proposePlacement` allow `type` under each candidate parent? One entry per container. */
export function placementAnswers(
  design: Design,
  type: string,
  opts: { nodeId?: string } = {},
): { root: PlacementAnswer; containers: Map<string, PlacementAnswer> } {
  const before = evaluateDesign(design)
  const known = new Set(before.map((f) => f.key))
  const exclude = opts.nodeId ? subtreeIds(design, [opts.nodeId]) : new Set<string>()
  const ask = (parentId: string | null): PlacementAnswer => {
    const proposal: PlacementProposal = opts.nodeId
      ? { type, parentId, nodeId: opts.nodeId }
      : { type, parentId, config: configForDrop(design, type, parentId) }
    const blocking = blockingAdded(known, evaluateDesign(applyPlacement(design, proposal).design))
    return { allowed: blocking.length === 0, blocking }
  }
  const containers = new Map<string, PlacementAnswer>()
  for (const n of design.nodes) {
    if (exclude.has(n.id) || !isContainerType(n.type)) continue
    containers.set(n.id, ask(n.id))
  }
  return { root: ask(null), containers }
}

/** The `edge.type` a connection between two nodes is saved with. */
export function edgeTypeBetween(design: Design, sourceId: string, targetId: string): string {
  const a = design.nodes.find((n) => n.id === sourceId)?.type ?? ''
  const b = design.nodes.find((n) => n.id === targetId)?.type ?? ''
  return edgeTypeFor(a, b) ?? 'traffic'
}

export function alreadyConnected(design: Design, a: string, b: string): DesignEdge | undefined {
  return design.edges.find(
    (e) => (e.source === a && e.target === b) || (e.source === b && e.target === a),
  )
}

/** For each other node: would a connection from `sourceId` to it be allowed? */
export function connectionAnswers(design: Design, sourceId: string): Map<string, boolean> {
  const known = new Set(evaluateDesign(design).map((f) => f.key))
  const out = new Map<string, boolean>()
  for (const n of design.nodes) {
    if (n.id === sourceId) continue
    if (alreadyConnected(design, sourceId, n.id)) {
      out.set(n.id, false)
      continue
    }
    const { design: after } = applyConnection(design, {
      source: sourceId,
      target: n.id,
      type: edgeTypeBetween(design, sourceId, n.id),
      config: {},
    })
    out.set(n.id, blockingAdded(known, evaluateDesign(after)).length === 0)
  }
  return out
}
