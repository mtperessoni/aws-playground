import { getComponent } from '@/core/catalog/registry'
import type { Design, DesignNode, Point, Size } from '@/core/design/schema'

/** Inner margin of a container on the left, right and bottom. */
export const PAD = 12
/** Clearance at the top of a container: the label tab of a nested container sits above its box. */
export const HEADER = 32
/** What a resource card measures (`NodeCard` is 160 wide; 56 tall with a name and a subtitle). */
export const LEAF_SIZE: Size = { width: 160, height: 56 }
const FALLBACK_CONTAINER: Size = { width: 240, height: 160 }

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

export function isContainerType(type: string): boolean {
  return getComponent(type)?.container ?? false
}

/** The size the canvas draws a node at: containers use their stored size, resources the card size. */
export function nominalSize(node: DesignNode, measured?: Size): Size {
  const def = getComponent(node.type)
  if (def?.container) return node.size ?? def.defaultSize ?? FALLBACK_CONTAINER
  return {
    width: LEAF_SIZE.width,
    height: measured?.height ?? LEAF_SIZE.height,
  }
}

export interface Placed {
  box: Box
  /** Number of ancestors: 0 for a top-level node. */
  depth: number
}

const cache = new WeakMap<Design, Map<string, Placed>>()

/** Absolute box and depth of every node, memoised per design object. */
export function layoutOf(design: Design): Map<string, Placed> {
  const hit = cache.get(design)
  if (hit) return hit
  const byId = new Map(design.nodes.map((n) => [n.id, n]))
  const out = new Map<string, Placed>()
  const resolve = (node: DesignNode, seen: Set<string>): Placed => {
    const done = out.get(node.id)
    if (done) return done
    const parent = node.parentId && !seen.has(node.parentId) ? byId.get(node.parentId) : undefined
    seen.add(node.id)
    const origin = parent ? resolve(parent, seen) : undefined
    const size = nominalSize(node)
    const placed: Placed = {
      box: {
        x: (origin?.box.x ?? 0) + node.position.x,
        y: (origin?.box.y ?? 0) + node.position.y,
        ...size,
      },
      depth: origin ? origin.depth + 1 : 0,
    }
    out.set(node.id, placed)
    return placed
  }
  for (const n of design.nodes) resolve(n, new Set())
  cache.set(design, out)
  return out
}

export function contains(box: Box, p: Point): boolean {
  return p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height
}

/** Ids of a node and everything below it. */
export function subtreeIds(design: Design, rootIds: Iterable<string>): Set<string> {
  const byParent = new Map<string, string[]>()
  for (const n of design.nodes) {
    if (!n.parentId) continue
    const list = byParent.get(n.parentId) ?? []
    list.push(n.id)
    byParent.set(n.parentId, list)
  }
  const out = new Set<string>()
  const stack = [...rootIds]
  while (stack.length) {
    const id = stack.pop() as string
    if (out.has(id)) continue
    out.add(id)
    stack.push(...(byParent.get(id) ?? []))
  }
  return out
}

/**
 * The deepest container whose box holds the point, ignoring `exclude` (a dragged node and what it
 * holds can never be its own parent). `null` means the empty canvas.
 */
export function containerAt(
  design: Design,
  point: Point,
  exclude: ReadonlySet<string> = new Set(),
): DesignNode | null {
  const layout = layoutOf(design)
  let best: { node: DesignNode; depth: number } | null = null
  for (const n of design.nodes) {
    if (exclude.has(n.id) || !isContainerType(n.type)) continue
    const placed = layout.get(n.id)
    if (!placed || !contains(placed.box, point)) continue
    if (!best || placed.depth > best.depth) best = { node: n, depth: placed.depth }
  }
  return best?.node ?? null
}

/** Keep a box of `size` inside the parent's box (relative coordinates). */
export function clampInto(design: Design, parentId: string | null, pos: Point, size: Size): Point {
  if (!parentId) return pos
  const parent = design.nodes.find((n) => n.id === parentId)
  if (!parent) return pos
  const outer = nominalSize(parent)
  const maxX = Math.max(PAD, outer.width - size.width - PAD)
  const maxY = Math.max(HEADER, outer.height - size.height - PAD)
  return {
    x: Math.round(Math.min(Math.max(pos.x, PAD), maxX)),
    y: Math.round(Math.min(Math.max(pos.y, HEADER), maxY)),
  }
}

