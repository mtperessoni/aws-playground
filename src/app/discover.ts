import type { Contributions } from '@/core/shell/contributions'
import { registerContributions } from '@/core/shell/registry'

type Loaded = Record<string, { default: Contributions }>

/**
 * Features plug into the shell by convention: `src/features/<name>/contributions.tsx` with a
 * default export of `Contributions`. Nothing to register by hand; with zero features the glob is
 * empty and the shell shows its empty states.
 */
const found = import.meta.glob<{ default: Contributions }>('/src/features/*/contributions.tsx', {
  eager: true,
}) as Loaded

/** Checks ids are unique across features, so a clash fails loudly at start-up with both paths. */
export function assertUniqueContributions(entries: [string, Contributions][]): void {
  const seen = new Map<string, string>()
  const note = (kind: string, id: string, path: string) => {
    const key = `${kind}:${id}`
    const prev = seen.get(key)
    if (prev) throw new Error(`Duplicate ${kind} id "${id}" in ${path} and ${prev}`)
    seen.set(key, path)
  }
  let canvasFrom: string | undefined
  for (const [path, c] of entries) {
    for (const p of c.panels ?? []) note('panel', p.id, path)
    for (const t of c.toolbar ?? []) note('toolbar', t.id, path)
    for (const o of c.overlays ?? []) note('overlay', o.id, path)
    if (c.canvas) {
      if (canvasFrom) throw new Error(`Two features supply the canvas: ${canvasFrom} and ${path}`)
      canvasFrom = path
    }
  }
}

/** Order by path so the result never depends on bundler iteration order. */
export function collectContributions(loaded: Loaded = found): Contributions[] {
  const entries = Object.entries(loaded)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, m]) => [path, m.default] as [string, Contributions])
  assertUniqueContributions(entries)
  return entries.map(([, c]) => c)
}

let done = false
/** Registers every discovered contribution once. Safe to call repeatedly. */
export function discoverContributions(): void {
  if (done) return
  done = true
  registerContributions(collectContributions())
}

discoverContributions()
