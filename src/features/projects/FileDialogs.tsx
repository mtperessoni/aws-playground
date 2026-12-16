import { FileUp } from 'lucide-react'
import type { Design } from '@/core/design/schema'
import type { ProjectStorage } from '@/core/storage/projectStorage'
import { useDesignStore } from '@/core/store/designStore'
import { Button, Callout, ConfirmDialog, Dialog, DialogContent } from '@/ui'
import {
  addDesignToLibrary,
  applyOpenedDesign,
  guardUnsaved,
  resolveLibraryConflict,
  saveToFile,
} from './actions'
import { describeFileError, pluralize } from './messages'
import { useProjectsUi } from './projectsUi'

const MAX_ISSUES = 10

/** The learner is about to lose unsaved changes: cancel, discard, or save a file first. */
export function DiscardDialog() {
  const discard = useProjectsUi((s) => s.discard)
  const name = useDesignStore((s) => s.design.name)
  const close = () => useProjectsUi.setState({ discard: null })
  const proceed = (saveFirst: boolean) => {
    const next = discard?.proceed
    close()
    if (saveFirst) saveToFile()
    next?.()
  }
  return (
    <Dialog open={discard !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent
        size="sm"
        title="Discard unsaved changes?"
        description={`"${name}" has changes that are not saved to a file or your library.`}
        footer={
          <>
            <Button onClick={close}>Cancel</Button>
            <Button variant="danger" onClick={() => proceed(false)}>
              Discard changes
            </Button>
            <Button variant="primary" onClick={() => proceed(true)}>
              Save file, then continue
            </Button>
          </>
        }
      >
        <p className="text-sm text-fg-muted">
          Autosave keeps a copy in this browser, but only for your latest design.
        </p>
      </DialogContent>
    </Dialog>
  )
}

/**
 * "Save to library" would overwrite a NEWER copy of the same project (REQ-001.11): replace it, keep
 * both as a new project, or cancel.
 */
export function LibraryConflictDialog({ storage }: { storage?: ProjectStorage }) {
  const conflict = useProjectsUi((s) => s.libraryConflict)
  const answer = (choice: 'replace' | 'copy' | 'cancel') => resolveLibraryConflict(choice, storage)
  return (
    <ConfirmDialog
      open={conflict !== null}
      onOpenChange={(open) => !open && conflict && answer('cancel')}
      tone="danger"
      title="Replace the newer library copy?"
      description={
        conflict
          ? `"${conflict.stored.name}" in your library was saved more recently than the design on the canvas. Replacing it loses those newer changes.`
          : undefined
      }
      confirmLabel="Replace library copy"
      onConfirm={() => answer('replace')}
    >
      {conflict ? (
        <div className="flex flex-col gap-3">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-fg-muted">Library copy</dt>
            <dd className="font-medium">{formatWhen(conflict.stored.updatedAt)}</dd>
            <dt className="text-fg-muted">This design</dt>
            <dd className="font-medium">{formatWhen(conflict.design.updatedAt)}</dd>
          </dl>
          <div>
            <Button variant="primary" onClick={() => answer('copy')}>
              Save as a new project
            </Button>
            <p className="mt-1 text-xs text-fg-muted">
              Keeps both: this design is saved as "{conflict.design.name} (copy)".
            </p>
          </div>
        </div>
      ) : null}
    </ConfirmDialog>
  )
}

/** A file could not be opened: say why, in plain words, with the problems found. */
export function FileErrorDialog() {
  const fileError = useProjectsUi((s) => s.fileError)
  const close = () => useProjectsUi.setState({ fileError: null })
  const copy = fileError ? describeFileError(fileError.error) : null
  const issues = fileError?.error.issues ?? []
  return (
    <Dialog open={fileError !== null} onOpenChange={(open) => !open && close()}>
      {fileError && copy ? (
        <DialogContent
          size="md"
          title={copy.title}
          description={`Could not open ${fileError.fileName}. Your current design was not changed.`}
          footer={
            <Button variant="primary" onClick={close}>
              Close
            </Button>
          }
        >
          <div className="flex flex-col gap-3 text-sm" data-error-code={fileError.error.code}>
            <p>{copy.what}</p>
            <p className="text-fg-muted">{copy.next}</p>
            <Callout tone="block" title="What the app found">
              {fileError.error.message}
            </Callout>
            {issues.length > 0 ? (
              <div>
                <p className="mb-1 font-medium">{pluralize(issues.length, 'issue')}</p>
                <ul className="list-disc space-y-1 pl-5 font-mono text-xs text-fg-muted">
                  {issues.slice(0, MAX_ISSUES).map((issue) => (
                    <li key={issue}>{issue}</li>
                  ))}
                </ul>
                {issues.length > MAX_ISSUES ? (
                  <p className="mt-1 text-xs text-fg-muted">
                    and {issues.length - MAX_ISSUES} more
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        </DialogContent>
      ) : null}
    </Dialog>
  )
}

/** A readable file was dropped on the window: open it, or only add it to the library. */
export function DroppedFileDialog() {
  const dropped = useProjectsUi((s) => s.dropped)
  const close = () => useProjectsUi.setState({ dropped: null })
  const open = (design: Design) => {
    close()
    guardUnsaved(() => applyOpenedDesign(design))
  }
  return (
    <Dialog open={dropped !== null} onOpenChange={(o) => !o && close()}>
      {dropped ? (
        <DialogContent
          size="sm"
          title={`Open ${dropped.design.name}?`}
          description={`${dropped.fileName} has ${pluralize(dropped.design.nodes.length, 'component')}.`}
          footer={
            <>
              <Button onClick={close}>Cancel</Button>
              <Button
                onClick={() => {
                  addDesignToLibrary(dropped.design)
                  close()
                }}
              >
                Add to library
              </Button>
              <Button variant="primary" onClick={() => open(dropped.design)}>
                Open
              </Button>
            </>
          }
        >
          <p className="text-sm text-fg-muted">
            Open replaces the design on the canvas. Add to library keeps it as a separate project
            and leaves the canvas as it is.
          </p>
        </DialogContent>
      ) : null}
    </Dialog>
  )
}

/** REQ-001.13: the previous visit left a design behind. A choice is required, Esc does not decide. */
export function RestoreDialog({
  design,
  writtenAt,
  onRestore,
  onStartFresh,
}: {
  design: Design | null
  /** When the browser wrote this copy (the autosave record); unknown for an old copy. */
  writtenAt?: string | null
  onRestore: () => void
  onStartFresh: () => void
}) {
  return (
    <Dialog open={design !== null}>
      {design ? (
        <DialogContent
          size="sm"
          title="Restore your last design?"
          description="Your browser kept a copy of the last design you worked on."
          hideClose
          onEscapeKeyDown={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
          footer={
            <>
              <Button onClick={onStartFresh}>Start fresh</Button>
              <Button variant="primary" onClick={onRestore}>
                Restore
              </Button>
            </>
          }
        >
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-fg-muted">Name</dt>
            <dd className="truncate font-medium">{design.name}</dd>
            <dt className="text-fg-muted">Components</dt>
            <dd>{design.nodes.length}</dd>
            <dt className="text-fg-muted">Last changed</dt>
            <dd>{formatWhen(design.updatedAt)}</dd>
            {writtenAt ? (
              <>
                <dt className="text-fg-muted">Saved in this browser</dt>
                <dd>{formatWhen(writtenAt)}</dd>
              </>
            ) : null}
          </dl>
        </DialogContent>
      ) : null}
    </Dialog>
  )
}

export function formatWhen(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Unknown'
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
    date,
  )
}

/** Shown while a file is dragged over the window. */
export function DropOverlay() {
  const dragging = useProjectsUi((s) => s.dragging)
  if (!dragging) return null
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-modal flex items-center justify-center bg-scrim"
    >
      <div className="flex items-center gap-3 rounded-xl border-2 border-dashed border-primary-border bg-surface-raised px-6 py-5 text-lg font-semibold shadow-overlay">
        <FileUp className="size-6 text-primary-fg" />
        Drop a design file to open it
      </div>
    </div>
  )
}