/** The smallest size a container may be resized to: its own minimum, and the box of its children. */
export function minSizeOf(
  design: Design,
  nodeId: string,
  measured?: ReadonlyMap<string, Size>,
): Size {
  const node = design.nodes.find((n) => n.id === nodeId)
  const def = node ? getComponent(node.type) : undefined
  let width = def?.minSize?.width ?? 120
  let height = def?.minSize?.height ?? 80
  for (const child of design.nodes) {
    if (child.parentId !== nodeId) continue
    const size = nominalSize(child, measured?.get(child.id))
    width = Math.max(width, child.position.x + size.width + PAD)
    height = Math.max(height, child.position.y + size.height + PAD)
  }
  return { width: Math.ceil(width), height: Math.ceil(height) }
}

/** Minimum size of every container in one pass (used when mapping a whole design). */
export function minSizes(design: Design, measured?: ReadonlyMap<string, Size>): Map<string, Size> {
  const out = new Map<string, Size>()
  const need = new Map<string, Size>()
  for (const n of design.nodes) {
    if (!n.parentId) continue
    const size = nominalSize(n, measured?.get(n.id))
    const cur = need.get(n.parentId) ?? { width: 0, height: 0 }
    need.set(n.parentId, {
      width: Math.max(cur.width, n.position.x + size.width + PAD),
      height: Math.max(cur.height, n.position.y + size.height + PAD),
    })
  }
  for (const n of design.nodes) {
    if (!isContainerType(n.type)) continue
    const def = getComponent(n.type)
    const kids = need.get(n.id)
    out.set(n.id, {
      width: Math.ceil(Math.max(def?.minSize?.width ?? 120, kids?.width ?? 0)),
      height: Math.ceil(Math.max(def?.minSize?.height ?? 80, kids?.height ?? 0)),
    })
  }
  return out
}

/** Grow every ancestor of a node (on an immer draft) until it holds its children. */
export function growToFit(draft: Design, nodeId: string): void {
  const byId = new Map(draft.nodes.map((n) => [n.id, n]))
  let current = byId.get(nodeId)
  const seen = new Set<string>()
  while (current?.parentId && !seen.has(current.id)) {
    seen.add(current.id)
    const parent = byId.get(current.parentId)
    if (!parent) return
    const need = { width: 0, height: 0 }
    for (const c of draft.nodes) {
      if (c.parentId !== parent.id) continue
      const size = nominalSize(c)
      need.width = Math.max(need.width, c.position.x + size.width + PAD)
      need.height = Math.max(need.height, c.position.y + size.height + PAD)
    }
    const own = nominalSize(parent)
    if (need.width > own.width || need.height > own.height) {
      parent.size = {
        width: Math.max(own.width, Math.ceil(need.width)),
        height: Math.max(own.height, Math.ceil(need.height)),
      }
    }
    current = parent
  }
}

/** First free spot for a box of `size` inside a container (rows, left to right). */
export function freeSlot(design: Design, parentId: string, size: Size): Point {
  const parent = design.nodes.find((n) => n.id === parentId)
  const outer = parent ? nominalSize(parent) : FALLBACK_CONTAINER
  const kids = design.nodes
    .filter((n) => n.parentId === parentId)
    .map((n) => ({ p: n.position, s: nominalSize(n) }))
  const stepX = size.width + 16
  const stepY = size.height + 16
  const free = (x: number, y: number) =>
    kids.every(
      (k) =>
        x + size.width + 8 <= k.p.x ||
        k.p.x + k.s.width + 8 <= x ||
        y + size.height + 8 <= k.p.y ||
        k.p.y + k.s.height + 8 <= y,
    )
  let lowest = HEADER
  for (let y = HEADER; y + size.height + PAD <= outer.height; y += stepY) {
    for (let x = PAD; x + size.width + PAD <= outer.width; x += stepX) {
      if (free(x, y)) return { x, y }
    }
    lowest = y + stepY
  }
  // No room: put it below everything; the parent grows to hold it.
  for (const k of kids) lowest = Math.max(lowest, k.p.y + k.s.height + 16)
  return { x: PAD, y: lowest }
}
