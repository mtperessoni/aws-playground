import { GitCompare, Pin, PinOff } from 'lucide-react'
import { useMemo } from 'react'
import {
  Badge,
  Button,
  Callout,
  EmptyState,
  Switch,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/ui'
import { buildCompareCharts } from './chartData'
import { getEngine } from './engine'
import { FailureReport } from './FailureReport'
import { formatClock, formatMs, formatPercent, formatRps } from './format'
import { t } from './i18n'
import { SimChart } from './SimChart'
import { useSimStore } from './store'

/** REQ-004.14: pin a run, change the design, run again, read the two side by side. */
export function ComparePanel() {
  const result = useSimStore((s) => s.result)
  const report = useSimStore((s) => s.report)
  const resultLabel = useSimStore((s) => s.resultLabel)
  const baseline = useSimStore((s) => s.baseline)
  const match = useSimStore((s) => s.matchBaseline)
  const clockS = useSimStore((s) => s.playback?.clockS ?? 0)
  const pin = useSimStore((s) => s.pinBaseline)
  const clear = useSimStore((s) => s.clearBaseline)
  const setMatch = useSimStore((s) => s.setMatchBaseline)

  const comparable = baseline && result && report && baseline.result !== result
  const comparison = useMemo(
    () => (comparable ? getEngine().compare(baseline.result, result) : null),
    [comparable, baseline, result],
  )
  const baselineName = baseline?.label ?? ''
  const labels = useMemo(
    () => ({
      a: t('sim.compare.baselineLabel', { name: baselineName }),
      b: t('sim.compare.currentLabel', { name: resultLabel }),
    }),
    [baselineName, resultLabel],
  )
  const charts = useMemo(
    () => (comparable ? buildCompareCharts(baseline.result, result, labels) : []),
    [comparable, baseline, result, labels],
  )

  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          size="sm"
          variant="secondary"
          leadingIcon={<Pin aria-hidden />}
          disabled={!result}
          onClick={pin}
        >
          {t('sim.compare.pin')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          leadingIcon={<PinOff aria-hidden />}
          disabled={!baseline}
          onClick={clear}
        >
          {t('sim.compare.clear')}
        </Button>
        <Switch
          size="sm"
          checked={match}
          onCheckedChange={setMatch}
          label={t('sim.compare.match')}
          description={t('sim.compare.match.help')}
        />
        {baseline ? (
          <Badge tone="brand" data-testid="baseline-badge">
            {t('sim.compare.pinned', { name: baseline.label })}
          </Badge>
        ) : null}
      </div>

      {!baseline ? (
        <EmptyState
          icon={<GitCompare />}
          title={t('sim.compare.empty.title')}
          description={t('sim.compare.empty.body')}
        />
      ) : !comparison || !result || !report ? (
        <Callout tone="info" title={t('sim.compare.waiting.title')}>
          {t('sim.compare.waiting.body')}
        </Callout>
      ) : (
        <>
          {comparison.sameConditions ? null : (
            <Callout tone="warn" title={t('sim.compare.different.title')}>
              {t('sim.compare.different.body')}
            </Callout>
          )}
          <Callout
            tone={comparison.better === 'tie' ? 'info' : 'success'}
            title={t(`sim.compare.better.${comparison.better}`)}
          >
            {t('sim.compare.better.detail')}
          </Callout>
          <Table data-testid="compare-table">
            <TableCaption className="caption-top text-left">
              {t('sim.compare.caption')}
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>{t('sim.compare.metric')}</TableHead>
                <TableHead className="text-right">{labels.a}</TableHead>
                <TableHead className="text-right">{labels.b}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <Row
                name={t('sim.report.verdict')}
                a={t(`sim.verdict.${comparison.a.verdict}`)}
                b={t(`sim.verdict.${comparison.b.verdict}`)}
              />
              <Row
                name={t('sim.report.errorRate')}
                a={formatPercent(comparison.a.totals.errorRate)}
                b={formatPercent(comparison.b.totals.errorRate)}
              />
              <Row
                name={t('sim.report.peakServed')}
                a={formatRps(comparison.a.totals.peakServedPerS)}
                b={formatRps(comparison.b.totals.peakServedPerS)}
              />
              <Row
                name={t('sim.report.peakP99')}
                a={formatMs(comparison.a.totals.peakLatencyP99)}
                b={formatMs(comparison.b.totals.peakLatencyP99)}
              />
              <Row
                name={t('sim.report.firstFailure')}
                a={failureText(comparison.a.firstFailure)}
                b={failureText(comparison.b.firstFailure)}
              />
            </TableBody>
          </Table>
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            <section aria-label={labels.a} className="flex min-w-0 flex-col gap-2">
              <h3 className="text-sm font-semibold text-fg">{labels.a}</h3>
              <FailureReport report={comparison.a} result={baseline.result} compact />
            </section>
            <section aria-label={labels.b} className="flex min-w-0 flex-col gap-2">
              <h3 className="text-sm font-semibold text-fg">{labels.b}</h3>
              <FailureReport report={comparison.b} result={result} compact />
            </section>
          </div>
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
            {charts.map((c) => (
              <SimChart
                key={c.id}
                chart={c}
                clockS={clockS}
                durationS={Math.max(baseline.result.durationS, result.durationS)}
                view="chart"
              />
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function failureText(f: { nodeName: string; atS: number } | null): string {
  return f ? `${f.nodeName} at ${formatClock(f.atS)}` : t('sim.compare.noFailure')
}

function Row({ name, a, b }: { name: string; a: string; b: string }) {
  return (
    <TableRow>
      <TableCell className="font-medium">{name}</TableCell>
      <TableCell className="text-right font-mono tabular-nums">{a}</TableCell>
      <TableCell className="text-right font-mono tabular-nums">{b}</TableCell>
    </TableRow>
  )
}
