import type { Design } from '@/core/design/schema'
import type { SuggestedLoad } from '@/modules/templates/types'
import { createEngine, type LoadProfileInput } from './engine'

/** The load profile a template's suggested load stands for (PRD-004 REQ-004.1 and .21). */
export function profileOfSuggestedLoad(load: SuggestedLoad): LoadProfileInput {
  return {
    shape: load.shape,
    targetRps: load.targetRps,
    durationS: load.durationSeconds,
    rampS: Math.min(60, Math.floor(load.durationSeconds / 2)),
    work: {
      readRatio: load.work.readRatio,
      payloadKB: Math.max(0.001, load.work.payloadKb),
      cpuMs: Math.max(0.01, load.work.cpuMs),
      dbQueries: load.work.dbQueries,
      cacheHitRatio: load.work.cacheHitRatio,
    },
  }
}

/**
 * The `SimEngine` of `src/modules/templates/suggestedLoad.ts`: runs the template's load against the
 * design in the engine and reports the first failing component (REQ-006.5, REQ-006.7).
 */
export async function runLoad(
  design: Design,
  load: SuggestedLoad,
): Promise<{ firstFailure: { nodeId: string; cause?: string } | null }> {
  const engine = createEngine()
  try {
    const result = await engine.run({
      design,
      seed: 1,
      entryNodeId: null,
      profile: profileOfSuggestedLoad(load),
    })
    const failure = engine.analyze(result).firstFailure
    return {
      firstFailure: failure ? { nodeId: failure.nodeId, cause: failure.cause } : null,
    }
  } finally {
    engine.dispose()
  }
}
