import { getComponent } from '@/core/catalog/registry'
import type { Design } from '@/core/design/schema'
import { nextStepReasons } from './nextSteps'
import type { Template } from './types'

export interface ComponentChange {
  componentId: string
  /** Catalog label, e.g. "Application Load Balancer". */
  label: string
  /** How many of them were added (or removed). Always at least 1. */
  count: number
  /** Why this change is part of the step, in a sentence. */
  reason: string
}

export interface TemplateDiff {
  fromId: string
  toId: string
  summary: string
  added: ComponentChange[]
  removed: ComponentChange[]
}

/** Human label of a component id, also for ids whose module is not registered. */
export function labelOfComponent(id: string): string {
  const registered = getComponent(id)?.label
  if (registered) return registered
  if (id === 'clients') return 'Clients'
  const words = id.replaceAll('-', ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function countByType(design: Design): Map<string, number> {
  const counts = new Map<string, number>()
  for (const node of design.nodes) counts.set(node.type, (counts.get(node.type) ?? 0) + 1)
  return counts
}

/**
 * What changes when a learner moves from template `a` to template `b`: the component types whose
 * number goes up (added) or down (removed), each with the reason authored for that pair
 * (`nextSteps.ts`). Pairs that are not a step of the path get a generic reason.
 */
export function diffTemplates(a: Template, b: Template): TemplateDiff {
  const before = countByType(a.build())
  const after = countByType(b.build())
  const authored = nextStepReasons(a.id, b.id)
  const order = (record: Record<string, string> | undefined) => (id: string) => {
    const i = record ? Object.keys(record).indexOf(id) : -1
    return i === -1 ? Number.MAX_SAFE_INTEGER : i
  }

  const collect = (kind: 'added' | 'removed'): ComponentChange[] => {
    const reasons = authored?.[kind]
    const changes: ComponentChange[] = []
    for (const id of new Set([...before.keys(), ...after.keys()])) {
      const delta = (after.get(id) ?? 0) - (before.get(id) ?? 0)
      if (kind === 'added' ? delta <= 0 : delta >= 0) continue
      changes.push({
        componentId: id,
        label: labelOfComponent(id),
        count: Math.abs(delta),
        reason:
          reasons?.[id] ??
          (kind === 'added'
            ? `${b.name} uses it and ${a.name} does not.`
            : `${a.name} uses it and ${b.name} does not.`),
      })
    }
    const rank = order(reasons)
    return changes.sort(
      (x, y) => rank(x.componentId) - rank(y.componentId) || x.label.localeCompare(y.label),
    )
  }

  return {
    fromId: a.id,
    toId: b.id,
    summary: authored?.summary ?? `How ${a.name} turns into ${b.name}.`,
    added: collect('added'),
    removed: collect('removed'),
  }
}
