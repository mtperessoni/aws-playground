import { Crosshair } from 'lucide-react'
import { explain } from '@/core/i18n'
import { useSelectionStore } from '@/core/shell/selectionStore'
import {
  Badge,
  Button,
  Callout,
  ComponentIcon,
  ExplanationBlock,
  StatTile,
  StatusMark,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/ui'
import {
  type AnalysisReport,
  ERROR_CAUSES,
  type ErrorCause,
  type FirstFailure,
  type SimulationResult,
} from './engine'
import { formatClock, formatCount, formatMs, formatPercent, formatRps } from './format'
import { t } from './i18n'

export const VERDICT_TONE = { healthy: 'ok', degraded: 'warn', failed: 'fail' } as const

export function VerdictBadge({ verdict }: { verdict: AnalysisReport['verdict'] }) {
  return (
    <span data-verdict={verdict}>
      <StatusMark status={VERDICT_TONE[verdict]} label={t(`sim.verdict.${verdict}`)} />
    </span>
  )
}

function focusNode(id: string) {
  useSelectionStore.getState().focus(id)
}

export function FocusButton({ nodeId, label }: { nodeId: string; label?: string }) {
  return (
    <Button
      size="sm"
      variant="secondary"
      leadingIcon={<Crosshair aria-hidden />}
      onClick={() => focusNode(nodeId)}
    >
      {label ?? t('sim.report.showOnCanvas')}
    </Button>
  )
}

/** The first component to fail: which, when, why, with the lesson (REQ-004.13). */
export function FirstFailureCard({ failure }: { failure: FirstFailure }) {
  const what = failure.what ?? failure.explanation
  return (
    <section
      aria-label={t('sim.report.firstFailure')}
      data-testid="first-failure"
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface-raised p-3"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <ComponentIcon id={failure.nodeType} tile size="md" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-semibold text-fg">{failure.nodeName}</h3>
          <p className="text-xs text-fg-muted">
            {t('sim.report.failedAt', { time: formatClock(failure.atS) })}
          </p>
        </div>
        <FocusButton nodeId={failure.nodeId} />
      </div>
      <p className="text-sm font-medium text-fg">{failure.summary}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-fg-muted">{t('sim.report.metric')}</dt>
        <dd className="font-mono tabular-nums">
          {failure.metric.label} {formatPercent(failure.metric.utilisation)}
        </dd>
        {failure.metric.limitValue !== undefined ? (
          <>
            <dt className="text-fg-muted">{t('sim.report.limit')}</dt>
            <dd className="font-mono tabular-nums">
              {typeof failure.metric.limitValue === 'number'
                ? failure.metric.limitValue.toLocaleString('en-US')
                : String(failure.metric.limitValue)}
              {failure.metric.limitUnit ? ` ${failure.metric.limitUnit}` : ''}
            </dd>
          </>
        ) : null}
        {failure.cause ? (
          <>
            <dt className="text-fg-muted">{t('sim.report.cause')}</dt>
            <dd>{t(`sim.cause.${failure.cause}`)}</dd>
          </>
        ) : null}
      </dl>
      <ExplanationBlock
        severity="block"
        hideSeverity
        what={explain(what)}
        why={failure.why ? explain(failure.why) : undefined}
        lesson={failure.lesson}
        docUrl={failure.metric.docUrl}
        assumed={failure.metric.assumed}
      />
    </section>
  )
}

function CauseTable({ report }: { report: AnalysisReport }) {
  const lost = ERROR_CAUSES.reduce((s, c) => s + report.totals.errors[c], 0)
  return (
    <Table>
      <TableCaption className="caption-top text-left">{t('sim.report.byCause')}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>{t('sim.report.cause')}</TableHead>
          <TableHead className="text-right">{t('sim.report.requests')}</TableHead>
          <TableHead className="text-right">{t('sim.report.shareOfOffered')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {ERROR_CAUSES.map((c: ErrorCause) => (
          <TableRow key={c} data-cause={c}>
            <TableCell>{t(`sim.cause.${c}`)}</TableCell>
            <TableCell className="text-right font-mono tabular-nums">
              {formatCount(report.totals.errors[c])}
            </TableCell>
            <TableCell className="text-right font-mono tabular-nums">
              {formatPercent(
                report.totals.offered > 0 ? report.totals.errors[c] / report.totals.offered : 0,
              )}
            </TableCell>
          </TableRow>
        ))}
        <TableRow>
          <TableCell className="font-semibold">{t('sim.report.total')}</TableCell>
          <TableCell className="text-right font-mono font-semibold tabular-nums">
            {formatCount(lost)}
          </TableCell>
          <TableCell className="text-right font-mono font-semibold tabular-nums">
            {formatPercent(report.totals.errorRate)}
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
  )
}

function NodeTable({ report }: { report: AnalysisReport }) {
  return (
    <Table>
      <TableCaption className="caption-top text-left">{t('sim.report.byComponent')}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>{t('sim.report.component')}</TableHead>
          <TableHead className="text-right">{t('sim.report.peakUtilisation')}</TableHead>
          <TableHead className="text-right">{t('sim.report.peakQueue')}</TableHead>
          <TableHead className="text-right">{t('sim.report.peakP99')}</TableHead>
          <TableHead className="text-right">{t('sim.report.lost')}</TableHead>
          <TableHead>{t('sim.report.failedColumn')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {report.nodes.map((n) => {
          const lost = ERROR_CAUSES.reduce((s, c) => s + n.errors[c], 0)
          return (
            <TableRow key={n.nodeId} data-node={n.nodeId}>
              <TableCell>
                <button
                  type="button"
                  onClick={() => focusNode(n.nodeId)}
                  className="focus-ring inline-flex items-center gap-1.5 rounded-sm font-medium text-fg-link underline underline-offset-2 hover:no-underline"
                >
                  <ComponentIcon id={n.type} />
                  {n.name}
                </button>
              </TableCell>
              <TableCell className="text-right font-mono tabular-nums">
                {formatPercent(Math.min(1, n.peakUtilisation))}
              </TableCell>
              <TableCell className="text-right font-mono tabular-nums">
                {formatCount(n.peakQueue)}
              </TableCell>
              <TableCell className="text-right font-mono tabular-nums">
                {formatMs(n.peakLatencyP99)}
              </TableCell>
              <TableCell className="text-right font-mono tabular-nums">
                {formatCount(lost)}
              </TableCell>
              <TableCell>
                {n.firstFailureAtS === undefined ? (
                  <Badge tone="ok">{t('sim.report.held')}</Badge>
                ) : (
                  <Badge tone="fail">{formatClock(n.firstFailureAtS)}</Badge>
                )}
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

export function TotalsTiles({ report }: { report: AnalysisReport }) {
  const status = report.verdict === 'healthy' ? 'ok' : report.verdict === 'failed' ? 'fail' : 'warn'
  return (
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      <StatTile
        label={t('sim.report.offered')}
        value={formatCount(report.totals.offered)}
        unit={t('sim.report.requestsUnit')}
      />
      <StatTile
        label={t('sim.report.served')}
        value={formatCount(report.totals.served)}
        unit={t('sim.report.requestsUnit')}
      />
      <StatTile
        label={t('sim.report.errorRate')}
        value={formatPercent(report.totals.errorRate)}
        status={status}
      />
      <StatTile
        label={t('sim.report.peakServed')}
        value={formatRps(report.totals.peakServedPerS)}
        hint={`${t('sim.report.peakP99')}: ${formatMs(report.totals.peakLatencyP99)}`}
      />
    </div>
  )
}

/** REQ-004.13: the report of a finished run. `result` names the run for the heading. */
export function FailureReport({
  report,
  result,
  compact = false,
}: {
  report: AnalysisReport
  result: SimulationResult
  compact?: boolean
}) {
  return (
    <div className="flex flex-col gap-3" data-testid="failure-report">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold text-fg">{t('sim.report.verdict')}</h3>
        <VerdictBadge verdict={report.verdict} />
      </div>
      {report.firstFailure ? (
        <FirstFailureCard failure={report.firstFailure} />
      ) : (
        <Callout tone="success" title={t('sim.report.noFailure')}>
          {t('sim.report.noFailure.detail')}
        </Callout>
      )}
      {compact ? null : (
        <>
          <TotalsTiles report={report} />
          <CauseTable report={report} />
          <NodeTable report={report} />
        </>
      )}
      <p className="text-xs text-fg-muted">
        {t('sim.report.footer', { seed: result.seed, duration: formatClock(result.durationS) })}
      </p>
    </div>
  )
}
