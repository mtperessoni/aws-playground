import { Panel, useViewport } from '@xyflow/react'
import { CornerRightDown, Flame, Maximize, Minus, Plus, X } from 'lucide-react'
import { useEffect } from 'react'
import { getComponent } from '@/core/catalog/registry'
import { explain } from '@/core/i18n'
import { useOverlayStore } from '@/core/shell/overlayStore'
import { useDesignStore } from '@/core/store/designStore'
import {
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  ExplanationBlock,
  IconButton,
} from '@/ui'
import { executeDelete, planDelete } from './actions'
import { getCanvasBridge, useCanvasUi } from './store'

const NOTICE_MS = 20_000

/** The refusal (or advice) of the rules, on top of the canvas: what, why, lesson and AWS page. */
export function NoticeCard() {
  const notice = useCanvasUi((s) => s.notice)
  const dismiss = useCanvasUi((s) => s.dismissNotice)
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(dismiss, NOTICE_MS)
    return () => clearTimeout(t)
  }, [notice, dismiss])
  if (!notice) return null

  const finding = notice.findings[0]
  const more = notice.findings.length - 1
  const detail = finding
    ? [explain(finding.what), finding.why ? explain(finding.why) : ''].filter(Boolean).join(' ')
    : ''
  const severity = notice.severity
  return (
    <div
      role={severity === 'block' ? 'alert' : 'status'}
      data-testid="canvas-notice"
      data-severity={severity}
      className="absolute right-48 bottom-4 left-44 z-canvas-overlay mx-auto max-w-[34rem] shadow-lg"
    >
      <ExplanationBlock
        severity={severity}
        what={notice.message ?? (finding ? explain(finding.what) : '')}
        why={
          notice.message
            ? detail || undefined
            : finding?.why
              ? `${explain(finding.why)}${more > 0 ? ` (${more} more rule${more > 1 ? 's' : ''} apply.)` : ''}`
              : undefined
        }
        lesson={finding?.lesson}
        docUrl={finding?.docUrl}
        assumed={finding?.assumed}
        className="pr-10"
      />
      <IconButton
        size="sm"
        label="Dismiss"
        icon={<X />}
        className="absolute top-2 right-2"
        onClick={dismiss}
      />
    </div>
  )
}

