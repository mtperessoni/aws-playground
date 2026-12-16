import {
  DEFAULT_LANGUAGE,
  type Lesson,
  type LessonLibrary,
  type LessonSectionBody,
  languageKey,
} from '@/core/lessons'

export interface ResolvedSection extends LessonSectionBody {
  /** The section is missing in the learner's language and shows the English text. */
  fallback: boolean
}

export interface ResolvedLesson {
  lesson: Lesson
  sections: ResolvedSection[]
  /** The whole lesson is shown in another language than the one asked for. */
  fallback: boolean
}

/** Same language, or the base language of a regional variant (`pt-BR` is shown by `pt`). */
function covers(lessonLng: string, wanted: string): boolean {
  const have = languageKey(lessonLng)
  const want = languageKey(wanted)
  return have === want || have === want.split('-')[0]
}

/**
 * The lesson in the learner's language through the loader's fallback chain (REQ-005.9). A
 * translation that lacks a section keeps the English one in its place, so a deep link from a
 * refusal (REQ-005.6) always lands somewhere.
 */
export function resolveLesson(
  library: LessonLibrary,
  id: string,
  lng: string,
): ResolvedLesson | undefined {
  const lesson = library.getLesson(id, lng)
  if (!lesson) return undefined
  const fallback = !covers(lesson.lng, lng) && languageKey(lng) !== DEFAULT_LANGUAGE
  const english = library.getLesson(id, DEFAULT_LANGUAGE)
  const own = new Map(lesson.sections.map((s) => [s.slug, s]))
  const base =
    lesson.lng === english?.lng ? lesson.sections : (english?.sections ?? lesson.sections)
  const order = [...base]
  for (const s of lesson.sections) if (!order.some((o) => o.slug === s.slug)) order.push(s)
  const sections = order.map<ResolvedSection>((s) => {
    const mine = own.get(s.slug)
    return mine ? { ...mine, fallback: false } : { ...s, fallback: true }
  })
  return { lesson, sections, fallback }
}

/** CSS selector of a rendered section (`data-section` holds the slug). */
export const sectionSelector = (slug: string) =>
  `[data-section="${slug.replace(/["\\]/g, (c) => `\\${c}`)}"]`
