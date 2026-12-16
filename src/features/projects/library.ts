import { newId } from '@/core/design/ids'
import type { Design } from '@/core/design/schema'
import type { ProjectMeta, ProjectStorage } from '@/core/storage/projectStorage'
import type { StorageProblem } from './messages'

export type LibraryFailure = StorageProblem | 'not-found'
export type LibraryResult<T = object> = ({ ok: true } & T) | { ok: false; reason: LibraryFailure }

/** A copy that never overwrites the original: fresh id, fresh timestamps. */
function asNewProject(design: Design, name: string): Design {
  const now = new Date().toISOString()
  return { ...design, id: newId('design'), name, createdAt: now, updatedAt: now }
}

/** Keep the working design in the library under its own id (overwrites its earlier copy). */
export function saveCurrentToLibrary(storage: ProjectStorage, design: Design): LibraryResult {
  const saved = storage.save(design)
  return saved.ok ? { ok: true } : saved
}

/** True when `a` is a later moment than `b` (falls back to text order for unreadable dates). */
function isLater(a: string, b: string): boolean {
  const ta = Date.parse(a)
  const tb = Date.parse(b)
  return Number.isNaN(ta) || Number.isNaN(tb) ? a > b : ta > tb
}

/**
 * The library entry that "Save current" would silently destroy: same id, saved later than the
 * working design was last changed (e.g. an older file of a project whose newer copy is stored).
 */
export function newerLibraryCopy(storage: ProjectStorage, design: Design): ProjectMeta | null {
  const stored = storage.list().find((m) => m.id === design.id)
  return stored &&
    stored.updatedAt !== design.updatedAt &&
    isLater(stored.updatedAt, design.updatedAt)
    ? stored
    : null
}

/** Keep the working design as a separate project (new id, name + " (copy)"); the original stays. */
export function saveCurrentAsNewProject(
  storage: ProjectStorage,
  design: Design,
): LibraryResult<{ design: Design }> {
  const copy = asNewProject(design, `${design.name} (copy)`)
  const saved = storage.save(copy)
  return saved.ok ? { ok: true, design: copy } : saved
}

/** Put an imported design in the library as a new project, whatever id the file carried. */
export function addToLibrary(
  storage: ProjectStorage,
  design: Design,
): LibraryResult<{ design: Design }> {
  const copy = asNewProject(design, design.name)
  const saved = storage.save(copy)
  return saved.ok ? { ok: true, design: copy } : saved
}

export function duplicateProject(
  storage: ProjectStorage,
  id: string,
): LibraryResult<{ design: Design }> {
  const original = storage.load(id)
  if (!original) return { ok: false, reason: 'not-found' }
  const copy = asNewProject(original, `${original.name} (copy)`)
  const saved = storage.save(copy)
  return saved.ok ? { ok: true, design: copy } : saved
}

export function renameProject(storage: ProjectStorage, id: string, name: string): LibraryResult {
  const design = storage.load(id)
  const next = name.trim()
  if (!design || !next) return { ok: false, reason: 'not-found' }
  const saved = storage.save({ ...design, name: next, updatedAt: new Date().toISOString() })
  return saved.ok ? { ok: true } : saved
}

export function removeProject(storage: ProjectStorage, id: string): void {
  storage.remove(id)
}
