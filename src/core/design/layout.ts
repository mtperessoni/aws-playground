import { getComponent } from '../catalog/registry'
import type { Design, DesignNode, Size } from './schema'

const PAD = 24
const HEADER = 36
const GAP = 24
const FALLBACK: Size = { width: 160, height: 72 }

function baseSize(node: DesignNode): Size {
  return node.size ?? getComponent(node.type)?.defaultSize ?? FALLBACK
}

/**
 * Deterministic tidy layout: every container arranges its children in rows inside its boundary
 * (below a header strip) and grows to fit them. Used by templates, "Try it" examples, tests and
 * imports that lack positions. Leaves `parentId` and config untouched.
 */
export function autoLayout(design: Design, opts: { maxRowWidth?: number } = {}): Design {
  const maxRow = opts.maxRowWidth ?? 1400
  const byParent = new Map<string | null, DesignNode[]>()
  for (const n of design.nodes) {
    const list = byParent.get(n.parentId) ?? []
    list.push(n)
    byParent.set(n.parentId, list)
  }
  const placed = new Map<string, DesignNode>()

  const place = (node: DesignNode): Size => {
    const kids = byParent.get(node.id) ?? []
    const own = baseSize(node)
    if (kids.length === 0) {
      placed.set(node.id, {
        ...node,
        size: node.size ?? (getComponent(node.type)?.container ? own : undefined),
      })
      return own
    }
    const sizes = kids.map((k) => ({ k, size: place(k) }))
    let x = PAD
    let y = HEADER
    let rowH = 0
    let maxX = 0
    for (const { k, size } of sizes) {
      if (x > PAD && x + size.width > maxRow) {
        x = PAD
        y += rowH + GAP
        rowH = 0
      }
      const kid = placed.get(k.id) as DesignNode
      placed.set(k.id, { ...kid, position: { x, y } })
      x += size.width + GAP
      maxX = Math.max(maxX, x - GAP)
      rowH = Math.max(rowH, size.height)
    }
    const size: Size = {
      width: Math.max(own.width, maxX + PAD),
      height: Math.max(own.height, y + rowH + PAD),
    }
    placed.set(node.id, { ...node, size })
    return size
  }

  let x = 0
  let rowH = 0
  let y = 0
  for (const root of byParent.get(null) ?? []) {
    const size = place(root)
    if (x > 0 && x + size.width > maxRow) {
      x = 0
      y += rowH + GAP * 2
      rowH = 0
    }
    placed.set(root.id, { ...(placed.get(root.id) as DesignNode), position: { x, y } })
    x += size.width + GAP * 2
    rowH = Math.max(rowH, size.height)
  }
  return { ...design, nodes: design.nodes.map((n) => placed.get(n.id) ?? n) }
}
