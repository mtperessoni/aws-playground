import type { Design } from '@/core/design/schema'
import type { LessonRef } from '@/core/rules/types'

export type TemplateLevel = 'beginner' | 'intermediate'

/** One stop of a template's guided tour (REQ-006.4). Steps follow the path of a request. */
export interface TourStep {
  /** Stable node id of the component the step highlights (the `id` given in the template's `build()`). */
  nodeId: string
  /** One sentence: why this component is in the design. */
  why: string
  /** Where the learner can read more (opened with `openLesson`). */
  lesson: LessonRef
}

export type LoadShape = 'constant' | 'ramp' | 'spike'

/** The work one request does (PRD-004 REQ-004.21). */
export interface RequestWork {
  /** Share of requests that only read, 0 to 1 (the rest write). */
  readRatio: number
  payloadKb: number
  /** CPU time one request takes on the compute that serves it, in milliseconds. */
  cpuMs: number
  /** Database queries per request that reaches the application (before the cache). */
  dbQueries: number
  /** Share of lookups the cache answers, 0 to 1 (0 when the design has no cache). */
  cacheHitRatio: number
}

/**
 * The load a template suggests (PRD-004 REQ-004.1 and .21). Plain data: the simulation owns the
 * run, the template only says what to fire and where it enters.
 */
export interface SuggestedLoad {
  /** 1 to 10,000,000. */
  targetRps: number
  shape: LoadShape
  durationSeconds: number
  /** Node id of the `clients` component where the traffic enters. */
  entryNodeId: string
  work: RequestWork
  /** Why these numbers, in a sentence (shown next to the run button). */
  rationale: string
}

/** What should happen when the suggested load runs (REQ-006.5), in words and as checkable data. */
export interface ExpectedOutcome {
  /** One or two sentences a beginner can read. */
  summary: string
  /** The first component to fail and why, or `null` when the design holds. */
  firstFailure: {
    nodeId: string
    /** Component id of that node (`ec2`, `api-gateway`, ...). */
    componentId: string
    cause: string
  } | null
}

export interface Template {
  /** Kebab-case, stable. */
  id: string
  name: string
  level: TemplateLevel
  /** One paragraph for the gallery card. */
  description: string
  /** Distinct component ids the design uses (containers and the traffic source left out), in design order. */
  readonly componentsUsed: readonly string[]
  /** A fresh design on every call (new design id), laid out with `autoLayout`. */
  build(): Design
  tour: TourStep[]
  load: SuggestedLoad
  expected: ExpectedOutcome
  /** The template that is the natural next step, if any (REQ-006.6). */
  nextTemplateId?: string
}

/** The shape every `src/modules/<m>/templates.ts` exports. */
export type TemplateModule = { default: Template[] }

/** Written into `design.extensions.templates` so a saved copy remembers where it came from. */
export const TEMPLATE_EXTENSION_KEY = 'templates'
