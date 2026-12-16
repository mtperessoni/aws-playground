import { explain } from '@/core/i18n'
import type { LessonRef } from '@/core/rules/types'
import { Callout, ExplanationBlock } from '@/ui'
import type { RunCheck } from './engine'
import { FocusButton } from './FailureReport'
import { t } from './i18n'

/** The lesson that explains each way a design can fail to run (REQ-004.2). */
export const REFUSAL_LESSON: Record<string, LessonRef | undefined> = {
  'no-clients': { lessonId: 'clients', section: 'what-it-is' },
  'no-traffic-path': { lessonId: 'clients', section: 'how-it-works' },
  'no-entry-point': { lessonId: 'internet-gateway', section: 'what-it-is' },
  'invalid-profile': undefined,
}

/** REQ-004.2: a run that cannot start says what is missing, why, and where to learn it. */
export function RefusalCallout({ check }: { check: RunCheck }) {
  if (check.ok) return null
  return (
    <Callout tone="block" title={t('sim.refusal.title')} data-testid="refusal">
      <div className="mt-2 flex flex-col gap-2">
        {check.problems.map((p) => (
          <div
            key={`${p.code}:${p.nodeIds.join(',')}`}
            className="flex flex-col gap-2"
            data-code={p.code}
          >
            <ExplanationBlock
              severity="block"
              hideSeverity
              what={explain(p.what)}
              why={p.why ? explain(p.why) : undefined}
              lesson={REFUSAL_LESSON[p.code]}
            />
            {p.nodeIds[0] ? (
              <div>
                <FocusButton nodeId={p.nodeIds[0]} />
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </Callout>
  )
}
