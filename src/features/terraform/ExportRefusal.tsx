import type { Design } from '@/core/design/schema'
import type { Finding } from '@/core/rules/types'
import type { Diagnostic, ExportResult } from '@/core/terraform'
import { Callout, ViolationItem } from '@/ui'
import { nodeLabel } from './actions'
import { say, t } from './strings'

const errorsOf = (result: ExportResult): Diagnostic[] =>
  result.diagnostics.filter((d) => d.severity === 'error')

export function subjectOf(design: Design, finding: Finding): string {
  return [
    ...finding.nodeIds.map((id) => nodeLabel(design, id)),
    ...(finding.nodeIds.length === 0 ? finding.edgeIds : []),
  ].join(', ')
}

/** One finding as a row: what is wrong, why, the lesson and the AWS doc; the row focuses the node. */
export function FindingRow({
  finding,
  design,
  onSelect,
  expanded = false,
}: {
  finding: Finding
  design: Design
  onSelect: (finding: Finding) => void
  expanded?: boolean
}) {
  return (
    <ViolationItem
      severity={finding.severity}
      what={say(finding.what)}
      why={say(finding.why)}
      subject={subjectOf(design, finding)}
      lesson={finding.lesson}
      docUrl={finding.docUrl}
      assumed={finding.assumed}
      defaultExpanded={expanded}
      onSelect={() => onSelect(finding)}
    />
  )
}

/**
 * Why there is no code (REQ-010.4): every blocking violation of the design, each with its
 * explanation, and any error of the export itself. Used by the dialog and by the code view.
 */
export function ExportRefusal({
  result,
  design,
  onSelectFinding,
  expanded = false,
}: {
  result: ExportResult
  design: Design
  onSelectFinding: (finding: Finding) => void
  /** Open every explanation (the dialog does; the narrow code view keeps them collapsed). */
  expanded?: boolean
}) {
  const errors = errorsOf(result)
  const count = result.violations.length
  return (
    <div className="flex flex-col gap-3" data-testid="terraform-refusal">
      <Callout
        tone="block"
        title={t('refused.title', 'Export refused')}
        data-testid="terraform-refused"
      >
        {count > 0
          ? t(
              'refused.violations',
              'AWS would reject this design ({{count}} blocking violations), so the playground will not write code for it. Fix each one, then export again.',
              { count },
            )
          : t(
              'refused.errors',
              'The design could not be turned into Terraform. Fix the problems below, then export again.',
            )}
      </Callout>
      {count > 0 ? (
        <ul
          aria-label={t('refused.list', 'Blocking violations')}
          className="flex flex-col gap-1.5"
          data-testid="terraform-violations"
        >
          {result.violations.map((f) => (
            <FindingRow
              key={f.key}
              finding={f}
              design={design}
              onSelect={onSelectFinding}
              expanded={expanded}
            />
          ))}
        </ul>
      ) : null}
      {errors.length > 0 ? (
        <ul
          aria-label={t('refused.errorList', 'Export problems')}
          className="flex flex-col gap-1.5"
        >
          {errors.map((d) => (
            <ViolationItem
              key={`${d.code}:${d.nodeId ?? ''}:${d.message}`}
              severity="block"
              what={d.message}
              subject={d.nodeId ? nodeLabel(design, d.nodeId) : undefined}
            />
          ))}
        </ul>
      ) : null}
    </div>
  )
}
