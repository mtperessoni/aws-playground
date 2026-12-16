import '@/ui/__tests__/helpers'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDesign } from '@/core/design/design'
import { useDesignStore } from '@/core/store/designStore'
import { toast } from '@/ui'
import { AUTOSAVE_DELAY_MS, isBlankDesign, readRestorable, startAutosave } from '../autosave'
import { registerExportEntry, useExportEntries } from '../exports'
import { RestoreDialog } from '../FileDialogs'
import { useAutosaveLifecycle, useUnsavedWarning } from '../hooks'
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
