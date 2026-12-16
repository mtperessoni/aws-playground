import { Copy, Download, FolderOpen, Library, Pencil, Save, Trash2, Upload } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { parseDesignFile } from '@/core/files/designFile'
import { saveDesignToFile } from '@/core/files/io'
import { useShellStore } from '@/core/shell/shellStore'
import {
  type ProjectMeta,
  type ProjectStorage,
  projectStorage,
} from '@/core/storage/projectStorage'
import { useDesignStore } from '@/core/store/designStore'
import {
  Badge,
  Button,
  Callout,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  IconButton,
  Input,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from '@/ui'
import { openFromLibrary, pickFile, saveToLibrary } from './actions'
import { formatWhen } from './FileDialogs'
import { addToLibrary, duplicateProject, removeProject, renameProject } from './library'
import { describeFileError, type StorageProblem, storageProblemMessage } from './messages'
import { useProjectsUi } from './projectsUi'

export const PROJECTS_DIALOG = 'projects'

/** The project library: what this browser keeps, with open, rename, duplicate and delete. */
export function ProjectsDialog({ storage = projectStorage }: { storage?: ProjectStorage }) {
  const open = useShellStore((s) => Boolean(s.dialogs[PROJECTS_DIALOG]))
  const closeDialog = useShellStore((s) => s.closeDialog)
  return (
    <Dialog open={open} onOpenChange={(o) => !o && closeDialog(PROJECTS_DIALOG)}>
      {open ? (
        <DialogContent
          size="lg"
          title="Project library"
          description="Designs kept in this browser. A downloaded file is the only copy that survives clearing site data."
        >
          <LibraryBody storage={storage} onClose={() => closeDialog(PROJECTS_DIALOG)} />
        </DialogContent>
      ) : null}
    </Dialog>
  )
}

function LibraryBody({ storage, onClose }: { storage: ProjectStorage; onClose: () => void }) {
  const currentId = useDesignStore((s) => s.design.id)
  const [projects, setProjects] = useState<ProjectMeta[]>(() => storage.list())
  const [problem, setProblem] = useState<StorageProblem | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<ProjectMeta | null>(null)
  const [deleting, setDeleting] = useState<ProjectMeta | null>(null)

  const revision = useProjectsUi((s) => s.libraryRevision)
  const refresh = useCallback(() => setProjects(storage.list()), [storage])
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-read when the library changed elsewhere
  useEffect(refresh, [refresh, revision])

  const report = (reason: StorageProblem | 'not-found') => {
    if (reason === 'not-found') setNotice('That project could not be read, so it was not changed.')
    else setProblem(reason)
  }
  const clearMessages = () => {
    setProblem(null)
    setNotice(null)
  }

  const saveCurrent = () => {
    clearMessages()
    saveToLibrary(storage, setProblem)
    refresh()
  }

  const importFile = async () => {
    clearMessages()
    const file = await pickFile()
    if (!file) return
    const parsed = parseDesignFile(await file.text())
    if (!parsed.ok) {
      setNotice(`${file.name}: ${describeFileError(parsed.error).title}. ${parsed.error.message}`)
      return
    }
    const added = addToLibrary(storage, parsed.design)
    if (!added.ok) return report(added.reason)
    toast.success(`Added "${parsed.design.name}" to your project library`)
    refresh()
  }

  const duplicate = (p: ProjectMeta) => {
    clearMessages()
    const result = duplicateProject(storage, p.id)
    if (!result.ok) report(result.reason)
    refresh()
  }

  const openProject = (p: ProjectMeta) => {
    clearMessages()
    // The unsaved-changes dialog may open over this one; close the library only once it has opened.
    if (openFromLibrary(p.id, storage, onClose) === 'missing') {
      setNotice(`"${p.name}" could not be read from browser storage.`)
      refresh()
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" leadingIcon={<Save />} onClick={saveCurrent}>
          Save current to library
        </Button>
        <Button leadingIcon={<Upload />} onClick={importFile}>
          Import file…
        </Button>
      </div>

      {problem ? (
        <Callout
          tone="block"
          title={
            problem === 'quota' ? 'Browser storage is full' : 'Browser storage is not available'
          }
          action={
            <Button
              size="sm"
              leadingIcon={<Download />}
              onClick={() => saveDesignToFile(useDesignStore.getState().design)}
            >
              Download design file
            </Button>
          }
        >
          {storageProblemMessage(problem)}
        </Callout>
      ) : null}
      {notice ? (
        <Callout tone="warn" title="Could not complete that">
          {notice}
        </Callout>
      ) : null}

      {projects.length === 0 ? (
        <EmptyState
          icon={<Library />}
          title="No saved projects yet"
          description="Use “Save current to library” to keep the design on the canvas in this browser."
        />
      ) : (
        <Table aria-label="Saved projects">
          <TableCaption className="sr-only">Saved projects, newest first</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Last modified</TableHead>
              <TableHead className="text-right">Components</TableHead>
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {projects.map((p) => (
              <TableRow key={p.id} data-project-id={p.id}>
                <TableCell className="max-w-64">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium">{p.name}</span>
                    {p.id === currentId ? <Badge tone="brand">Current</Badge> : null}
                  </div>
                </TableCell>
                <TableCell className="text-fg-muted">{formatWhen(p.updatedAt)}</TableCell>
                <TableCell className="text-right font-mono">{p.nodeCount}</TableCell>
                <TableCell>
                  <div className="flex justify-end gap-1">
                    <IconButton
                      label={`Open ${p.name}`}
                      icon={<FolderOpen />}
                      size="sm"
                      onClick={() => openProject(p)}
                    />
                    <IconButton
                      label={`Rename ${p.name}`}
                      icon={<Pencil />}
                      size="sm"
                      onClick={() => setRenaming(p)}
                    />
                    <IconButton
                      label={`Duplicate ${p.name}`}
                      icon={<Copy />}
                      size="sm"
                      onClick={() => duplicate(p)}
                    />
                    <IconButton
                      label={`Delete ${p.name}`}
                      icon={<Trash2 />}
                      size="sm"
                      onClick={() => setDeleting(p)}
                    />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <RenameDialog
        project={renaming}
        onCancel={() => setRenaming(null)}
        onRename={(name) => {
          if (!renaming) return
          clearMessages()
          const result = renameProject(storage, renaming.id, name)
          if (!result.ok) report(result.reason)
          setRenaming(null)
          refresh()
        }}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        tone="danger"
        title={`Delete "${deleting?.name ?? ''}"?`}
        description="It is removed from this browser. Downloaded files are not affected."
        confirmLabel="Delete project"
        onConfirm={() => {
          if (deleting) {
            removeProject(storage, deleting.id)
            toast.info(`Deleted "${deleting.name}"`)
          }
          setDeleting(null)
          refresh()
        }}
      />
    </div>
  )
}

function RenameDialog({
  project,
  onRename,
  onCancel,
}: {
  project: ProjectMeta | null
  onRename: (name: string) => void
  onCancel: () => void
}) {
  const [draft, setDraft] = useState('')
  useEffect(() => setDraft(project?.name ?? ''), [project])
  const valid = draft.trim().length > 0
  return (
    <Dialog open={project !== null} onOpenChange={(o) => !o && onCancel()}>
      {project ? (
        <DialogContent
          size="sm"
          title="Rename project"
          footer={
            <>
              <Button onClick={onCancel}>Cancel</Button>
              <Button variant="primary" disabled={!valid} onClick={() => onRename(draft)}>
                Rename
              </Button>
            </>
          }
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (valid) onRename(draft)
            }}
          >
            <Field label="Project name">
              <Input
                autoFocus
                value={draft}
                maxLength={80}
                onChange={(e) => setDraft(e.target.value)}
                onFocus={(e) => e.currentTarget.select()}
              />
            </Field>
          </form>
        </DialogContent>
      ) : null}
    </Dialog>
  )
}

/** Opens the library from anywhere. */
export function openProjectsDialog(): void {
  useShellStore.getState().openDialog(PROJECTS_DIALOG)
}
