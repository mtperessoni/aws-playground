import { useMemo } from 'react'
import { getComponent } from '@/core/catalog/registry'
import type { SettingField } from '@/core/catalog/types'
import { indexDesign } from '@/core/design/design'
import type { Design, DesignNode } from '@/core/design/schema'
import type { JsonValue } from '@/core/json'
import { parseCidr, usableAddresses } from '@/modules/network/cidr'
import { Callout } from '@/ui'
import { applyConfigPatch } from './edit'
import { FieldControl } from './FieldControl'
import { ListField } from './ListField'
import { OutcomeView } from './Outcome'
import { t } from './strings'
import { useDraft } from './useDraft'

/** "251 usable addresses" for a subnet CIDR, plus the VPC range it has to fit in. */
function cidrHint(
  design: Design,
  node: DesignNode,
  field: SettingField,
  value: JsonValue | undefined,
): string | undefined {
  if (field.kind !== 'cidr' || field.key !== 'cidr' || node.type !== 'subnet') return undefined
  const parts: string[] = []
  if (typeof value === 'string' && parseCidr(value)) {
    const n = usableAddresses(value)
    parts.push(t('cidr.usable', '{{count}} usable addresses.', { count: n.toLocaleString('en') }))
  }
  const vpc = indexDesign(design).ancestorOfType(node.id, 'vpc')
  const range = vpc?.config.cidr
  if (typeof range === 'string' && range) {
    parts.push(t('cidr.vpc', 'It has to fit inside the VPC range {{cidr}}.', { cidr: range }))
  }
  return parts.length ? parts.join(' ') : undefined
}

function ScalarField({
  node,
  field,
  design,
}: {
  node: DesignNode
  field: SettingField
  design: Design
}) {
  const draft = useDraft<JsonValue | undefined>(node.config[field.key], (v) => {
    if (v === null && field.kind === 'number')
      return { committed: false, error: t('number.required', 'Enter a number.') }
    return applyConfigPatch(node.id, { [field.key]: v ?? null })
  })
  return (
    <FieldControl
      field={field}
      value={draft.value}
      design={design}
      onChange={draft.change}
      onCommit={draft.flush}
      onRevert={draft.revert}
      error={draft.outcome?.error}
      hint={cidrHint(design, node, field, draft.value)}
    >
      <OutcomeView outcome={draft.outcome} />
    </FieldControl>
  )
}

/**
 * The component's declarative `settings` form (REQ-001.9). Fields whose `visibleWhen` says no are
 * not drawn; every edit is checked by the rules before it reaches the design.
 */
export function SettingsForm({ node, design }: { node: DesignNode; design: Design }) {
  const def = getComponent(node.type)
  const fields = useMemo(
    () => (def?.settings ?? []).filter((f) => !f.visibleWhen || f.visibleWhen(node.config)),
    [def, node.config],
  )
  if (!def) {
    return (
      <Callout tone="warn" title={t('unknown', 'Unknown component type')}>
        {t('unknown.body', '"{{type}}" is not registered, so its settings cannot be shown.', {
          type: node.type,
        })}
      </Callout>
    )
  }
  if (fields.length === 0) {
    return (
      <p className="text-sm text-fg-muted">
        {t(
          'noSettings',
          'This component has no settings. Its behaviour comes from how it is wired.',
        )}
      </p>
    )
  }
  return (
    <form
      aria-label={t('formLabel', '{{name}} settings', { name: def.label })}
      className="flex flex-col gap-4"
      onSubmit={(e) => e.preventDefault()}
    >
      {fields.map((f) =>
        f.kind === 'list' ? (
          <ListField key={f.key} node={node} field={f} design={design} />
        ) : (
          <ScalarField key={f.key} node={node} field={f} design={design} />
        ),
      )}
    </form>
  )
}
