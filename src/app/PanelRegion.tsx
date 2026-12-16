import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { PanelContribution, PanelRegion as Region } from '@/core/shell/contributions'
import { useShellStore } from '@/core/shell/shellStore'
import { cn, IconButton, Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui'
import { ContributionBoundary } from './ContributionBoundary'
import { requestFocus, takeFocusRequest } from './focusHandoff'
import { PanelIcon } from './panelIcons'

const REGION_LABEL: Record<Region, string> = { left: 'Left', right: 'Right', bottom: 'Bottom' }

/** Open panel of a region: tabs for every panel registered there, and a collapse button. */
export function PanelBody({
  region,
  panels,
  activeId,
}: {
  region: Region
  panels: PanelContribution[]
  activeId: string
}) {
  const openPanel = useShellStore((s) => s.openPanel)
  const closePanel = useShellStore((s) => s.closePanel)
  const root = useRef<HTMLElement>(null)
  useEffect(() => {
    if (takeFocusRequest('tabs', region)) {
      root.current?.querySelector<HTMLElement>('[role="tab"][data-state="active"]')?.focus()
    }
  }, [region])
  const CollapseIcon =
    region === 'left' ? ChevronLeft : region === 'right' ? ChevronRight : ChevronDown
  return (
    <section
      ref={root}
      aria-label={`${REGION_LABEL[region]} panel`}
      data-region={region}
      className="flex size-full min-h-0 flex-col bg-surface"
    >
      <Tabs
        value={activeId}
        onValueChange={(id) => openPanel(id, region)}
        className="size-full min-h-0"
      >
        <div className="flex shrink-0 items-center border-b border-border pr-1">
          <TabsList
            aria-label={`${REGION_LABEL[region]} panels`}
            className="min-w-0 flex-1 overflow-x-auto border-b-0"
          >
            {panels.map((p) => (
              <TabsTrigger key={p.id} value={p.id} data-panel-id={p.id}>
                <PanelIcon name={p.icon} />
                {p.title}
              </TabsTrigger>
            ))}
          </TabsList>
          <IconButton
            label={`Collapse ${REGION_LABEL[region].toLowerCase()} panel`}
            icon={<CollapseIcon />}
            size="sm"
            onClick={() => {
              requestFocus('rail', region)
              closePanel(region)
            }}
          />
        </div>
        {panels.map((p) => (
          <TabsContent
            key={p.id}
            value={p.id}
            forceMount
            className="min-h-0 flex-1 overflow-auto data-[state=inactive]:hidden"
          >
            <ContributionBoundary what={`${p.title} panel`}>
              <p.component />
            </ContributionBoundary>
          </TabsContent>
        ))}
      </Tabs>
    </section>
  )
}

/** Thin strip shown while a region is collapsed: one button per panel reopens it. */
export function PanelRail({ region, panels }: { region: Region; panels: PanelContribution[] }) {
  const openPanel = useShellStore((s) => s.openPanel)
  const root = useRef<HTMLElement>(null)
  useEffect(() => {
    if (takeFocusRequest('rail', region)) root.current?.querySelector('button')?.focus()
  }, [region])
  const open = (id: string) => {
    requestFocus('tabs', region)
    openPanel(id, region)
  }
  const vertical = region !== 'bottom'
  const ExpandIcon = region === 'left' ? ChevronRight : region === 'right' ? ChevronLeft : ChevronUp
  return (
    <nav
      ref={root}
      aria-label={`${REGION_LABEL[region]} panels (collapsed)`}
      data-region={region}
      data-collapsed
      className={cn(
        'flex shrink-0 items-center gap-1 bg-surface p-1',
        vertical
          ? cn(
              'w-10 flex-col',
              region === 'left' ? 'border-r border-border' : 'border-l border-border',
            )
          : 'h-9 flex-row border-t border-border',
      )}
    >
      {vertical ? (
        <>
          {panels.map((p) => (
            <IconButton
              key={p.id}
              label={`Open ${p.title}`}
              icon={<PanelIcon name={p.icon} />}
              onClick={() => open(p.id)}
            />
          ))}
        </>
      ) : (
        panels.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => open(p.id)}
            className="focus-ring inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-fg-muted hover:bg-surface-hover hover:text-fg [&_svg]:size-4"
          >
            <PanelIcon name={p.icon} />
            {p.title}
            <ExpandIcon className="size-3.5!" aria-hidden />
          </button>
        ))
      )}
    </nav>
  )
}
