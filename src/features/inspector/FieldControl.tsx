import type { KeyboardEvent, ReactNode } from 'react'
import { getComponent } from '@/core/catalog/registry'
import type { SettingField } from '@/core/catalog/types'
import type { Design } from '@/core/design/schema'
import type { JsonValue } from '@/core/json'
import { Checkbox, Field, Input, NumberInput, Select, Switch } from '@/ui'
import { type Candidate, candidatesOf, refIds } from './nodePaths'
import { t } from './strings'
import type { EditMode } from './useDraft'

export interface FieldControlProps {
  field: SettingField
  value: JsonValue | undefined
  onChange: (value: JsonValue, mode?: EditMode) => void
  /** Focus left the control or Enter was pressed: apply what is waiting. */
  onCommit?: () => void
  /** Escape: forget the typed value. */
  onRevert?: () => void
  /** Structural error to show on the field. */
  error?: string
  /** Extra line after the help text (usable addresses of a CIDR). */
  hint?: ReactNode
  design: Design
  /** Shown under the control (the outcome of the edit). */
  children?: ReactNode
}

const NONE = '__none__'

function plural(types: readonly string[]): string {
  return types.map((id) => getComponent(id)?.label ?? id).join(' / ')
}

function CandidateText({ c }: { c: Candidate }) {
  return (
    <span className="min-w-0">
      {c.name}
      {c.path ? <span className="ml-1.5 text-xs text-fg-muted">{c.path}</span> : null}
    </span>
  )
}

function NodeRefsControl({
  field,
  value,
  onChange,
  onCommit,
  error,
  hint,
  design,
}: FieldControlProps & { field: Extract<SettingField, { kind: 'node-refs' }> }) {
  const candidates = candidatesOf(design, field.nodeTypes)
  const known = new Set(candidates.map((c) => c.id))
  const ids = refIds(value)
  const help = (
    <>
      {field.help}
      {hint}
    </>
  )

  if (field.multiple) {
    const strays = ids.filter((id) => !known.has(id))
    const toggle = (id: string, on: boolean) => {
      onChange(on ? [...ids.filter((x) => x !== id), id] : ids.filter((x) => x !== id), 'now')
      onCommit?.()
    }
    return (
      <fieldset className="flex min-w-0 flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-medium leading-5 text-fg">{field.label}</legend>
        {candidates.length === 0 && strays.length === 0 ? (
          <p className="text-xs text-fg-muted">
            {t('refs.none', 'No {{types}} in this design yet.', {
              types: plural(field.nodeTypes),
            })}
          </p>
        ) : null}
        <div className="flex flex-col gap-1.5">
          {candidates.map((c) => (
            <Checkbox
              key={c.id}
              label={c.name}
              description={c.path || undefined}
              checked={ids.includes(c.id)}
              onCheckedChange={(on) => toggle(c.id, on === true)}
            />
          ))}
          {strays.map((id) => (
            <Checkbox
              key={id}
              label={`${id} (${t('refs.missing', 'not found')})`}
              checked
              invalid
              onCheckedChange={() => toggle(id, false)}
            />
          ))}
        </div>
        {field.help || hint ? <p className="text-xs text-fg-muted">{help}</p> : null}
        {error ? (
          <p role="alert" className="text-xs font-medium text-fail-fg">
            {error}
          </p>
        ) : null}
      </fieldset>
    )
  }

  const current = ids[0] ?? ''
  const options = [
    { value: NONE, label: t('refs.nothing', 'None'), textValue: t('refs.nothing', 'None') },
    ...candidates.map((c) => ({
      value: c.id,
      label: <CandidateText c={c} />,
      textValue: c.path ? `${c.name} ${c.path}` : c.name,
    })),
    ...(current && !known.has(current)
      ? [
          {
            value: current,
            label: current === 'local' ? 'local' : `${current} (${t('refs.missing', 'not found')})`,
          },
        ]
      : []),
  ]
  return (
    <Field label={field.label} help={help} error={error}>
      <Select
        options={options}
        value={current || NONE}
        onValueChange={(v) => onChange(v === NONE ? '' : v, 'now')}
      />
    </Field>
  )
}

/**
 * One settings control for every scalar kind and for `node-refs` (lists are `ListField`).
 * It only shows and reports values; applying them to the design is the caller's job.
 */
export function FieldControl(props: FieldControlProps) {
  const { field, value, onChange, onCommit, onRevert, error, hint, children } = props
  const help =
    field.help || hint ? `${field.help ?? ''}${hint ? ` ${hint}` : ''}`.trim() : undefined
  const keys = {
    onBlur: onCommit,
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === 'Enter') onCommit?.()
      if (e.key === 'Escape') onRevert?.()
    },
  }

  let control: ReactNode = null
  switch (field.kind) {
    case 'text':
    case 'cidr':
      control = (
        <Field label={field.label} help={help} error={error}>
          <Input
            mono={field.kind === 'cidr'}
            value={typeof value === 'string' ? value : value == null ? '' : String(value)}
            placeholder={field.placeholder}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => onChange(e.target.value, 'typing')}
            {...keys}
          />
        </Field>
      )
      break
    case 'number':
      control = (
        <Field label={field.label} help={help} error={error}>
          <NumberInput
            value={typeof value === 'number' ? value : null}
            min={field.min}
            max={field.max}
            step={field.step}
            unit={field.unit}
            onValueChange={(v) => onChange(v, 'typing')}
            onBlur={onCommit}
            onKeyDown={keys.onKeyDown}
          />
        </Field>
      )
      break
    case 'select':
      control = (
        <Field label={field.label} help={help} error={error}>
          <Select
            options={field.options}
            value={typeof value === 'string' ? value : undefined}
            onValueChange={(v) => onChange(v, 'now')}
          />
        </Field>
      )
      break
    case 'switch':
      control = (
        <div className="flex flex-col gap-1.5">
          <Switch
            label={field.label}
            description={field.help}
            checked={value === true}
            onCheckedChange={(on) => onChange(on, 'now')}
          />
          {error ? (
            <p role="alert" className="text-xs font-medium text-fail-fg">
              {error}
            </p>
          ) : null}
        </div>
      )
      break
    case 'node-refs':
      control = <NodeRefsControl {...props} field={field} />
      break
    case 'list':
      control = null
      break
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {control}
      {children}
    </div>
  )
}
