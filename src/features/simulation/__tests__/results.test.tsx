import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { useShellStore } from '@/core/shell/shellStore'
import { buildCharts, rowAt, sampleRows } from '../chartData'
import { ResultsPanel } from '../ResultsPanel'
import { useSimStore } from '../store'
import { haWeb, load, runAndWait, setup, single1M, teardown } from './testkit'

beforeEach(() => {
  setup()
})
afterEach(teardown)

async function runGolden() {
  load(single1M())
  await runAndWait()
}

describe('REQ-004.12 charts', () => {
  it('REQ-004.12 after a run the four charts render with data', async () => {
    await runGolden()
    render(<ResultsPanel />)
    for (const id of ['throughput', 'latency', 'errors', 'utilisation']) {
      const fig = document.querySelector(`[data-chart="${id}"]`)
      expect(fig, id).not.toBeNull()
      expect(fig?.querySelector('svg.recharts-surface, svg')).not.toBeNull()
    }
    expect(
      screen.getByRole('img', { name: /requests offered and served per second/ }),
    ).toBeVisible()
    expect(screen.getByRole('img', { name: /mean, p50, p95 and p99 latency/ })).toBeVisible()
    expect(screen.getByRole('img', { name: /split by cause/ })).toBeVisible()
  })

  it('REQ-004.12 the legend names every series with text, not colour alone', async () => {
    await runGolden()
    render(<ResultsPanel />)
    const latency = document.querySelector('[data-chart="latency"]') as HTMLElement
    for (const name of ['Mean', 'p50', 'p95', 'p99']) {
      expect(within(latency).getByText(name)).toBeInTheDocument()
    }
    const errors = document.querySelector('[data-chart="errors"]') as HTMLElement
    for (const name of ['5xx errors', '429 throttled', 'Timeouts', 'Blocked path']) {
      expect(within(errors).getByText(name)).toBeInTheDocument()
    }
  })

  it('REQ-004.12 a table view gives the same numbers as text', async () => {
    await runGolden()
    render(<ResultsPanel />)
    await userEvent.setup().click(screen.getByRole('radio', { name: 'Data tables' }))
    const table = screen.getByRole('table', { name: /Latency, \d+ rows/ })
    expect(within(table).getByRole('columnheader', { name: 'p99' })).toBeInTheDocument()
    expect(within(table).getAllByRole('row').length).toBeGreaterThan(5)
    expect(screen.queryByRole('img', { name: /mean, p50, p95 and p99 latency/ })).toBeNull()
  })

  it('REQ-004.12 the legend shows the values under the playback cursor, and the slider seeks', async () => {
    await runGolden()
    render(<ResultsPanel />)
    const thr = () => document.querySelector('[data-chart="throughput"]') as HTMLElement
    act(() => useSimStore.getState().seek(60))
    expect(screen.getByText(/1:00 \/ 2:00/)).toBeInTheDocument()
    expect(
      within(thr()).getAllByText(/^(9\d\d K|1 M) req\/s$/, { selector: 'span' }).length,
    ).toBeGreaterThan(0)
    act(() => useSimStore.getState().seek(0))
    expect(screen.getByText(/0:00 \/ 2:00/)).toBeInTheDocument()
  })

  it('REQ-004.12 scopes the charts to a component and adds its queue', async () => {
    await runGolden()
    render(<ResultsPanel />)
    expect(document.querySelector('[data-chart="queue"]')).toBeNull()
    act(() => useSimStore.getState().setChartNode('web'))
    await waitFor(() => expect(document.querySelector('[data-chart="queue"]')).not.toBeNull())
    expect(screen.getByRole('img', { name: /requests waiting over time, web/ })).toBeVisible()
  })

  it('REQ-004.12 follows the canvas selection', async () => {
    await runGolden()
    render(<ResultsPanel />)
    const { SimulationDriver } = await import('../SimulationDriver')
    render(<SimulationDriver />)
    act(() => useSelectionStore.getState().select({ nodeIds: ['web'] }))
    expect(useSimStore.getState().chartNodeId).toBe('web')
  })

  it('REQ-004.12 an ASG gets an instances chart', async () => {
    load(haWeb())
    await runAndWait()
    act(() => useSimStore.getState().setChartNode('asg'))
    render(<ResultsPanel />)
    await waitFor(() => expect(document.querySelector('[data-chart="instances"]')).not.toBeNull())
  })

  it('samples a long run into at most the requested points, keeping the peaks', () => {
    const n = 3600
    const time = Array.from({ length: n }, (_, i) => i + 1)
    const lat = Array.from({ length: n }, (_, i) => (i === 1000 ? 900 : 5))
    const rate = Array.from({ length: n }, () => 1_000_000)
    const rows = sampleRows(
      time,
      { lat: { values: lat, agg: 'max' }, rate: { values: rate, agg: 'mean' } },
      ['lat', 'rate'],
      240,
    )
    expect(rows.length).toBeLessThanOrEqual(240)
    expect(Math.max(...rows.map((r) => r.lat ?? 0))).toBe(900)
    expect(rows.every((r) => r.rate === 1_000_000)).toBe(true)
    expect(rowAt(rows, 0)?.t).toBe(rows[0]?.t)
    expect(rowAt(rows, 1e9)?.t).toBe(time[n - 1])
  })

  it('a 1M req/s run plots the sampled series', async () => {
    await runGolden()
    const result = useSimStore.getState().result
    expect(result).not.toBeNull()
    if (!result) return
    const charts = buildCharts(result, 'total', 30)
    expect(charts[0]?.rows.length).toBeLessThanOrEqual(30)
    expect(Math.max(...(charts[0]?.rows.map((r) => r.offered ?? 0) ?? []))).toBeGreaterThan(900_000)
  })
})

