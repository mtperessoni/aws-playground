import {
  BaseEdge,
  EdgeLabelRenderer,
  type EdgeProps,
  getBezierPath,
  useInternalNode,
} from '@xyflow/react'
import { TriangleAlert } from 'lucide-react'
import { memo, useEffect, useRef } from 'react'
import type { EdgeParticles } from '@/core/shell/overlayStore'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { edgeStyle } from '@/ui'
import { floatingEndpoints, type Rect } from './floating'
import type { EdgeIssue, FlowEdge } from './mapping'

/** Where on the trip a dot that fails at the target bursts, and where a blocked one stops. */
const ARRIVE_AT = 0.85
const BLOCKED_AT = 0.5
/** Dot radius, and how far a failing dot swells as it bursts. */
const DOT_R = 5
const BURST_R = 12
/** How long the path walk's dot takes to cross one hop; matches the walk's step. */
const PULSE_S = 0.6

export type ParticleOutcome = 'ok' | 'fail' | 'blocked'

/**
 * A trip has `SLOTS` fixed starting phases. Dot `i` of `count` takes the slot nearest an even
 * spread, so when the count changes the dots that keep their slot keep running in place.
 */
const SLOTS = 6

export function dotSlot(i: number, count: number): number {
  return Math.round((i * SLOTS) / Math.max(1, Math.min(SLOTS, count)))
}

/**
 * The fate of each of `count` dots: blocked ones first, then failing ones, spread evenly over the
 * stream (`i` fails when `floor((i + 1) * share)` steps up), so the red dots never bunch together.
 */
export function particleOutcomes(p: EdgeParticles): ParticleOutcome[] {
  const out: ParticleOutcome[] = []
  for (let i = 0; i < p.count; i++) {
    const hit = (share: number) => Math.floor((i + 1) * share) > Math.floor(i * share)
    out.push(hit(p.blockedShare) ? 'blocked' : hit(p.failShare) ? 'fail' : 'ok')
  }
  return out
}

/**
 * One dot on its trip along `path`. The SVG timeline is shared by every dot, so a dot inserted
 * mid-run joins the stream in phase. A failing dot travels as a normal one and bursts red on
 * arrival; a blocked one stops halfway and bursts there.
 */
function Particle({
  path,
  durS,
  beginS,
  outcome,
}: {
  path: string
  durS: number
  beginS: number
  outcome: ParticleOutcome
}) {
  const dur = `${durS}s`
  const begin = `${beginS.toFixed(2)}s`
  const at = outcome === 'blocked' ? BLOCKED_AT : ARRIVE_AT
  return (
    // Hidden until its animation first applies, or a new dot would show at the canvas origin.
    <g data-testid="edge-particle" data-outcome={outcome} visibility="hidden">
      <set attributeName="visibility" to="visible" begin={begin} fill="freeze" />
      {outcome === 'blocked' ? (
        <animateMotion
          dur={dur}
          begin={begin}
          repeatCount="indefinite"
          path={path}
          keyPoints={`0;${BLOCKED_AT};${BLOCKED_AT}`}
          keyTimes={`0;${BLOCKED_AT};1`}
          calcMode="linear"
        />
      ) : (
        <animateMotion dur={dur} begin={begin} repeatCount="indefinite" path={path} />
      )}
      <circle r={DOT_R} className="canvas-particle" data-outcome="ok">
        {outcome === 'ok' ? null : (
          <animate
            attributeName="opacity"
            values="1;0"
            keyTimes={`0;${at}`}
            calcMode="discrete"
            dur={dur}
            begin={begin}
            repeatCount="indefinite"
          />
        )}
      </circle>
      {outcome === 'ok' ? null : (
        <circle r={DOT_R} className="canvas-particle-burst" opacity={0}>
          <animate
            attributeName="opacity"
            values="0;0;1;0"
            keyTimes={`0;${at};${at + 0.02};1`}
            calcMode="linear"
            dur={dur}
            begin={begin}
            repeatCount="indefinite"
          />
          <animate
            attributeName="r"
            values={`${DOT_R};${DOT_R};${BURST_R}`}
            keyTimes={`0;${at};1`}
            dur={dur}
            begin={begin}
            repeatCount="indefinite"
          />
        </circle>
      )}
    </g>
  )
}

/** The request dots of one edge. Hidden by CSS when the learner asks for reduced motion. */
export function EdgeParticlesView({ path, particles }: { path: string; particles: EdgeParticles }) {
  const outcomes = particleOutcomes(particles)
  return (
    <g className="canvas-particles" aria-hidden data-testid="edge-particles">
      {outcomes.map((outcome, i) => {
        const slot = dotSlot(i, particles.count)
        return (
          <Particle
            key={slot}
            path={path}
            durS={particles.durS}
            beginS={(slot * particles.durS) / SLOTS}
            outcome={outcome}
          />
        )
      })}
    </g>
  )
}

/** The bright dot of the path walk: crosses the edge once, starting when it appears. */
export function EdgePulse({ path }: { path: string }) {
  const motion = useRef<SVGAnimateMotionElement>(null)
  const dot = useRef<SVGCircleElement>(null)
  useEffect(() => {
    // `begin="indefinite"` waits for this call; the document clock is long past zero by now. The
    // dot stays hidden until then, or it would show at the origin of the canvas for a frame.
    motion.current?.beginElement?.()
    dot.current?.setAttribute('opacity', '1')
  }, [])
  return (
    <g className="canvas-particles" aria-hidden data-testid="edge-pulse">
      <circle ref={dot} r={8} className="canvas-pulse" opacity={0}>
        <animateMotion
          ref={motion}
          dur={`${PULSE_S}s`}
          begin="indefinite"
          fill="freeze"
          path={path}
        />
      </circle>
    </g>
  )
}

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

/** How far below the edge's midpoint the issue sits, so it does not cover the rate label. */
const ISSUE_OFFSET_Y = 16

/**
 * Why the requests of an edge fail or stop, on the edge itself: a short line, the full reason on
 * hover, and a click that brings the component at fault into view.
 */
export function EdgeIssueBadge({
  edgeId,
  issue,
  x,
  y,
}: {
  edgeId: string
  issue: EdgeIssue
  x: number
  y: number
}) {
  const title = issue.detail ? `${issue.text} ${issue.detail}` : issue.text
  return (
    <EdgeLabelRenderer>
      <button
        type="button"
        className="canvas-edge-issue nodrag nopan"
        data-tone={issue.tone}
        data-testid="edge-issue"
        data-edge-id={edgeId}
        title={title}
        style={{ transform: `translate(-50%, 0) translate(${x}px, ${y + ISSUE_OFFSET_Y}px)` }}
        onClick={(event) => {
          event.stopPropagation()
          if (issue.focusNodeId) useSelectionStore.getState().focus(issue.focusNodeId)
        }}
      >
        <TriangleAlert aria-hidden size={12} />
        <span>{issue.text}</span>
      </button>
    </EdgeLabelRenderer>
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
  // The dots show the flow; the marching dash is the fallback for edges without them.
  const marching = data.animated && !data.particles
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        className={marching ? 'canvas-edge-animated' : undefined}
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
      {data.particles ? <EdgeParticlesView path={path} particles={data.particles} /> : null}
      {data.pulse ? <EdgePulse path={path} /> : null}
      {data.issue ? <EdgeIssueBadge edgeId={id} issue={data.issue} x={labelX} y={labelY} /> : null}
    </>
  )
})
