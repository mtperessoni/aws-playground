import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDesign } from '@/core/design/design'
import { useOverlayStore } from '@/core/shell/overlayStore'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { useShellStore } from '@/core/shell/shellStore'
import { useDesignStore } from '@/core/store/designStore'
import { setEngine } from '../engine'
import { LoadPanel } from '../LoadPanel'
import { RunControls } from '../RunControls'
import { SimulationDriver } from '../SimulationDriver'
import { useSimStore } from '../store'
import {
  advance,
  load,
  makeDesign,
  privateNetwork,
  runAndWait,
  setup,
  single1M,
  singleEc2,
  teardown,
} from './testkit'

let engine: ReturnType<typeof setup>
beforeEach(() => {
  engine = setup()
})
afterEach(teardown)

function Harness() {
  return (
    <>
      <RunControls />
      <LoadPanel />
      <SimulationDriver />
    </>
  )
}

const clock = () => screen.getByRole('timer', { name: 'Simulation clock' })

describe('REQ-004.2 refusal messages', () => {
  it('REQ-004.2 refuses a private-only design, names what is missing and links the lesson', async () => {
    privateNetwork()
    load(singleEc2())
    render(<Harness />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Run' }))
    const refusal = await screen.findByTestId('refusal')
    expect(refusal).toHaveTextContent('This design cannot run yet')
    expect(refusal).toHaveTextContent('No entry point is reachable from the internet')
    expect(refusal).toHaveTextContent(
      'web is in a private subnet (pub) with no route to an internet gateway',
    )
    expect(refusal).toHaveTextContent('a private subnet is unreachable from outside')
    expect(useSimStore.getState().result).toBeNull()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open lesson' }))
    expect(useShellStore.getState().lesson).toEqual({
      lessonId: 'internet-gateway',
      section: 'what-it-is',
    })
  })

  it('REQ-004.2 refuses a design with no Clients, and opens the load panel', async () => {
    load(makeDesign([['web', 'ec2']], []))
    render(<Harness />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Run' }))
    expect(await screen.findByTestId('refusal')).toHaveTextContent('There is no Clients component')
    expect(useShellStore.getState().openPanels.right).toBe('load')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open lesson' }))
    expect(useShellStore.getState().lesson?.lessonId).toBe('clients')
  })

  it('REQ-004.2 the refusal can focus the node that needs a connection', async () => {
    load(
      makeDesign(
        [
          ['clients', 'clients'],
          ['web', 'ec2'],
        ],
        [],
      ),
    )
    render(<Harness />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Run' }))
    await screen.findByTestId('refusal')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Show on canvas' }))
    expect(useSelectionStore.getState().focusNodeId).toBe('clients')
  })

  it('clears the refusal when the design changes', async () => {
    load(makeDesign([['web', 'ec2']], []))
    render(<Harness />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Run' }))
    await screen.findByTestId('refusal')
    load(createDesign('Other'))
    await waitFor(() => expect(screen.queryByTestId('refusal')).toBeNull())
  })
})

describe('REQ-004.10 playback', () => {
  it('REQ-004.10 pause at 30 s, step once: the clock advances by one tick', async () => {
    load(single1M())
    render(<Harness />)
    expect(clock()).toHaveTextContent('0:00 / 0:00')
    expect(screen.getByRole('button', { name: 'Resume' })).toBeDisabled()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Run' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Pause' })).toBeEnabled())
    expect(clock()).toHaveTextContent('0:00 / 2:00')
    advance(30_000)
    expect(clock()).toHaveTextContent('0:30 / 2:00')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Pause' }))
    expect(useSimStore.getState().playback?.playing).toBe(false)
    advance(5_000)
    expect(clock()).toHaveTextContent('0:30 / 2:00')
    await user.click(screen.getByRole('button', { name: 'Step one tick' }))
    expect(clock()).toHaveTextContent('0:31 / 2:00')
    await user.click(screen.getByRole('button', { name: 'Resume' }))
    expect(useSimStore.getState().playback?.playing).toBe(true)
    advance(2_000)
    expect(clock()).toHaveTextContent('0:33 / 2:00')
  })

  it('REQ-004.10 plays at 1x to 60x', async () => {
    load(single1M())
    render(<Harness />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Run' }))
    await waitFor(() => expect(useSimStore.getState().playback).not.toBeNull())
    act(() => useSimStore.getState().setSpeed(10))
    advance(1_000)
    expect(clock()).toHaveTextContent('0:10 / 2:00')
    act(() => useSimStore.getState().setSpeed(60))
    advance(1_000)
    expect(clock()).toHaveTextContent('1:10 / 2:00')
    expect(screen.getByRole('combobox', { name: 'Playback speed' })).toHaveTextContent('60×')
    act(() => useSimStore.getState().setSpeed(500))
    expect(useSimStore.getState().playback?.speed).toBe(60)
  })

  it('REQ-004.10 replays a finished run and stops back to the start', async () => {
    load(single1M())
    render(<Harness />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Run' }))
    await waitFor(() => expect(useSimStore.getState().playback).not.toBeNull())
    act(() => useSimStore.getState().setSpeed(60))
    advance(5_000)
    expect(useSimStore.getState().playback?.finished).toBe(true)
    expect(screen.getByRole('button', { name: 'Step one tick' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Replay' }))
    expect(useSimStore.getState().playback?.playing).toBe(true)
    expect(clock()).toHaveTextContent('0:00 / 2:00')
    advance(3_000)
    await user.click(screen.getByRole('button', { name: 'Stop' }))
    expect(clock()).toHaveTextContent('0:00 / 2:00')
    expect(useSimStore.getState().playback?.playing).toBe(false)
  })

  it('drives the clock from the animation frame while a run plays', async () => {
    load(single1M())
    render(<Harness />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Run' }))
    await waitFor(() => expect(useSimStore.getState().playback?.playing).toBe(true))
    act(() => useSimStore.getState().setSpeed(60))
    await waitFor(() => expect(useSimStore.getState().playback?.position).toBeGreaterThan(0), {
      timeout: 3000,
    })
  })
})

describe('run progress and cancel', () => {
  it('shows progress while the run computes and drops it on cancel', async () => {
    engine.hold()
    load(single1M())
    render(<Harness />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Run' }))
    expect(await screen.findByRole('progressbar', { name: 'Simulation progress' })).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent('Running the simulation')
    expect(screen.getByRole('button', { name: 'Run' })).toHaveAttribute('aria-busy', 'true')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByTestId('run-progress')).toBeNull()
    await act(async () => {
      engine.release()
    })
    expect(useSimStore.getState().result).toBeNull()
    expect(useSimStore.getState().phase).toBe('idle')
  })

  it('shows an engine error in the panel', async () => {
    setEngine({
      ...engine,
      run: async () => {
        throw new Error('The engine fell over')
      },
    })
    load(single1M())
    render(<Harness />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Run' }))
    expect(await screen.findByText('The engine fell over')).toBeInTheDocument()
    expect(screen.getByText('The simulation stopped with an error')).toBeInTheDocument()
  })
})

describe('REQ-004.11 overlay driver', () => {
  it('REQ-004.11 paints the EC2 as failing while the golden run plays', async () => {
    load(single1M())
    render(<Harness />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Run' }))
    await waitFor(() => expect(useSimStore.getState().playback).not.toBeNull())
    expect(useOverlayStore.getState().nodes).toEqual({})
    advance(5_000)
    const { nodes, edges } = useOverlayStore.getState()
    expect(nodes.web?.status).toBe('fail')
    expect(nodes.web?.utilization).toBeGreaterThan(0.95)
    expect(nodes.web?.badge).toBe('Timing out')
    const edge = Object.values(edges)[0]
    expect(edge?.animated).toBe(true)
    expect(edge?.label).toMatch(/req\/s$/)
    expect(edge?.rps).toBeGreaterThan(1000)
  })

  it('REQ-004.11 badges a warm node with its utilisation and a healthy one as ok', async () => {
    load(singleEc2({}, { targetRps: 80, durationS: 30, work: { cpuMs: 20 } }))
    render(<Harness />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Run' }))
    await waitFor(() => expect(useSimStore.getState().playback).not.toBeNull())
    advance(10_000)
    const web = useOverlayStore.getState().nodes.web
    expect(web?.status).toBe('warn')
    expect(web?.badge).toMatch(/^\d+ % CPU$/)
    expect(web?.utilization).toBeGreaterThan(0.7)
  })

  it('REQ-004.11 badges a throttling gateway as Throttled', async () => {
    load(
      makeDesign(
        [
          ['clients', 'clients'],
          ['gw', 'api-gateway'],
          ['fn', 'lambda', { memoryMB: 1769 }],
        ],
        [
          ['clients', 'gw'],
          ['gw', 'fn'],
        ],
        { shape: 'constant', targetRps: 1_000_000, durationS: 30, work: { cpuMs: 20 } },
      ),
    )
    render(<Harness />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Run' }))
    await waitFor(() => expect(useSimStore.getState().playback).not.toBeNull())
    advance(5_000)
    expect(useOverlayStore.getState().nodes.gw?.badge).toBe('Throttled')
    expect(useOverlayStore.getState().nodes.gw?.status).toBe('fail')
  })

  it('REQ-004.11 clears the overlay on Stop', async () => {
    load(single1M())
    render(<Harness />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Run' }))
    await waitFor(() => expect(useSimStore.getState().playback).not.toBeNull())
    advance(3_000)
    expect(Object.keys(useOverlayStore.getState().nodes)).toContain('web')
    await user.click(screen.getByRole('button', { name: 'Stop' }))
    expect(useOverlayStore.getState().nodes).toEqual({})
    expect(useOverlayStore.getState().edges).toEqual({})
  })

  it('REQ-004.11 clears the overlay when the design changes and ignores a stale run', async () => {
    load(single1M())
    render(<Harness />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Run' }))
    await waitFor(() => expect(useSimStore.getState().playback).not.toBeNull())
    advance(3_000)
    expect(Object.keys(useOverlayStore.getState().nodes)).toContain('web')
    act(() =>
      useDesignStore.getState().commit((d) => {
        d.name = 'Renamed'
      }),
    )
    expect(useOverlayStore.getState().nodes).toEqual({})
    expect(useSimStore.getState().playback?.playing).toBe(false)
    expect(screen.getByRole('button', { name: 'Resume' })).toBeDisabled()
    expect(screen.getByTestId('last-run')).toHaveTextContent('Design changed')
    // The learner can still run the changed design.
    await user.click(screen.getByRole('button', { name: 'Run' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Pause' })).toBeEnabled())
    advance(2_000)
    expect(Object.keys(useOverlayStore.getState().nodes)).toContain('web')
  })

  it('REQ-004.11 restricts the load to the picked entry point', async () => {
    const design = makeDesign(
      [
        ['region', 'region'],
        ['vpc', 'vpc', {}, 'region'],
        ['pub', 'subnet', {}, 'vpc'],
        ['clients', 'clients'],
        ['a', 'ec2', { publicIp: true }, 'pub'],
        ['b', 'ec2', { publicIp: true }, 'pub'],
      ],
      [
        ['clients', 'a'],
        ['clients', 'b'],
      ],
      { targetRps: 100, durationS: 10 },
    )
    load({
      ...design,
      extensions: {
        simulation: { ...(design.extensions.simulation as object), entryNodeId: 'b' },
      },
    })
    await runAndWait()
    const result = useSimStore.getState().result
    expect(result).not.toBeNull()
    expect(Object.keys(result?.nodes ?? {})).toContain('b')
    expect(Object.keys(result?.nodes ?? {})).not.toContain('a')
  })
})
