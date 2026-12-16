import { useMemo, useState } from 'react'
import { Badge, Field, SegmentedControl, Select, Slider } from '@/ui'
import { buildCharts, chartScopes } from './chartData'
import { formatClock } from './format'
import { t } from './i18n'
import { SimChart } from './SimChart'
import { TOTAL, useIsStale, useSimStore } from './store'

/** REQ-004.12: the charts of the run, synchronised to the playback clock. */
export function ChartsView() {
  const result = useSimStore((s) => s.result)
  const playback = useSimStore((s) => s.playback)
  const chartNodeId = useSimStore((s) => s.chartNodeId)
  const setChartNode = useSimStore((s) => s.setChartNode)
  const seek = useSimStore((s) => s.seek)
  const stale = useIsStale()
  const [view, setView] = useState<'chart' | 'table'>('chart')

  const scopes = useMemo(() => (result ? chartScopes(result) : []), [result])
  const scope = scopes.some((s) => s.id === chartNodeId) ? chartNodeId : TOTAL
  const charts = useMemo(() => (result ? buildCharts(result, scope) : []), [result, scope])
  if (!result) return null

  const clockS = playback?.clockS ?? 0
  const tickS = result.tickMs / 1000
  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <Field label={t('sim.chart.scope')} className="w-56">
          <Select
            size="sm"
            value={scope}
            onValueChange={setChartNode}
            options={scopes.map((s) => ({ value: s.id, label: s.name }))}
          />
        </Field>
        <div className="flex min-w-48 flex-1 flex-col gap-1.5">
          <span id="sim-seek-label" className="text-sm font-medium text-fg">
            {t('sim.chart.position')}
            <span className="ml-2 font-mono tabular-nums text-fg-muted">
              {formatClock(clockS)} / {formatClock(result.durationS)}
            </span>
          </span>
          <Slider
            aria-label={t('sim.chart.position')}
            min={0}
            max={result.durationS}
            step={tickS}
            value={[clockS]}
            onValueChange={([v]) => seek(v ?? 0)}
          />
        </div>
        <SegmentedControl
          aria-label={t('sim.chart.view')}
          size="sm"
          value={view}
          onValueChange={setView}
          options={[
            { value: 'chart', label: t('sim.chart.viewChart') },
            { value: 'table', label: t('sim.chart.viewTable') },
          ]}
        />
        {stale ? (
          <Badge tone="warn" title={t('sim.stale.hint')}>
            {t('sim.stale.badge')}
          </Badge>
        ) : null}
      </div>
      <p className="text-xs text-fg-muted">
        {t('sim.chart.sampled', { ticks: result.ticks, points: charts[0]?.rows.length ?? 0 })}
      </p>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        {charts.map((c) => (
          <SimChart
            key={`${scope}.${c.id}`}
            chart={c}
            clockS={clockS}
            durationS={result.durationS}
            view={view}
          />
        ))}
      </div>
    </div>
  )
}
