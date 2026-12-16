import type { Design } from '@/core/design/schema'
import type { ExpectedOutcome, SuggestedLoad, Template } from './types'

/**
 * The hook that runs a template's suggested load in one click (REQ-006.5) and checks the result
 * against its expected outcome (REQ-006.7). The simulation engine (`src/core/sim`, PRD-004) is
 * built separately, so this file only fixes the contract the engine has to meet and loads it when
 * it exists. Until then `runSuggestedLoad` answers `unavailable` and nothing else changes.
 */

/** What a run reports about its first failure (the first-failure report of PRD-004). */
export interface ObservedFirstFailure {
  nodeId: string
  /** Free text from the report, kept for the learner; matching uses the node only. */
  cause?: string
}

export interface SimRunResult {
  /** `null` when nothing failed. */
  firstFailure: ObservedFirstFailure | null
}

/** The surface of `src/core/sim/index.ts` this hook relies on. The sim round may adapt it here. */
export interface SimEngine {
  runLoad(design: Design, load: SuggestedLoad): Promise<SimRunResult>
}

export interface OutcomeCheck {
  ok: boolean
  /** Empty when `ok`. Each entry is a sentence for the CI log. */
  problems: string[]
}

/** Compare what a run reported with what the template said would happen. */
export function checkOutcome(
  expected: ExpectedOutcome,
  observed: SimRunResult,
  templateId = 'template',
): OutcomeCheck {
  const problems: string[] = []
  const want = expected.firstFailure
  const got = observed.firstFailure
  if (want === null && got !== null)
    problems.push(`${templateId} should hold, but ${got.nodeId} failed first.`)
  else if (want !== null && got === null)
    problems.push(`${templateId} should fail first at ${want.nodeId}, but nothing failed.`)
  else if (want !== null && got !== null && want.nodeId !== got.nodeId)
    problems.push(
      `${templateId} should fail first at ${want.nodeId}, but ${got.nodeId} failed first.`,
    )
  return { ok: problems.length === 0, problems }
}

export type SuggestedLoadRun =
  | { status: 'unavailable'; reason: string }
  | { status: 'ran'; result: SimRunResult; check: OutcomeCheck }

type Loader = () => Promise<SimEngine | undefined>

// A glob instead of a static import: with no match (a build without the simulation feature) this
// stays empty and compiles. Vite resolves it at build time.
const simModules = import.meta.glob<Partial<SimEngine>>('/src/features/simulation/suggestedLoad.ts')

/** Loads the simulation feature's adapter (`runLoad`) when it is part of the build. */
export const loadSimEngine: Loader = async () => {
  const load = Object.values(simModules)[0]
  if (!load) return undefined
  const mod = await load()
  return typeof mod.runLoad === 'function' ? (mod as SimEngine) : undefined
}

/**
 * Fire the template's suggested load at `design` (the learner's copy, which defaults to a fresh
 * build) and compare the first failure with the expected outcome.
 */
export async function runSuggestedLoad(
  template: Template,
  design: Design = template.build(),
  loader: Loader = loadSimEngine,
): Promise<SuggestedLoadRun> {
  const engine = await loader()
  if (!engine)
    return { status: 'unavailable', reason: 'The simulation engine is not installed yet.' }
  const result = await engine.runLoad(design, template.load)
  return { status: 'ran', result, check: checkOutcome(template.expected, result, template.id) }
}
