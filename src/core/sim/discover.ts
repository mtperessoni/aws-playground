import { type NetworkFacts, registerNetworkFacts } from '../reachability'
import { registerSimModel } from './registry'
import type { SimModel } from './types'

/**
 * Simulation models are discovered by convention, like components and rules:
 *   src/modules/<name>/sim.ts   default export: SimModel[]
 */
const simFiles = import.meta.glob<{ default: SimModel[] }>('/src/modules/*/sim.ts', {
  eager: true,
})

let discovered = false

/** Registers every module's models. Idempotent; the main thread and the worker both call it. */
export function discoverSimModels(): void {
  if (discovered) return
  discovered = true
  const seen = new Map<string, string>()
  for (const [path, mod] of Object.entries(simFiles)) {
    for (const model of mod.default) {
      const prev = seen.get(model.type)
      if (prev) throw new Error(`Duplicate sim model for "${model.type}" in ${path} and ${prev}`)
      seen.set(model.type, path)
    }
    registerSimModel(mod.default)
  }
}

const reachFiles = import.meta.glob<{ default: Partial<NetworkFacts> }>(
  '/src/modules/*/reachability.ts',
  { eager: true },
)

/**
 * The worker is a separate JavaScript realm, so it never ran `core/bootstrap.ts`: it registers the
 * network module's reachability itself, from the same files.
 */
export function discoverNetworkFacts(): void {
  for (const m of Object.values(reachFiles)) registerNetworkFacts(m.default)
}
