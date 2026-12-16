import { z } from 'zod'
import { DEFAULT_LANGUAGE, type GlossaryEntry, languageKey } from './types'

const entrySchema = z.object({
  definition: z.string().min(1),
  url: z
    .string()
    .url()
    .refine((u) => u.startsWith('https://'), 'must be an https URL'),
  aliases: z.array(z.string().min(1)).default([]),
})
const fileSchema = z.record(z.string().min(1), entrySchema)

export interface Glossary {
  /** Case- and spacing-insensitive lookup by term or alias. */
  lookup(term: string): GlossaryEntry | undefined
  list(): GlossaryEntry[]
}

export interface GlossaryLibrary {
  languages(): string[]
  /** Exact language, then its base language, then English. Terms missing in `lng` fall back to English. */
  getGlossary(lng?: string): Glossary
  getEntry(term: string, lng?: string): GlossaryEntry | undefined
  readonly problems: string[]
}

export const normalizeTerm = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ')

function buildGlossary(
  data: Record<string, z.infer<typeof entrySchema>>,
  problems: string[],
  where: string,
) {
  const entries: GlossaryEntry[] = []
  const index = new Map<string, GlossaryEntry>()
  for (const [term, e] of Object.entries(data)) {
    const entry: GlossaryEntry = { term, definition: e.definition, url: e.url, aliases: e.aliases }
    entries.push(entry)
    for (const key of [term, ...e.aliases].map(normalizeTerm)) {
      if (index.has(key)) problems.push(`${where}: "${key}" is defined twice`)
      index.set(key, entry)
    }
  }
  return { entries, index }
}

/** Builds the glossary library from `{ '/src/content/glossary/<lng>.json': <parsed json> }`. */
export function createGlossaryLibrary(files: Record<string, unknown>): GlossaryLibrary {
  const problems: string[] = []
  const byLng = new Map<string, ReturnType<typeof buildGlossary>>()
  for (const [path, json] of Object.entries(files)) {
    const lng = /([^/\\]+)\.json$/.exec(path)?.[1]
    if (!lng) continue
    const parsed = fileSchema.safeParse(json)
    if (!parsed.success) {
      for (const is of parsed.error.issues)
        problems.push(`${path}: ${is.path.join('.')}: ${is.message}`)
      continue
    }
    byLng.set(languageKey(lng), buildGlossary(parsed.data, problems, path))
  }

  const chain = (lng?: string) => {
    const key = lng ? languageKey(lng) : DEFAULT_LANGUAGE
    const keys = [key, key.split('-')[0] ?? key, DEFAULT_LANGUAGE]
    return [...new Set(keys)].map((k) => byLng.get(k)).filter((g) => g !== undefined)
  }

  const getGlossary = (lng?: string): Glossary => {
    const layers = chain(lng)
    return {
      lookup(term) {
        const key = normalizeTerm(term)
        for (const layer of layers) {
          const hit = layer.index.get(key)
          if (hit) return hit
        }
        return undefined
      },
      list() {
        const seen = new Set<string>()
        const out: GlossaryEntry[] = []
        for (const layer of layers) {
          for (const e of layer.entries) {
            const key = normalizeTerm(e.term)
            if (!seen.has(key)) {
              seen.add(key)
              out.push(e)
            }
          }
        }
        return out.sort((a, b) => a.term.localeCompare(b.term, 'en', { sensitivity: 'base' }))
      },
    }
  }

  return {
    problems,
    languages: () => [...byLng.keys()],
    getGlossary,
    getEntry: (term, lng) => getGlossary(lng).lookup(term),
  }
}
