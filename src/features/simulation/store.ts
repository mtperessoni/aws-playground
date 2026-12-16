import { create } from 'zustand'
import type { Design } from '@/core/design/schema'
import { useOverlayStore } from '@/core/shell/overlayStore'
import { useShellStore } from '@/core/shell/shellStore'
import { useDesignStore } from '@/core/store/designStore'
import {
  type AnalysisReport,
  getEngine,
  type PlaybackHandle,
  type PlaybackState,
  type RunCheck,
  readProfile,
  readSettings,
  SimulationCancelled,
  SimulationRefused,
  type SimulationResult,
} from './engine'
import { t } from './i18n'
import { buildOverlay, buildPathOverlay, HOP_MS, pathSteps } from './overlay'

export const LOAD_PANEL = 'load'
export const RESULTS_PANEL = 'results'
/** The chart selector value for the end-to-end numbers (what the clients see). */
export const TOTAL = 'total'

export type ResultsTab = 'charts' | 'report' | 'compare' | 'assumptions'

/** Playback speed of a new session: ten simulated minutes play in one wall minute. */
export const DEFAULT_SPEED = 10

/** The path walk in progress: one request crossing the design hop by hop before the load starts. */
export interface PathWalk {
  /** Hops lit so far, from 0 (the clients). */
  step: number
  /** Steps in the walk; it ends after the last one. */
  steps: number
  elapsedMs: number
}

export interface Baseline {
  result: SimulationResult
  report: AnalysisReport
  /** Design name when it was pinned. */
  label: string
}

export interface SimState {
  /** `checking` and `running` are the two parts of a Run click. */
  phase: 'idle' | 'checking' | 'running'
  startedAt: number | null
  /** Share of the run computed, 0..1, or `null` before the engine reports. */
  progress: number | null
  /** Why the design cannot run (REQ-004.2); cleared by the next run or a design change. */
  refusal: RunCheck | null
  error: string | null
  result: SimulationResult | null
  report: AnalysisReport | null
  /** The design object the result was computed from; a different one makes the result stale. */
  resultDesign: Design | null
  resultLabel: string
  playback: PlaybackState | null
  speed: number
  /** Walk one request along the path before each run's load starts (on by default). */
  pathWalk: boolean
  walk: PathWalk | null
  baseline: Baseline | null
  /** Run with the baseline's profile and seed so the two runs are comparable (REQ-004.14). */
  matchBaseline: boolean
  chartNodeId: string
  resultsTab: ResultsTab
  run: () => Promise<void>
  cancel: () => void
  play: () => void
  pause: () => void
  resume: () => void
  step: () => void
  stop: () => void
  /** End the path walk now and start the load. */
  skipWalk: () => void
  seek: (seconds: number) => void
  setSpeed: (speed: number) => void
  /** Drive the clock from the animation frame: `wallMs` of real time passed. */
  advance: (wallMs: number) => void
  pinBaseline: () => void
  clearBaseline: () => void
  setMatchBaseline: (on: boolean) => void
  setChartNode: (id: string) => void
  setResultsTab: (tab: ResultsTab) => void
  /** Forget the results (tests, "new design"). */
  reset: () => void
}

let controller: PlaybackHandle | null = null
let unsubscribe: (() => void) | null = null
let runToken = 0

function clearOverlay() {
  useOverlayStore.getState().clear()
}

function writeOverlay() {
  const { result, playback, resultDesign, walk } = useSimStore.getState()
  const stale = resultDesign !== useDesignStore.getState().design
  if (result && walk && !stale) {
    useOverlayStore.getState().set({ ...buildPathOverlay(result, walk.step), paused: false })
    return
  }
  if (!result || !playback || playback.position <= 0 || stale) {
    clearOverlay()
    return
  }
  useOverlayStore
    .getState()
    .set({ ...buildOverlay(result, playback.position - 1), paused: !playback.playing })
}

function dropController() {
  unsubscribe?.()
  unsubscribe = null
  controller = null
}

function endWalk(play: boolean) {
  if (!useSimStore.getState().walk) return
  useSimStore.setState({ walk: null })
  if (play) controller?.play()
  writeOverlay()
}

function install(result: SimulationResult, speed: number, autoplay: boolean) {
  dropController()
  useSimStore.setState({ walk: null })
  const c = getEngine().createPlayback(result)
  controller = c
  c.setSpeed(speed)
  unsubscribe = c.subscribe((state) => {
    useSimStore.setState({ playback: state })
    writeOverlay()
  })
  useSimStore.setState({ playback: c.state })
  const steps = autoplay && useSimStore.getState().pathWalk ? pathSteps(result) : 0
  if (steps > 1) {
    useSimStore.setState({ walk: { step: 0, steps, elapsedMs: 0 } })
    writeOverlay()
  } else if (autoplay) c.play()
  else writeOverlay()
}

const initial = {
  phase: 'idle' as const,
  startedAt: null,
  progress: null,
  refusal: null,
  error: null,
  result: null,
  report: null,
  resultDesign: null,
  resultLabel: '',
  playback: null,
  speed: DEFAULT_SPEED,
  pathWalk: true,
  walk: null,
  baseline: null,
  matchBaseline: true,
  chartNodeId: TOTAL,
  resultsTab: 'charts' as ResultsTab,
}

