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
import { buildOverlay } from './overlay'

export const LOAD_PANEL = 'load'
export const RESULTS_PANEL = 'results'
/** The chart selector value for the end-to-end numbers (what the clients see). */
export const TOTAL = 'total'

export type ResultsTab = 'charts' | 'report' | 'compare' | 'assumptions'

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
  const { result, playback, resultDesign } = useSimStore.getState()
  const stale = resultDesign !== useDesignStore.getState().design
  if (!result || !playback || playback.position <= 0 || stale) {
    clearOverlay()
    return
  }
  useOverlayStore.getState().set(buildOverlay(result, playback.position - 1))
}

function dropController() {
  unsubscribe?.()
  unsubscribe = null
  controller = null
}

function install(result: SimulationResult, speed: number, autoplay: boolean) {
  dropController()
  const c = getEngine().createPlayback(result)
  controller = c
  c.setSpeed(speed)
  unsubscribe = c.subscribe((state) => {
    useSimStore.setState({ playback: state })
    writeOverlay()
  })
  useSimStore.setState({ playback: c.state })
  if (autoplay) c.play()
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
  speed: 1,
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
    controller?.play()
  },
  pause() {
    controller?.pause()
  },
  resume() {
    controller?.resume()
  },
  step() {
    controller?.step(1)
  },
  stop() {
    if (get().phase !== 'idle') {
      get().cancel()
      return
    }
    controller?.reset()
    clearOverlay()
  },
  seek(seconds) {
    controller?.seek(seconds)
  },
  setSpeed(speed) {
    set({ speed })
    controller?.setSpeed(speed)
  },
  advance(wallMs) {
    controller?.advance(wallMs)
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
 * The design changed (an edit, undo, a file opened): the overlay no longer matches the canvas, so
 * playback pauses and the overlay clears. The charts keep the last run, marked as out of date, so
 * the learner can pin it as the baseline before running the changed design (REQ-004.14).
 */
useDesignStore.subscribe((state, prev) => {
  if (state.design === prev.design) return
  const sim = useSimStore.getState()
  // A new design identity starts a fresh session: nothing from the old one applies.
  if (sim.refusal || sim.error) useSimStore.setState({ refusal: null, error: null })
  if (!sim.result) return
  controller?.pause()
  clearOverlay()
})

/** True when the design changed since the shown run. */
export function useIsStale(): boolean {
  const resultDesign = useSimStore((s) => s.resultDesign)
  const design = useDesignStore((s) => s.design)
  return resultDesign !== null && resultDesign !== design
}
