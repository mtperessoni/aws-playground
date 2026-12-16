import { Position } from '@xyflow/react'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface Endpoint {
  x: number
  y: number
  position: Position
}

/**
 * Edges carry no handle ids (the design stores only source and target), so each edge leaves a node
 * at the point of its border that faces the other node: the line between the two centres, cut by
 * the border. This is React Flow's "floating edges" technique.
 */
function borderPoint(a: Rect, b: Rect): { x: number; y: number } {
  const w = a.width / 2
  const h = a.height / 2
  const ax = a.x + w
  const ay = a.y + h
  const bx = b.x + b.width / 2
  const by = b.y + b.height / 2
  const xx1 = (bx - ax) / (2 * w) - (by - ay) / (2 * h)
  const yy1 = (bx - ax) / (2 * w) + (by - ay) / (2 * h)
  const scale = 1 / (Math.abs(xx1) + Math.abs(yy1) || 1)
  const xx3 = scale * xx1
  const yy3 = scale * yy1
  return { x: w * (xx3 + yy3) + ax, y: h * (-xx3 + yy3) + ay }
}

function sideOf(box: Rect, p: { x: number; y: number }): Position {
  const px = Math.round(p.x)
  const py = Math.round(p.y)
  if (px <= Math.round(box.x) + 1) return Position.Left
  if (px >= Math.round(box.x + box.width) - 1) return Position.Right
  if (py <= Math.round(box.y) + 1) return Position.Top
  return Position.Bottom
}

export function floatingEndpoints(source: Rect, target: Rect): { from: Endpoint; to: Endpoint } {
  const a = borderPoint(source, target)
  const b = borderPoint(target, source)
  return {
    from: { ...a, position: sideOf(source, a) },
    to: { ...b, position: sideOf(target, b) },
  }
}
