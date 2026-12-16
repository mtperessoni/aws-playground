import { z } from 'zod'
import type { Design } from '../design/schema'
import type { JsonObject } from '../json'
import { SIMULATION_EXTENSION } from './profile'
import type { Fault } from './types'

export const FaultSchema = z.object({
  kind: z.literal('node-failure').default('node-failure'),
  targetId: z.string().min(1),
  atS: z.number().min(0).max(3600),
  count: z.number().int().min(1).max(1000).optional(),
})

/** The faults stored with the design (`design.extensions.simulation.faults`); invalid rows are dropped. */
export function getFaults(design: Design): Fault[] {
  const ext = design.extensions[SIMULATION_EXTENSION]
  if (!ext || typeof ext !== 'object' || Array.isArray(ext)) return []
  const raw = (ext as JsonObject).faults
  if (!Array.isArray(raw)) return []
  return raw.flatMap((r) => {
    const parsed = FaultSchema.safeParse(r)
    return parsed.success ? [parsed.data as Fault] : []
  })
}

/** A copy of the design with the faults stored; the load profile and other extension data stay. */
export function withFaults(design: Design, faults: Fault[]): Design {
  const previous = design.extensions[SIMULATION_EXTENSION]
  const base: JsonObject =
    previous && typeof previous === 'object' && !Array.isArray(previous) ? previous : {}
  return {
    ...design,
    extensions: {
      ...design.extensions,
      [SIMULATION_EXTENSION]: { ...base, faults: faults as unknown as JsonObject[] },
    },
  }
}
