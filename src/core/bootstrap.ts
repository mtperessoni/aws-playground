import { registerComponents } from './catalog/registry'
import type { ComponentDefinition } from './catalog/types'
import { type NetworkFacts, registerNetworkFacts } from './reachability'
import { registerRules } from './rules/registry'
import type { Rule } from './rules/types'
import './i18n'

/**
 * Domain modules are discovered by convention, so features never edit a shared registry file:
 *   src/modules/<name>/components.ts   default export: ComponentDefinition[]
 *   src/modules/<name>/rules.ts        default export: Rule[]
 * Other subsystems (simulation models, Terraform mappers, templates, lessons) add their own
 * discovery next to their own code with the same convention.
 */
const componentFiles = import.meta.glob<{ default: ComponentDefinition[] }>(
  '/src/modules/*/components.ts',
  { eager: true },
)
const ruleFiles = import.meta.glob<{ default: Rule[] }>('/src/modules/*/rules.ts', { eager: true })

function assertUnique(kind: string, entries: [string, { id: string }[]][]): void {
  const seen = new Map<string, string>()
  for (const [path, items] of entries) {
    for (const item of items) {
      const prev = seen.get(item.id)
      if (prev) throw new Error(`Duplicate ${kind} id "${item.id}" in ${path} and ${prev}`)
      seen.set(item.id, path)
    }
  }
}

const componentEntries = Object.entries(componentFiles).map(
  ([p, m]) => [p, m.default] as [string, ComponentDefinition[]],
)
const ruleEntries = Object.entries(ruleFiles).map(([p, m]) => [p, m.default] as [string, Rule[]])
assertUnique('component', componentEntries)
assertUnique('rule', ruleEntries)

for (const [, defs] of componentEntries) registerComponents(defs)
for (const [, rules] of ruleEntries) registerRules(rules)

// src/modules/<name>/reachability.ts, default export: Partial<NetworkFacts> (the network module provides it).
const reachFiles = import.meta.glob<{ default: Partial<NetworkFacts> }>(
  '/src/modules/*/reachability.ts',
  {
    eager: true,
  },
)
for (const m of Object.values(reachFiles)) registerNetworkFacts(m.default)
