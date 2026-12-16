import { ChevronDown } from 'lucide-react'
import { type ReactNode, useId, useState } from 'react'
import type { LessonRef } from '@/core/rules/types'
import { cn } from '../cn'
import { SeverityBadge, type SeverityLevel } from '../primitives/Badge'
import { ExplanationBlock } from './ExplanationBlock'

export interface ViolationItemProps {
  severity: SeverityLevel
  /** What is wrong (names the rule). */
  what: ReactNode
  why?: ReactNode
  /** Name of the component or edge it is about: "web-1". */
  subject?: string
  /** Small labels under the subject, e.g. the pillar and the source of a best practice. */
  tags?: ReactNode
  lesson?: LessonRef
  onOpenLesson?: (lesson: LessonRef) => void
  docUrl?: string
  assumed?: boolean
  /** The finding is the one the learner is looking at on the canvas. */
  selected?: boolean
  /** Called when the row is activated: focus the node on the canvas. */
  onSelect?: () => void
  defaultExpanded?: boolean
  className?: string
}

/**
 * One row of the violations list. The row focuses the subject; the chevron discloses the
 * explanation (why, lesson, AWS documentation). Render it inside a `<ul>`.
 */
export function ViolationItem({
  severity,
  what,
  why,
  subject,
  tags,
  lesson,
  onOpenLesson,
  docUrl,
  assumed,
  selected,
  onSelect,
  defaultExpanded = false,
  className,
}: ViolationItemProps) {
  const [open, setOpen] = useState(defaultExpanded)
  const detailId = useId()
  const hasDetail = Boolean(why || lesson || docUrl || assumed)
  return (
    <li
      data-severity={severity}
      data-selected={selected || undefined}
      className={cn(
        'rounded-md border border-border bg-surface-raised',
        selected && 'border-primary bg-primary-subtle',
        className,
      )}
    >
      <div className="flex items-start gap-1 p-1.5">
        <button
          type="button"
          onClick={onSelect}
          aria-current={selected || undefined}
          className="focus-ring flex min-w-0 flex-1 items-start gap-2 rounded-sm p-1 text-left hover:bg-surface-hover"
        >
          <SeverityBadge severity={severity} className="mt-0.5" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm leading-5 text-fg">{what}</span>
            {subject ? (
              <span className="block truncate font-mono text-xs leading-4 text-fg-muted">
                {subject}
              </span>
            ) : null}
            {tags ? <span className="mt-1 flex flex-wrap gap-1">{tags}</span> : null}
          </span>
        </button>
        {hasDetail ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={detailId}
            aria-label={open ? 'Hide explanation' : 'Show explanation'}
            onClick={() => setOpen((o) => !o)}
            className="focus-ring inline-flex size-7 shrink-0 items-center justify-center rounded-sm text-fg-muted hover:bg-surface-hover hover:text-fg"
          >
            <ChevronDown
              className={cn('size-4 transition-transform duration-base', open && 'rotate-180')}
              aria-hidden
            />
          </button>
        ) : null}
      </div>
      {hasDetail && open ? (
        <div id={detailId} className="px-2 pb-2">
          <ExplanationBlock
            what={what}
            why={why}
            severity={severity}
            lesson={lesson}
            onOpenLesson={onOpenLesson}
            docUrl={docUrl}
            assumed={assumed}
            hideSeverity
          />
        </div>
      ) : null}
    </li>
  )
}
