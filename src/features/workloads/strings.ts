import { explain, i18n } from '@/core/i18n'
import type { Explanation } from '@/core/rules/types'

/**
 * Text the workload editor writes itself (rule explanations go through `explain`). The English
 * fallback lives next to the key; a locale file may override any `workloads.*` key.
 */
export function t(key: string, fallback: string, params?: Record<string, string | number>): string {
  return i18n.t(`workloads.${key}`, { defaultValue: fallback, ...(params ?? {}) }) as string
}

/** Render a rule explanation (undefined stays undefined). */
export function say(e: Explanation | undefined): string | undefined {
  return e ? explain(e) : undefined
}
