import {
  DiscardDialog,
  DropOverlay,
  DroppedFileDialog,
  FileErrorDialog,
  RestoreDialog,
} from './FileDialogs'
import { useAutosaveLifecycle, useFileDrop, useSaveShortcut, useUnsavedWarning } from './hooks'
import { ProjectsDialog } from './ProjectsDialog'

/**
 * Always mounted. Owns the global behaviour of the file flows (autosave, restore prompt, Ctrl+S,
 * drag and drop, the leave-page warning) and renders their dialogs. The logic is in `actions.ts`,
 * `autosave.ts`, `library.ts` and `hooks.ts`; this component only wires it up.
 */
export function ProjectsController() {
  const { restorable, restore, startFresh } = useAutosaveLifecycle()
  useUnsavedWarning()
  useSaveShortcut()
  useFileDrop()
  return (
    <>
      <ProjectsDialog />
      <FileErrorDialog />
      <DroppedFileDialog />
      <DiscardDialog />
      <RestoreDialog design={restorable} onRestore={restore} onStartFresh={startFresh} />
      <DropOverlay />
    </>
  )
}
