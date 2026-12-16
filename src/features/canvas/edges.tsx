import { BaseEdge, type EdgeProps, getBezierPath, useInternalNode } from '@xyflow/react'
import { memo } from 'react'
import { edgeStyle } from '@/ui'
import { floatingEndpoints, type Rect } from './floating'
import type { FlowEdge } from './mapping'

/** Arrow head for every edge. `context-stroke` makes it follow the stroke of the line it ends. */
export function EdgeMarkers() {
  return (
    <svg className="canvas-markers" width="0" height="0" aria-hidden focusable="false">
      <defs>
        <marker
          id="canvas-arrow"
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="9"
          markerHeight="9"
          markerUnits="userSpaceOnUse"
          orient="auto-start-reverse"
        >
          <path d="M 0 1 L 9 5 L 0 9 z" fill="context-stroke" />
        </marker>
      </defs>
    </svg>
  )
}

function rectOf(
  node: ReturnType<typeof useInternalNode>,
  fallback: { width: number; height: number },
): Rect | null {
  if (!node) return null
  return {
    x: node.internals.positionAbsolute.x,
    y: node.internals.positionAbsolute.y,
    width: node.measured.width ?? node.width ?? node.initialWidth ?? fallback.width,
    height: node.measured.height ?? node.height ?? node.initialHeight ?? fallback.height,
  }
}

const FALLBACK = { width: 160, height: 56 }

/** An edge between two nodes, drawn with the design system's stroke for its kind. */
export const FlowEdgeView = memo(function FlowEdgeView({
  id,
  source,
  target,
  data,
  selected,
}: EdgeProps<FlowEdge>) {
  const sourceRect = rectOf(useInternalNode(source), FALLBACK)
  const targetRect = rectOf(useInternalNode(target), FALLBACK)
  if (!sourceRect || !targetRect || !data) return null
  const { from, to } = floatingEndpoints(sourceRect, targetRect)
  const [path, labelX, labelY] = getBezierPath({
    sourceX: from.x,
    sourceY: from.y,
    sourcePosition: from.position,
    targetX: to.x,
    targetY: to.y,
    targetPosition: to.position,
  })
  const base = edgeStyle(data.kind)
  return (
    <BaseEdge
      id={id}
      path={path}
      className={data.animated ? 'canvas-edge-animated' : undefined}
      markerEnd="url(#canvas-arrow)"
      interactionWidth={22}
      label={data.label}
      labelX={labelX}
      labelY={labelY}
      labelShowBg
      labelStyle={{ fill: 'var(--fg-muted)', fontSize: 12 }}
      labelBgStyle={{ fill: 'var(--surface-raised)', stroke: 'var(--border)' }}
      labelBgPadding={[6, 3]}
      labelBgBorderRadius={4}
      style={{
        ...base,
        strokeWidth: selected
          ? 'calc(var(--edge-traffic-width) + 1.5px)'
          : `calc(${base.strokeWidth} * ${data.weight})`,
        ...(selected ? { stroke: 'var(--node-selected)' } : null),
      }}
      data-testid="flow-edge"
      data-kind={data.kind}
    />
  )
})
