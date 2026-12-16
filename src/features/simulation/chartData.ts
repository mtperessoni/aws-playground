import { ERROR_CAUSES, type ErrorCause, type NodeSeries, type SimulationResult } from './engine'
import { formatCompact, formatMs, formatPercent, formatRps } from './format'
import { t } from './i18n'

export type ValueFormat = 'rps' | 'ms' | 'percent' | 'count'

export interface SeriesDef {
  key: string
  label: string
  /** A CSS colour from the design tokens (`var(--cat-network)`). */
  color: string
  /** SVG dash pattern: identity never rides on colour alone. */
  dash?: string
  strokeWidth?: number
}

export type Row = { t: number } & Record<string, number>

export interface ChartModel {
  id: string
  title: string
  /** One sentence for the accessible name of the figure. */
  description: string
  format: ValueFormat
  stacked: boolean
  series: SeriesDef[]
  rows: Row[]
}

/**
 * Categorical series colours: the category tokens of the design system, which are verified for
 * contrast on both themes. Dash patterns repeat the identity for readers who cannot tell hues apart.
 */
export const SERIES_COLORS = [
  'var(--cat-network)',
  'var(--cat-compute)',
  'var(--cat-data)',
  'var(--cat-messaging)',
  'var(--cat-edge)',
  'var(--cat-containers)',
  'var(--cat-observability)',
] as const

export const SERIES_DASHES = [undefined, '7 3', '2 3', '8 3 2 3', '12 4', '1 4'] as const

export function seriesStyle(i: number): Pick<SeriesDef, 'color' | 'dash'> {
  return {
    color: SERIES_COLORS[i % SERIES_COLORS.length] as string,
    dash: SERIES_DASHES[Math.floor(i / SERIES_COLORS.length + (i % 3)) % SERIES_DASHES.length],
  }
}

/** One dash per series index inside a chart, whatever the colour. */
function styled(defs: Omit<SeriesDef, 'color' | 'dash'>[]): SeriesDef[] {
  return defs.map((d, i) => ({
    ...d,
    color: SERIES_COLORS[i % SERIES_COLORS.length] as string,
    dash: SERIES_DASHES[i % SERIES_DASHES.length],
  }))
}

type Agg = 'mean' | 'max'
interface Column {
  values: number[]
  agg: Agg
}
type Columns = Record<string, Column>

function causeLabel(c: ErrorCause): string {
  return t(`sim.cause.${c}`)
}

function columnsOf(result: SimulationResult, nodeId: string): Columns {
  const cols: Columns = {}
  const node: NodeSeries | undefined = nodeId === 'total' ? undefined : result.nodes[nodeId]
  const src = node ?? result.totals
  const offered = node ? node.arrival : result.totals.offered
  cols.offered = { values: offered, agg: 'mean' }
  cols.served = { values: src.served, agg: 'mean' }
  for (const c of ERROR_CAUSES) cols[`err.${c}`] = { values: src.errors[c], agg: 'mean' }
  cols.latMean = { values: src.latencyMean, agg: 'max' }
  cols.latP50 = { values: src.latencyP50, agg: 'max' }
  cols.latP95 = { values: src.latencyP95, agg: 'max' }
  cols.latP99 = { values: src.latencyP99, agg: 'max' }
  if (node) {
    cols.queue = { values: node.queue, agg: 'max' }
    cols.util = { values: node.utilisation.map((u) => u * 100), agg: 'max' }
    if (node.instances) {
      cols.instDesired = { values: node.instances.desired, agg: 'max' }
      cols.instServing = { values: node.instances.serving, agg: 'max' }
      cols.instPending = { values: node.instances.pending, agg: 'max' }
      cols.instWarming = { values: node.instances.warming, agg: 'max' }
    }
    for (const [name, values] of Object.entries(node.metrics)) {
      cols[`m.${name}`] = { values, agg: 'max' }
    }
    for (const [name, q] of Object.entries(node.quotas)) {
      cols[`q.${name}.limit`] = { values: q.limit, agg: 'mean' }
      cols[`q.${name}.used`] = { values: q.used, agg: 'mean' }
      cols[`q.${name}.throttled`] = { values: q.throttled, agg: 'mean' }
    }
  }
  return cols
}

/**
 * Reduce a run of any length to at most `maxPoints` rows (a 1M req/s run still has one value per
 * tick, so a 1-hour run has 3,600). Rates are averaged over a bucket; latency, queue length and
 * utilisation keep the bucket's peak so a spike is never smoothed away.
 */
