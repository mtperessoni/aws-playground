import type { Contributions } from '@/core/shell/contributions'
import {
  ExportMenu,
  NewButton,
  OpenButton,
  ProjectsButton,
  SaveButton,
  UnsavedIndicator,
} from './FileToolbar'
import { ProjectsController } from './ProjectsController'

/** Save, open, export, the project library and autosave (PRD-001 REQ-001.11 and REQ-001.13). */
export default {
  toolbar: [
    { id: 'file-new', group: 'file', order: 10, component: NewButton },
    { id: 'file-open', group: 'file', order: 20, component: OpenButton },
    { id: 'file-save', group: 'file', order: 30, component: SaveButton },
    { id: 'file-export', group: 'file', order: 40, component: ExportMenu },
    { id: 'file-projects', group: 'file', order: 50, component: ProjectsButton },
    { id: 'file-unsaved', group: 'file', order: 60, component: UnsavedIndicator },
  ],
  overlays: [{ id: 'projects-controller', component: ProjectsController }],
} satisfies Contributions
