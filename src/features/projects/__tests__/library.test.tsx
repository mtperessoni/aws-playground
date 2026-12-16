import '@/ui/__tests__/helpers'
import '@/core/bootstrap'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDesign } from '@/core/design/design'
import { useShellStore } from '@/core/shell/shellStore'
import { useDesignStore } from '@/core/store/designStore'
import { toast } from '@/ui'
import { resolveLibraryConflict, saveToLibrary } from '../actions'
import { formatWhen, LibraryConflictDialog } from '../FileDialogs'
import {
  addToLibrary,
  duplicateProject,
  newerLibraryCopy,
  removeProject,
  renameProject,
} from '../library'
import { storageProblemMessage } from '../messages'
import { PROJECTS_DIALOG, ProjectsDialog } from '../ProjectsDialog'
import { resetProjectsUi, useProjectsUi } from '../projectsUi'
import { fakeStorage, sampleDesign } from './testkit'

beforeEach(() => {
  useDesignStore.getState().load(createDesign())
  useShellStore.setState({ dialogs: {} })
  resetProjectsUi()
  vi.spyOn(toast, 'success').mockReturnValue(1)
  vi.spyOn(toast, 'info').mockReturnValue(1)
  vi.spyOn(toast, 'error').mockReturnValue(1)
})
afterEach(() => vi.restoreAllMocks())

describe('REQ-001.11 project library functions', () => {
  it('saves, duplicates, renames and removes against a ProjectStorage', () => {
    const storage = fakeStorage()
    const a = sampleDesign('Alpha')
    expect(storage.save(a)).toEqual({ ok: true })

    const copy = duplicateProject(storage, a.id)
    expect(copy.ok && copy.design.id).not.toBe(a.id)
    expect(
      storage
        .list()
        .map((p) => p.name)
        .sort(),
    ).toEqual(['Alpha', 'Alpha (copy)'])

    expect(renameProject(storage, a.id, '  Beta  ')).toEqual({ ok: true })
    expect(storage.load(a.id)?.name).toBe('Beta')
    expect(renameProject(storage, a.id, '   ')).toEqual({ ok: false, reason: 'not-found' })

    removeProject(storage, a.id)
    expect(storage.list().map((p) => p.name)).toEqual(['Alpha (copy)'])
    expect(duplicateProject(storage, 'ghost')).toEqual({ ok: false, reason: 'not-found' })
  })

  it('adding a file to the library never overwrites the project it came from', () => {
    const storage = fakeStorage()
    const a = sampleDesign('Same')
    storage.save(a)
    const added = addToLibrary(storage, a)
    expect(added.ok && added.design.id).not.toBe(a.id)
    expect(storage.list()).toHaveLength(2)
  })

  it('reports quota and unavailable storage as results, never as throws', () => {
    for (const reason of ['quota', 'unavailable'] as const) {
      const storage = fakeStorage(reason)
      expect(addToLibrary(storage, sampleDesign())).toEqual({ ok: false, reason })
      expect(storageProblemMessage(reason)).toMatch(/Download the design as a file/)
    }
  })

  it('Save current to library marks the design saved, or explains the refusal', () => {
    const storage = fakeStorage()
    useDesignStore.getState().load(sampleDesign('Mine'), { dirty: true })
    expect(saveToLibrary(storage)).toBe(true)
    expect(storage.list().map((p) => p.name)).toEqual(['Mine'])
    expect(useDesignStore.getState().dirty).toBe(false)

    useDesignStore.getState().load(sampleDesign('Mine 2'), { dirty: true })
    const onProblem = vi.fn()
    expect(saveToLibrary(fakeStorage('quota'), onProblem)).toBe(false)
    expect(onProblem).toHaveBeenCalledWith('quota')
    expect(useDesignStore.getState().dirty).toBe(true)
  })
})

