import { createGlossaryLibrary } from './glossary'
import { createLessonLibrary } from './library'

export * from './glossary'
export * from './library'
export { classifyHref, inlineText, parseInline, parseLesson, parseMarkdown } from './parse'
export * from './types'

/**
 * The app's lessons: every `src/content/lessons/<lng>/<id>.md`, bundled as raw text (ADR-0009).
 * Adding a language is adding a folder; nothing here changes (REQ-005.9).
 */
const lessonFiles = import.meta.glob<string>('/src/content/lessons/*/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
})

const glossaryFiles = import.meta.glob<unknown>('/src/content/glossary/*.json', {
  import: 'default',
  eager: true,
})

export const lessonLibrary = createLessonLibrary(lessonFiles)
export const glossaryLibrary = createGlossaryLibrary(glossaryFiles)

export const listLessons = lessonLibrary.listLessons
export const getLesson = lessonLibrary.getLesson
export const getSection = lessonLibrary.getSection
export const getGlossary = glossaryLibrary.getGlossary
export const getGlossaryEntry = glossaryLibrary.getEntry
