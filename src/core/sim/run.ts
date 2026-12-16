import type { Design } from '../design/schema'
import { runSimulation, SimulationRefused, Simulator } from './engine'
import { getLoadProfile, type LoadProfile, type LoadProfileInput } from './profile'
import { checkRunnable } from './runnable'
import type { RunCheck, SimulationOptions, SimulationResult } from './types'

/** What crosses the worker boundary: errors are data, so nothing is lost to structured cloning. */
export type RunOutcome = { ok: true; result: SimulationResult } | { ok: false; check: RunCheck }

/** Options that can be sent to a worker (no models, no abort signal: those cannot be cloned). */
export type WorkerRunOptions = Omit<SimulationOptions, 'models' | 'signal' | 'onProgress'>

export type ProgressFn = (done: number, total: number) => void

export interface SimWorkerApi {
  run(
    design: Design,
    profile: LoadProfileInput | undefined,
    options: WorkerRunOptions,
    onProgress?: ProgressFn,
  ): RunOutcome
  check(design: Design): RunCheck
}

/** The worker's whole API, as plain functions (the in-thread fallback calls the same ones). */
export const simApi: SimWorkerApi = {
  run(design, profile, options, onProgress) {
    try {
      return { ok: true, result: runSimulation(design, profile, { ...options, onProgress }) }
    } catch (e) {
      if (e instanceof SimulationRefused) return { ok: false, check: e.check }
      throw e
    }
  },
  check(design) {
    return checkRunnable(design)
  },
}

/** The in-thread run: yields to the event loop between chunks so it can report progress and be aborted. */
export async function runInThread(
  design: Design,
  profile: LoadProfileInput | LoadProfile | undefined,
  options: SimulationOptions,
): Promise<RunOutcome> {
  try {
    const sim = new Simulator(design, profile ?? getLoadProfile(design), options)
    return { ok: true, result: await sim.runAsync() }
  } catch (e) {
    if (e instanceof SimulationRefused) return { ok: false, check: e.check }
    throw e
  }
}