describe('REQ-001.11 project library dialog', () => {
  const openDialog = () => useShellStore.getState().openDialog(PROJECTS_DIALOG)

  it('lists name, last modified and node count, and says when it is empty', async () => {
    const storage = fakeStorage()
    const { rerender } = render(<ProjectsDialog storage={storage} />)
    openDialog()
    expect(await screen.findByText('No saved projects yet')).toBeVisible()

    storage.save({ ...sampleDesign('Web tier'), updatedAt: '2026-03-04T10:00:00.000Z' })
    useShellStore.getState().closeDialog(PROJECTS_DIALOG)
    rerender(<ProjectsDialog storage={storage} />)
    openDialog()
    const table = await screen.findByRole('table', { name: 'Saved projects' })
    const row = within(table).getByRole('row', { name: /Web tier/ })
    expect(within(row).getByText('3')).toBeVisible()
    expect(within(row).getByText(/2026/)).toBeVisible()
  })

  it('opens, renames, duplicates and deletes (with confirmation)', async () => {
    const user = userEvent.setup()
    const storage = fakeStorage()
    storage.save(sampleDesign('Alpha'))
    render(<ProjectsDialog storage={storage} />)
    openDialog()

    // Duplicate
    await user.click(await screen.findByRole('button', { name: 'Duplicate Alpha' }))
    expect(await screen.findByRole('row', { name: /Alpha \(copy\)/ })).toBeVisible()

    // Rename
    await user.click(screen.getByRole('button', { name: 'Rename Alpha (copy)' }))
    const input = await screen.findByRole('textbox', { name: 'Project name' })
    await user.clear(input)
    await user.type(input, 'Gamma{Enter}')
    expect(await screen.findByRole('row', { name: /Gamma/ })).toBeVisible()
    expect(
      storage
        .list()
        .map((p) => p.name)
        .sort(),
    ).toEqual(['Alpha', 'Gamma'])

    // Delete asks first
    await user.click(screen.getByRole('button', { name: 'Delete Gamma' }))
    const confirm = await screen.findByRole('alertdialog')
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    expect(storage.list()).toHaveLength(2)
    await user.click(screen.getByRole('button', { name: 'Delete Gamma' }))
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Delete project',
      }),
    )
    await waitFor(() => expect(storage.list().map((p) => p.name)).toEqual(['Alpha']))

    // Open
    await user.click(screen.getByRole('button', { name: 'Open Alpha' }))
    await waitFor(() => expect(useDesignStore.getState().design.name).toBe('Alpha'))
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Project library' })).toBeNull(),
    )
  })

  it('Save current to library lists it, and a full browser gets a clear message and a file export', async () => {
    const user = userEvent.setup()
    const storage = fakeStorage()
    useDesignStore.getState().load(sampleDesign('Kept'), { dirty: true })
    const { unmount } = render(<ProjectsDialog storage={storage} />)
    openDialog()
    await user.click(await screen.findByRole('button', { name: 'Save current to library' }))
    expect(await screen.findByRole('row', { name: /Kept/ })).toBeVisible()
    expect(useDesignStore.getState().dirty).toBe(false)
    unmount()
    useShellStore.setState({ dialogs: {} })

    const full = fakeStorage('quota')
    render(<ProjectsDialog storage={full} />)
    openDialog()
    await user.click(await screen.findByRole('button', { name: 'Save current to library' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Browser storage is full')
    expect(alert).toHaveTextContent('Download the design as a file')
    expect(within(alert).getByRole('button', { name: 'Download design file' })).toBeVisible()
  })
})

describe('REQ-001.11 save to library never silently destroys a newer copy', () => {
  const OLD = '2026-01-01T00:00:00.000Z'
  const NEW = '2026-06-01T00:00:00.000Z'
  const older = () => ({ ...sampleDesign('Atlas'), id: 'design_atlas', updatedAt: OLD })
  const newer = () => ({ ...older(), name: 'Atlas v2', updatedAt: NEW })

  it('finds a stored copy of the same id that is later than the working design', () => {
    const storage = fakeStorage()
    expect(newerLibraryCopy(storage, older())).toBeNull()
    storage.save(newer())
    expect(newerLibraryCopy(storage, older())?.updatedAt).toBe(NEW)
    expect(newerLibraryCopy(storage, newer())).toBeNull()
    expect(
      newerLibraryCopy(storage, { ...newer(), updatedAt: '2027-01-01T00:00:00.000Z' }),
    ).toBeNull()
    expect(newerLibraryCopy(storage, { ...older(), id: 'someone-else' })).toBeNull()
  })

  it('asks instead of overwriting, and a refusal changes nothing', () => {
    const storage = fakeStorage()
    storage.save(newer())
    useDesignStore.getState().load(older(), { dirty: true })

    expect(saveToLibrary(storage)).toBe(false)
    expect(storage.load('design_atlas')?.name).toBe('Atlas v2')
    expect(useDesignStore.getState().dirty).toBe(true)
    expect(useProjectsUi.getState().libraryConflict?.stored.updatedAt).toBe(NEW)

    expect(resolveLibraryConflict('cancel', storage)).toBe(false)
    expect(useProjectsUi.getState().libraryConflict).toBeNull()
    expect(storage.load('design_atlas')?.name).toBe('Atlas v2')
    expect(storage.list()).toHaveLength(1)
  })

  it('"Replace" overwrites the newer copy and marks the design saved', () => {
    const storage = fakeStorage()
    storage.save(newer())
    useDesignStore.getState().load(older(), { dirty: true })
    saveToLibrary(storage)
    expect(resolveLibraryConflict('replace', storage)).toBe(true)
    expect(storage.load('design_atlas')?.updatedAt).toBe(OLD)
    expect(useDesignStore.getState().dirty).toBe(false)
  })

  it('"Save as a new project" keeps both: a copy with a new id and the name suffix', () => {
    const storage = fakeStorage()
    storage.save(newer())
    useDesignStore.getState().load(older(), { dirty: true })
    saveToLibrary(storage)
    expect(resolveLibraryConflict('copy', storage)).toBe(true)
    expect(storage.load('design_atlas')?.name).toBe('Atlas v2')
    const names = storage
      .list()
      .map((p) => p.name)
      .sort()
    expect(names).toEqual(['Atlas (copy)', 'Atlas v2'])
    const shown = useDesignStore.getState().design
    expect(shown.name).toBe('Atlas (copy)')
    expect(shown.id).not.toBe('design_atlas')
    expect(storage.load(shown.id)?.nodes).toHaveLength(older().nodes.length)
    expect(useDesignStore.getState().dirty).toBe(false)
  })

  it('a refused write on the way out is explained, never thrown', () => {
    const onProblem = vi.fn()
    const storage = fakeStorage()
    storage.save(newer())
    useDesignStore.getState().load(older(), { dirty: true })
    saveToLibrary(storage)
    const full = fakeStorage('quota')
    expect(resolveLibraryConflict('copy', full, onProblem)).toBe(false)
    expect(onProblem).toHaveBeenCalledWith('quota')
    expect(useDesignStore.getState().design.id).toBe('design_atlas')
  })

  it('the dialog shows both times and offers Replace, Save as a new project and Cancel', async () => {
    const user = userEvent.setup()
    const storage = fakeStorage()
    storage.save(newer())
    useDesignStore.getState().load(older(), { dirty: true })
    render(
      <>
        <ProjectsDialog storage={storage} />
        <LibraryConflictDialog storage={storage} />
      </>,
    )
    useShellStore.getState().openDialog(PROJECTS_DIALOG)
    await user.click(await screen.findByRole('button', { name: 'Save current to library' }))

    const confirm = await screen.findByRole('alertdialog', {
      name: 'Replace the newer library copy?',
    })
    expect(within(confirm).getByText('Library copy')).toBeVisible()
    expect(within(confirm).getByText('This design')).toBeVisible()
    expect(within(confirm).getByText(formatWhen(NEW))).toBeVisible()
    expect(within(confirm).getByText(formatWhen(OLD))).toBeVisible()
    expect(within(confirm).getByRole('button', { name: 'Replace library copy' })).toBeVisible()
    expect(storage.load('design_atlas')?.name).toBe('Atlas v2')

    await user.click(within(confirm).getByRole('button', { name: 'Save as a new project' }))
    expect(await screen.findByRole('row', { name: /Atlas \(copy\)/ })).toBeVisible()
    expect(screen.getByRole('row', { name: /Atlas v2/ })).toBeVisible()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('Cancel in the dialog leaves the library as it was', async () => {
    const user = userEvent.setup()
    const storage = fakeStorage()
    storage.save(newer())
    useDesignStore.getState().load(older(), { dirty: true })
    render(<LibraryConflictDialog storage={storage} />)
    saveToLibrary(storage)
    const confirm = await screen.findByRole('alertdialog')
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(storage.load('design_atlas')?.name).toBe('Atlas v2')
    expect(useProjectsUi.getState().libraryConflict).toBeNull()
  })
})
