import type { ComponentDefinition } from './types'

const components = new Map<string, ComponentDefinition>()

export function registerComponents(defs: readonly ComponentDefinition[]): void {
  for (const def of defs) components.set(def.id, def)
}

export function getComponent(id: string): ComponentDefinition | undefined {
  return components.get(id)
}

export function listComponents(): ComponentDefinition[] {
  return [...components.values()]
}

/** Palette search: matches name and aliases, case-insensitive (REQ-001.1). */
export function searchComponents(query: string): ComponentDefinition[] {
  const q = query.trim().toLowerCase()
  const visible = listComponents().filter((c) => !c.hidden)
  if (!q) return visible
  return visible.filter(
    (c) => c.label.toLowerCase().includes(q) || c.aliases.some((a) => a.toLowerCase().includes(q)),
  )
}

/** Test helper. */
export function clearComponents(): void {
  components.clear()
}