export function sampleRows(
  time: number[],
  columns: Columns,
  keys: string[],
  maxPoints: number,
): Row[] {
  const n = time.length
  if (n === 0) return []
  const size = Math.max(1, Math.ceil(n / Math.max(1, maxPoints)))
  const rows: Row[] = []
  for (let start = 0; start < n; start += size) {
    const end = Math.min(n, start + size)
    const row = { t: time[end - 1] ?? 0 } as Row
    for (const key of keys) {
      const col = columns[key]
      if (!col) continue
      let acc = col.agg === 'max' ? Number.NEGATIVE_INFINITY : 0
      for (let i = start; i < end; i++) {
        const v = col.values[i] ?? 0
        acc = col.agg === 'max' ? Math.max(acc, v) : acc + v
      }
      row[key] = col.agg === 'max' ? acc : acc / (end - start)
    }
    rows.push(row)
  }
  return rows
}

export const CHART_POINTS = 240
export const TABLE_POINTS = 40

/** The charts for one component (or the end-to-end view), ready for the chart and the table. */
export function buildCharts(
  result: SimulationResult,
  nodeId: string,
  maxPoints = CHART_POINTS,
): ChartModel[] {
  const cols = columnsOf(result, nodeId)
  const node = nodeId === 'total' ? undefined : result.nodes[nodeId]
  const make = (
    id: string,
    title: string,
    description: string,
    format: ValueFormat,
    series: SeriesDef[],
    stacked = false,
  ): ChartModel => ({
    id,
    title,
    description,
    format,
    stacked,
    series,
    rows: sampleRows(
      result.time,
      cols,
      series.map((s) => s.key),
      maxPoints,
    ),
  })
  const scope = node ? node.name : t('sim.chart.endToEnd')
  const charts: ChartModel[] = [
    make(
      'throughput',
      t('sim.chart.throughput'),
      t('sim.chart.throughput.description', { scope }),
      'rps',
      styled([
        { key: 'offered', label: t('sim.series.offered') },
        { key: 'served', label: t('sim.series.served') },
      ]),
    ),
    make(
      'latency',
      t('sim.chart.latency'),
      t('sim.chart.latency.description', { scope }),
      'ms',
      styled([
        { key: 'latMean', label: t('sim.series.mean') },
        { key: 'latP50', label: 'p50' },
        { key: 'latP95', label: 'p95' },
        { key: 'latP99', label: 'p99' },
      ]),
    ),
    make(
      'errors',
      t('sim.chart.errors'),
      t('sim.chart.errors.description', { scope }),
      'rps',
      styled(ERROR_CAUSES.map((c) => ({ key: `err.${c}`, label: causeLabel(c) }))),
      true,
    ),
  ]
  const nodes = result.order.map((id) => result.nodes[id]).filter((n): n is NodeSeries => !!n)
  charts.push(utilisationChart(result, nodes, nodeId, maxPoints))
  if (node) {
    charts.push(
      make(
        'queue',
        t('sim.chart.queue'),
        t('sim.chart.queue.description', { scope }),
        'count',
        styled([{ key: 'queue', label: t('sim.series.queue') }]),
      ),
    )
    if (node.instances) {
      charts.push(
        make(
          'instances',
          t('sim.chart.instances'),
          t('sim.chart.instances.description', { scope }),
          'count',
          styled([
            { key: 'instDesired', label: t('sim.series.desired') },
            { key: 'instServing', label: t('sim.series.serving') },
            { key: 'instPending', label: t('sim.series.pending') },
            { key: 'instWarming', label: t('sim.series.warming') },
          ]),
        ),
      )
    }
    // REQ-007.6 to .10: a cluster or an ECS service exposes its pods and nodes as metrics.
    const has = (key: string) => key in node.metrics
    if (has('podsDesired')) {
      charts.push(
        make(
          'pods',
          t('sim.chart.pods'),
          t('sim.chart.pods.description', { scope }),
          'count',
          styled(
            [
              { key: 'm.podsDesired', label: t('sim.series.podsDesired') },
              { key: 'm.podsRunning', label: t('sim.series.podsRunning') },
              { key: 'm.podsReady', label: t('sim.series.podsReady') },
              { key: 'm.podsServing', label: t('sim.series.podsServing') },
            ].filter((d) => has(d.key.slice(2))),
          ),
        ),
        make(
          'pending',
          t('sim.chart.pending'),
          t('sim.chart.pending.description', { scope }),
          'count',
          styled(
            [
              { key: 'm.podsPending', label: t('sim.series.podsPending') },
              { key: 'm.podsStarting', label: t('sim.series.podsStarting') },
              { key: 'm.nodesReady', label: t('sim.series.nodesReady') },
              { key: 'm.nodesLaunching', label: t('sim.series.nodesLaunching') },
              { key: 'm.nodesFailed', label: t('sim.series.nodesFailed') },
            ].filter((d) => has(d.key.slice(2))),
          ),
        ),
      )
    }
    for (const name of Object.keys(node.quotas)) {
      charts.push(
        make(
          `quota.${name}`,
          t('sim.chart.quota', { name }),
          t('sim.chart.quota.description', { scope, name }),
          'rps',
          styled([
            { key: `q.${name}.limit`, label: t('sim.series.limit') },
            { key: `q.${name}.used`, label: t('sim.series.used') },
            { key: `q.${name}.throttled`, label: t('sim.series.throttled') },
          ]),
        ),
      )
    }
  }
  return charts
}

