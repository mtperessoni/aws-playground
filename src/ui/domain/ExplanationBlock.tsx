import { BookOpen, ExternalLink } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import type { LessonRef } from '@/core/rules/types'
import { openLesson } from '@/core/shell/shellStore'
import { cn } from '../cn'
import { Badge, SeverityBadge, type SeverityLevel } from '../primitives/Badge'

export interface ExplanationBlockProps extends Omit<ComponentProps<'section'>, 'title'> {
  /** What is wrong, one sentence that names the rule. */
  what: ReactNode
  /** Why AWS works this way. */
  why?: ReactNode
  severity?: SeverityLevel
  /** Lesson to open. Without `onOpenLesson` it opens through the shell (`openLesson`). */
  lesson?: LessonRef
  onOpenLesson?: (lesson: LessonRef) => void
  /** The AWS (or vendor) page the rule comes from. */
  docUrl?: string
  /** The rule has no doc to cite: say so. */
  assumed?: boolean
  /** Hide the severity badge (when the surrounding UI already shows it). */
  hideSeverity?: boolean
}

const BAR: Record<SeverityLevel, string> = {
  block: 'border-l-fail-indicator',
  warn: 'border-l-warn-indicator',
  advice: 'border-l-primary',
  info: 'border-l-info-indicator',
}

/**
 * The teaching unit of the product: every refusal and every violation uses it. It says what rule
 * applies, why AWS works that way, and links to the lesson and the AWS documentation.
 */
export function ExplanationBlock({
  what,
  why,
  severity = 'block',
  lesson,
  onOpenLesson,
  docUrl,
  assumed,
  hideSeverity,
  className,
  ...props
}: ExplanationBlockProps) {
  return (
    <section
      className={cn(
        'flex flex-col gap-2 rounded-md border border-border border-l-4 bg-surface-raised p-3 text-sm',
        BAR[severity],
        className,
      )}
      data-severity={severity}
      {...props}
    >
      <div className="flex items-start gap-2">
        {hideSeverity ? null : <SeverityBadge severity={severity} className="mt-0.5" />}
        <p className="min-w-0 flex-1 font-medium leading-5 text-fg">{what}</p>
      </div>
      {why ? (
        <p className="leading-5 text-fg-muted">
          <span className="font-semibold text-fg">Why: </span>
          {why}
        </p>
      ) : null}
      {lesson || docUrl || assumed ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {lesson ? (
            <button
              type="button"
              onClick={() => (onOpenLesson ?? openLesson)(lesson)}
              className="focus-ring inline-flex items-center gap-1 rounded-sm text-sm font-medium text-fg-link underline underline-offset-2 hover:no-underline"
            >
              <BookOpen className="size-3.5" aria-hidden />
              Open lesson
            </button>
          ) : null}
          {docUrl ? (
            <a
              href={docUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="focus-ring inline-flex items-center gap-1 rounded-sm text-sm font-medium text-fg-link underline underline-offset-2 hover:no-underline"
            >
              AWS documentation
              <ExternalLink className="size-3.5" aria-hidden />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          ) : null}
          {assumed ? (
            <Badge tone="outline" title="No AWS page documents this; the playground assumes it">
              Assumed
            </Badge>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
