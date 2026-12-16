import type { Rule } from './types'

const rules = new Map<string, Rule>()

export function registerRules(defs: readonly Rule[]): void {
  for (const rule of defs) rules.set(rule.id, rule)
}

export function listRules(): Rule[] {
  return [...rules.values()]
}

export function getRule(id: string): Rule | undefined {
  return rules.get(id)
}

/** Test helper. */
export function clearRules(): void {
  rules.clear()
}
