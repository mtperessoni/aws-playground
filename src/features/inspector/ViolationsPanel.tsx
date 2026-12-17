import { CircleCheck, Lightbulb } from 'lucide-react'
import { useState } from 'react'
import type { Design } from '@/core/design/schema'
import {
  type BestPracticesSetting,
  bestPracticesOf,
  isPracticeFinding,
  PILLAR_LABEL,
  PILLARS,
  SOURCE_LABEL,
  setBestPractices,
} from '@/core/rules/practices'
import type { Finding, Pillar } from '@/core/rules/types'
import { useAllFindings, useFindings } from '@/core/rules/useFindings'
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

type Filter = 'all' | 'block' | 'warn' | 'practices'

/** Select what a finding is about and ask the canvas to bring it into view (REQ-001.10). */
export function focusFinding(finding: Finding): void {
  const sel = useSelectionStore.getState()
  const node = finding.focusNodeId ?? finding.nodeIds[0]
  if (node) sel.focus(node)
  else if (finding.edgeIds[0]) sel.select({ edgeIds: [finding.edgeIds[0]] })
}

/** Blocking violations and warnings. Best-practice advice is not a problem and is not counted. */
export function countFindings(findings: Finding[]) {
  const block = findings.filter((f) => f.severity === 'block').length
  const warn = findings.filter((f) => f.severity === 'warn').length
  return { block, warn }
}

function subjectOf(design: Design, f: Finding): string {
  return [
    ...f.nodeIds.map((id) => nodeName(design, id)),
    ...(f.nodeIds.length === 0 ? f.edgeIds : []),
  ].join(', ')
}

/**
 * Every blocking violation, then every warning, in the design (REQ-001.10); the last tab holds the
 * best practices the design does not follow yet.
 */
export function ViolationsPanel() {
  const findings = useFindings()
  const all = useAllFindings()
  const design = useDesignStore((s) => s.design)
  const selected = useSelectionStore((s) => s.nodeIds)
  const [filter, setFilter] = useState<Filter>('all')
  const { block, warn } = countFindings(findings)
  const practices = all.filter(isPracticeFinding)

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
            {
              value: 'practices',
              label: `${t('problems.practices', 'Best practices')} (${practices.length})`,
            },
          ]}
        />
        {filter === 'practices' ? null : (
          <p className="text-xs text-fg-muted" aria-live="polite">
            {t('problems.summary', '{{block}} blocking, {{warn}} warnings', { block, warn })}
          </p>
        )}
      </div>
      {filter === 'practices' ? (
        <PracticesView design={design} findings={practices} selected={selected} />
      ) : findings.length === 0 ? (
        <EmptyState
          icon={<CircleCheck />}
          title={t('problems.none', 'No problems')}
          description={t(
            'problems.none.body',
            'Every rule passes for this design. Warnings and violations from imported files show up here.',
          )}
        />
      ) : (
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
                  subject={subjectOf(design, f)}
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
      )}
    </div>
  )
}

const LEVEL_HELP: Record<BestPracticesSetting, string> = {
  production:
    'Every AWS best practice: security, backups, high availability across Availability Zones, telemetry and protection against deletion.',
  essentials:
    'What matters at any size: security, backups, encryption and savings that cost nothing. High availability and telemetry are left out, as for a small or throwaway environment.',
  off: 'No best-practice advice. AWS rules still block and warn.',
}

/** Write the level into the design as one undo step, so it travels with the file. */
export function setDesignBestPractices(level: BestPracticesSetting): void {
  useDesignStore.getState().commit((d) => setBestPractices(d, level))
}

/** The best-practice level of the design, with what each level covers. */
export function BestPracticesLevel({ design }: { design: Design }) {
  const level = bestPracticesOf(design)
  return (
    <div className="flex flex-col gap-1">
      <SegmentedControl<BestPracticesSetting>
        aria-label={t('practices.level', 'Best-practice level')}
        size="sm"
        value={level}
        onValueChange={setDesignBestPractices}
        options={[
          { value: 'production', label: t('practices.level.production', 'Production') },
          { value: 'essentials', label: t('practices.level.essentials', 'Essentials') },
          { value: 'off', label: t('practices.level.off', 'Off') },
        ]}
      />
      <p className="text-xs text-fg-muted" data-testid="practices-level-help">
        {t(`practices.level.${level}.help`, LEVEL_HELP[level])}
      </p>
    </div>
  )
}

