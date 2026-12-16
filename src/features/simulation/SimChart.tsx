import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  cn,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/ui'
import { type ChartModel, formatValue, rowAt, type SeriesDef, TABLE_POINTS } from './chartData'
import { formatClock } from './format'
import { t } from './i18n'

const CHART_HEIGHT = 168

/** A short sample of a series line, so the legend repeats colour with the dash pattern. */
function Swatch({ series }: { series: SeriesDef }) {
  return (
    <svg width="24" height="8" viewBox="0 0 24 8" aria-hidden className="shrink-0">
      <line
        x1="1"
        x2="23"
        y1="4"
        y2="4"
        stroke={series.color}
        strokeWidth={3}
        strokeDasharray={series.dash}
        strokeLinecap="round"
      />
    </svg>
  )
}

export function ChartLegend({
  chart,
  clockS,
  showValues,
}: {
  chart: ChartModel
  clockS: number
  showValues: boolean
}) {
  const row = showValues ? rowAt(chart.rows, clockS) : undefined
  return (
    <ul
      className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-fg-muted"
      aria-label={t('sim.chart.legend')}
    >
      {chart.series.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5">
          <Swatch series={s} />
          <span className="text-fg">{s.label}</span>
          {row && row[s.key] !== undefined ? (
            <span className="font-mono tabular-nums">
              {formatValue(chart.format, row[s.key] ?? 0)}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

const AXIS = { fill: 'var(--fg-muted)', fontSize: 12 }
const TOOLTIP_STYLE = {
  background: 'var(--surface-raised)',
  border: '1px solid var(--border)',
  borderRadius: 'var(--radius-md)',
  color: 'var(--fg)',
  fontSize: 12,
}

function ChartCanvas({
  chart,
  clockS,
  durationS,
}: {
  chart: ChartModel
  clockS: number
  durationS: number
}) {
  const common = {
    data: chart.rows,
    margin: { top: 8, right: 12, bottom: 0, left: 0 },
    accessibilityLayer: false,
  }
  const axes = (
    <>
      <CartesianGrid stroke="var(--border)" strokeDasharray="2 4" vertical={false} />
      <XAxis
        dataKey="t"
        type="number"
        domain={[0, Math.max(1, durationS)]}
        allowDecimals={false}
        tickFormatter={(v: number) => formatClock(v)}
        tick={AXIS}
        stroke="var(--border-strong)"
        tickLine={false}
      />
      <YAxis
        width={64}
        tick={AXIS}
        stroke="var(--border-strong)"
        tickLine={false}
        allowDecimals
        tickFormatter={(v: number) => formatValue(chart.format, v)}
      />
      <Tooltip
        contentStyle={TOOLTIP_STYLE}
        labelFormatter={(v) => `${t('sim.chart.at')} ${formatClock(Number(v))}`}
        formatter={(v) => formatValue(chart.format, Number(v))}
        isAnimationActive={false}
      />
      <ReferenceLine x={clockS} stroke="var(--fg)" strokeWidth={1.5} ifOverflow="hidden" />
    </>
  )
  return (
    <ResponsiveContainer
      width="100%"
      height={CHART_HEIGHT}
      initialDimension={{ width: 480, height: CHART_HEIGHT }}
    >
      {chart.stacked ? (
        <AreaChart {...common}>
          {axes}
          {chart.series.map((s) => (
            <Area
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.label}
              stackId="stack"
              stroke={s.color}
              strokeWidth={2}
              strokeDasharray={s.dash}
              fill={s.color}
              fillOpacity={0.28}
              isAnimationActive={false}
            />
          ))}
        </AreaChart>
      ) : (
        <LineChart {...common}>
          {axes}
          {chart.series.map((s) => (
            <Line
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.label}
              stroke={s.color}
              strokeWidth={s.strokeWidth ?? 2}
              strokeDasharray={s.dash}
              dot={false}
              connectNulls
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      )}
    </ResponsiveContainer>
  )
}

/** The same numbers as the chart, as a table (the accessible alternative). */
export function ChartTable({ chart }: { chart: ChartModel }) {
  const step = Math.max(1, Math.ceil(chart.rows.length / TABLE_POINTS))
  const rows = chart.rows.filter((_, i) => i % step === step - 1 || i === chart.rows.length - 1)
  return (
    <Table wrapperClassName="max-h-44">
      <TableCaption className="caption-top text-left">
        {t('sim.chart.tableCaption', { title: chart.title, rows: rows.length })}
      </TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>{t('sim.chart.time')}</TableHead>
          {chart.series.map((s) => (
            <TableHead key={s.key} className="text-right">
              {s.label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.t}>
            <TableCell className="font-mono tabular-nums">{formatClock(r.t)}</TableCell>
            {chart.series.map((s) => (
              <TableCell key={s.key} className="text-right font-mono tabular-nums">
                {r[s.key] === undefined ? '-' : formatValue(chart.format, r[s.key] ?? 0)}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

export interface SimChartProps {
  chart: ChartModel
  clockS: number
  durationS: number
  view: 'chart' | 'table'
  className?: string
}

/** One time-series chart with its legend, a cursor at the playback clock, and a table view. */
export function SimChart({ chart, clockS, durationS, view, className }: SimChartProps) {
  return (
    <figure
      data-chart={chart.id}
      className={cn(
        'flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-surface-raised p-3',
        className,
      )}
    >
      <figcaption className="flex flex-col gap-1">
        <span className="text-sm font-semibold text-fg">{chart.title}</span>
        <ChartLegend chart={chart} clockS={clockS} showValues />
      </figcaption>
      {view === 'table' ? (
        <ChartTable chart={chart} />
      ) : (
        <div role="img" aria-label={chart.description}>
          <ChartCanvas chart={chart} clockS={clockS} durationS={durationS} />
        </div>
      )}
    </figure>
  )
}
