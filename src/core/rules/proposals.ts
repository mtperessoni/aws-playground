import { getComponent } from '../catalog/registry'
import { newId } from '../design/ids'
import type { Design, DesignEdge, DesignNode } from '../design/schema'
import type { JsonObject } from '../json'
import { type ChangeVerdict, evaluateChange } from './engine'

/**
 * "What if" helpers: build the design a user action would produce and ask the rules about it.
 * The canvas calls these before committing a drop, a connection or a settings edit.
 */

export interface PlacementProposal {
  type: string
  parentId: string | null
  position?: { x: number; y: number }
  config?: JsonObject
  /** Reuse an id when moving an existing node. */
  nodeId?: string
}

export function applyPlacement(
  design: Design,
  p: PlacementProposal,
): { design: Design; node: DesignNode } {
  const def = getComponent(p.type)
  const node: DesignNode = {
    id: p.nodeId ?? newId('node'),
    type: p.type,
    parentId: p.parentId,
    position: p.position ?? { x: 0, y: 0 },
    size: def?.container ? def.defaultSize : undefined,
    name: def?.label ?? p.type,
    config: p.config ?? def?.defaultConfig ?? {},
  }
  const nodes = p.nodeId
    ? design.nodes.map((n) => (n.id === p.nodeId ? { ...n, parentId: p.parentId } : n))
    : [...design.nodes, node]
  return {
    design: { ...design, nodes },
    node: p.nodeId ? (nodes.find((n) => n.id === p.nodeId) as DesignNode) : node,
  }
}

export function proposePlacement(design: Design, p: PlacementProposal): ChangeVerdict {
  return evaluateChange(design, applyPlacement(design, p).design)
}

export function applyConnection(design: Design, edge: Omit<DesignEdge, 'id'> & { id?: string }) {
  const full: DesignEdge = { id: edge.id ?? newId('edge'), ...edge }
  return { design: { ...design, edges: [...design.edges, full] }, edge: full }
}

export function proposeConnection(
  design: Design,
  edge: Omit<DesignEdge, 'id' | 'type' | 'config'> & Partial<Pick<DesignEdge, 'type' | 'config'>>,
): ChangeVerdict {
  return evaluateChange(
    design,
    applyConnection(design, { type: 'traffic', config: {}, ...edge }).design,
  )
}

export function proposeConfig(design: Design, nodeId: string, patch: JsonObject): ChangeVerdict {
  const next: Design = {
    ...design,
    nodes: design.nodes.map((n) =>
      n.id === nodeId ? { ...n, config: { ...n.config, ...patch } } : n,
    ),
  }
  return evaluateChange(design, next)
}
