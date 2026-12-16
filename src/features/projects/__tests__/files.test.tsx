import '@/ui/__tests__/helpers'
import '@/core/bootstrap'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDesign } from '@/core/design/design'
import { FILE_FORMAT } from '@/core/design/migrations'
import { type FileErrorCode, parseDesignFile, serializeDesign } from '@/core/files/designFile'
import { useDesignStore } from '@/core/store/designStore'
import { toast } from '@/ui'
import { applyOpenedDesign, newDesign, openFile, saveToFile } from '../actions'
import { DiscardDialog, DroppedFileDialog, FileErrorDialog } from '../FileDialogs'
import { FILE_ERROR_COPY } from '../messages'
import { resetProjectsUi, useProjectsUi } from '../projectsUi'
import { designFile, fileOf, misplacedEc2Design, sampleDesign } from './testkit'

beforeEach(() => {
  useDesignStore.getState().load(createDesign())
  resetProjectsUi()
})
afterEach(() => vi.restoreAllMocks())

describe('REQ-001.11 save then open', () => {
  it('round-trips the design through the downloaded file, deep-equal', async () => {
    const original = sampleDesign('Round trip')
    useDesignStore.getState().load(original, { dirty: true })

    let blob: Blob | undefined
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: (b: Blob) => {
        blob = b
        return 'blob:fake'
      },
      revokeObjectURL: () => undefined,
    })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    saveToFile()
    vi.unstubAllGlobals()

    expect(click).toHaveBeenCalledOnce()
    expect(blob).toBeDefined()
    expect(useDesignStore.getState().dirty).toBe(false)
    const text = await (blob as Blob).text()
    expect(JSON.parse(text)).toMatchObject({ format: FILE_FORMAT, design: { name: 'Round trip' } })

    useDesignStore.getState().load(createDesign('Something else'))
    await openFile(fileOf(text))
    expect(useDesignStore.getState().design).toEqual(original)
    expect(useDesignStore.getState().dirty).toBe(false)
  })

  it('opens a file with rule violations and counts the problems in the notice', async () => {
    const warning = vi.spyOn(toast, 'warning').mockReturnValue(1)
    await openFile(designFile(misplacedEc2Design()))
    expect(useDesignStore.getState().design.name).toBe('Misplaced')
    expect(useProjectsUi.getState().fileError).toBeNull()
    expect(warning).toHaveBeenCalledOnce()
    expect(String(warning.mock.calls[0]?.[0])).toMatch(
      /^Opened with \d+ problems? — see the Problems panel$/,
    )
  })

  it('opens a clean file with a plain confirmation', () => {
    const success = vi.spyOn(toast, 'success').mockReturnValue(1)
    const problems = applyOpenedDesign({ ...createDesign('Clean') })
    expect(problems).toBe(0)
    expect(success).toHaveBeenCalledWith('Opened Clean')
  })
})

describe('REQ-001.11 file errors', () => {
  const base = serializeDesign(sampleDesign())
  const broken = JSON.parse(base)
  broken.design.edges = [{ id: 'e', source: 'i', target: 'ghost', type: 'traffic', config: {} }]
  const damaged = JSON.parse(base)
  damaged.design.nodes = 5

  const cases: [FileErrorCode, string][] = [
    ['not-json', '{nope'],
    ['not-a-design-file', '{"hello":1}'],
    ['newer-version', `{"format":"${FILE_FORMAT}","formatVersion":999}`],
    ['invalid-structure', JSON.stringify(damaged)],
    ['broken-references', JSON.stringify(broken)],
  ]

  it.each(cases)('%s shows its own title, advice and the core message', async (code, text) => {
    render(<FileErrorDialog />)
    const current = useDesignStore.getState().design
    await act(async () => openFile(fileOf(text, 'bad.json')))

    const copy = FILE_ERROR_COPY[code]
    expect(await screen.findByRole('dialog', { name: copy.title })).toBeInTheDocument()
    expect(screen.getByText(copy.what)).toBeInTheDocument()
    expect(screen.getByText(copy.next)).toBeInTheDocument()
    const parsed = parseDesignFile(text)
    if (parsed.ok) throw new Error('fixture should not parse')
    expect(parsed.error.code).toBe(code)
    expect(screen.getByText(parsed.error.message)).toBeInTheDocument()
    for (const issue of parsed.error.issues ?? [])
      expect(screen.getByText(issue)).toBeInTheDocument()
    expect(screen.getByText(/bad\.json/)).toBeInTheDocument()
    // The design on the canvas is left alone.
    expect(useDesignStore.getState().design).toBe(current)
  })

  it('each code has distinct copy', () => {
    const titles = Object.values(FILE_ERROR_COPY).map((c) => c.title)
    expect(new Set(titles).size).toBe(titles.length)
  })
})

describe('unsaved-changes guard', () => {
  it('asks before a New design replaces unsaved work, and Cancel keeps it', async () => {
    const user = userEvent.setup()
    useDesignStore.getState().commit((d) => {
      d.name = 'Work in progress'
    })
    render(<DiscardDialog />)
    newDesign()
    expect(await screen.findByRole('dialog', { name: 'Discard unsaved changes?' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(useDesignStore.getState().design.name).toBe('Work in progress')
    expect(useProjectsUi.getState().discard).toBeNull()
  })

  it('Discard changes carries on', async () => {
    const user = userEvent.setup()
    useDesignStore.getState().commit((d) => {
      d.name = 'Work in progress'
    })
    render(<DiscardDialog />)
    newDesign()
    await user.click(await screen.findByRole('button', { name: 'Discard changes' }))
    expect(useDesignStore.getState().design.name).toBe('Untitled design')
    expect(useDesignStore.getState().dirty).toBe(false)
  })

  it('does not ask when nothing is unsaved', () => {
    newDesign()
    expect(useProjectsUi.getState().discard).toBeNull()
  })

  it('opening a file over unsaved work waits for the answer', async () => {
    const user = userEvent.setup()
    useDesignStore.getState().commit((d) => {
      d.name = 'Mine'
    })
    render(<DiscardDialog />)
    await act(async () => openFile(designFile(sampleDesign('Incoming'))))
    expect(useDesignStore.getState().design.name).toBe('Mine')
    await user.click(await screen.findByRole('button', { name: 'Discard changes' }))
    expect(useDesignStore.getState().design.name).toBe('Incoming')
  })
})

describe('REQ-001.11 dropped file', () => {
  it('offers Open and Add to library, and Open loads it', async () => {
    const user = userEvent.setup()
    render(<DroppedFileDialog />)
    await act(async () => openFile(designFile(sampleDesign('Dropped')), 'choose'))
    expect(useDesignStore.getState().design.name).not.toBe('Dropped')
    expect(await screen.findByRole('dialog', { name: 'Open Dropped?' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Add to library' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Open' }))
    await waitFor(() => expect(useDesignStore.getState().design.name).toBe('Dropped'))
  })
})
