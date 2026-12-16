import { useEffect } from 'react'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { getEngine } from './engine'
import { useSimStore } from './store'

/** The longest slice of wall time one frame may add, so a background tab does not jump the clock. */
const MAX_FRAME_MS = 250

/**
 * Always mounted (an `overlays` contribution). It drives playback from the animation frame while a
 * run plays (REQ-004.10) or the path walk before it, and points the charts at the component the learner selects on the canvas.
 * The overlay itself is written by the store each time the playback position changes (REQ-004.11).
 */
export function SimulationDriver() {
  // The path walk before the load runs on the same clock as playback.
  const playing = useSimStore((s) => s.playback?.playing === true || s.walk !== null)

  useEffect(() => {
    if (!playing) return
    let raf = 0
    let last = performance.now()
    const loop = (now: number) => {
      const dt = Math.min(MAX_FRAME_MS, now - last)
      last = now
      useSimStore.getState().advance(dt)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [playing])

  useEffect(
    () =>
      useSelectionStore.subscribe((s, prev) => {
        const id = s.nodeIds[0]
        if (!id || id === prev.nodeIds[0]) return
        const sim = useSimStore.getState()
        if (sim.result?.nodes[id]) sim.setChartNode(id)
      }),
    [],
  )

  // The app (or a test) goes away: stop a run in flight and release the worker.
  useEffect(
    () => () => {
      useSimStore.getState().cancel()
      getEngine().dispose()
    },
    [],
  )

  return null
}
