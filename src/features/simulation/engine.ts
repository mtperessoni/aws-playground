/**
 * The ONE file of the simulation feature that talks to `@/core/sim` (TRD-004 `ui.md` section 2).
 * Everything else imports from here, so a change of the engine API touches this file only.
 *
 * Gaps left in the engine API (listed in `ui.md`):
 *  - no entry-point option: the picked entry point is applied by removing the other
 *    Clients connections from a copy of the design;
 *  - the seed and the entry point live in `design.extensions.simulation`, next to the profile.
 */
import type { Design } from '@/core/design/schema'
import type { JsonObject } from '@/core/json'
import {
  type AnalysisReport,
  analyze,
  type Comparison,
  checkRunnable,
  compareResults,
  createSimClient,
  type Frame,
  frameAt,
  getLoadProfile,
  getSimModel,
  type LoadProfile,
  type LoadProfileInput,
  overlayAt,
  PlaybackController,
  type PlaybackState,
  parseLoadProfile,
  type RunCheck,
  SIMULATION_EXTENSION,
  type SimClient,
  type SimModel,
  type SimulationResult,
} from '@/core/sim'

export {
  type Assumption,
  blockedKindLabel,
  ERROR_CAUSES,
  type ErrorCause,
  type FirstFailure,
  LOAD_SHAPES,
  type LoadProfile,
  type LoadProfileInput,
  type LoadShape,
  MAX_RPS,
  MAX_SPEED,
  MIN_RPS,
  MIN_SPEED,
  type NodeSeries,
  type PlaybackState,
  SimulationCancelled,
  SimulationRefused,
  type SimulationResult,
  safeParseLoadProfile,
  withLoadProfile,
} from '@/core/sim'
export type { AnalysisReport, Comparison, Frame, RunCheck }

/** Per-design settings that are not part of the load profile. */
export interface SimSettings {
  seed: number
  /** Node id of the entry point that gets the load, or `null` for every connected entry point. */
  entryNodeId: string | null
}

export const DEFAULT_SEED = 1

export interface EntryPointInfo {
  nodeId: string
  name: string
  type: string
}

function ext(design: Design): JsonObject {
  const e = design.extensions[SIMULATION_EXTENSION]
  return e && typeof e === 'object' && !Array.isArray(e) ? e : {}
}

/** The learner's load profile with defaults filled in (never throws). */
export function readProfile(design: Design): LoadProfile {
  return getLoadProfile(design) ?? parseLoadProfile({})
}

/** The raw stored profile object (what the learner typed, before defaults). */
export function readStoredProfile(design: Design): unknown {
  return ext(design).profile
}

export function readSettings(design: Design): SimSettings {
  const e = ext(design)
  const seed =
    typeof e.seed === 'number' && Number.isFinite(e.seed) ? Math.trunc(e.seed) : DEFAULT_SEED
  const entry = typeof e.entryNodeId === 'string' && e.entryNodeId ? e.entryNodeId : null
  return { seed, entryNodeId: entry }
}

/** The `extensions.simulation` value after a change; the caller commits it as one undo step. */
export function nextExtension(
  design: Design,
  change: { profile?: LoadProfile; seed?: number; entryNodeId?: string | null },
): JsonObject {
  const next: JsonObject = { ...ext(design) }
  if (change.profile) next.profile = change.profile as unknown as JsonObject
  if (change.seed !== undefined) next.seed = change.seed
  if (change.entryNodeId !== undefined) {
    if (change.entryNodeId === null) delete next.entryNodeId
    else next.entryNodeId = change.entryNodeId
  }
  return next
}

export function readExtension(design: Design): JsonObject {
  return ext(design)
}

function isSource(type: string): boolean {
  return getSimModel(type)?.role === 'source'
}

