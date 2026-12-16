import { indexDesign } from '../design/design'
import type { Design, DesignNode } from '../design/schema'
import { hostOverheadOf } from './extensions'
import { getFaults } from './faults'
import type { LoadProfile } from './profile'
import { getSimModel } from './registry'
import type { Fault, ModelContext, NeighbourRef, SimModel } from './types'

export type ModelLookup = (type: string) => SimModel | undefined

/** Models from the registry, or from an explicit list (tests, comparisons). */
export function modelLookup(models?: readonly SimModel[]): ModelLookup {
  if (!models) return getSimModel
  const byType = new Map(models.map((m) => [m.type, m]))
  return (type) => byType.get(type)
}

export const TRAFFIC_EDGE = 'traffic'

/** The context one node's model is created with. */
export function buildContext(
  design: Design,
  node: DesignNode,
  profile: LoadProfile,
  dt: number,
  lookup: ModelLookup,
  faults: readonly Fault[] = getFaults(design),
): ModelContext {
  const index = indexDesign(design)
  const ref = (nodeId: string): NeighbourRef | undefined => {
    const n = index.node(nodeId)
    return n ? { nodeId, type: n.type, role: lookup(n.type)?.role } : undefined
  }
  const upstream = index
    .edgesTo(node.id)
    .filter((e) => e.type === TRAFFIC_EDGE)
    .map((e) => ref(e.source))
    .filter((r): r is NeighbourRef => r !== undefined)
  const downstream = index
    .edgesFrom(node.id)
    .filter((e) => e.type === TRAFFIC_EDGE)
    .map((e) => ref(e.target))
    .filter((r): r is NeighbourRef => r !== undefined)

  const azOf = (nodeId: string): string => {
    const self = index.node(nodeId)
    if (!self) return 'default'
    const az = index.ancestorOfType(nodeId, 'az', true)
    if (az) return az.id
    for (const n of [self, ...index.ancestors(nodeId)]) {
      const v = n.config.az
      if (typeof v === 'string' && v) return v
    }
    return 'default'
  }

  const inside = new Set([node.id, ...index.descendants(node.id).map((n) => n.id)])
  return {
    design,
    index,
    node,
    config: node.config,
    profile,
    work: profile.work,
    dt,
    upstream,
    downstream,
    azOf,
    overhead: hostOverheadOf(design, node),
    faults: faults.filter((f) => inside.has(f.targetId)),
  }
}
