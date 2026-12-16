import { parseLesson } from './parse'
import {
  DEFAULT_LANGUAGE,
  type Lesson,
  type LessonProblem,
  type LessonSectionBody,
  type LessonSummary,
  languageKey,
} from './types'

export interface LessonLibrary {
  /** Languages that have at least one lesson, the default language first. */
  languages(): string[]
  /** One summary per lesson id, in `lng` where translated and in English otherwise. Sorted by id. */
  listLessons(lng?: string): LessonSummary[]
  /** Exact language, then its base language (`pt-BR` -> `pt`), then English. Case-insensitive. */
  getLesson(id: string, lng?: string): Lesson | undefined
  /** A section by slug (`how-it-works`); a translation that lacks the slug falls back to English. */
  getSection(id: string, section: string, lng?: string): LessonSectionBody | undefined
  /** Every lesson of exactly one language, sorted by id (no fallback). Used by the content lint. */
  lessonsIn(lng: string): Lesson[]
  /** Files that could not be loaded or loaded with defects (see `parseLesson`). */
  readonly problems: LessonProblem[]
}

function candidates(lng: string | undefined): string[] {
  const out: string[] = []
  if (lng) {
    const key = languageKey(lng)
    out.push(key)
    const base = key.split('-')[0]
    if (base && base !== key) out.push(base)
  }
  if (!out.includes(DEFAULT_LANGUAGE)) out.push(DEFAULT_LANGUAGE)
  return out
}

/**
 * Builds a library from raw Markdown keyed by path (`/src/content/lessons/<lng>/<id>.md`). Pure: the app
 * feeds it the `import.meta.glob` result, tests feed it fixtures.
 */
export function createLessonLibrary(files: Record<string, string>): LessonLibrary {
  const byLng = new Map<string, Map<string, Lesson>>()
  const names = new Map<string, string>() // language key -> folder name as written
  const problems: LessonProblem[] = []

  for (const [path, raw] of Object.entries(files)) {
    const parsed = parseLesson(path, raw)
    for (const message of parsed.problems) problems.push({ path, message })
    const lesson = parsed.lesson
    if (!lesson) continue
    const key = languageKey(lesson.lng)
    const lessons = byLng.get(key) ?? new Map<string, Lesson>()
    if (lessons.has(lesson.id)) {
      problems.push({ path, message: `lesson "${lesson.id}" is defined twice in "${lesson.lng}"` })
    }
    lessons.set(lesson.id, lesson)
    byLng.set(key, lessons)
    names.set(key, lesson.lng)
  }

  const find = (id: string, lng?: string): Lesson | undefined => {
    for (const l of candidates(lng)) {
      const hit = byLng.get(l)?.get(id)
      if (hit) return hit
    }
    return undefined
  }

  const summary = (l: Lesson): LessonSummary => ({
    id: l.id,
    lng: l.lng,
    title: l.title,
    kind: l.kind,
    ...(l.scope ? { scope: l.scope } : {}),
    summary: l.summary,
    related: l.related,
  })

  return {
    problems,
    languages: () =>
      [...byLng.keys()]
        .sort((a, b) =>
          a === DEFAULT_LANGUAGE ? -1 : b === DEFAULT_LANGUAGE ? 1 : a.localeCompare(b),
        )
        .map((key) => names.get(key) ?? key),
    listLessons(lng) {
      const ids = new Set<string>()
      for (const lessons of byLng.values()) for (const id of lessons.keys()) ids.add(id)
      const out: LessonSummary[] = []
      for (const id of [...ids].sort()) {
        const hit = find(id, lng)
        if (hit) out.push(summary(hit))
      }
      return out
    },
    getLesson: find,
    getSection(id, section, lng) {
      const own = find(id, lng)?.sections.find((s) => s.slug === section)
      if (own) return own
      return byLng
        .get(DEFAULT_LANGUAGE)
        ?.get(id)
        ?.sections.find((s) => s.slug === section)
    },
    lessonsIn(lng) {
      return [...(byLng.get(languageKey(lng))?.values() ?? [])].sort((a, b) =>
        a.id.localeCompare(b.id),
      )
    },
  }
}
