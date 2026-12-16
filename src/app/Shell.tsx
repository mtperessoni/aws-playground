import { LayoutDashboard } from 'lucide-react'
import { useContext } from 'react'
import type { PanelRegion as Region } from '@/core/shell/contributions'
import { useShellStore } from '@/core/shell/shellStore'
import { cn, EmptyState, ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/ui'
import { ContributionBoundary } from './ContributionBoundary'
import { PanelBody, PanelRail } from './PanelRegion'
import { activePanelId, usePanelReconciliation } from './panelState'
import { ShellCommands } from './ShellCommands'
import {
  EmbeddedContext,
  registrySource,
  type ShellSource,
  ShellSourceContext,
  useShellSource,
} from './shellSource'
import { TopBar } from './TopBar'

const SIDE_DEFAULT: Record<Region, number> = { left: 300, right: 340, bottom: 240 }

function Centre() {
  const Canvas = useShellSource().getCanvas()
  const Tag = useContext(EmbeddedContext) ? 'section' : 'main'
  return (
    <Tag
      id="canvas-region"
      tabIndex={-1}
      aria-label="Canvas"
      className="relative size-full min-h-0 min-w-0 bg-bg outline-none"
    >
      {Canvas ? (
        <ContributionBoundary what="canvas">
          <Canvas />
        </ContributionBoundary>
      ) : (
        <EmptyState
          className="size-full"
          icon={<LayoutDashboard />}
          title="No canvas yet"
          description="The builder is not installed. Features add the canvas and the panels around it."
        />
      )}
    </Tag>
  )
}

/**
 * The app shell: top bar, resizable left/right/bottom panel regions around the canvas, and the
 * always-mounted overlays. Everything in it comes from `getPanels`, `getToolbar`, `getCanvas`
 * and `getOverlays`, so a feature appears by exporting `contributions.tsx`.
 */
export interface ShellProps {
  /** Where contributions come from. Defaults to the core registry (every discovered feature). */
  source?: ShellSource
  /** Replaces the default full-screen sizing, e.g. `h-full min-w-0` for a preview frame. */
  className?: string
  /** Inside a page that already has its own landmarks (the gallery preview). */
  embedded?: boolean
}

export function Shell({ source = registrySource, className, embedded = false }: ShellProps) {
  return (
    <ShellSourceContext.Provider value={source}>
      <EmbeddedContext.Provider value={embedded}>
        <ShellLayout className={className} />
      </EmbeddedContext.Provider>
    </ShellSourceContext.Provider>
  )
}

function ShellLayout({ className }: { className?: string }) {
  const source = useShellSource()
  usePanelReconciliation()
  const open = useShellStore((s) => s.openPanels)
  const overlays = source.getOverlays()

  const regions = (['left', 'right', 'bottom'] as Region[]).map((region) => {
    const panels = source.getPanels(region)
    return { region, panels, activeId: activePanelId(source, region, open) }
  })
  const [left, right, bottom] = regions as [
    (typeof regions)[0],
    (typeof regions)[0],
    (typeof regions)[0],
  ]

  const sidePanel = (r: typeof left) =>
    r.activeId ? (
      <ResizablePanel
        id={r.region}
        key={`panel-${r.region}`}
        defaultSize={SIDE_DEFAULT[r.region]}
        minSize={220}
        maxSize="45%"
        groupResizeBehavior="preserve-pixel-size"
      >
        <PanelBody region={r.region} panels={r.panels} activeId={r.activeId} />
      </ResizablePanel>
    ) : null

  return (
    <div
      className={cn('relative flex flex-col bg-bg text-fg', className ?? 'h-screen min-w-[1024px]')}
    >
      <button
        type="button"
        className="focus-ring sr-only z-modal rounded-md bg-surface-raised px-3 py-2 text-sm font-medium shadow-lg focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
        onClick={() => document.getElementById('canvas-region')?.focus()}
      >
        Skip to canvas
      </button>
      <TopBar />
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1">
          {left.panels.length > 0 && !left.activeId ? (
            <PanelRail region="left" panels={left.panels} />
          ) : null}
          <div className="min-h-0 min-w-0 flex-1">
            <ResizablePanelGroup orientation="vertical" id="shell-v">
              <ResizablePanel id="main" minSize="30%">
                <ResizablePanelGroup orientation="horizontal" id="shell-h">
                  {sidePanel(left)}
                  {left.activeId ? <ResizableHandle aria-label="Resize left panel" /> : null}
                  <ResizablePanel id="centre" minSize="30%">
                    <Centre />
                  </ResizablePanel>
                  {right.activeId ? <ResizableHandle aria-label="Resize right panel" /> : null}
                  {sidePanel(right)}
                </ResizablePanelGroup>
              </ResizablePanel>
              {bottom.activeId ? (
                <>
                  <ResizableHandle orientation="vertical" aria-label="Resize bottom panel" />
                  <ResizablePanel
                    id="bottom"
                    defaultSize={SIDE_DEFAULT.bottom}
                    minSize={120}
                    maxSize="70%"
                    groupResizeBehavior="preserve-pixel-size"
                  >
                    <PanelBody region="bottom" panels={bottom.panels} activeId={bottom.activeId} />
                  </ResizablePanel>
                </>
              ) : null}
            </ResizablePanelGroup>
          </div>
          {right.panels.length > 0 && !right.activeId ? (
            <PanelRail region="right" panels={right.panels} />
          ) : null}
        </div>
        {bottom.panels.length > 0 && !bottom.activeId ? (
          <PanelRail region="bottom" panels={bottom.panels} />
        ) : null}
      </div>
      {overlays.map((o) => (
        <ContributionBoundary key={o.id} what={`${o.id} overlay`}>
          <o.component />
        </ContributionBoundary>
      ))}
      <ShellCommands />
    </div>
  )
}
