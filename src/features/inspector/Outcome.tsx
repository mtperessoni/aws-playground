import type { Finding } from '@/core/rules/types'
import { ExplanationBlock } from '@/ui'
import type { EditOutcome } from './edit'
import { say, t } from './strings'

/** One finding as the design system's teaching unit: what, why, lesson, AWS doc. */
export function FindingBlock({
  finding,
  hideSeverity,
}: {
  finding: Finding
  hideSeverity?: boolean
}) {
  return (
    <ExplanationBlock
      severity={finding.severity}
      what={say(finding.what)}
      why={say(finding.why)}
      lesson={finding.lesson}
      docUrl={finding.docUrl}
      assumed={finding.assumed}
      hideSeverity={hideSeverity}
      data-rule={finding.ruleId}
    />
  )
}

/**
 * What an edit did, under its control: a refusal explains the rule that stopped it (REQ-001.9),
 * a warning says the value was kept and what AWS advises.
 */
export function OutcomeView({ outcome }: { outcome: EditOutcome | null }) {
  if (!outcome) return null
  const { refusal, warnings } = outcome
  if (!refusal?.length && !warnings?.length) return null
  return (
    <div className="flex flex-col gap-2" data-testid="edit-outcome">
      {refusal?.length ? (
        <div role="alert" className="flex flex-col gap-2">
          <p className="text-xs font-medium text-fail-fg">
            {t('refused', 'Not applied: the rules forbid this value.')}
          </p>
          {refusal.map((f) => (
            <FindingBlock key={f.key} finding={f} />
          ))}
        </div>
      ) : null}
      {warnings?.length ? (
        <div role="status" className="flex flex-col gap-2">
          <p className="text-xs font-medium text-warn-fg">
            {t('warned', 'Applied, with a warning.')}
          </p>
          {warnings.map((f) => (
            <FindingBlock key={f.key} finding={f} />
          ))}
        </div>
      ) : null}
    </div>
  )
}