describe('REQ-004.13 first-failure report', () => {
  it('REQ-004.13 names the EC2, when, why, with its lesson, and focuses the node', async () => {
    await runGolden()
    render(<ResultsPanel />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'First failure' }))
    const card = screen.getByTestId('first-failure')
    expect(within(card).getByRole('heading', { name: 'web' })).toBeInTheDocument()
    expect(card).toHaveTextContent(/Failed first at 0:0\d of simulated time/)
    expect(card).toHaveTextContent('CPU at 100 %')
    expect(card).toHaveTextContent('queue grew')
    expect(card).toHaveTextContent('timed out')
    expect(card).toHaveTextContent('Timeouts')
    await user.click(within(card).getByRole('button', { name: 'Open lesson' }))
    expect(useShellStore.getState().lesson?.lessonId).toBe('ec2')
    await user.click(within(card).getByRole('button', { name: 'Show on canvas' }))
    expect(useSelectionStore.getState().focusNodeId).toBe('web')
  })

  it('REQ-004.13 splits the lost requests by cause and lists each component', async () => {
    await runGolden()
    render(<ResultsPanel />)
    await userEvent.setup().click(screen.getByRole('tab', { name: 'First failure' }))
    const causes = screen.getByRole('table', { name: 'Failed requests by cause' })
    expect(within(causes).getByText('Timeouts').closest('tr')).toHaveAttribute(
      'data-cause',
      'timeout',
    )
    expect(within(causes).getAllByRole('row')).toHaveLength(6)
    const nodes = screen.getByRole('table', { name: /Each component/ })
    await userEvent.setup().click(within(nodes).getByRole('button', { name: 'web' }))
    expect(useSelectionStore.getState().focusNodeId).toBe('web')
    expect(screen.getByText('Failed', { selector: 'span' })).toBeInTheDocument()
  })

  it('says so when nothing fails', async () => {
    const { singleEc2 } = await import('./testkit')
    load(singleEc2({}, { targetRps: 10, durationS: 20, work: { cpuMs: 20 } }))
    await runAndWait()
    render(<ResultsPanel />)
    await userEvent.setup().click(screen.getByRole('tab', { name: 'First failure' }))
    expect(screen.getByText('Nothing failed')).toBeInTheDocument()
  })
})

