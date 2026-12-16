import '@/ui/__tests__/helpers'
import '@/core/bootstrap'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDesign } from '@/core/design/design'
import { useShellStore } from '@/core/shell/shellStore'
import { useDesignStore } from '@/core/store/designStore'
import { toast } from '@/ui'
import { saveToLibrary } from '../actions'
import { addToLibrary, duplicateProject, removeProject, renameProject } from '../library'
import { storageProblemMessage } from '../messages'
import { PROJECTS_DIALOG, ProjectsDialog } from '../ProjectsDialog'
import { resetProjectsUi } from '../projectsUi'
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
