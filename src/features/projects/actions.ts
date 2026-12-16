import { createDesign } from '@/core/design/design'
import type { Design } from '@/core/design/schema'
import { designFileName, type ParseResult, parseDesignFile } from '@/core/files/designFile'
import { saveDesignToFile } from '@/core/files/io'
import { evaluateDesign } from '@/core/rules/engine'
import { type ProjectStorage, projectStorage } from '@/core/storage/projectStorage'
import { useDesignStore } from '@/core/store/designStore'
import { toast } from '@/ui'
import {
  addToLibrary,
  newerLibraryCopy,
  saveCurrentAsNewProject,
  saveCurrentToLibrary,
} from './library'
import { pluralize, type StorageProblem, storageProblemMessage } from './messages'
import { useProjectsUi } from './projectsUi'

/**
 * The file and library flows as plain functions over the design store, so they can be unit tested
 * without rendering. The React side (`ProjectsController`, the toolbar) only calls these.
 */

/** Save (REQ-001.11): download the versioned file and mark the design saved. */
export function saveToFile(save: (design: Design) => void = saveDesignToFile): void {
  const { design, markSaved } = useDesignStore.getState()
  save(design)
  markSaved()
  toast.success(`Saved ${designFileName(design)}`)
}

/** Run `proceed` now, or after the learner agrees to lose unsaved changes. */
export function guardUnsaved(proceed: () => void): void {
  if (!useDesignStore.getState().dirty) {
    proceed()
    return
  }
  useProjectsUi.setState({ discard: { proceed } })
}

export function newDesign(): void {
  guardUnsaved(() => {
    useDesignStore.getState().load(createDesign())
    toast.info('Started a new design')
  })
}

/** How many problems (blocking rules and warnings, not advice) a design has, for the "opened with" notice. */
export function countProblems(design: Design): number {
  try {
    return evaluateDesign(design).filter((f) => f.severity !== 'advice').length
  } catch {
    return 0
  }
}

/** Replace the working design with an opened one. Rule violations never stop it (REQ-001.11). */
export function applyOpenedDesign(design: Design): number {
  useDesignStore.getState().load(design)
  const problems = countProblems(design)
  if (problems > 0) {
    toast.warning(`Opened with ${pluralize(problems, 'problem')} — see the Problems panel`)
  } else {
    toast.success(`Opened ${design.name}`)
  }
  return problems
}

export type OpenMode = 'open' | 'choose'

/**
 * Handle a parsed file. A broken file shows its reason. A readable one is opened (after the
 * unsaved-changes guard), or, with `choose` (drag and drop), the learner picks Open or Add to library.
 */
export function handleParsedFile(
  fileName: string,
  result: ParseResult,
  mode: OpenMode = 'open',
): void {
  if (!result.ok) {
    useProjectsUi.setState({ fileError: { fileName, error: result.error } })
    return
  }
  if (mode === 'choose') {
    useProjectsUi.setState({ dropped: { fileName, design: result.design } })
    return
  }
  guardUnsaved(() => applyOpenedDesign(result.design))
}

export async function openFile(file: File, mode: OpenMode = 'open'): Promise<void> {
  handleParsedFile(file.name, parseDesignFile(await file.text()), mode)
}

/** Open the native picker (an input attached to the page while it is open). `null` when cancelled. */
export function pickFile(accept = '.json,application/json'): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.hidden = true
    input.dataset.testid = 'design-file-input'
    const done = (file: File | null) => {
      input.remove()
      resolve(file)
    }
    input.addEventListener('change', () => done(input.files?.[0] ?? null))
    input.addEventListener('cancel', () => done(null))
    document.body.append(input)
    input.click()
  })
}

/** Toolbar "Open": pick a file and open it. */
export async function openFromPicker(): Promise<void> {
  const file = await pickFile()
  if (file) await openFile(file)
}

export type LibraryOpen = 'opened' | 'missing'

/** Load a library project into the editor (after the unsaved-changes guard). */
export function openFromLibrary(
  id: string,
  storage: ProjectStorage = projectStorage,
  onOpened?: () => void,
): LibraryOpen {
  const design = storage.load(id)
  if (!design) return 'missing'
  guardUnsaved(() => {
    applyOpenedDesign(design)
    onOpened?.()
  })
  return 'opened'
}

const bumpLibrary = () =>
  useProjectsUi.setState((s) => ({ libraryRevision: s.libraryRevision + 1 }))

const reportProblem = (reason: StorageProblem) => void toast.error(storageProblemMessage(reason))

/**
 * "Save current to library". A refusal (quota, unavailable) is passed to `onProblem`, which by
 * default explains it in a toast; it is never thrown. When the library already holds a NEWER copy
 * of the same project (an older file was opened), nothing is written: the learner is asked first
 * (`libraryConflict`, see `resolveLibraryConflict`) and this returns false.
 */
export function saveToLibrary(
  storage: ProjectStorage = projectStorage,
  onProblem: (reason: StorageProblem) => void = reportProblem,
): boolean {
  const { design, markSaved } = useDesignStore.getState()
  const stored = newerLibraryCopy(storage, design)
  if (stored) {
    useProjectsUi.setState({ libraryConflict: { stored, design } })
    return false
  }
  const result = saveCurrentToLibrary(storage, design)
  if (!result.ok) {
    if (result.reason !== 'not-found') onProblem(result.reason)
    return false
  }
  markSaved()
  toast.success(`Saved "${design.name}" to your project library`)
  return true
}

/**
 * The learner's answer to "Replace the newer library copy?": `replace` overwrites it with the
 * working design; `copy` keeps both by saving the working design as a new project (the editor
 * then shows that copy); `cancel` changes nothing.
 */
export function resolveLibraryConflict(
  choice: 'replace' | 'copy' | 'cancel',
  storage: ProjectStorage = projectStorage,
  onProblem: (reason: StorageProblem) => void = reportProblem,
): boolean {
  const conflict = useProjectsUi.getState().libraryConflict
  useProjectsUi.setState({ libraryConflict: null })
  if (!conflict || choice === 'cancel') return false
  const { design } = conflict
  if (choice === 'replace') {
    const result = saveCurrentToLibrary(storage, design)
    if (!result.ok) {
      if (result.reason !== 'not-found') onProblem(result.reason)
      return false
    }
    useDesignStore.getState().markSaved()
    bumpLibrary()
    toast.success(`Replaced "${design.name}" in your project library`)
    return true
  }
  const copy = saveCurrentAsNewProject(storage, design)
  if (!copy.ok) {
    if (copy.reason !== 'not-found') onProblem(copy.reason)
    return false
  }
  useDesignStore.getState().load(copy.design)
  bumpLibrary()
  toast.success(`Saved "${copy.design.name}" as a new project in your library`)
  return true
}

/** Add an opened or dropped design to the library without opening it. */
export function addDesignToLibrary(
  design: Design,
  storage: ProjectStorage = projectStorage,
): boolean {
  const result = addToLibrary(storage, design)
  if (!result.ok) {
    if (result.reason !== 'not-found') toast.error(storageProblemMessage(result.reason))
    return false
  }
  toast.success(`Added "${design.name}" to your project library`)
  return true
}
