import * as Comlink from 'comlink'
import type { Design } from '../design/schema'
import { SimulationCancelled, SimulationRefused } from './engine'
import type { LoadProfileInput } from './profile'
import { runInThread, type SimWorkerApi, simApi } from './run'
import type { RunCheck, SimulationOptions, SimulationResult } from './types'

export interface SimClient {
  /**
   * Runs the simulation (in a Web Worker when there is one). Rejects with `SimulationRefused`
   * when the design cannot run and with `SimulationCancelled` when `options.signal` aborts.
   * `options.onProgress(done, total)` is called about every 2 % of the ticks.
   */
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
      const outcome = await runInThread(design, profile, options ?? {})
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
 *
 * Cancelling a worker run terminates the worker (a run is one synchronous loop there) and the next
 * call starts a fresh one.
 */
export function createSimClient(): SimClient {
  const local = inThreadClient()
  if (!workerAvailable()) return local

  let worker: Worker | undefined
  let remote: Comlink.Remote<SimWorkerApi> | undefined
  const connect = (): Comlink.Remote<SimWorkerApi> | undefined => {
    if (remote) return remote
    try {
      worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
      remote = Comlink.wrap<SimWorkerApi>(worker)
      return remote
    } catch {
      return undefined
    }
  }
  const drop = () => {
    worker?.terminate()
    worker = undefined
    remote = undefined
  }

  return {
    mode: 'worker',
    async run(design, profile, options) {
      const api = options?.models ? undefined : connect()
      if (!api) return local.run(design, profile, options)
      const { onProgress, signal, ...rest } = options ?? {}
      if (signal?.aborted) throw new SimulationCancelled()
      let onAbort: (() => void) | undefined
      const cancelled = new Promise<never>((_, reject) => {
        onAbort = () => {
          drop()
          reject(new SimulationCancelled())
        }
        signal?.addEventListener('abort', onAbort, { once: true })
      })
      try {
        const work = api.run(design, profile, rest, onProgress && Comlink.proxy(onProgress))
        work.catch(() => undefined) // a run abandoned by a cancel may still fail later
        const outcome = await Promise.race([work, cancelled])
        if (!outcome.ok) throw new SimulationRefused(outcome.check)
        return outcome.result
      } finally {
        if (onAbort) signal?.removeEventListener('abort', onAbort)
      }
    },
    async check(design) {
      const api = connect()
      return api ? api.check(design) : simApi.check(design)
    },
    dispose() {
      drop()
    },
  }
}
