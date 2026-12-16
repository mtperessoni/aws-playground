import { getComponent } from '@/core/catalog/registry'
import type { JsonObject, JsonValue } from '@/core/json'
import { proposeConfig } from '@/core/rules/proposals'
import type { Finding } from '@/core/rules/types'
import { useDesignStore } from '@/core/store/designStore'
import { t } from './strings'

/**
 * What happened to one edit. An edit is committed only when the component's schema accepts it and
 * the rules do not forbid it (REQ-001.9); a warning does not stop it but is reported.
 */
export interface EditOutcome {
  committed: boolean
  /** A structural (zod) problem, shown on the field. */
  error?: string
  /** Blocking findings the edit would add: why it was refused. */
  refusal?: Finding[]
  /** Warnings the committed edit added. */
  warnings?: Finding[]
}

export const OK: EditOutcome = { committed: true }

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Apply a config patch to a node: schema check, then `proposeConfig`, then one `commit`.
 * Reads the live design so a stale closure can never overwrite newer work.
 */
export function applyConfigPatch(nodeId: string, patch: JsonObject): EditOutcome {
  const { design, commit } = useDesignStore.getState()
  const node = design.nodes.find((n) => n.id === nodeId)
  if (!node) return { committed: false, error: t('gone', 'This component no longer exists.') }

  const keys = Object.keys(patch)
  if (keys.every((k) => same(node.config[k], patch[k]))) return OK

  const def = getComponent(node.type)
  if (def) {
    const before = def.configSchema.safeParse(node.config)
    const after = def.configSchema.safeParse({ ...node.config, ...patch })
    if (!after.success) {
      // List positions are left out of the path: removing or moving a row must not make an old issue look new.
      const sig = (i: { path: PropertyKey[]; message: string }) =>
        `${i.path.filter((p) => typeof p !== 'number').join('.')}|${i.message}`
      // Count them: a second bad row with the same problem as an existing bad row is a new issue.
      const budget = new Map<string, number>()
      for (const i of before.success ? [] : before.error.issues)
        budget.set(sig(i), (budget.get(sig(i)) ?? 0) + 1)
      const fresh = after.error.issues.filter((i) => {
        const left = budget.get(sig(i)) ?? 0
        if (left > 0) budget.set(sig(i), left - 1)
        return left === 0
      })
      const first = fresh[0]
      if (first) return { committed: false, error: first.message }
    }
  }

  const verdict = proposeConfig(design, nodeId, patch)
  if (!verdict.allowed) return { committed: false, refusal: verdict.blocking }

  commit((d) => {
    const n = d.nodes.find((x) => x.id === nodeId)
    if (n) n.config = { ...n.config, ...patch }
  })
  return { committed: true, warnings: verdict.warnings }
}

/** Rename a node (names are not rule input, so no proposal). */
export function applyName(nodeId: string, name: string): EditOutcome {
  const trimmed = name.trim()
  if (!trimmed) return { committed: false, error: t('name.required', 'Give the component a name.') }
  const { design, commit } = useDesignStore.getState()
  const node = design.nodes.find((n) => n.id === nodeId)
  if (!node) return { committed: false, error: t('gone', 'This component no longer exists.') }
  if (node.name === trimmed) return OK
  commit((d) => {
    const n = d.nodes.find((x) => x.id === nodeId)
    if (n) n.name = trimmed
  })
  return OK
}

/** The list stored under `key` right now (an empty list when it is missing or not a list). */
export function liveList(nodeId: string, key: string): JsonValue[] {
  const node = useDesignStore.getState().design.nodes.find((n) => n.id === nodeId)
  const raw = node?.config[key]
  return Array.isArray(raw) ? raw : []
}

/** Replace one row of a list field (the edit goes through the same checks as any other). */
export function applyRow(nodeId: string, key: string, index: number, row: JsonObject): EditOutcome {
  const next = liveList(nodeId, key).slice()
  next[index] = row
  return applyConfigPatch(nodeId, { [key]: next })
}
