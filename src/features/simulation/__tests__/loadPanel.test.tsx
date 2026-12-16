import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { redo, undo, useDesignStore } from '@/core/store/designStore'
import { readExtension, readProfile, readSettings } from '../engine'
import { LoadPanel } from '../LoadPanel'
import { load, setup, singleEc2, teardown, undoDepth } from './testkit'

beforeEach(() => {
  setup()
})
afterEach(teardown)

const stored = () => readProfile(useDesignStore.getState().design)

async function type(name: string, value: string) {
  const user = userEvent.setup()
  const input = screen.getByRole('spinbutton', { name })
  await user.clear(input)
  await user.type(input, value)
  await user.tab()
}

describe('REQ-004.1 the load panel stores the profile with the design', () => {
  it('REQ-004.1 sets the target request rate, stored in the run config', async () => {
    render(<LoadPanel />)
    await type('Target request rate', '2500000')
    expect(stored().targetRps).toBe(2_500_000)
    expect(readExtension(useDesignStore.getState().design).profile).toMatchObject({
      targetRps: 2_500_000,
    })
    expect(screen.getByText(/That is 2.5 M req\/s/)).toBeInTheDocument()
  })

  it('REQ-004.1 offers presets up to 10 M req/s', async () => {
    render(<LoadPanel />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Set the target to 1 M req/s' }))
    expect(stored().targetRps).toBe(1_000_000)
    await user.click(screen.getByRole('button', { name: 'Set the target to 10 M req/s' }))
    expect(stored().targetRps).toBe(10_000_000)
  })

  it('REQ-004.1 sets the shape and shows the fields that shape needs', async () => {
    render(<LoadPanel />)
    const user = userEvent.setup()
    const shape = screen.getByRole('radiogroup', { name: 'Shape' })
    expect(screen.queryByRole('spinbutton', { name: 'Ramp-up time' })).toBeNull()
    await user.click(within(shape).getByRole('radio', { name: 'Ramp' }))
    expect(stored().shape).toBe('ramp')
    await type('Ramp-up time', '90')
    expect(stored().rampS).toBe(90)
    await user.click(within(shape).getByRole('radio', { name: 'Spike' }))
    expect(stored().shape).toBe('spike')
    await type('Base rate outside the spike', '25')
    expect(stored().spike.baseFraction).toBeCloseTo(0.25)
    await type('Spike starts at', '20')
    expect(stored().spike.startS).toBe(20)
    await type('Spike lasts', '15')
    expect(stored().spike.lengthS).toBe(15)
    await user.click(within(shape).getByRole('radio', { name: 'Constant' }))
    expect(stored().shape).toBe('constant')
  })

  it('REQ-004.1 sets the duration', async () => {
    render(<LoadPanel />)
    await type('Duration', '300')
    expect(stored().durationS).toBe(300)
    expect(screen.getByText(/The run lasts 5 min/)).toBeInTheDocument()
  })

  it('REQ-004.21 sets the work of one request: mix, payload, CPU, queries, cache', async () => {
    render(<LoadPanel />)
    await type('Reads', '60')
    await type('Payload size', '8')
    await type('CPU time', '35')
    await type('Database queries', '4')
    await type('Time per query', '7')
    await type('Cache hit ratio', '40')
    expect(stored().work).toEqual({
      readRatio: 0.6,
      payloadKB: 8,
      cpuMs: 35,
      dbQueries: 4,
      dbQueryMs: 7,
      cacheHitRatio: 0.4,
    })
  })

  it('REQ-004.1 each edit is one undo step, and undo and redo restore the value', async () => {
    render(<LoadPanel />)
    const before = undoDepth()
    await type('Target request rate', '5000')
    expect(undoDepth()).toBe(before + 1)
    await type('Duration', '90')
    expect(undoDepth()).toBe(before + 2)
    undo()
    expect(stored().durationS).toBe(600)
    expect(stored().targetRps).toBe(5000)
    undo()
    expect(stored().targetRps).toBe(1000)
    redo()
    expect(stored().targetRps).toBe(5000)
  })

  it('does not add an undo step when the value did not change', async () => {
    render(<LoadPanel />)
    await type('Target request rate', '5000')
    const depth = undoDepth()
    await type('Target request rate', '5000')
    expect(undoDepth()).toBe(depth)
  })

  it('REQ-004.1 refuses a rate outside 1 to 10,000,000 with a message and stores nothing', async () => {
    render(<LoadPanel />)
    await type('Target request rate', '10000001')
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a value from 1 to 10,000,000 req/s.')
    expect(screen.getByRole('spinbutton', { name: 'Target request rate' })).toBeInvalid()
    expect(stored().targetRps).toBe(1000)
    expect(undoDepth()).toBe(0)
    await type('Target request rate', '0')
    expect(stored().targetRps).toBe(1000)
    await type('Target request rate', '1500')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(stored().targetRps).toBe(1500)
  })

  it('refuses a fraction where a whole number is needed and an empty field', async () => {
    render(<LoadPanel />)
    await type('Target request rate', '12.5')
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a whole number.')
    expect(stored().targetRps).toBe(1000)
    const user = userEvent.setup()
    await user.clear(screen.getByRole('spinbutton', { name: 'Target request rate' }))
    await user.tab()
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a number.')
  })

  it('shows the profile stored in a loaded design', () => {
    load(singleEc2({}, { targetRps: 750, shape: 'ramp', rampS: 30, durationS: 120 }))
    render(<LoadPanel />)
    expect(screen.getByRole('spinbutton', { name: 'Target request rate' })).toHaveValue('750')
    expect(screen.getByRole('spinbutton', { name: 'Ramp-up time' })).toHaveValue('30')
    expect(screen.getByRole('spinbutton', { name: 'Duration' })).toHaveValue('120')
  })

  it('warns when the saved profile is invalid and replaces it on the first edit', async () => {
    const design = singleEc2()
    load({ ...design, extensions: { simulation: { profile: { targetRps: -5 } } } })
    render(<LoadPanel />)
    expect(screen.getByText('The saved load profile is not valid')).toBeInTheDocument()
    await type('Target request rate', '800')
    expect(stored().targetRps).toBe(800)
    expect(screen.queryByText('The saved load profile is not valid')).toBeNull()
  })

  it('stores the seed and the entry point next to the profile, one undo step each', async () => {
    load(singleEc2())
    render(<LoadPanel />)
    const before = undoDepth()
    await type('Seed', '42')
    expect(readSettings(useDesignStore.getState().design).seed).toBe(42)
    expect(undoDepth()).toBe(before + 1)
    await type('Seed', '-3')
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a whole number from 0 to')
    expect(readSettings(useDesignStore.getState().design).seed).toBe(42)
  })

  it('lists the entry points the Clients connect to and stores the pick', async () => {
    load(singleEc2())
    render(<LoadPanel />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('combobox', { name: 'Entry point' }))
    const option = await screen.findByRole('option', { name: 'web (ec2)' })
    await user.click(option)
    expect(readSettings(useDesignStore.getState().design).entryNodeId).toBe('web')
  })

  it('shows the saved run configuration as JSON', async () => {
    render(<LoadPanel />)
    await type('Target request rate', '3000')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Saved run configuration' }))
    expect(screen.getByTestId('run-config')).toHaveTextContent('"targetRps": 3000')
  })
})
