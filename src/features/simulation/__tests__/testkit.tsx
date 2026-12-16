import '@/ui/__tests__/helpers'
import { act } from '@testing-library/react'
import { createDesign } from '@/core/design/design'
import type { Design } from '@/core/design/schema'
import { useOverlayStore } from '@/core/shell/overlayStore'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { useShellStore } from '@/core/shell/shellStore'
import {
  FAKE_MODELS,
  makeDesign,
  privateNetwork,
  publicNetwork,
  resetNetwork,
  singleEc2,
} from '@/core/sim/__tests__/fakes'
import { useDesignStore } from '@/core/store/designStore'
import { createEngine, type SimEngine, setEngine } from '../engine'
import { useSimStore } from '../store'

export { makeDesign, privateNetwork, publicNetwork, singleEc2 }

/**
 * The fake engine adapter of the UI tests: the real engine in-thread (Vitest has no worker) with
 * the test-local component models, smooth arrivals and an optional hold so a test can look at the
 * "running" state before the result arrives.
 */
export function createTestEngine(): SimEngine & { release(): void; hold(): void } {
  const base = createEngine({ models: FAKE_MODELS, noise: 'none' })
  let gate: Promise<void> | null = null
  let open: (() => void) | null = null
  return {
    ...base,
    async run(req) {
      if (gate) await gate
      return base.run(req)
    },
    hold() {
      gate = new Promise((resolve) => {
        open = resolve
      })
    },
    release() {
      open?.()
      gate = null
    },
  }
}

export function setup(options: { network?: 'public' | 'private' } = {}) {
  const engine = createTestEngine()
  setEngine(engine)
  if (options.network === 'private') privateNetwork()
  else publicNetwork()
  act(() => {
    useSimStore.getState().reset()
    // Playback tests count simulated seconds against wall time at 1x, from the first tick. The
    // app's defaults (10x, the path walk first) have their own tests in `walk.test.tsx`.
    useSimStore.setState({ speed: 1, pathWalk: false })
    useDesignStore.getState().load(createDesign('Test design'))
    useOverlayStore.getState().clear()
    useSelectionStore.getState().clear()
    useShellStore.setState({ openPanels: {}, dialogs: {}, lesson: null })
  })
  return engine
}

export function teardown() {
  act(() => useSimStore.getState().reset())
  setEngine(undefined)
  resetNetwork()
}

export function load(design: Design) {
  act(() => useDesignStore.getState().load(design))
}

/** PRD scenario: one t3.micro behind the clients, 1M req/s ramping over 60 s, 20 ms of CPU. */
export function single1M(name = 'Single EC2') {
  const d = singleEc2(
    {},
    { shape: 'ramp', targetRps: 1_000_000, rampS: 60, durationS: 120, work: { cpuMs: 20 } },
  )
  return { ...d, name }
}

/** ALB in front of a fixed ASG of c5.xlarge, same profile as `single1M`. */
export function haWeb(name = 'HA web') {
  const d = makeDesign(
    [
      ['clients', 'clients'],
      ['lb', 'alb', { scheme: 'internet-facing' }],
      ['asg', 'auto-scaling-group', { instanceType: 'c5.xlarge', minSize: 50, maxSize: 50 }],
    ],
    [
      ['clients', 'lb'],
      ['lb', 'asg'],
    ],
    { shape: 'ramp', targetRps: 1_000_000, rampS: 60, durationS: 120, work: { cpuMs: 20 } },
  )
  return { ...d, name }
}

/** Run to the end of the computation (the in-thread engine resolves in a few microtasks). */
export async function runAndWait() {
  await act(async () => {
    await useSimStore.getState().run()
  })
}

export function advance(ms: number) {
  act(() => useSimStore.getState().advance(ms))
}

export function undoDepth(): number {
  return useDesignStore.temporal.getState().pastStates.length
}
