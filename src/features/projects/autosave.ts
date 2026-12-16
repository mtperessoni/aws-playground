import type { Design } from '@/core/design/schema'
import type { ProjectStorage } from '@/core/storage/projectStorage'
import type { StorageProblem } from './messages'

export const AUTOSAVE_DELAY_MS = 800

/** The slice of `useDesignStore` autosave needs, so tests can drive it with a plain object. */
export interface DesignSource {
  getState: () => { design: Design }
  subscribe: (listener: (state: { design: Design }, prev: { design: Design }) => void) => () => void
}

export interface AutosaveOptions {
  storage: ProjectStorage
  source: DesignSource
  delayMs?: number
  /** Start paused (used while the restore prompt waits for an answer). */
  paused?: boolean
  /** Called at most once per autosaver, the first time the browser refuses a write. */
  onProblem?: (reason: StorageProblem) => void
}

export interface Autosaver {
  /** Write any pending change now (page is being hidden or closed). */
  flush: () => void
  /** Ignore changes until `resume()`; anything pending is dropped. */
  pause: () => void
  resume: () => void
  stop: () => void
}

/**
 * REQ-001.13: write the working design to the autosave slot, debounced, on every committed change.
 * A refused write (quota, unavailable) is reported once and never thrown; the design stays in memory.
 */
export function startAutosave({
  storage,
  source,
  delayMs = AUTOSAVE_DELAY_MS,
  paused = false,
  onProblem,
}: AutosaveOptions): Autosaver {
  let timer: ReturnType<typeof setTimeout> | undefined
  let pending = false
  let isPaused = paused
  let warned = false

  const clear = () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }
  const write = () => {
    clear()
    if (!pending) return
    pending = false
    const result = storage.saveAutosave(source.getState().design)
    if (!result.ok && !warned) {
      warned = true
      onProblem?.(result.reason)
    }
  }

  const unsubscribe = source.subscribe((state, prev) => {
    if (state.design === prev.design || isPaused) return
    pending = true
    clear()
    timer = setTimeout(write, delayMs)
  })

  return {
    flush: write,
    pause() {
      isPaused = true
      pending = false
      clear()
    },
    resume() {
      isPaused = false
    },
    stop() {
      unsubscribe()
      clear()
      pending = false
    },
  }
}

/** A design with nothing on the canvas is not worth restoring. */
export function isBlankDesign(design: Design): boolean {
  return design.nodes.length === 0 && design.edges.length === 0
}

/** The autosaved design to offer on this visit, or `null` when there is nothing worth restoring. */
export function readRestorable(storage: ProjectStorage): Design | null {
  const saved = storage.loadAutosave()
  return saved && !isBlankDesign(saved) ? saved : null
}
