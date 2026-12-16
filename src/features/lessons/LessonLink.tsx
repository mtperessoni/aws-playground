import type { ReactNode } from 'react'
import type { LessonRef, LessonSection } from '@/core/rules/types'
import { openLesson } from '@/core/shell/shellStore'
import { cn } from '@/ui'

export const LINK_CLASS =
  'focus-ring inline cursor-pointer rounded-sm text-left font-medium text-fg-link underline underline-offset-2 hover:no-underline'

export interface LessonLinkProps {
  lessonId: string
  /** A section slug such as `common-mistakes`. */
  section?: string
  children: ReactNode
  className?: string
}

/**
 * A link that opens a lesson (and scrolls to a section) in the lessons panel.
 *
 * This is the pattern, not an API for other features: a feature must not import this one. Copy it
 * and call `openLesson({ lessonId, section })` from `@/core/shell/shellStore`:
 *
 *   <button type="button" onClick={() => openLesson({ lessonId: 'nat-gateway', section: 'common-mistakes' })}>
 *
 * `ExplanationBlock` from `@/ui` already does this for refusals and violations.
 */
export function LessonLink({ lessonId, section, children, className }: LessonLinkProps) {
  const ref: LessonRef = section ? { lessonId, section: section as LessonSection } : { lessonId }
  return (
    <button type="button" className={cn(LINK_CLASS, className)} onClick={() => openLesson(ref)}>
      {children}
    </button>
  )
}
