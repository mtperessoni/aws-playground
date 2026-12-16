import { act, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useOverlayStore } from '@/core/shell/overlayStore'
import { redo, undo, useDesignStore } from '@/core/store/designStore'
import { buildCharts } from '../chartData'
import { readProfile, type SimulationResult } from '../engine'
import { RunControls } from '../RunControls'
import { SimulationDriver } from '../SimulationDriver'
import { useSimStore } from '../store'
import { advance, haWeb, load, runAndWait, setup, single1M, teardown } from './testkit'

let engine: ReturnType<typeof setup>
beforeEach(() => {
  engine = setup()
})
afterEach(teardown)

async function runGolden() {
  load(single1M())
  await runAndWait()
}

describe('REQ-004.14 run state belongs to one design', () => {
  it('REQ-004.14 pin on design A, open design B, run: B is simulated with its own profile and seed', async () => {
    await runGolden()
    act(() => useSimStore.getState().pinBaseline())
    expect(useSimStore.getState().baseline).not.toBeNull()

    const b = {
      ...haWeb('Design B'),
      id: 'design-b',
      extensions: { simulation: { profile: { targetRps: 321, durationS: 30 }, seed: 77 } },
    }
    load(b)
    const s = useSimStore.getState()
    expect(s.baseline).toBeNull()
    expect(s.result).toBeNull()
    expect(s.report).toBeNull()
    expect(s.matchBaseline).toBe(true)
    expect(s.playback).toBeNull()
    expect(useOverlayStore.getState().nodes).toEqual({})

    await runAndWait()
    const { result } = useSimStore.getState()
    expect(result?.profile.targetRps).toBe(321)
    expect(result?.profile.durationS).toBe(30)
    expect(result?.seed).toBe(77)
    expect(result?.designId).toBe('design-b')
  })

  it('REQ-004.14 opening another design aborts a run in flight', async () => {
    engine.hold()
    load(single1M())
    const pending = useSimStore.getState().run()
    await waitFor(() => expect(useSimStore.getState().phase).toBe('running'))
    load({ ...haWeb(), id: 'design-b' })
    expect(useSimStore.getState().phase).toBe('idle')
    await act(async () => {
      engine.release()
      await pending
    })
    expect(useSimStore.getState().result).toBeNull()
  })

  it('REQ-004.14 an edit, undo and redo inside the same design keep the baseline and the results', async () => {
    await runGolden()
    act(() => useSimStore.getState().pinBaseline())
    act(() =>
      useDesignStore.getState().commit((d) => {
        d.name = 'Renamed'
      }),
    )
    expect(useSimStore.getState().baseline).not.toBeNull()
    expect(useSimStore.getState().result).not.toBeNull()
    act(() => undo())
    act(() => redo())
    expect(useSimStore.getState().baseline).not.toBeNull()
    expect(useSimStore.getState().result).not.toBeNull()
  })

  it('REQ-004.14 results of an edited design are marked as out of date, never shown as current', async () => {
    await runGolden()
    render(<RunControls />)
    act(() =>
      useDesignStore.getState().commit((d) => {
        d.extensions.simulation = { profile: { ...readProfile(d), targetRps: 5 } }
      }),
    )
    expect(screen.getByRole('button', { name: 'Resume' })).toBeDisabled()
    expect(useOverlayStore.getState().nodes).toEqual({})
    expect(useSimStore.getState().playback?.playing).toBe(false)
  })
})

describe('REQ-004.10 the run stops when the app goes away', () => {
  it('cancels a run in flight when the driver unmounts', async () => {
    engine.hold()
    load(single1M())
    const view = render(<SimulationDriver />)
    void useSimStore.getState().run()
    await waitFor(() => expect(useSimStore.getState().phase).toBe('running'))
    view.unmount()
    expect(useSimStore.getState().phase).toBe('idle')
    await act(async () => engine.release())
    expect(useSimStore.getState().result).toBeNull()
  })
})

describe('REQ-009.4 telemetry on the overlay', () => {
  const flow = {
    id: 'agent1',
    agentId: 'agent1',
    hostId: 'web',
    source: 'web',
    target: 'external:Datadog',
    destination: 'Datadog',
    mode: 'host',
    signals: ['metrics'],
    ships: true,
    kbPerS: [0, 46, 46, 46],
  }

  it('REQ-009.4 writes the virtual edges while playing and clears them on Stop', async () => {
    await runGolden()
    render(<SimulationDriver />)
    const base = useSimStore.getState().result as SimulationResult
    act(() => useSimStore.setState({ result: { ...base, telemetry: [flow] } }))
    advance(2_000)
    const edges = useOverlayStore.getState().virtualEdges
    expect(edges).toHaveLength(1)
    expect(edges[0]).toMatchObject({ kind: 'telemetry', source: 'web', target: 'external:Datadog' })
    expect(edges[0]?.label).toContain('Datadog')
    act(() => useSimStore.getState().stop())
    expect(useOverlayStore.getState().virtualEdges).toEqual([])
  })
})

describe('REQ-007.6 REQ-007.7 REQ-007.8 cluster series in the charts', () => {
  it('adds pod, pending-pod and node charts when a node exposes them as metrics', async () => {
    await runGolden()
    const base = useSimStore.getState().result as SimulationResult
    const web = base.nodes.web
    if (!web) throw new Error('no web node')
    const series = (v: number) => web.arrival.map(() => v)
    const cluster: SimulationResult = {
      ...base,
      nodes: {
        ...base.nodes,
        web: {
          ...web,
          metrics: {
            podsDesired: series(10),
            podsRunning: series(8),
            podsReady: series(7),
            podsServing: series(6),
            podsStarting: series(1),
            podsPending: series(2),
            nodesReady: series(3),
            nodesLaunching: series(1),
            nodesFailed: series(0),
          },
        },
      },
    }
    const charts = buildCharts(cluster, 'web')
    const pods = charts.find((c) => c.id === 'pods')
    const pending = charts.find((c) => c.id === 'pending')
    expect(pods?.series.map((s) => s.label)).toEqual(['Wanted', 'Running', 'Ready', 'Answering'])
    expect(pending?.series.map((s) => s.label)).toEqual([
      'Pending pods',
      'Starting pods',
      'Nodes ready',
      'Nodes launching',
      'Nodes failed',
    ])
    expect(pods?.rows[0]?.['m.podsDesired']).toBe(10)
    // a plain node has neither
    expect(buildCharts(base, 'web').some((c) => c.id === 'pods')).toBe(false)
  })
})
