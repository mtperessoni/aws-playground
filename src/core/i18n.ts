import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'
import type { Explanation } from './rules/types'

type Dict = Record<string, unknown>
const files = import.meta.glob<Dict>('/src/**/locales/*.json', {
  eager: true,
  import: 'default',
})

/** Merge every `locales/<lng>.json` in the tree into one resource bundle per language. */
function buildResources() {
  const resources: Record<string, { translation: Dict }> = {}
  for (const [path, dict] of Object.entries(files)) {
    const lng = path.split('/').pop()?.replace('.json', '')
    if (!lng) continue
    const bundle = (resources[lng] ??= { translation: {} })
    deepMerge(bundle.translation, dict)
  }
  return resources
}

function deepMerge(target: Dict, source: Dict): void {
  for (const [k, v] of Object.entries(source)) {
    const existing = target[k]
    if (
      v &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      existing &&
      typeof existing === 'object'
    ) {
      deepMerge(existing as Dict, v as Dict)
    } else {
      target[k] = v
    }
  }
}

i18next.use(initReactI18next).init({
  initAsync: false,
  lng: 'en',
  fallbackLng: 'en',
  resources: buildResources(),
  interpolation: { escapeValue: false },
  returnNull: false,
})

export const i18n = i18next

/** Render an `Explanation`: the locale string for `key`, else the English fallback. */
export function explain(e: Explanation): string {
  return i18next.t(e.key, { defaultValue: e.fallback, ...(e.params ?? {}) }) as string
}
