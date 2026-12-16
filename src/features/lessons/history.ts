import { create } from 'zustand'
import type { LessonRef } from '@/core/rules/types'
import { useShellStore } from '@/core/shell/shellStore'

/** What the panel shows: a lesson (and section), or `null` for the index. */
export type Entry = LessonRef | null

export const sameEntry = (a: Entry, b: Entry) =>
  a === b || (a !== null && b !== null && a.lessonId === b.lessonId && a.section === b.section)

interface HistoryState {
  entries: Entry[]
  index: number
  /** Called when the shell's lesson changes. Re-opening the current entry adds nothing. */
  record: (entry: Entry) => void
  back: () => void
  forward: () => void
  reset: () => void
}

/** Move inside the history and tell the shell, so every other reader of `lesson` agrees. */
function go(entries: Entry[], index: number) {
  useShellStore.setState({ lesson: entries[index] ?? null })
}

/** Back and forward within the lessons panel (not the browser history). */
export const useLessonHistory = create<HistoryState>()((set, get) => ({
  entries: [null],
  index: 0,
  record(entry) {
    const { entries, index } = get()
    if (sameEntry(entries[index] ?? null, entry)) return
    set({ entries: [...entries.slice(0, index + 1), entry], index: index + 1 })
  },
  back() {
    const { entries, index } = get()
    if (index <= 0) return
    set({ index: index - 1 })
    go(entries, index - 1)
  },
  forward() {
    const { entries, index } = get()
    if (index >= entries.length - 1) return
    set({ index: index + 1 })
    go(entries, index + 1)
  },
  reset: () => set({ entries: [null], index: 0 }),
}))
