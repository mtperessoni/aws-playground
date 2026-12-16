import { newId } from './ids'
import type { Design, DesignNode } from './schema'

export function createDesign(name = 'Untitled design'): Design {
  const now = new Date().toISOString()
  return {
    id: newId('design'),
    name,
    createdAt: now,
    updatedAt: now,
    nodes: [],
    edges: [],
    extensions: {},
  }
}

/** Absolute position of a node on the canvas (positions are stored relative to the parent). */
export function absolutePosition(
  design: Design,
  nodeId: string,
): { x: number; y: number } | undefined {
  const index = indexDesign(design)
  let node = index.node(nodeId)
  if (!node) return undefined
  let x = 0
  let y = 0
  const seen = new Set<string>()
  while (node && !seen.has(node.id)) {
    seen.add(node.id)
    x += node.position.x
    y += node.position.y
    node = node.parentId ? index.node(node.parentId) : undefined
  }
  return { x, y }
}

export interface DesignIndex {
  readonly design: Design
  node(id: string): DesignNode | undefined
  parent(id: string): DesignNode | undefined
  children(id: string | null): DesignNode[]
  /** Ancestors from the nearest parent up to the root. */
  ancestors(id: string): DesignNode[]
  /** Nearest ancestor (or the node itself when `includeSelf`) of the given component type. */
  ancestorOfType(id: string, type: string, includeSelf?: boolean): DesignNode | undefined
  /** All descendants, depth-first. */
  descendants(id: string): DesignNode[]
  nodesOfType(type: string): DesignNode[]
  edgesOf(nodeId: string): Design['edges']
  edgesFrom(nodeId: string): Design['edges']
  edgesTo(nodeId: string): Design['edges']
}

const cache = new WeakMap<Design, DesignIndex>()

/** Lookup structure over a design. Memoised per design object identity (designs are immutable). */
export function indexDesign(design: Design): DesignIndex {
  const hit = cache.get(design)
  if (hit) return hit

  const byId = new Map<string, DesignNode>()
  const byParent = new Map<string | null, DesignNode[]>()
  const byType = new Map<string, DesignNode[]>()
  for (const n of design.nodes) {
    byId.set(n.id, n)
    const siblings = byParent.get(n.parentId) ?? []
    siblings.push(n)
    byParent.set(n.parentId, siblings)
    const same = byType.get(n.type) ?? []
    same.push(n)
    byType.set(n.type, same)
  }
  const from = new Map<string, Design['edges']>()
  const to = new Map<string, Design['edges']>()
  for (const e of design.edges) {
    from.set(e.source, [...(from.get(e.source) ?? []), e])
    to.set(e.target, [...(to.get(e.target) ?? []), e])
  }

  const ancestors = (id: string): DesignNode[] => {
    const out: DesignNode[] = []
    const seen = new Set<string>([id])
    let current = byId.get(id)
    while (current?.parentId && !seen.has(current.parentId)) {
      const parent = byId.get(current.parentId)
      if (!parent) break
      seen.add(parent.id)
      out.push(parent)
      current = parent
    }
    return out
  }

  const index: DesignIndex = {
    design,
    node: (id) => byId.get(id),
    parent: (id) => {
      const pid = byId.get(id)?.parentId
      return pid ? byId.get(pid) : undefined
    },
    children: (id) => byParent.get(id) ?? [],
    ancestors,
    ancestorOfType: (id, type, includeSelf = false) => {
      const self = byId.get(id)
      if (includeSelf && self?.type === type) return self
      return ancestors(id).find((a) => a.type === type)
    },
    descendants: (id) => {
      const out: DesignNode[] = []
      const stack = [...(byParent.get(id) ?? [])]
      const seen = new Set<string>([id])
      while (stack.length) {
        const n = stack.pop() as DesignNode
        if (seen.has(n.id)) continue
        seen.add(n.id)
        out.push(n)
        stack.push(...(byParent.get(n.id) ?? []))
      }
      return out
    },
    nodesOfType: (type) => byType.get(type) ?? [],
    edgesOf: (id) => [...(from.get(id) ?? []), ...(to.get(id) ?? [])],
    edgesFrom: (id) => from.get(id) ?? [],
    edgesTo: (id) => to.get(id) ?? [],
  }
  cache.set(design, index)
  return index
}

export interface IntegrityIssue {
  code:
    | 'duplicate-node-id'
    | 'duplicate-edge-id'
    | 'missing-parent'
    | 'parent-cycle'
    | 'dangling-edge'
  message: string
  id: string
}

/**
 * Structural problems that make a design impossible to draw (as opposed to AWS rule violations,
 * which load fine and are listed in the violations panel).
 */
export function checkIntegrity(design: Design): IntegrityIssue[] {
  const issues: IntegrityIssue[] = []
  const ids = new Set<string>()
  for (const n of design.nodes) {
    if (ids.has(n.id))
      issues.push({ code: 'duplicate-node-id', id: n.id, message: `Duplicate node id "${n.id}"` })
    ids.add(n.id)
  }
  const edgeIds = new Set<string>()
  for (const e of design.edges) {
    if (edgeIds.has(e.id))
      issues.push({ code: 'duplicate-edge-id', id: e.id, message: `Duplicate edge id "${e.id}"` })
    edgeIds.add(e.id)
    if (!ids.has(e.source) || !ids.has(e.target))
      issues.push({
        code: 'dangling-edge',
        id: e.id,
        message: `Edge "${e.id}" points to a node that does not exist`,
      })
  }
  const byId = new Map(design.nodes.map((n) => [n.id, n]))
  for (const n of design.nodes) {
    if (n.parentId && !byId.has(n.parentId))
      issues.push({
        code: 'missing-parent',
        id: n.id,
        message: `Node "${n.id}" has parent "${n.parentId}" which does not exist`,
      })
    const seen = new Set<string>([n.id])
    let cur = n.parentId ? byId.get(n.parentId) : undefined
    while (cur) {
      if (seen.has(cur.id)) {
        issues.push({
          code: 'parent-cycle',
          id: n.id,
          message: `Node "${n.id}" is its own ancestor`,
        })
        break
      }
      seen.add(cur.id)
      cur = cur.parentId ? byId.get(cur.parentId) : undefined
    }
  }
  return issues
}