export const useSimStore = create<SimState>()((set, get) => ({
  ...initial,

  async run() {
    if (get().phase !== 'idle') return
    const engine = getEngine()
    const design = useDesignStore.getState().design
    const settings = readSettings(design)
    const baseline = get().matchBaseline ? get().baseline : null
    const token = ++runToken
    // A new run replaces the walk of the last one: it must not start the old load when it ends.
    if (get().walk) {
      set({ walk: null })
      clearOverlay()
    }
    set({
      phase: 'checking',
      refusal: null,
      error: null,
      startedAt: Date.now(),
      progress: null,
    })
    try {
      const check = await engine.check(design, settings.entryNodeId)
      if (token !== runToken) return
      if (!check.ok) {
        set({ phase: 'idle', refusal: check, startedAt: null })
        useShellStore.getState().openPanel(LOAD_PANEL)
        return
      }
      set({ phase: 'running' })
      const result = await engine.run({
        design,
        entryNodeId: settings.entryNodeId,
        seed: baseline ? baseline.result.seed : settings.seed,
        profile: baseline ? baseline.result.profile : readProfile(design),
        onProgress: (done, total) => {
          if (token === runToken && total > 0) set({ progress: done / total })
        },
      })
      if (token !== runToken) return
      const report = engine.analyze(result)
      const stale = useDesignStore.getState().design !== design
      set({
        phase: 'idle',
        startedAt: null,
        progress: null,
        result,
        report,
        resultDesign: design,
        resultLabel: design.name || t('sim.untitled'),
        chartNodeId: TOTAL,
      })
      install(result, get().speed, !stale)
      useShellStore.getState().openPanel(RESULTS_PANEL)
    } catch (e) {
      if (token !== runToken || e instanceof SimulationCancelled) return
      if (e instanceof SimulationRefused) {
        set({ phase: 'idle', refusal: e.check, startedAt: null })
        useShellStore.getState().openPanel(LOAD_PANEL)
        return
      }
      set({
        phase: 'idle',
        startedAt: null,
        error: e instanceof Error ? e.message : t('sim.error.unknown'),
      })
    }
  },

  cancel() {
    if (get().phase === 'idle') return
    runToken++
    getEngine().cancel()
    set({ phase: 'idle', startedAt: null, progress: null })
  },

  play() {
    if (get().walk) set({ walk: null })
    controller?.play()
  },
  pause() {
    controller?.pause()
  },
  resume() {
    if (get().walk) {
      endWalk(true)
      return
    }
    controller?.resume()
  },
  step() {
    if (get().walk) set({ walk: null })
    controller?.step(1)
  },
  skipWalk() {
    endWalk(true)
  },
  stop() {
    if (get().phase !== 'idle') {
      get().cancel()
      return
    }
    set({ walk: null })
    controller?.reset()
    clearOverlay()
  },
  seek(seconds) {
    if (get().walk) set({ walk: null })
    controller?.seek(seconds)
  },
  setSpeed(speed) {
    set({ speed })
    controller?.setSpeed(speed)
  },
  advance(wallMs) {
    const walk = get().walk
    if (!walk) {
      controller?.advance(wallMs)
      return
    }
    if (!(wallMs > 0)) return
    const elapsedMs = walk.elapsedMs + wallMs
    const step = Math.floor(elapsedMs / HOP_MS)
    if (step >= walk.steps) {
      endWalk(true)
      return
    }
    set({ walk: { ...walk, elapsedMs, step } })
    if (step !== walk.step) writeOverlay()
  },

  pinBaseline() {
    const { result, report, resultLabel } = get()
    if (!result || !report) return
    set({ baseline: { result, report, label: resultLabel } })
  },
  clearBaseline() {
    set({ baseline: null })
  },
  setMatchBaseline(matchBaseline) {
    set({ matchBaseline })
  },
  setChartNode(chartNodeId) {
    set({ chartNodeId })
  },
  setResultsTab(resultsTab) {
    set({ resultsTab })
  },

  reset() {
    runToken++
    dropController()
    clearOverlay()
    set({ ...initial })
  },
}))

/**
 * Run state belongs to one design, keyed by `design.id`. Opening another design (a template, a
 * file, a project) drops the baseline, the results, the report and the comparison, aborts a run in
 * flight and clears the overlay, so the next run uses the new design's own saved profile and seed.
 * An edit, undo or redo inside the same design keeps them: playback pauses and the overlay clears
 * because it no longer matches the canvas, and the results stay marked "Design changed" so they can
 * still be pinned as the baseline before running the changed design (REQ-004.14).
 */
useDesignStore.subscribe((state, prev) => {
  if (state.design === prev.design) return
  const sim = useSimStore.getState()
  if (state.design.id !== prev.design.id) {
    runToken++
    if (sim.phase !== 'idle') getEngine().cancel()
    dropController()
    clearOverlay()
    useSimStore.setState({ ...initial, speed: sim.speed, pathWalk: sim.pathWalk })
    return
  }
  if (sim.refusal || sim.error) useSimStore.setState({ refusal: null, error: null })
  if (!sim.result) return
  if (sim.walk) useSimStore.setState({ walk: null })
  controller?.pause()
  clearOverlay()
})

/** True when the design changed since the shown run. */
export function useIsStale(): boolean {
  const resultDesign = useSimStore((s) => s.resultDesign)
  const design = useDesignStore((s) => s.design)
  return resultDesign !== null && resultDesign !== design
}
