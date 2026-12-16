import {
  DiscardDialog,
  DropOverlay,
  DroppedFileDialog,
  FileErrorDialog,
  LibraryConflictDialog,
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
  const { restorable, restorableWrittenAt, restore, startFresh } = useAutosaveLifecycle()
  useUnsavedWarning()
  useSaveShortcut()
  // A dropped file must not replace the design while the restore prompt waits for an answer.
  useFileDrop(restorable !== null)
  return (
    <>
      <ProjectsDialog />
      <FileErrorDialog />
      <DroppedFileDialog />
      <DiscardDialog />
      <LibraryConflictDialog />
      <RestoreDialog
        design={restorable}
        writtenAt={restorableWrittenAt}
        onRestore={restore}
        onStartFresh={startFresh}
      />
      <DropOverlay />
    </>
  )
}