function PracticeTags({ f }: { f: Finding }) {
  return (
    <>
      {f.source ? (
        <Badge tone="neutral">
          {f.control ? `${SOURCE_LABEL[f.source]} ${f.control}` : SOURCE_LABEL[f.source]}
        </Badge>
      ) : null}
      {f.level === 'essentials' ? (
        <Badge tone="outline">{t('practices.tag.essentials', 'Essentials')}</Badge>
      ) : null}
      {f.severity === 'warn' ? (
        <Badge tone="outline">{t('practices.tag.aws-rule', 'AWS rule')}</Badge>
      ) : null}
    </>
  )
}

/**
 * The best practices the design does not follow yet, grouped by Well-Architected pillar, under the
 * level selector. AWS warnings tagged with a pillar are listed here too.
 */
function PracticesView({
  design,
  findings,
  selected,
}: {
  design: Design
  findings: Finding[]
  selected: string[]
}) {
  const level = bestPracticesOf(design)
  const byPillar = new Map<Pillar, Finding[]>()
  for (const f of findings) {
    const pillar = f.pillar ?? 'operational-excellence'
    byPillar.set(pillar, [...(byPillar.get(pillar) ?? []), f])
  }
  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="flex flex-col gap-3 p-3">
        <BestPracticesLevel design={design} />
        <ul
          className="flex flex-wrap gap-1.5"
          aria-label={t('practices.summary', 'Best practices by pillar')}
        >
          {PILLARS.map((p) => {
            const count = byPillar.get(p)?.length ?? 0
            return (
              <li key={p} data-pillar={p} data-count={count}>
                <Badge
                  tone={count > 0 ? 'brand' : 'ok'}
                  icon={count > 0 ? <Lightbulb aria-hidden /> : <CircleCheck aria-hidden />}
                >
                  {`${t(`practices.pillar.${p}`, PILLAR_LABEL[p])}: ${count}`}
                </Badge>
              </li>
            )
          })}
        </ul>
        {level === 'off' ? (
          <p className="text-sm text-fg-muted">
            {t(
              'practices.off',
              'Best-practice advice is off for this design. Pick a level to see it. AWS warnings that are also best practices stay listed.',
            )}
          </p>
        ) : null}
        {findings.length === 0 ? (
          level === 'off' ? null : (
            <p className="text-sm text-fg-muted">
              {t(
                'practices.none',
                'This design follows every best practice of its level. Well done.',
              )}
            </p>
          )
        ) : (
          PILLARS.filter((p) => byPillar.has(p)).map((p) => {
            const items = byPillar.get(p) ?? []
            const label = t(`practices.pillar.${p}`, PILLAR_LABEL[p])
            return (
              <section key={p} aria-label={label} className="flex flex-col gap-1.5">
                <h4 className="text-sm font-medium leading-5 text-fg">{`${label} (${items.length})`}</h4>
                <ul
                  className="flex flex-col gap-1.5"
                  aria-label={t('practices.list', '{{pillar}} best practices', { pillar: label })}
                >
                  {items.map((f) => (
                    <ViolationItem
                      key={f.key}
                      severity={f.severity}
                      what={say(f.what)}
                      why={say(f.why)}
                      subject={subjectOf(design, f)}
                      tags={<PracticeTags f={f} />}
                      lesson={f.lesson}
                      docUrl={f.docUrl}
                      assumed={f.assumed}
                      selected={f.nodeIds.some((id) => selected.includes(id))}
                      onSelect={() => focusFinding(f)}
                    />
                  ))}
                </ul>
              </section>
            )
          })
        )}
      </div>
    </ScrollArea>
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
