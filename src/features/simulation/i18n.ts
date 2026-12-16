import { i18n } from '@/core/i18n'

/**
 * Text of the simulation UI. The English strings live in `locales/en.json` (merged by
 * `core/i18n.ts`); a missing key renders as the key, and `i18n.test.ts` fails on it.
 */
export function t(key: string, params: Record<string, string | number> = {}): string {
  return i18n.t(key, params) as string
}
