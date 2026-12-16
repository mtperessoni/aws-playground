import '@/ui/__tests__/helpers'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDesign } from '@/core/design/design'
import { serializeDesign } from '@/core/files/designFile'
import { createLocalProjectStorage, type ProjectStorage } from '@/core/storage/projectStorage'
import { useDesignStore } from '@/core/store/designStore'
import { toast } from '@/ui'
import { AUTOSAVE_DELAY_MS, isBlankDesign, readRestorable, startAutosave } from '../autosave'
import { registerExportEntry, useExportEntries } from '../exports'
import { formatWhen, RestoreDialog } from '../FileDialogs'
import { useAutosaveLifecycle, useFileDrop, useUnsavedWarning } from '../hooks'
import { resetProjectsUi, useProjectsUi } from '../projectsUi'
import { fakeStorage, sampleDesign } from './testkit'

beforeEach(() => {
  useDesignStore.getState().load(createDesign())
  vi.spyOn(toast, 'success').mockReturnValue(1)
  vi.spyOn(toast, 'warning').mockReturnValue(1)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const rename = (name: string) => useDesignStore.getState().rename(name)

describe('REQ-001.13 autosave', () => {
  it('writes once, after the debounce, with the latest design', () => {
    vi.useFakeTimers()
    const storage = fakeStorage()
    const saver = startAutosave({ storage, source: useDesignStore })
    rename('one')
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS - 1)
    rename('two')
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS - 1)
    expect(storage.autosaves).toHaveLength(0)
    vi.advanceTimersByTime(1)
    expect(storage.autosaves).toHaveLength(1)
    expect(storage.autosaves[0]?.name).toBe('two')
    saver.stop()
  })

  it('also saves a design loaded from a file, and ignores changes while paused', () => {
    vi.useFakeTimers()
    const storage = fakeStorage()
    const saver = startAutosave({ storage, source: useDesignStore, paused: true })
    rename('ignored')
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS * 2)
    expect(storage.autosaves).toHaveLength(0)
    saver.resume()
    useDesignStore.getState().load(sampleDesign('From a file'))
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS)
    expect(storage.autosaves.map((d) => d.name)).toEqual(['From a file'])
    saver.stop()
  })

  it('flush writes a pending change immediately (page is closing)', () => {
    vi.useFakeTimers()
    const storage = fakeStorage()
    const saver = startAutosave({ storage, source: useDesignStore })
    rename('closing')
    saver.flush()
    expect(storage.autosaves.map((d) => d.name)).toEqual(['closing'])
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS * 2)
    expect(storage.autosaves).toHaveLength(1)
    saver.stop()
  })

  it('a refused write is reported once, never thrown', () => {
    vi.useFakeTimers()
    const onProblem = vi.fn()
    const saver = startAutosave({
      storage: fakeStorage('quota'),
      source: useDesignStore,
      onProblem,
    })
    rename('a')
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS)
    rename('b')
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS)
    expect(onProblem).toHaveBeenCalledTimes(1)
    expect(onProblem).toHaveBeenCalledWith('quota')
    expect(useDesignStore.getState().design.name).toBe('b')
    saver.stop()
  })

  it('a blank autosave is not worth restoring', () => {
    const storage = fakeStorage()
    storage.saveAutosave(createDesign())
    expect(isBlankDesign(createDesign())).toBe(true)
    expect(readRestorable(storage)).toBeNull()
    storage.saveAutosave(sampleDesign())
    expect(readRestorable(storage)?.name).toBe('Sample')
  })
})

function Harness({ storage }: { storage: ReturnType<typeof fakeStorage> }) {
  const { restorable, restore, startFresh } = useAutosaveLifecycle(storage)
  return <RestoreDialog design={restorable} onRestore={restore} onStartFresh={startFresh} />
}

