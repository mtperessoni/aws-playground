import { create } from 'zustand'
import type { Design } from '@/core/design/schema'
import type { FileError } from '@/core/files/designFile'
import type { ProjectMeta } from '@/core/storage/projectStorage'

/** Transient UI state of the file flows. Never persisted; rendered by `ProjectsController`. */
export interface ProjectsUiState {
  /** Unsaved changes would be replaced: ask first. `proceed` carries on once the learner agrees. */
  discard: { proceed: () => void } | null
  /** A file that could not be opened, with the reason. */
  fileError: { fileName: string; error: FileError } | null
  /** A readable file dropped on the window: open it or add it to the library. */
  dropped: { fileName: string; design: Design } | null
  /** True while a file is being dragged over the window. */
  dragging: boolean
  /** "Save to library" would replace a newer stored copy of the same project: ask first. */
  libraryConflict: { stored: ProjectMeta; design: Design } | null
  /** Bumped when the library changes outside the library dialog, so an open dialog re-reads it. */
  libraryRevision: number
}

export const useProjectsUi = create<ProjectsUiState>()(() => ({
  discard: null,
  fileError: null,
  dropped: null,
  dragging: false,
  libraryConflict: null,
  libraryRevision: 0,
}))

export function resetProjectsUi(): void {
  useProjectsUi.setState({
    discard: null,
    fileError: null,
    dropped: null,
    dragging: false,
    libraryConflict: null,
    libraryRevision: 0,
  })
}