/** Confirmation before a container with contents (and everything attached to it) is deleted. */
export function DeleteConfirm() {
  const pending = useCanvasUi((s) => s.pendingDelete)
  const setPending = useCanvasUi((s) => s.setPendingDelete)
  const design = useDesignStore((s) => s.design)
  // What goes is worked out from the design as it is now, not from when the dialog opened.
  const plan = pending ? planDelete(design, pending.nodeIds, pending.edgeIds) : null
  const nodes = plan?.nodes ?? []
  const edges = plan?.edges ?? []
  const nameOf = (id: string) => design.nodes.find((n) => n.id === id)?.name ?? id
  return (
    <ConfirmDialog
      open={Boolean(pending)}
      onOpenChange={(o) => {
        if (!o) setPending(null)
      }}
      title="Delete these components?"
      description={`This removes ${nodes.length} component${nodes.length === 1 ? '' : 's'} and ${edges.length} connection${edges.length === 1 ? '' : 's'}. You can undo it.`}
      confirmLabel="Delete"
      tone="danger"
      onConfirm={() => {
        setPending(null)
        if (pending) executeDelete(pending.nodeIds, pending.edgeIds)
      }}
    >
      <div className="flex flex-col gap-3">
        <section aria-label="Components to delete">
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-fg-muted">
            Components
          </h3>
          <ul className="flex flex-col gap-0.5" data-testid="delete-nodes">
            {nodes.map((n) => (
              <li key={n.id}>
                <span className="font-medium">{n.name}</span>{' '}
                <span className="text-fg-muted">({getComponent(n.type)?.label ?? n.type})</span>
              </li>
            ))}
          </ul>
        </section>
        {edges.length > 0 ? (
          <section aria-label="Connections to delete">
            <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-fg-muted">
              Connections
            </h3>
            <ul className="flex flex-col gap-0.5" data-testid="delete-edges">
              {edges.map((e) => (
                <li key={e.id}>
                  {nameOf(e.source)} <span aria-hidden>{'->'}</span>
                  <span className="sr-only"> to </span> {nameOf(e.target)}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </ConfirmDialog>
  )
}

const ZOOM_STEPS = [0.5, 0.75, 1, 1.5, 2]

/** Zoom out, a menu with the current zoom, zoom in, and fit view. */
export function ZoomControls() {
  const { zoom } = useViewport()
  return (
    <Panel position="bottom-left" className="canvas-zoom">
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset brings form semantics and borders we do not want on a canvas control */}
      <div
        role="group"
        aria-label="Zoom"
        className="flex items-center gap-0.5 rounded-lg border border-border bg-surface-raised p-0.5 shadow-sm"
      >
        <IconButton
          size="sm"
          label="Zoom out"
          icon={<Minus />}
          onClick={() => getCanvasBridge()?.zoomBy(1 / 1.25)}
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="min-w-14 tabular-nums"
              aria-label={`Zoom level ${Math.round(zoom * 100)} percent`}
              data-testid="zoom-level"
            >
              {Math.round(zoom * 100)}%
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="top">
            {ZOOM_STEPS.map((z) => (
              <DropdownMenuItem key={z} onSelect={() => getCanvasBridge()?.zoomTo(z)}>
                {Math.round(z * 100)}%
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => getCanvasBridge()?.fitView()}>
              Fit view
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <IconButton
          size="sm"
          label="Zoom in"
          icon={<Plus />}
          onClick={() => getCanvasBridge()?.zoomBy(1.25)}
        />
        <IconButton
          size="sm"
          label="Fit view"
          icon={<Maximize />}
          onClick={() => getCanvasBridge()?.fitView()}
        />
      </div>
    </Panel>
  )
}

function Dot({ className, r }: { className: string; r: number }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden className="shrink-0">
      <circle cx="7" cy="7" r={r} className={className} />
    </svg>
  )
}

/**
 * What the run paints on the canvas, in words (REQ-004.11): shown while a run or its path walk is
 * on screen, above the zoom controls, so the dots, the glow and the flags never need guessing.
 */
export function RunLegend() {
  const walking = useOverlayStore((s) => Object.values(s.nodes).some((n) => n.traced))
  const running = useOverlayStore(
    (s) => !walking && Object.values(s.edges).some((e) => e.particles !== undefined),
  )
  if (!walking && !running) return null
  return (
    <Panel position="bottom-left" className="canvas-legend" style={{ marginBottom: 64 }}>
      <section
        aria-label="Simulation legend"
        data-testid="run-legend"
        className="flex flex-col gap-1 rounded-lg border border-border bg-surface-raised px-2.5 py-2 text-xs text-fg shadow-sm"
      >
        {walking ? (
          <p className="flex items-center gap-2">
            <Dot className="canvas-pulse" r={5} />
            One request walks the path before the load starts
          </p>
        ) : (
          <>
            <p className="flex items-center gap-2">
              <Dot className="canvas-particle" r={4} />
              Requests flowing: more dots, more req/s
            </p>
            <p className="flex items-center gap-2">
              <Dot className="canvas-particle-burst" r={5.5} />
              Requests failing where they burst
            </p>
            <p className="flex items-center gap-2">
              <Flame className="size-3.5 shrink-0 text-fail-fg" aria-hidden />
              Bottleneck: its own limit fails requests
            </p>
            <p className="flex items-center gap-2">
              <CornerRightDown className="size-3.5 shrink-0 text-warn-fg" aria-hidden />
              Affected: requests fail further down
            </p>
          </>
        )}
      </section>
    </Panel>
  )
}
