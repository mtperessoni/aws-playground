import { CircleCheck } from 'lucide-react'
import { useState } from 'react'
import type { Finding } from '@/core/rules/types'
import { useFindings } from '@/core/rules/useFindings'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { useShellStore } from '@/core/shell/shellStore'
import { useDesignStore } from '@/core/store/designStore'
import {
  Badge,
  Button,
  EmptyState,
  ScrollArea,
  SegmentedControl,
  SeverityBadge,
  ViolationItem,
} from '@/ui'
import { nodeName } from './nodePaths'
import { say, t } from './strings'

type Filter = 'all' | 'block' | 'warn'

/** Select what a finding is about and ask the canvas to bring it into view (REQ-001.10). */
export function focusFinding(finding: Finding): void {
  const sel = useSelectionStore.getState()
  const node = finding.nodeIds[0]
  if (node) sel.focus(node)
  else if (finding.edgeIds[0]) sel.select({ edgeIds: [finding.edgeIds[0]] })
}

export function countFindings(findings: Finding[]) {
  const block = findings.filter((f) => f.severity === 'block').length
  return { block, warn: findings.length - block }
}

/** Every blocking violation, then every warning, in the design (REQ-001.10). */
export function ViolationsPanel() {
  const findings = useFindings()
  const design = useDesignStore((s) => s.design)
  const selected = useSelectionStore((s) => s.nodeIds)
  const [filter, setFilter] = useState<Filter>('all')
  const { block, warn } = countFindings(findings)

  if (findings.length === 0) {
    return (
      <EmptyState
        icon={<CircleCheck />}
        title={t('problems.none', 'No problems')}
        description={t(
          'problems.none.body',
          'Every rule passes for this design. Warnings and violations from imported files show up here.',
        )}
      />
    )
  }

  const shown = filter === 'all' ? findings : findings.filter((f) => f.severity === filter)
  return (
    <div className="flex size-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <SegmentedControl<Filter>
          aria-label={t('problems.filter', 'Filter by severity')}
          size="sm"
          value={filter}
          onValueChange={setFilter}
          options={[
            { value: 'all', label: `${t('problems.all', 'All')} (${findings.length})` },
            { value: 'block', label: `${t('problems.block', 'Blocking')} (${block})` },
            { value: 'warn', label: `${t('problems.warn', 'Warnings')} (${warn})` },
          ]}
        />
        <p className="text-xs text-fg-muted" aria-live="polite">
          {t('problems.summary', '{{block}} blocking, {{warn}} warnings', { block, warn })}
        </p>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        {shown.length === 0 ? (
          <p className="p-3 text-sm text-fg-muted">
            {t('problems.empty.filter', 'Nothing of this kind.')}
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5 p-3" aria-label={t('problems.list', 'Problems')}>
            {shown.map((f) => (
              <ViolationItem
                key={f.key}
                severity={f.severity}
                what={say(f.what)}
                why={say(f.why)}
                subject={[
                  ...f.nodeIds.map((id) => nodeName(design, id)),
                  ...(f.nodeIds.length === 0 ? f.edgeIds : []),
                ].join(', ')}
                lesson={f.lesson}
                docUrl={f.docUrl}
                assumed={f.assumed}
                selected={f.nodeIds.some((id) => selected.includes(id))}
                onSelect={() => focusFinding(f)}
              />
            ))}
          </ul>
        )}
      </ScrollArea>
    </div>
  )
}

/** The toolbar count: how many blocking violations and warnings the design has; opens the panel. */
export function ProblemsChip() {
  const { block, warn } = countFindings(useFindings())
  const openPanel = useShellStore((s) => s.openPanel)
  const label =
    block + warn === 0
      ? t('chip.none', 'No problems')
      : t('chip.some', 'Problems: {{block}} blocking, {{warn}} warnings', { block, warn })
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={label}
      title={label}
      data-blocking={block}
      data-warnings={warn}
      onClick={() => openPanel('problems')}
    >
      {block + warn === 0 ? (
        <Badge tone="ok" icon={<CircleCheck aria-hidden />}>
          0
        </Badge>
      ) : (
        <>
          {block > 0 ? <SeverityBadge severity="block" label={String(block)} /> : null}
          {warn > 0 ? <SeverityBadge severity="warn" label={String(warn)} /> : null}
        </>
      )}
    </Button>
  )
}