describe('REQ-001.13 restore prompt', () => {
  it('offers the last design, keeps the saved copy until answered, and Restore loads it', async () => {
    const user = userEvent.setup()
    const storage = fakeStorage()
    const last = sampleDesign('Last time')
    storage.saveAutosave(last)
    storage.autosaves.length = 0

    render(<Harness storage={storage} />)
    expect(await screen.findByRole('dialog', { name: 'Restore your last design?' })).toBeVisible()
    expect(screen.getByText('Last time')).toBeVisible()
    // While the prompt waits, changes must not overwrite the old copy.
    act(() => rename('typed too early'))
    expect(storage.loadAutosave()?.name).toBe('Last time')

    await user.click(screen.getByRole('button', { name: 'Restore' }))
    // The early typing is unsaved, so Restore asks like Open does; the learner agrees.
    const pending = useProjectsUi.getState().discard
    expect(pending).not.toBeNull()
    act(() => pending?.proceed())
    expect(useDesignStore.getState().design).toEqual(last)
    expect(useDesignStore.getState().dirty).toBe(true)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('Start fresh clears the saved copy and resumes autosave', async () => {
    const user = userEvent.setup()
    const storage = fakeStorage()
    storage.saveAutosave(sampleDesign('Old'))
    render(<Harness storage={storage} />)
    await user.click(await screen.findByRole('button', { name: 'Start fresh' }))
    expect(storage.loadAutosave()).toBeNull()
    expect(useDesignStore.getState().design.name).toBe('Untitled design')
    vi.useFakeTimers()
    act(() => rename('new work'))
    act(() => vi.advanceTimersByTime(AUTOSAVE_DELAY_MS))
    expect(storage.loadAutosave()?.name).toBe('new work')
  })

  it('Esc does not decide for the learner', async () => {
    const user = userEvent.setup()
    const storage = fakeStorage()
    storage.saveAutosave(sampleDesign('Old'))
    render(<Harness storage={storage} />)
    await screen.findByRole('dialog')
    await user.keyboard('{Escape}')
    expect(screen.getByRole('dialog', { name: 'Restore your last design?' })).toBeVisible()
    expect(storage.loadAutosave()?.name).toBe('Old')
  })

  it('no prompt without a worthwhile autosave', () => {
    const storage = fakeStorage()
    render(<Harness storage={storage} />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

function Warn() {
  useUnsavedWarning()
  return null
}

function Entries() {
  return (
    <ul>
      {useExportEntries().map((e) => (
        <li key={e.id}>{e.label}</li>
      ))}
    </ul>
  )
}

describe('leaving the page', () => {
  it('asks the browser to confirm only while the design is dirty', () => {
    render(<Warn />)
    const clean = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(clean)
    expect(clean.defaultPrevented).toBe(false)

    act(() => rename('changed'))
    const dirty = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(dirty)
    expect(dirty.defaultPrevented).toBe(true)

    act(() => useDesignStore.getState().markSaved())
    const saved = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(saved)
    expect(saved.defaultPrevented).toBe(false)
  })
})

describe('export menu extension point', () => {
  it('lists registered entries by order and removes them again', () => {
    render(<Entries />)
    let offB = () => {}
    let offA = () => {}
    act(() => {
      offB = registerExportEntry({ id: 'b', label: 'Second', order: 20, onSelect: () => undefined })
      offA = registerExportEntry({ id: 'a', label: 'First', order: 10, onSelect: () => undefined })
    })
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['First', 'Second'])
    act(() => {
      offA()
      offB()
    })
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
  })
})

function memoryStorage(): Storage {
  const m = new Map<string, string>()
  return {
    get length() {
      return m.size
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, v),
  }
}

function PromptHarness({ storage }: { storage: ProjectStorage }) {
  const { restorable, restorableWrittenAt, restore, startFresh } = useAutosaveLifecycle(storage)
  return (
    <RestoreDialog
      design={restorable}
      writtenAt={restorableWrittenAt}
      onRestore={restore}
      onStartFresh={startFresh}
    />
  )
}

describe('REQ-001.13 restore prompt and the shared autosave slot', () => {
  beforeEach(() => resetProjectsUi())

  it('the prompt says when the copy was written', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-16T09:30:00.000Z'))
    const backing = memoryStorage()
    createLocalProjectStorage(() => backing, 'tab-a').saveAutosave({
      ...sampleDesign('Written'),
      updatedAt: '2026-12-10T08:00:00.000Z',
    })
    vi.useRealTimers()
    render(<PromptHarness storage={createLocalProjectStorage(() => backing, 'tab-b')} />)
    const dialog = await screen.findByRole('dialog', { name: 'Restore your last design?' })
    expect(within(dialog).getByText('Saved in this browser')).toBeVisible()
    expect(within(dialog).getByText(formatWhen('2026-12-16T09:30:00.000Z'))).toBeVisible()
  })

  it('Start fresh in a second tab keeps the newer copy the first tab wrote after the prompt', async () => {
    const user = userEvent.setup()
    const backing = memoryStorage()
    const tabA = createLocalProjectStorage(() => backing, 'tab-a')
    const tabB = createLocalProjectStorage(() => backing, 'tab-b')
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-16T09:00:00.000Z'))
    tabA.saveAutosave(sampleDesign('Tab A first'))

    render(<PromptHarness storage={tabB} />)
    await screen.findByRole('dialog', { name: 'Restore your last design?' })

    vi.setSystemTime(new Date('2026-12-16T09:05:00.000Z'))
    tabA.saveAutosave(sampleDesign('Tab A newer'))
    vi.useRealTimers()
    const info = vi.spyOn(toast, 'info').mockReturnValue(1)

    await user.click(screen.getByRole('button', { name: 'Start fresh' }))
    expect(tabA.loadAutosave()?.name).toBe('Tab A newer')
    expect(info).toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('Start fresh deletes the copy the prompt showed when nobody wrote since', async () => {
    const user = userEvent.setup()
    const backing = memoryStorage()
    createLocalProjectStorage(() => backing, 'tab-a').saveAutosave(sampleDesign('Old'))
    const tabB = createLocalProjectStorage(() => backing, 'tab-b')
    render(<PromptHarness storage={tabB} />)
    await user.click(await screen.findByRole('button', { name: 'Start fresh' }))
    expect(tabB.loadAutosave()).toBeNull()
    expect(tabB.loadAutosaveMeta()).toBeNull()
  })

  it('Restore asks before replacing unsaved changes, and keeps the prompt until it goes ahead', async () => {
    const user = userEvent.setup()
    const storage = fakeStorage()
    storage.saveAutosave(sampleDesign('Last time'))
    // Blank but edited: the prompt shows, and the design is unsaved.
    act(() => rename('Typed before answering'))
    expect(useDesignStore.getState().dirty).toBe(true)
    render(<PromptHarness storage={storage} />)
    await user.click(await screen.findByRole('button', { name: 'Restore' }))

    const pending = useProjectsUi.getState().discard
    expect(pending).not.toBeNull()
    expect(useDesignStore.getState().design.name).toBe('Typed before answering')
    expect(screen.getByRole('dialog', { name: 'Restore your last design?' })).toBeVisible()

    act(() => pending?.proceed())
    expect(useDesignStore.getState().design.name).toBe('Last time')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('Restore with nothing unsaved still loads straight away', async () => {
    const user = userEvent.setup()
    const storage = fakeStorage()
    storage.saveAutosave(sampleDesign('Last time'))
    render(<PromptHarness storage={storage} />)
    await user.click(await screen.findByRole('button', { name: 'Restore' }))
    expect(useProjectsUi.getState().discard).toBeNull()
    expect(useDesignStore.getState().design.name).toBe('Last time')
  })
})

function Drop({ disabled }: { disabled: boolean }) {
  useFileDrop(disabled)
  return null
}

function dropFile(name: string, text: string): Event {
  const event = new Event('drop', { cancelable: true })
  const file = new File([text], name, { type: 'application/json' })
  Object.defineProperty(event, 'dataTransfer', { value: { types: ['Files'], files: [file] } })
  window.dispatchEvent(event)
  return event
}

describe('REQ-001.11 file drop while the restore prompt is showing', () => {
  beforeEach(() => resetProjectsUi())

  it('opens a dropped file normally', async () => {
    render(<Drop disabled={false} />)
    dropFile('a.awsplayground.json', serializeDesign(sampleDesign('Dropped')))
    await waitFor(() => expect(useProjectsUi.getState().dropped?.design.name).toBe('Dropped'))
  })

  it('ignores a dropped file, but still keeps the browser from navigating to it, while disabled', async () => {
    const { rerender } = render(<Drop disabled />)
    const event = dropFile('a.awsplayground.json', serializeDesign(sampleDesign('Dropped')))
    expect(event.defaultPrevented).toBe(true)
    await new Promise((r) => setTimeout(r, 50))
    expect(useProjectsUi.getState().dropped).toBeNull()
    expect(useProjectsUi.getState().dragging).toBe(false)

    // Once the prompt is answered, drops work again.
    rerender(<Drop disabled={false} />)
    dropFile('b.awsplayground.json', serializeDesign(sampleDesign('Later')))
    await waitFor(() => expect(useProjectsUi.getState().dropped?.design.name).toBe('Later'))
  })
})
