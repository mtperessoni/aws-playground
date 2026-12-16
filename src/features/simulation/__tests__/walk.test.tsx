import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useOverlayStore } from '@/core/shell/overlayStore'
import { useDesignStore } from '@/core/store/designStore'
import { HOP_MS } from '../overlay'
import { RunControls } from '../RunControls'
import { SimulationDriver } from '../SimulationDriver'
import { DEFAULT_SPEED, useSimStore } from '../store'
import { advance, haWeb, load, setup, teardown } from './testkit'

beforeEach(() => {
  setup()
  // The testkit turns the walk off for the playback tests; these are about the walk.
  act(() => useSimStore.setState({ pathWalk: true }))
})
afterEach(teardown)

function Harness() {
  return (
    <>
      <RunControls />
      <SimulationDriver />
    </>
  )
}

const clock = () => screen.getByRole('timer', { name: 'Simulation clock' })

async function runHaWeb() {
  load(haWeb())
  render(<Harness />)
  await userEvent.setup().click(screen.getByRole('button', { name: 'Run' }))
  await waitFor(() => expect(useSimStore.getState().walk).not.toBeNull())
}

describe('REQ-004.10 defaults of a new session', () => {
  it('plays at 10x and walks the path first', () => {
    act(() => useSimStore.getState().reset())
    expect(useSimStore.getState().speed).toBe(DEFAULT_SPEED)
    expect(DEFAULT_SPEED).toBe(10)
    expect(useSimStore.getState().pathWalk).toBe(true)
  })
})

describe('REQ-004.11 the path walk before the load', () => {
  it('lights the path one hop at a time, then starts the load', async () => {
    await runHaWeb()
    // Step 0: the clients are lit and the dot leaves for the load balancer.
    expect(useSimStore.getState().walk).toMatchObject({ step: 0, steps: 3 })
    expect(useSimStore.getState().playback?.playing).toBe(false)
    expect(useOverlayStore.getState().nodes).toEqual({ clients: { status: 'ok', traced: true } })
    expect(useOverlayStore.getState().edges).toEqual({
      e0_clients_lb: { pulse: true, animated: false },
    })
    expect(clock()).toHaveTextContent('0:00 / 2:00')

    advance(HOP_MS)
    expect(Object.keys(useOverlayStore.getState().nodes).sort()).toEqual(['clients', 'lb'])
    expect(Object.keys(useOverlayStore.getState().edges)).toEqual(['e1_lb_asg'])

    advance(HOP_MS)
    expect(Object.keys(useOverlayStore.getState().nodes).sort()).toEqual(['asg', 'clients', 'lb'])
    expect(useOverlayStore.getState().edges).toEqual({})
    expect(clock()).toHaveTextContent('0:00 / 2:00')

    // The last hop ends the walk: the load starts and the overlay shows the run.
    advance(HOP_MS)
    expect(useSimStore.getState().walk).toBeNull()
    expect(useSimStore.getState().playback?.playing).toBe(true)
    advance(1_000)
    expect(clock()).toHaveTextContent('0:01 / 2:00')
    expect(useOverlayStore.getState().nodes.asg?.traced).toBeUndefined()
    expect(useOverlayStore.getState().edges.e1_lb_asg?.particles).toBeDefined()
  })

  it('can be skipped from the run controls', async () => {
    await runHaWeb()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Skip the path walk' }))
    expect(useSimStore.getState().walk).toBeNull()
    expect(useSimStore.getState().playback?.playing).toBe(true)
    expect(screen.getByRole('button', { name: 'Pause' })).toBeEnabled()
  })

  it('Stop ends the walk and clears the canvas', async () => {
    await runHaWeb()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Stop' }))
    expect(useSimStore.getState().walk).toBeNull()
    expect(useOverlayStore.getState().nodes).toEqual({})
    advance(5 * HOP_MS)
    expect(useSimStore.getState().playback?.playing).toBe(false)
  })

  it('Step during the walk ends it and shows the first tick, paused', async () => {
    await runHaWeb()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Step one tick' }))
    expect(useSimStore.getState().walk).toBeNull()
    expect(clock()).toHaveTextContent('0:01 / 2:00')
    expect(useSimStore.getState().playback?.playing).toBe(false)
    expect(Object.values(useOverlayStore.getState().nodes).some((n) => n.traced)).toBe(false)
    expect(useOverlayStore.getState().paused).toBe(true)
  })

  it('Seek during the walk ends it and jumps there', async () => {
    await runHaWeb()
    act(() => useSimStore.getState().seek(30))
    expect(useSimStore.getState().walk).toBeNull()
    expect(clock()).toHaveTextContent('0:30 / 2:00')
    expect(useOverlayStore.getState().nodes.lb?.traced).toBeUndefined()
    expect(useOverlayStore.getState().nodes.lb?.status).toBeDefined()
  })

  it('an edit during the walk ends it and clears the canvas; the old load never starts', async () => {
    await runHaWeb()
    act(() =>
      useDesignStore.getState().commit((d) => {
        d.name = 'Renamed'
      }),
    )
    expect(useSimStore.getState().walk).toBeNull()
    expect(useOverlayStore.getState().nodes).toEqual({})
    advance(10 * HOP_MS)
    expect(useSimStore.getState().playback?.playing).toBe(false)
    expect(useOverlayStore.getState().nodes).toEqual({})
  })

  it('Run during the walk starts a fresh walk for the new run', async () => {
    await runHaWeb()
    advance(HOP_MS)
    const first = useSimStore.getState().result
    expect(useSimStore.getState().walk?.step).toBe(1)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Run' }))
    await waitFor(() => expect(useSimStore.getState().result).not.toBe(first))
    expect(useSimStore.getState().walk?.step).toBe(0)
    expect(useOverlayStore.getState().nodes).toEqual({ clients: { status: 'ok', traced: true } })
  })

  it('pausing the load tells the canvas to hold the picture still', async () => {
    await runHaWeb()
    advance(3 * HOP_MS)
    advance(1_000)
    expect(useOverlayStore.getState().paused).toBe(false)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Pause' }))
    expect(useOverlayStore.getState().paused).toBe(true)
  })

  it('does not run when the walk is off', async () => {
    act(() => useSimStore.setState({ pathWalk: false }))
    load(haWeb())
    render(<Harness />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Run' }))
    await waitFor(() => expect(useSimStore.getState().playback?.playing).toBe(true))
    expect(useSimStore.getState().walk).toBeNull()
  })
})
