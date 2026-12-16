import { createContext, type ReactNode, useContext } from 'react'
import type { Design } from '@/core/design/schema'
import {
  type GlossaryLibrary,
  glossaryLibrary,
  type LessonLibrary,
  lessonLibrary,
} from '@/core/lessons'

/** A minimal valid design for one component (`src/modules/<m>/examples.ts`), offered by "Try it". */
export interface Example {
  componentId: string
  title: string
  build(): Design
}

/**
 * Every module's `examples.ts`, found by convention (engineering guide section 4). A module without
 * the file simply has no examples; its lessons hide the "Try it" button.
 */
const found = import.meta.glob<{ default?: Example[] }>('/src/modules/*/examples.ts', {
  eager: true,
})

export function collectExamples(
  modules: Record<string, { default?: Example[] }> = found,
): Example[] {
  return Object.entries(modules)
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([, m]) => (Array.isArray(m.default) ? m.default : []))
}

/** Where the panel reads its content. The app uses the bundled libraries; tests inject fixtures. */
export interface LessonData {
  lessons: LessonLibrary
  glossary: GlossaryLibrary
  examples: Example[]
}

const defaults: LessonData = {
  lessons: lessonLibrary,
  glossary: glossaryLibrary,
  examples: collectExamples(),
}

const Context = createContext<LessonData>(defaults)

export function LessonDataProvider({
  value,
  children,
}: {
  value: Partial<LessonData>
  children: ReactNode
}) {
  return <Context.Provider value={{ ...defaults, ...value }}>{children}</Context.Provider>
}

export const useLessonData = () => useContext(Context)
