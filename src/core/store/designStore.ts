import { produce } from 'immer'
import { temporal } from 'zundo'
import { create } from 'zustand'
import { createDesign } from '../design/design'
import type { Design } from '../design/schema'

export const HISTORY_LIMIT = 200

export interface DesignState {
  design: Design
  /** True when the design changed since it was last saved to a file or the project library. */
  dirty: boolean
  /**
   * Apply one user action as ONE undo step. Mutate the draft; return nothing.
   * For a drag, call it once on drop, not on every move.
   */
  commit: (recipe: (draft: Design) => void) => void
  /** Replace the whole design (open a file, load a template). Clears undo history. */
  load: (design: Design, opts?: { dirty?: boolean }) => void
  /** Mark the current design as saved. */
  markSaved: () => void
  rename: (name: string) => void
}

export const useDesignStore = create<DesignState>()(
  temporal(
    (set, get) => ({
      design: createDesign(),
      dirty: false,
      commit(recipe) {
        const base = get().design
        const changed = produce(base, recipe)
        if (changed === base) return
        const next = produce(changed, (draft) => {
          draft.updatedAt = new Date().toISOString()
        })
        set({ design: next, dirty: true })
      },
      load(design, opts) {
        set({ design, dirty: opts?.dirty ?? false })
        useDesignStore.temporal.getState().clear()
      },
      markSaved: () => set({ dirty: false }),
      rename(name) {
        get().commit((d) => {
          d.name = name
        })
      },
    }),
    {
      limit: HISTORY_LIMIT,
      partialize: (s) => ({ design: s.design }),
      equality: (a, b) => a.design === b.design,
    },
  ),
)

export function undo() {
  const t = useDesignStore.temporal.getState()
  if (t.pastStates.length === 0) return
  t.undo()
  useDesignStore.setState({ dirty: true })
}

export function redo() {
  const t = useDesignStore.temporal.getState()
  if (t.futureStates.length === 0) return
  t.redo()
  useDesignStore.setState({ dirty: true })
}
