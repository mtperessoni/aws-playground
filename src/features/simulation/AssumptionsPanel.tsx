import { ExternalLink, ListChecks } from 'lucide-react'
import { useMemo, useState } from 'react'
import {
  Badge,
  EmptyState,
  SearchInput,
  SegmentedControl,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/ui'
import type { Assumption } from './engine'
import { formatConstant } from './format'
import { t } from './i18n'
import { useSimStore } from './store'

type Kind = 'all' | 'cited' | 'assumed'

export function filterAssumptions(rows: Assumption[], query: string, kind: Kind): Assumption[] {
  const q = query.trim().toLowerCase()
  return rows.filter((a) => {
    if (kind === 'cited' && a.assumed) return false
    if (kind === 'assumed' && !a.assumed) return false
    if (!q) return true
    return [a.label, a.id, a.note ?? '', a.nodeType, String(a.value), a.docUrl ?? '']
      .join(' ')
      .toLowerCase()
      .includes(q)
  })
}

function host(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

/** REQ-004.15: every constant the run used, with its value and its source or the `assumed` label. */
export function AssumptionsPanel() {
  const result = useSimStore((s) => s.result)
  const report = useSimStore((s) => s.report)
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<Kind>('all')

  const all = report?.assumptions ?? []
  const rows = useMemo(() => filterAssumptions(all, query, kind), [all, query, kind])
  if (!result || !report) {
    return (
      <EmptyState
        icon={<ListChecks />}
        title={t('sim.assumptions.empty.title')}
        description={t('sim.assumptions.empty.body')}
      />
    )
  }
  const assumed = all.filter((a) => a.assumed).length
  const nameOf = (id: string) => result.nodes[id]?.name || id
  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput
          aria-label={t('sim.assumptions.search')}
          placeholder={t('sim.assumptions.search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onClear={() => setQuery('')}
          className="w-64"
        />
        <SegmentedControl
          size="sm"
          aria-label={t('sim.assumptions.filter')}
          value={kind}
          onValueChange={setKind}
          options={[
            { value: 'all', label: t('sim.assumptions.all') },
            { value: 'cited', label: t('sim.assumptions.cited') },
            { value: 'assumed', label: t('sim.assumptions.assumed') },
          ]}
        />
        <p className="text-xs text-fg-muted" aria-live="polite">
          {t('sim.assumptions.count', {
            shown: rows.length,
            total: all.length,
            assumed,
          })}
        </p>
      </div>
      <Table>
        <TableCaption className="caption-top text-left">
          {t('sim.assumptions.caption')}
        </TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>{t('sim.assumptions.constant')}</TableHead>
            <TableHead className="text-right">{t('sim.assumptions.value')}</TableHead>
            <TableHead>{t('sim.assumptions.source')}</TableHead>
            <TableHead>{t('sim.assumptions.usedBy')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((a) => (
            <TableRow key={`${a.id}:${a.nodeIds.join(',')}`} data-assumed={a.assumed}>
              <TableCell className="max-w-72">
                <span className="font-medium">{a.label}</span>
                <span className="block font-mono text-xs text-fg-muted">{a.id}</span>
              </TableCell>
              <TableCell className="text-right font-mono tabular-nums">
                {formatConstant(a.value, a.unit)}
              </TableCell>
              <TableCell className="max-w-80">
                <div className="flex flex-wrap items-center gap-2">
                  {a.assumed ? (
                    <Badge tone="warn">{t('sim.assumptions.assumedBadge')}</Badge>
                  ) : (
                    <Badge tone="ok">{t('sim.assumptions.citedBadge')}</Badge>
                  )}
                  {a.docUrl ? (
                    <a
                      href={a.docUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="focus-ring inline-flex items-center gap-1 rounded-sm text-sm font-medium text-fg-link underline underline-offset-2 hover:no-underline"
                    >
                      {host(a.docUrl)}
                      <ExternalLink className="size-3.5" aria-hidden />
                      <span className="sr-only">{t('sim.newTab')}</span>
                    </a>
                  ) : null}
                </div>
                {a.note ? <p className="mt-1 text-xs text-fg-muted">{a.note}</p> : null}
              </TableCell>
              <TableCell className="text-xs text-fg-muted">
                {a.nodeIds.length > 0 ? a.nodeIds.map(nameOf).join(', ') : a.nodeType}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {rows.length === 0 ? (
        <p className="text-sm text-fg-muted">{t('sim.assumptions.none')}</p>
      ) : null}
    </div>
  )
}