describe('REQ-004.14 compare', () => {
  it('REQ-004.14 pin the single EC2, run the HA web design, read two reports side by side', async () => {
    const user = userEvent.setup()
    await runGolden()
    render(<ResultsPanel />)
    await user.click(screen.getByRole('tab', { name: 'Compare' }))
    expect(screen.getByText('Compare two designs under the same load')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Pin this run as baseline' }))
    expect(screen.getByTestId('baseline-badge')).toHaveTextContent('Baseline: Single EC2')
    expect(screen.getByText('Baseline pinned')).toBeInTheDocument()

    load(haWeb())
    await runAndWait()
    await user.click(screen.getByRole('tab', { name: /Compare/ }))
    expect(useSimStore.getState().result?.seed).toBe(useSimStore.getState().baseline?.result.seed)
    const table = screen.getByTestId('compare-table')
    expect(within(table).getByRole('columnheader', { name: 'Baseline: Single EC2' })).toBeVisible()
    expect(within(table).getByRole('columnheader', { name: 'Current: HA web' })).toBeVisible()
    expect(within(table).getByText(/^web at /)).toBeInTheDocument()
    // two reports, one per run
    expect(screen.getAllByTestId('first-failure').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByRole('region', { name: 'Baseline: Single EC2' })).toBeVisible()
    expect(screen.getByRole('region', { name: 'Current: HA web' })).toBeVisible()
    expect(screen.getByText('The current design held up better')).toBeInTheDocument()
    expect(document.querySelector('[data-chart="cmp-served"]')).not.toBeNull()
    expect(document.querySelector('[data-chart="cmp-p99"]')).not.toBeNull()
  })

  it('REQ-004.14 runs the second design with the baseline profile and seed', async () => {
    await runGolden()
    act(() => useSimStore.getState().pinBaseline())
    load({ ...haWeb(), extensions: {} })
    await runAndWait()
    const { result, baseline } = useSimStore.getState()
    expect(result?.profile).toEqual(baseline?.result.profile)
    expect(result?.seed).toBe(baseline?.result.seed)
    render(<ResultsPanel />)
    await userEvent.setup().click(screen.getByRole('tab', { name: /Compare/ }))
    expect(screen.queryByText('The runs used different conditions')).toBeNull()
  })

  it('REQ-004.14 clears the baseline', async () => {
    await runGolden()
    render(<ResultsPanel />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'Compare' }))
    await user.click(screen.getByRole('button', { name: 'Pin this run as baseline' }))
    await user.click(screen.getByRole('button', { name: 'Clear baseline' }))
    expect(useSimStore.getState().baseline).toBeNull()
    expect(screen.getByText('Compare two designs under the same load')).toBeInTheDocument()
  })
})

describe('REQ-004.15 assumptions panel', () => {
  it('REQ-004.15 lists every constant with its source URL or an Assumed badge, and filters', async () => {
    await runGolden()
    render(<ResultsPanel />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'Assumptions' }))
    const report = useSimStore.getState().report
    const total = report?.assumptions.length ?? 0
    expect(total).toBeGreaterThan(3)
    const table = screen.getByRole('table', { name: 'Constants used by the last run' })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(total)
    for (const row of rows) {
      const cited = within(row).queryByText('Cited')
      const assumed = within(row).queryByText('Assumed')
      expect(Boolean(cited) !== Boolean(assumed)).toBe(true)
      if (cited)
        expect(within(row).getByRole('link')).toHaveAttribute(
          'href',
          expect.stringContaining('http'),
        )
    }
    await user.click(screen.getByRole('radio', { name: 'Assumed' }))
    const assumedRows = within(table).getAllByRole('row').slice(1)
    expect(assumedRows.length).toBeLessThan(total)
    expect(assumedRows.every((r) => r.getAttribute('data-assumed') === 'true')).toBe(true)
    await user.click(screen.getByRole('radio', { name: 'All' }))
    await user.type(screen.getByRole('searchbox', { name: 'Search constants' }), 'zzzz-nothing')
    expect(screen.getByText('No constant matches.')).toBeInTheDocument()
  })

  it('shows an empty state before the first run', () => {
    render(<ResultsPanel />)
    const user = userEvent.setup()
    return user.click(screen.getByRole('tab', { name: 'Assumptions' })).then(() => {
      expect(screen.getByText('No constants yet')).toBeInTheDocument()
    })
  })
})