/** The nodes the load can enter through: targets of the traffic edges leaving a Clients node. */
export function listEntryPoints(design: Design): EntryPointInfo[] {
  const sources = new Set(design.nodes.filter((n) => isSource(n.type)).map((n) => n.id))
  const seen = new Set<string>()
  const out: EntryPointInfo[] = []
  for (const e of design.edges) {
    if (e.type !== 'traffic' || !sources.has(e.source) || seen.has(e.target)) continue
    const node = design.nodes.find((n) => n.id === e.target)
    if (!node) continue
    seen.add(node.id)
    out.push({ nodeId: node.id, name: node.name || node.id, type: node.type })
  }
  return out
}

/** A copy of the design where the load enters only through `entryNodeId` (no-op when unset or unknown). */
export function withEntryPoint(design: Design, entryNodeId: string | null): Design {
  if (!entryNodeId) return design
  const entries = listEntryPoints(design)
  if (!entries.some((e) => e.nodeId === entryNodeId)) return design
  const sources = new Set(design.nodes.filter((n) => isSource(n.type)).map((n) => n.id))
  return {
    ...design,
    edges: design.edges.filter(
      (e) => !(e.type === 'traffic' && sources.has(e.source) && e.target !== entryNodeId),
    ),
  }
}

export interface RunRequest {
  design: Design
  seed: number
  entryNodeId: string | null
  /** Overrides the stored profile (a comparison reuses the baseline's). */
  profile?: LoadProfileInput
  /** Called about every 2 % of the ticks: `done` of `total`. */
  onProgress?: (done: number, total: number) => void
}

export interface PlaybackHandle {
  readonly state: PlaybackState
  play(): void
  resume(): void
  pause(): void
  step(n?: number): void
  seek(seconds: number): void
  reset(): void
  setSpeed(speed: number): void
  advance(wallMs: number): boolean
  subscribe(listener: (state: PlaybackState) => void): () => void
}

export interface SimEngine {
  /** Can the design run? (REQ-004.2) */
  check(design: Design, entryNodeId: string | null): Promise<RunCheck> | RunCheck
  /** Rejects with `SimulationRefused` when the design cannot run. */
  run(request: RunRequest): Promise<SimulationResult>
  /** Abort the run in flight: its promise rejects with `SimulationCancelled`. */
  cancel(): void
  analyze(result: SimulationResult): AnalysisReport
  compare(a: SimulationResult, b: SimulationResult): Comparison
  createPlayback(result: SimulationResult): PlaybackHandle
  frameAt(result: SimulationResult, index: number): Frame | undefined
  overlayAt: typeof overlayAt
  /** Where the work runs: a worker or the page. */
  mode(): 'worker' | 'in-thread'
  /** Free the worker. */
  dispose(): void
}

export interface EngineOptions {
  /** Use these models instead of the registered ones (tests). */
  models?: readonly SimModel[]
  noise?: 'poisson' | 'none'
}

/** The real engine: `core/sim` in a worker, created on the first run. */
export function createEngine(options: EngineOptions = {}): SimEngine {
  let client: SimClient | undefined
  let abort: AbortController | undefined
  const get = () => {
    client ??= createSimClient()
    return client
  }
  return {
    check(design, entryNodeId) {
      return checkRunnable(withEntryPoint(design, entryNodeId), { models: options.models })
    },
    run({ design, seed, entryNodeId, profile, onProgress }) {
      abort = new AbortController()
      return get().run(withEntryPoint(design, entryNodeId), profile, {
        seed,
        signal: abort.signal,
        ...(onProgress ? { onProgress } : {}),
        ...(options.models ? { models: options.models } : {}),
        ...(options.noise ? { noise: options.noise } : {}),
      })
    },
    cancel() {
      abort?.abort()
      abort = undefined
    },
    analyze,
    compare: compareResults,
    createPlayback: (result) => new PlaybackController(result),
    frameAt,
    overlayAt,
    mode: () => client?.mode ?? 'worker',
    dispose() {
      abort?.abort()
      client?.dispose()
      client = undefined
    },
  }
}

let current: SimEngine | undefined

export function getEngine(): SimEngine {
  current ??= createEngine()
  return current
}

/** Replace the engine (tests inject a fake one). Pass `undefined` to go back to the real one. */
export function setEngine(engine: SimEngine | undefined): void {
  current = engine
}
