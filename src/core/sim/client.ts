import * as Comlink from 'comlink'
import type { Design } from '../design/schema'
import { SimulationRefused } from './engine'
import type { LoadProfileInput } from './profile'
import { type SimWorkerApi, simApi } from './run'
import type { RunCheck, SimulationOptions, SimulationResult } from './types'

export interface SimClient {
  /** Runs the simulation (in a Web Worker when there is one). Rejects with `SimulationRefused`. */
  run(
    design: Design,
    profile?: LoadProfileInput,
    options?: SimulationOptions,
  ): Promise<SimulationResult>
  /** REQ-004.2: can the design run? */
  check(design: Design): Promise<RunCheck>
  /** Where the work runs. */
  readonly mode: 'worker' | 'in-thread'
  dispose(): void
}

function inThreadClient(): SimClient {
  return {
    mode: 'in-thread',
    async run(design, profile, options) {
      const outcome = simApi.run(design, profile, options ?? {})
      if (!outcome.ok) throw new SimulationRefused(outcome.check)
      return outcome.result
    },
    async check(design) {
      return simApi.check(design)
    },
    dispose() {},
  }
}

function workerAvailable(): boolean {
  if (typeof Worker === 'undefined') return false
  // Vitest (happy-dom) defines `Worker` but cannot run an ES-module worker: run in-thread there.
  return import.meta.env?.MODE !== 'test'
}

/**
 * The UI's handle on the engine: a Web Worker through comlink, so a long run never blocks the page.
 * Where there is no worker (Vitest, old browsers) or a run needs functions that cannot cross the
 * boundary (`options.models`), it runs in the calling thread with the same API.
 */
export function createSimClient(): SimClient {
  const local = inThreadClient()
  if (!workerAvailable()) return local
  let worker: Worker
  try {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  } catch {
    return local
  }
  const remote = Comlink.wrap<SimWorkerApi>(worker)
  return {
    mode: 'worker',
    async run(design, profile, options) {
      if (options?.models) return local.run(design, profile, options)
      const outcome = await remote.run(design, profile, { ...(options ?? {}) })
      if (!outcome.ok) throw new SimulationRefused(outcome.check)
      return outcome.result
    },
    check: (design) => remote.check(design),
    dispose() {
      remote[Comlink.releaseProxy]()
      worker.terminate()
    },
  }
}
