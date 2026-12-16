import { beforeEach, describe, expect, it } from 'vitest'
import { serializeDesign } from '../files/designFile'
import { createLocalProjectStorage } from '../storage/projectStorage'
import { sampleDesign } from './fixtures'

function memoryStorage(limit = Number.POSITIVE_INFINITY): Storage {
  const m = new Map<string, string>()
  return {
    get length() {
      return m.size
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => {
      if ([...m.values()].join('').length + v.length > limit)
        throw new DOMException('full', 'QuotaExceededError')
      m.set(k, v)
    },
  }
}

describe('project storage', () => {
  let s: Storage
  beforeEach(() => {
    s = memoryStorage()
  })

  it('saves, lists newest first, loads and removes projects', () => {
    const store = createLocalProjectStorage(() => s)
    const a = { ...sampleDesign(), id: 'a', updatedAt: '2026-01-01T00:00:00Z' }
    const b = { ...sampleDesign(), id: 'b', updatedAt: '2026-02-01T00:00:00Z' }
    store.save(a)
    store.save(b)
    expect(store.list().map((m) => m.id)).toEqual(['b', 'a'])
    expect(store.load('a')).toEqual(a)
    store.save({ ...a, name: 'Renamed' })
    expect(store.list()).toHaveLength(2)
    store.remove('a')
    expect(store.list().map((m) => m.id)).toEqual(['b'])
    expect(store.load('a')).toBeNull()
  })

  it('keeps an autosave separate from the library', () => {
    const store = createLocalProjectStorage(() => s)
    const d = sampleDesign()
    expect(store.loadAutosave()).toBeNull()
    store.saveAutosave(d)
    expect(store.loadAutosave()).toEqual(d)
    expect(store.list()).toEqual([])
    store.clearAutosave()
    expect(store.loadAutosave()).toBeNull()
  })

  it('reports quota and unavailable storage instead of throwing', () => {
    expect(createLocalProjectStorage(() => memoryStorage(10)).save(sampleDesign())).toEqual({
      ok: false,
      reason: 'quota',
    })
    expect(createLocalProjectStorage(() => undefined).saveAutosave(sampleDesign())).toEqual({
      ok: false,
      reason: 'unavailable',
    })
  })

  it('ignores a corrupt entry', () => {
    s.setItem('awsp:v1:autosave', '{broken')
    expect(createLocalProjectStorage(() => s).loadAutosave()).toBeNull()
  })
})

describe('REQ-001.11 library index validation', () => {
  let s: Storage
  beforeEach(() => {
    s = memoryStorage()
  })
  const seed = (ids: string[]) => {
    const store = createLocalProjectStorage(() => s)
    ids.forEach((id, i) => {
      store.save({
        ...sampleDesign(),
        id,
        name: `P ${id}`,
        updatedAt: `2026-0${i + 1}-01T00:00:00Z`,
      })
    })
    return store
  }
  const ids = (store: ReturnType<typeof seed>) =>
    store
      .list()
      .map((m) => m.id)
      .sort()

  it('drops an index entry without updatedAt instead of throwing, and keeps the project reachable', () => {
    const store = seed(['a', 'b'])
    const index = JSON.parse(s.getItem('awsp:v1:index') as string)
    delete index[0].updatedAt
    index.push(null, 'junk', { id: 7 })
    s.setItem('awsp:v1:index', JSON.stringify(index))
    expect(() => store.list()).not.toThrow()
    expect(ids(store)).toEqual(['a', 'b'])
    expect(store.list().find((m) => m.id === 'a')?.updatedAt).toBe('2026-01-01T00:00:00Z')
  })

  it('rebuilds a corrupt index from the stored projects, and the next save keeps them all', () => {
    const store = seed(['a', 'b', 'c'])
    s.setItem('awsp:v1:index', '{broken')
    expect(ids(store)).toEqual(['a', 'b', 'c'])
    store.save({ ...sampleDesign(), id: 'd', updatedAt: '2026-05-01T00:00:00Z' })
    expect(ids(store)).toEqual(['a', 'b', 'c', 'd'])
    s.setItem('awsp:v1:index', '{broken')
    store.save({ ...sampleDesign(), id: 'e', updatedAt: '2026-06-01T00:00:00Z' })
    expect(JSON.parse(s.getItem('awsp:v1:index') as string)).toHaveLength(5)
  })

  it('rebuilds a missing index, ignoring project keys that do not parse', () => {
    const store = seed(['a', 'b'])
    s.removeItem('awsp:v1:index')
    s.setItem('awsp:v1:project:bad', '{not a design')
    expect(ids(store)).toEqual(['a', 'b'])
    s.setItem('awsp:v1:index', '"a string"')
    expect(ids(store)).toEqual(['a', 'b'])
  })
})

describe('REQ-001.13 autosave slot shared by tabs', () => {
  let s: Storage
  beforeEach(() => {
    s = memoryStorage()
  })
  it('records which tab wrote the autosave and when', () => {
    const tabA = createLocalProjectStorage(() => s, 'tab-a')
    expect(tabA.loadAutosaveMeta()).toBeNull()
    tabA.saveAutosave(sampleDesign())
    const meta = tabA.loadAutosaveMeta()
    expect(meta?.tabId).toBe('tab-a')
    expect(Number.isNaN(Date.parse(meta?.writtenAt ?? ''))).toBe(false)
    tabA.clearAutosave()
    expect(tabA.loadAutosaveMeta()).toBeNull()
    s.setItem('awsp:v1:autosave-meta', '{"tabId":1}')
    expect(tabA.loadAutosaveMeta()).toBeNull()
  })

  it("clearOwnAutosave removes this tab's own copy, or a legacy one with no record", () => {
    const tab = createLocalProjectStorage(() => s, 'tab-a')
    tab.saveAutosave(sampleDesign())
    expect(tab.clearOwnAutosave(null)).toBe(true)
    expect(tab.loadAutosave()).toBeNull()
    s.setItem('awsp:v1:autosave', serializeDesign(sampleDesign()))
    expect(tab.clearOwnAutosave(null)).toBe(true)
    expect(tab.loadAutosave()).toBeNull()
  })

  it("another tab's newer copy survives Start fresh, the copy the prompt showed does not", () => {
    const tabA = createLocalProjectStorage(() => s, 'tab-a')
    const tabB = createLocalProjectStorage(() => s, 'tab-b')
    tabA.saveAutosave({ ...sampleDesign(), name: 'A work' })
    const shownToB = tabB.loadAutosaveMeta()

    // Tab A keeps working after tab B's prompt appeared: B must not delete A's newer copy.
    tabA.saveAutosave({ ...sampleDesign(), name: 'A newer' })
    const newer = tabA.loadAutosaveMeta()
    s.setItem(
      'awsp:v1:autosave-meta',
      JSON.stringify({ ...newer, writtenAt: '2999-01-01T00:00:00.000Z' }),
    )
    expect(tabB.clearOwnAutosave(shownToB)).toBe(false)
    expect(tabB.loadAutosave()?.name).toBe('A newer')

    // Nobody wrote since the prompt: the shown copy may go.
    expect(tabB.clearOwnAutosave(tabB.loadAutosaveMeta())).toBe(true)
    expect(tabB.loadAutosave()).toBeNull()

    // A tab that never saw a prompt (null) cannot clear another tab's copy.
    tabA.saveAutosave({ ...sampleDesign(), name: 'A again' })
    expect(tabB.clearOwnAutosave(null)).toBe(false)
    expect(tabA.loadAutosave()?.name).toBe('A again')
  })
})