function utilisationChart(
  result: SimulationResult,
  nodes: NodeSeries[],
  selected: string,
  maxPoints: number,
): ChartModel {
  const cols: Columns = {}
  const series: SeriesDef[] = nodes.map((n, i) => {
    const key = `u.${n.id}`
    cols[key] = { values: n.utilisation.map((u) => u * 100), agg: 'max' }
    const style = seriesStyle(i)
    return {
      key,
      label: n.name || n.id,
      color: style.color,
      dash: style.dash,
      strokeWidth: n.id === selected ? 3 : 2,
    }
  })
  return {
    id: 'utilisation',
    title: t('sim.chart.utilisation'),
    description: t('sim.chart.utilisation.description'),
    format: 'percent',
    stacked: false,
    series,
    rows: sampleRows(
      result.time,
      cols,
      series.map((s) => s.key),
      maxPoints,
    ),
  }
}

/** Format a chart value by its unit. */
export function formatValue(format: ValueFormat, v: number): string {
  switch (format) {
    case 'rps':
      return formatRps(v)
    case 'ms':
      return formatMs(v)
    case 'percent':
      return formatPercent(v / 100)
    case 'count':
      return formatCompact(v)
  }
}

/** The row at or just before `clockS` (the value under the playback cursor). */
export function rowAt(rows: Row[], clockS: number): Row | undefined {
  let found: Row | undefined
  for (const r of rows) {
    if (r.t <= clockS + 1e-9) found = r
    else break
  }
  return found ?? rows[0]
}

/** Charts that put the baseline run and the current run on the same axes (REQ-004.14). */
export function buildCompareCharts(
  a: SimulationResult,
  b: SimulationResult,
  labels: { a: string; b: string },
  maxPoints = CHART_POINTS,
): ChartModel[] {
  const totalsOf = (r: SimulationResult): Columns => {
    const cols = columnsOf(r, 'total')
    const sum = r.totals.served.map((_, i) =>
      ERROR_CAUSES.reduce((s, c) => s + (r.totals.errors[c][i] ?? 0), 0),
    )
    cols.errAll = { values: sum, agg: 'mean' }
    return cols
  }
  const ca = totalsOf(a)
  const cb = totalsOf(b)
  const spec = (id: string, title: string, format: ValueFormat, key: string): ChartModel => {
    const series: SeriesDef[] = [
      { key: `a.${key}`, label: labels.a, ...seriesStyle(0) },
      { key: `b.${key}`, label: labels.b, ...seriesStyle(1) },
    ]
    const byT = new Map<number, Row>()
    const put = (rows: Row[], prefix: string) => {
      for (const r of rows) {
        const row = byT.get(r.t) ?? ({ t: r.t } as Row)
        row[`${prefix}.${key}`] = r[key] ?? 0
        byT.set(r.t, row)
      }
    }
    put(sampleRows(a.time, ca, [key], maxPoints), 'a')
    put(sampleRows(b.time, cb, [key], maxPoints), 'b')
    return {
      id,
      title,
      description: t('sim.compare.chartDescription', { title }),
      format,
      stacked: false,
      series,
      rows: [...byT.values()].sort((x, y) => x.t - y.t),
    }
  }
  return [
    spec('cmp-served', t('sim.compare.served'), 'rps', 'served'),
    spec('cmp-p99', t('sim.compare.p99'), 'ms', 'latP99'),
    spec('cmp-errors', t('sim.compare.errors'), 'rps', 'errAll'),
  ]
}

/** The components a chart can be scoped to, in the order traffic reaches them. */
export function chartScopes(result: SimulationResult): { id: string; name: string }[] {
  return [
    { id: 'total', name: t('sim.chart.endToEnd') },
    ...result.order.flatMap((id) => {
      const n = result.nodes[id]
      return n ? [{ id, name: n.name || n.id }] : []
    }),
  ]
}
