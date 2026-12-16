import type { Contributions } from '@/core/shell/contributions'
import { TemplatesOverlay } from './TemplatesOverlay'
import { TemplatesButton, TourButton } from './ToolbarButtons'

/** The template gallery (PRD-006): a "Templates" button, the gallery dialog and the guided tour. */
export default {
  toolbar: [
    { id: 'templates-open', group: 'file', order: 40, component: TemplatesButton },
    { id: 'templates-tour', group: 'help', order: 40, component: TourButton },
  ],
  overlays: [{ id: 'templates', component: TemplatesOverlay }],
} satisfies Contributions
