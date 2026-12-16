import { createContext } from 'react'

/** True inside a link: a glossary term there stays plain text (a button cannot sit in a link). */
export const InLinkContext = createContext(false)

/** Moves to a section of the open lesson (highlight, scroll, reduced motion). Set by `LessonView`. */
export const SectionNavContext = createContext<(slug: string) => void>(() => undefined)
