import type { Design } from '../design/schema'
import { parseDesignFile, serializeDesign } from '../files/designFile'

export interface ProjectMeta {
  id: string
  name: string
  updatedAt: string
  nodeCount: number
}

export type SaveResult = { ok: true } | { ok: false; reason: 'quota' | 'unavailable' }

/**
 * Where designs live in the browser. The playground has no back end, so this is the "project
 * library"; the localStorage adapter can be swapped for IndexedDB without touching callers.
 */
export interface ProjectStorage {
  list(): ProjectMeta[]
  load(id: string): Design | null
  save(design: Design): SaveResult
  remove(id: string): void
  /** The working copy offered for restore on the next visit (REQ-001.13). */
  saveAutosave(design: Design): SaveResult
  loadAutosave(): Design | null
  clearAutosave(): void
}

const NS = 'awsp:v1'
const INDEX_KEY = `${NS}:index`
const AUTOSAVE_KEY = `${NS}:autosave`
const projectKey = (id: string) => `${NS}:project:${id}`

function isQuota(err: unknown): boolean {
  return (
    err instanceof DOMException &&
    (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED')
  )
}

export function createLocalProjectStorage(
  getStorage: () => Storage | undefined = () => {
    try {
      return globalThis.localStorage
    } catch {
      return undefined
    }
  },
): ProjectStorage {
  const write = (key: string, value: string): SaveResult => {
    const s = getStorage()
    if (!s) return { ok: false, reason: 'unavailable' }
    try {
      s.setItem(key, value)
      return { ok: true }
    } catch (err) {
      return { ok: false, reason: isQuota(err) ? 'quota' : 'unavailable' }
    }
  }
  const read = (key: string): string | null => {
    try {
      return getStorage()?.getItem(key) ?? null
    } catch {
      return null
    }
  }
  const readIndex = (): ProjectMeta[] => {
    const text = read(INDEX_KEY)
    if (!text) return []
    try {
      const parsed: unknown = JSON.parse(text)
      return Array.isArray(parsed) ? (parsed as ProjectMeta[]) : []
    } catch {
      return []
    }
  }
  const loadKey = (key: string): Design | null => {
    const text = read(key)
    if (!text) return null
    const result = parseDesignFile(text)
    return result.ok ? result.design : null
  }

  return {
    list: () => readIndex().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    load: (id) => loadKey(projectKey(id)),
    save(design) {
      const saved = write(projectKey(design.id), serializeDesign(design))
      if (!saved.ok) return saved
      const meta: ProjectMeta = {
        id: design.id,
        name: design.name,
        updatedAt: design.updatedAt,
        nodeCount: design.nodes.length,
      }
      return write(
        INDEX_KEY,
        JSON.stringify([...readIndex().filter((m) => m.id !== design.id), meta]),
      )
    },
    remove(id) {
      try {
        getStorage()?.removeItem(projectKey(id))
      } catch {
        /* storage unavailable: nothing to remove */
      }
      write(INDEX_KEY, JSON.stringify(readIndex().filter((m) => m.id !== id)))
    },
    saveAutosave: (design) => write(AUTOSAVE_KEY, serializeDesign(design)),
    loadAutosave: () => loadKey(AUTOSAVE_KEY),
    clearAutosave() {
      try {
        getStorage()?.removeItem(AUTOSAVE_KEY)
      } catch {
        /* ignore */
      }
    },
  }
}

export const projectStorage: ProjectStorage = createLocalProjectStorage()
