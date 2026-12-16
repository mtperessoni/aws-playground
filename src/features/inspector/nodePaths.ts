import { getComponent } from '@/core/catalog/registry'
import { indexDesign } from '@/core/design/design'
import type { Design, DesignNode } from '@/core/design/schema'
import type { JsonValue } from '@/core/json'

/** Names of the containers above a node, outermost first: "us-east-1 / app-vpc / us-east-1a". */
export function parentPath(design: Design, node: DesignNode): string {
  return indexDesign(design)
    .ancestors(node.id)
    .map((a) => a.name || getComponent(a.type)?.label || a.type)
    .reverse()
    .join(' / ')
}

export interface Candidate {
  id: string
  name: string
  type: string
  path: string
}

/** Nodes of the allowed component types, ordered by where they sit then by name. */
export function candidatesOf(design: Design, nodeTypes: readonly string[]): Candidate[] {
  return design.nodes
    .filter((n) => nodeTypes.includes(n.type))
    .map((n) => ({
      id: n.id,
      name: n.name || getComponent(n.type)?.label || n.type,
      type: n.type,
      path: parentPath(design, n),
    }))
    .sort((a, b) => a.path.localeCompare(b.path) || a.name.localeCompare(b.name))
}

/** A `node-refs` value as a list of ids: an id, an array of ids, or comma separated text. */
export function refIds(value: JsonValue | undefined): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string' && !!v)
  if (typeof value === 'string')
    return value
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean)
  return []
}

/** Name of any node for display ("web-1"), falling back to the id when it is gone. */
export function nodeName(design: Design, id: string): string {
  const n = design.nodes.find((x) => x.id === id)
  return n ? n.name || getComponent(n.type)?.label || n.type : id
}
