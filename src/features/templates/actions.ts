import { create } from 'zustand'
import { createDesign } from '@/core/design/design'
import type { Design } from '@/core/design/schema'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { useShellStore } from '@/core/shell/shellStore'
import { projectStorage } from '@/core/storage/projectStorage'
import { useDesignStore } from '@/core/store/designStore'
import { TEMPLATE_EXTENSION_KEY, type Template } from '@/modules/templates/types'
import { toast } from '@/ui'
import { getTemplate } from './registry'
import { useTourStore } from './tourStore'
import { translate } from './useT'

export const TEMPLATES_DIALOG = 'templates'

/** What the learner asked to open. */
export type OpenRequest =
  { kind: 'template'; template: Template; tour: boolean } | { kind: 'blank' }

/** The editable copy of a template: a fresh design id and the template's name (REQ-006.3). */
export function copyOfTemplate(template: Template): Design {
  const design = template.build()
  const now = new Date().toISOString()
  return { ...design, name: template.name, createdAt: now, updatedAt: now }
}

/** The template a design was opened from, read from its `templates` extension. */
export function templateOfDesign(design: Design): Template | undefined {
  const mark = design.extensions[TEMPLATE_EXTENSION_KEY]
  if (typeof mark !== 'object' || mark === null || Array.isArray(mark)) return undefined
  const id = (mark as Record<string, unknown>).id
  return typeof id === 'string' ? getTemplate(id) : undefined
}

function perform(request: OpenRequest): Design {
  const design = request.kind === 'blank' ? createDesign() : copyOfTemplate(request.template)
  useDesignStore.getState().load(design)
  useSelectionStore.getState().clear()
  useShellStore.getState().closeDialog(TEMPLATES_DIALOG)
  const tour = useTourStore.getState()
  tour.exit()
  if (request.kind === 'template' && request.tour) tour.start(request.template)
  toast.success(
    request.kind === 'blank'
      ? translate('openedBlank')
      : translate('opened', { name: request.template.name }),
  )
  return design
}

interface PendingState {
  /** Set while the learner is asked whether to discard unsaved changes. */
  pending: OpenRequest | null
  /** Open now, or ask first when the current design has unsaved changes. Returns true when it opened. */
  request: (request: OpenRequest) => boolean
  confirm: () => void
  cancel: () => void
}

export const useOpenRequest = create<PendingState>()((set, get) => ({
  pending: null,
  request(request) {
    if (useDesignStore.getState().dirty) {
      set({ pending: request })
      return false
    }
    perform(request)
    return true
  },
  confirm() {
    const { pending } = get()
    set({ pending: null })
    if (pending) perform(pending)
  },
  cancel: () => set({ pending: null }),
}))

/**
 * Whether the gallery should open by itself (REQ-006.1): nothing is saved anywhere and the canvas
 * is empty. When an autosave exists the projects feature offers to restore it, and the gallery
 * stays out of its way.
 */
export function isFirstVisit(): boolean {
  const { design, dirty } = useDesignStore.getState()
  if (dirty || design.nodes.length > 0) return false
  return projectStorage.loadAutosave() === null && projectStorage.list().length === 0
}
