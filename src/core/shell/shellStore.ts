import { create } from 'zustand'
import type { LessonRef } from '../rules/types'
import { getPanels } from './registry'

/** Which panel is open in each region, plus app-wide dialogs. */
interface ShellState {
  openPanels: Partial<Record<'left' | 'right' | 'bottom', string | null>>
  openPanel: (id: string, region?: 'left' | 'right' | 'bottom') => void
  closePanel: (region: 'left' | 'right' | 'bottom') => void
  /** Named dialogs: `templates`, `projects`, `terraform`, ... Features render their own dialog. */
  dialogs: Record<string, boolean>
  openDialog: (id: string) => void
  closeDialog: (id: string) => void
  /** The lesson the learner asked for. The lessons feature renders it and opens its panel. */
  lesson: LessonRef | null
}

export const useShellStore = create<ShellState>()((set, get) => ({
  openPanels: {},
  openPanel: (id, region) => {
    // Default to the region the panel was contributed to; fall back to the right side.
    const target = region ?? getPanels().find((p) => p.id === id)?.region ?? 'right'
    set({ openPanels: { ...get().openPanels, [target]: id } })
  },
  closePanel: (region) => set({ openPanels: { ...get().openPanels, [region]: null } }),
  dialogs: {},
  openDialog: (id) => set({ dialogs: { ...get().dialogs, [id]: true } }),
  closeDialog: (id) => set({ dialogs: { ...get().dialogs, [id]: false } }),
  lesson: null,
}))

/** Open a lesson (and optionally a section) from anywhere: a refusal, an info button, a report. */
export function openLesson(ref: LessonRef): void {
  useShellStore.setState({ lesson: ref })
  useShellStore.getState().openPanel('lessons', 'right')
}

export function closeLesson(): void {
  useShellStore.setState({ lesson: null })
}
