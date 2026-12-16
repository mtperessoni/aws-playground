import { beforeEach, describe, expect, it } from 'vitest'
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
