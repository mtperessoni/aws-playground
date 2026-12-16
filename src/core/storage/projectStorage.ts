import { z } from 'zod'
import { newId } from '../design/ids'
import type { Design } from '../design/schema'
import { parseDesignFile, serializeDesign } from '../files/designFile'

export interface ProjectMeta {
  id: string
  name: string
  updatedAt: string
  nodeCount: number
}

/** Which browser tab wrote the autosave, and when (REQ-001.13). Stored next to it, never inside it. */
export interface AutosaveMeta {
  tabId: string
  writtenAt: string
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
  /** Who wrote the autosave and when; `null` for a copy written before this was recorded. */
  loadAutosaveMeta(): AutosaveMeta | null
  /** Remove the autosave unconditionally. */
  clearAutosave(): void
  /**
   * Remove the autosave only when that is safe: this tab wrote it, nobody recorded an owner, or it
   * is still the very copy `shown` (what the restore prompt offered). Another tab's newer copy
   * stays, because all tabs share one slot. Returns whether it was removed.
   */
  clearOwnAutosave(shown: AutosaveMeta | null): boolean
}

const NS = 'awsp:v1'
const INDEX_KEY = `${NS}:index`
const AUTOSAVE_KEY = `${NS}:autosave`
const AUTOSAVE_META_KEY = `${NS}:autosave-meta`
const PROJECT_PREFIX = `${NS}:project:`
const projectKey = (id: string) => `${PROJECT_PREFIX}${id}`

const MetaSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  updatedAt: z.string(),
  nodeCount: z.number().int().min(0),
})
const AutosaveMetaSchema = z.object({ tabId: z.string().min(1), writtenAt: z.string().min(1) })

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
  /** Identifies this browser tab in the autosave record; a fresh one per storage instance. */
  tabId: string = newId('tab'),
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
  const loadKey = (key: string): Design | null => {
    const text = read(key)
    if (!text) return null
    const result = parseDesignFile(text)
    return result.ok ? result.design : null
  }
  const metaOf = (design: Design): ProjectMeta => ({
    id: design.id,
    name: design.name,
    updatedAt: design.updatedAt,
    nodeCount: design.nodes.length,
  })
  /** Every readable project, found by its own key. The index is only a cache of this. */
  const scanProjects = (): ProjectMeta[] => {
    const s = getStorage()
    if (!s) return []
    const keys: string[] = []
    try {
      for (let i = 0; i < s.length; i++) {
        const key = s.key(i)
        if (key?.startsWith(PROJECT_PREFIX)) keys.push(key)
      }
    } catch {
      return []
    }
    const found: ProjectMeta[] = []
    for (const key of keys) {
      const design = loadKey(key)
      if (design) found.push(metaOf(design))
    }
    return found
  }
  /**
   * The library index, validated entry by entry: a bad entry is dropped, never thrown on. A missing
   * or unreadable index is rebuilt from the stored projects instead of reading as empty, so one
   * corrupt value cannot hide every saved project; projects whose entry was dropped come back the
   * same way.
   */
  const readIndex = (): ProjectMeta[] => {
    const text = read(INDEX_KEY)
    let entries: ProjectMeta[] = []
    if (text) {
      try {
        const parsed: unknown = JSON.parse(text)
        if (Array.isArray(parsed)) {
          entries = parsed.flatMap((item) => {
            const meta = MetaSchema.safeParse(item)
            return meta.success ? [meta.data] : []
          })
          if (entries.length === parsed.length) return entries
        }
      } catch {
        /* corrupt index: rebuilt below */
      }
    }
    const known = new Set(entries.map((m) => m.id))
    return [...entries, ...scanProjects().filter((m) => !known.has(m.id))]
  }
  const readAutosaveMeta = (): AutosaveMeta | null => {
    const text = read(AUTOSAVE_META_KEY)
    if (!text) return null
    try {
      const parsed = AutosaveMetaSchema.safeParse(JSON.parse(text))
      return parsed.success ? parsed.data : null
    } catch {
      return null
    }
  }
  const clearAutosave = () => {
    try {
      const s = getStorage()
      s?.removeItem(AUTOSAVE_KEY)
      s?.removeItem(AUTOSAVE_META_KEY)
    } catch {
      /* storage unavailable: nothing to remove */
    }
  }

  return {
    list: () => readIndex().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    load: (id) => loadKey(projectKey(id)),
    save(design) {
      const saved = write(projectKey(design.id), serializeDesign(design))
      if (!saved.ok) return saved
      return write(
        INDEX_KEY,
        JSON.stringify([...readIndex().filter((m) => m.id !== design.id), metaOf(design)]),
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
    saveAutosave(design) {
      const saved = write(AUTOSAVE_KEY, serializeDesign(design))
      if (!saved.ok) return saved
      const meta: AutosaveMeta = { tabId, writtenAt: new Date().toISOString() }
      // The record is advisory: if only it is refused, the copy itself is still saved.
      write(AUTOSAVE_META_KEY, JSON.stringify(meta))
      return saved
    },
    loadAutosave: () => loadKey(AUTOSAVE_KEY),
    loadAutosaveMeta: readAutosaveMeta,
    clearAutosave,
    clearOwnAutosave(shown) {
      const meta = readAutosaveMeta()
      const mine = !meta || meta.tabId === tabId
      const sameCopy =
        meta !== null &&
        shown !== null &&
        shown.tabId === meta.tabId &&
        shown.writtenAt === meta.writtenAt
      if (!mine && !sameCopy) return false
      clearAutosave()
      return true
    },
  }
}

export const projectStorage: ProjectStorage = createLocalProjectStorage()
