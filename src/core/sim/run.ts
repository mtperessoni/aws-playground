import type { Design } from '../design/schema'
import { runSimulation, SimulationRefused } from './engine'
import type { LoadProfileInput } from './profile'
import { checkRunnable } from './runnable'
import type { RunCheck, SimulationOptions, SimulationResult } from './types'

/** What crosses the worker boundary: errors are data, so nothing is lost to structured cloning. */
export type RunOutcome = { ok: true; result: SimulationResult } | { ok: false; check: RunCheck }

export type WorkerRunOptions = Omit<SimulationOptions, 'models'>

export interface SimWorkerApi {
  run(design: Design, profile: LoadProfileInput | undefined, options: WorkerRunOptions): RunOutcome
  check(design: Design): RunCheck
}

/** The worker's whole API, as plain functions (the in-thread fallback calls the same ones). */
export const simApi: SimWorkerApi = {
  run(design, profile, options) {
    try {
      return { ok: true, result: runSimulation(design, profile, options) }
    } catch (e) {
      if (e instanceof SimulationRefused) return { ok: false, check: e.check }
      throw e
    }
  },
  check(design) {
    return checkRunnable(design)
  },
}
