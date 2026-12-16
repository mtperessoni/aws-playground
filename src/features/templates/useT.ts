import { useTranslation } from 'react-i18next'
import { i18n } from '@/core/i18n'
import en from './locales/en.json'

type Params = Record<string, string | number>

function lookup(path: string): string {
  let node: unknown = en.templates
  for (const part of path.split('.')) {
    if (typeof node !== 'object' || node === null) return path
    node = (node as Record<string, unknown>)[part]
  }
  return typeof node === 'string' ? node : path
}

/**
 * Text of the templates feature: `translate('dialog.title')` reads `templates.dialog.title` through
 * i18n and falls back to the English in `locales/en.json`, so the file stays the one source.
 */
export function translate(key: string, params?: Params): string {
  return i18n.t(`templates.${key}`, { defaultValue: lookup(key), ...(params ?? {}) }) as string
}

/** The same inside components, so they re-render when the language changes. */
export function useT(): (key: string, params?: Params) => string {
  const { t } = useTranslation()
  return (key, params) =>
    t(`templates.${key}`, { defaultValue: lookup(key), ...(params ?? {}) }) as string
}
