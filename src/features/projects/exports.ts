import { useSyncExternalStore } from 'react'
import type { Design } from '@/core/design/schema'

/**
 * Extension point for "Export" menu entries. A feature that produces a one-way output (Terraform
 * zip, PNG/SVG of the canvas, ...) registers one entry from its own `contributions.tsx` module
 * body:
 *
 *   import { registerExportEntry } from '@/features/projects/exports'
 *   registerExportEntry({ id: 'terraform', label: 'Terraform (.zip)', order: 30, onSelect: (d) => ... })
 *
 * Entries appear in the toolbar's Export menu, ordered by `order` (the built-in file download is 10,
 * "Save to library" is 20). Features that prefer their own toolbar button can ignore this.
 */
export interface ExportEntry {
  id: string
  label: string
  order: number
  /** Called with the current design when the learner picks the entry. */
  onSelect: (design: Design) => void
}

let entries: ExportEntry[] = []
const listeners = new Set<() => void>()

/** Registers (or replaces, by id) an entry. Returns a function that removes it again. */
export function registerExportEntry(entry: ExportEntry): () => void {
  entries = [...entries.filter((e) => e.id !== entry.id), entry].sort((a, b) => a.order - b.order)
  for (const l of listeners) l()
  return () => {
    entries = entries.filter((e) => e !== entry)
    for (const l of listeners) l()
  }
}

export function getExportEntries(): readonly ExportEntry[] {
  return entries
}

export function useExportEntries(): readonly ExportEntry[] {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    getExportEntries,
    getExportEntries,
  )
}
