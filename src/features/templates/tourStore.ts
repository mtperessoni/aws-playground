import { create } from 'zustand'
import { useSelectionStore } from '@/core/shell/selectionStore'
import type { Template } from '@/modules/templates/types'
import { getTemplate } from './registry'

/**
 * The guided tour of a template (REQ-006.4). `step` is the index of the step on show; one past the
 * last step is the closing screen, where the "next step" panel lives. Every step moves the canvas
 * focus to its component with `useSelectionStore().focus(nodeId)`.
 */
interface TourState {
  templateId: string | null
  step: number
  start: (template: Template) => void
  next: () => void
  back: () => void
  exit: () => void
}

function highlight(template: Template | undefined, step: number): void {
  const nodeId = template?.tour[step]?.nodeId ?? null
  useSelectionStore.getState().focus(nodeId)
}

export const useTourStore = create<TourState>()((set, get) => ({
  templateId: null,
  step: 0,
  start(template) {
    set({ templateId: template.id, step: 0 })
    highlight(template, 0)
  },
  next() {
    const { templateId, step } = get()
    const template = getTemplate(templateId)
    if (!template) return
    const to = Math.min(step + 1, template.tour.length)
    set({ step: to })
    highlight(template, to)
  },
  back() {
    const { templateId, step } = get()
    const template = getTemplate(templateId)
    if (!template) return
    const to = Math.max(step - 1, 0)
    set({ step: to })
    highlight(template, to)
  },
  exit() {
    if (get().templateId === null) return
    set({ templateId: null, step: 0 })
    useSelectionStore.getState().focus(null)
  },
}))
