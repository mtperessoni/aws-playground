import { ArrowRight, Minus, Plus } from 'lucide-react'
import { useId, useMemo } from 'react'
import { type ComponentChange, diffTemplates } from '@/modules/templates/diff'
import type { Template } from '@/modules/templates/types'
import { Button, ComponentIcon } from '@/ui'
import { useT } from './useT'

function ChangeList({
  kind,
  changes,
  heading,
}: {
  kind: 'added' | 'removed'
  changes: ComponentChange[]
  heading: string
}) {
  const id = useId()
  if (changes.length === 0) return null
  return (
    <div className="flex flex-col gap-2">
      <h5 id={id} className="flex items-center gap-1.5 text-sm font-semibold">
        {kind === 'added' ? (
          <Plus className="size-3.5" aria-hidden />
        ) : (
          <Minus className="size-3.5" aria-hidden />
        )}
        {heading}
      </h5>
      <ul aria-labelledby={id} className="flex flex-col gap-2">
        {changes.map((c) => (
          <li
            key={c.componentId}
            data-change={kind}
            data-component={c.componentId}
            className="flex items-start gap-2 text-sm"
          >
            <ComponentIcon id={c.componentId} tile size="sm" />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-baseline gap-1.5 font-medium">
                <span>{c.label}</span>
                {c.count > 1 ? <span className="text-fg-muted">×{c.count}</span> : null}
              </p>
              <p className="text-fg-muted">{c.reason}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * What changes between a template and the next step of the learning path, and why (REQ-006.6).
 * The lists come from `diffTemplates`; the reasons are authored per pair in the templates module.
 */
export function NextStepPanel({
  from,
  to,
  onOpenNext,
}: {
  from: Template
  to: Template
  onOpenNext?: () => void
}) {
  const t = useT()
  const heading = useId()
  const diff = useMemo(() => diffTemplates(from, to), [from, to])
  return (
    <section
      aria-labelledby={heading}
      data-testid="next-step"
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface-sunken p-3"
    >
      <div>
        <h4 id={heading} className="text-base font-semibold">
          {t('next.title', { name: to.name })}
        </h4>
        <p className="text-sm text-fg-muted">{diff.summary}</p>
      </div>
      <ChangeList kind="added" changes={diff.added} heading={t('next.added')} />
      <ChangeList kind="removed" changes={diff.removed} heading={t('next.removed')} />
      {diff.added.length + diff.removed.length === 0 ? (
        <p className="text-sm text-fg-muted">{t('next.none')}</p>
      ) : null}
      {onOpenNext ? (
        <div>
          <Button size="sm" variant="primary" trailingIcon={<ArrowRight />} onClick={onOpenNext}>
            {t('next.open', { name: to.name })}
          </Button>
        </div>
      ) : null}
    </section>
  )
}
