/**
 * Small form controls shared by the workload forms. Everything is built from `@/ui`.
 *
 * Numbers use a text input that reports every keystroke (the manifest pane next to the form must
 * follow each change, REQ-008.8); `NumberInput` only reports on blur or Enter. An empty box is
 * `Number.NaN`, which the schema refuses, so the form says "required" instead of inventing a value.
 */
import { BookOpen, Plus, Trash2 } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useRef, useState } from 'react'
import { openLesson } from '@/core/shell/shellStore'
import {
  Button,
  Field,
  IconButton,
  Input,
  SegmentedControl,
  Select,
  type SelectOption,
  Switch,
} from '@/ui'
import { t } from '../strings'

// ----------------------------------------------------------------------------- numbers

export interface IntFieldProps {
  label: string
  value: number
  onChange: (value: number) => void
  min?: number
  max?: number
  unit?: string
  help?: ReactNode
  error?: string | undefined
  hideLabel?: boolean
  className?: string
  /** False for a box that may stay empty (a resource limit). */
  required?: boolean
}

const show = (n: number) => (Number.isNaN(n) ? '' : String(n))

/** A whole number that updates on each keystroke; arrow keys step (Shift x10). */
export function IntField({
  label,
  value,
  onChange,
  min,
  max,
  unit,
  help,
  error,
  hideLabel,
  className,
  required = true,
}: IntFieldProps) {
  const clamp = (n: number) => Math.min(max ?? Number.POSITIVE_INFINITY, Math.max(min ?? 0, n))
  const step = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    const delta = (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1)
    onChange(clamp((Number.isNaN(value) ? (min ?? 0) - delta : value) + delta))
  }
  return (
    <Field
      label={label}
      help={help}
      error={error}
      hideLabel={hideLabel}
      className={className}
      required={required}
    >
      <Input
        mono
        role="spinbutton"
        inputMode="numeric"
        autoComplete="off"
        aria-valuenow={Number.isNaN(value) ? undefined : value}
        aria-valuemin={min}
        aria-valuemax={max}
        value={show(value)}
        trailing={unit ? <span className="text-xs text-fg-muted">{unit}</span> : undefined}
        onKeyDown={step}
        onChange={(e) => {
          const text = e.target.value.trim()
          if (text === '') onChange(Number.NaN)
          else if (/^\d{1,9}$/.test(text)) onChange(Number(text))
        }}
      />
    </Field>
  )
}

// ----------------------------------------------------------------------------- lessons

/** The "?" of every form: opens the lesson on that kind of object (REQ-008.10). */
export function LessonButton({
  lessonId,
  label,
  section,
}: {
  lessonId: string
  /** What the lesson is about, in words: "Deployment". */
  label: string
  section?: 'common-mistakes' | 'how-it-works' | 'what-it-is'
}) {
  return (
    <Button
      size="sm"
      variant="ghost"
      leadingIcon={<BookOpen />}
      aria-label={t('lesson.label', 'Open the {{name}} lesson', { name: label })}
      onClick={() => openLesson({ lessonId, ...(section ? { section } : {}) })}
    >
      {t('lesson', 'Lesson')}
    </Button>
  )
}

// ----------------------------------------------------------------------------- choices

/** A short list of exclusive choices with a visible group label. */
export function ChoiceField<T extends string>({
  label,
  value,
  options,
  onChange,
  help,
  error,
}: {
  label: string
  value: T
  options: readonly T[]
  onChange: (value: T) => void
  help?: ReactNode
  error?: string | undefined
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span aria-hidden className="select-none text-sm font-medium leading-5 text-fg">
        {label}
      </span>
      <SegmentedControl
        aria-label={label}
        value={value}
        onValueChange={(v) => onChange(v)}
        options={options.map((o) => ({ value: o, label: o }))}
        size="md"
      />
      {help ? <p className="text-xs text-fg-muted">{help}</p> : null}
      {error ? (
        <p role="alert" className="text-xs font-medium text-fail-fg">
          {error}
        </p>
      ) : null}
    </div>
  )
}

export function SelectField({
  label,
  value,
  options,
  onChange,
  help,
  error,
  placeholder,
  hideLabel,
  className,
}: {
  label: string
  value: string
  options: SelectOption[]
  onChange: (value: string) => void
  help?: ReactNode
  error?: string | undefined
  placeholder?: string
  hideLabel?: boolean
  className?: string
}) {
  return (
    <Field label={label} help={help} error={error} hideLabel={hideLabel} className={className}>
      <Select
        value={value}
        onValueChange={onChange}
        options={options}
        {...(placeholder ? { placeholder } : {})}
      />
    </Field>
  )
}

/** An optional part of a form (a probe): a switch, and its fields while it is on. */
export function OptionalSection({
  label,
  description,
  enabled,
  onToggle,
  children,
  action,
}: {
  label: string
  description?: string
  enabled: boolean
  onToggle: (on: boolean) => void
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <section
      aria-label={label}
      className="flex flex-col gap-3 rounded-md border border-border bg-surface p-3"
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <Switch
            label={label}
            {...(description ? { description } : {})}
            checked={enabled}
            onCheckedChange={onToggle}
          />
        </div>
        {action}
      </div>
      {enabled ? children : null}
    </section>
  )
}

// ----------------------------------------------------------------------------- rows

/** Frame of a repeating group: a legend, the rows, an "Add" button. */
export function RowGroup({
  legend,
  addLabel,
  onAdd,
  children,
  help,
  error,
}: {
  legend: string
  addLabel: string
  onAdd: () => void
  children: ReactNode
  help?: ReactNode
  error?: string | undefined
}) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-1 text-sm font-medium leading-5 text-fg">{legend}</legend>
      {children}
      <div>
        <Button size="sm" leadingIcon={<Plus />} onClick={onAdd}>
          {addLabel}
        </Button>
      </div>
      {help ? <p className="text-xs text-fg-muted">{help}</p> : null}
      {error ? (
        <p role="alert" className="text-xs font-medium text-fail-fg">
          {error}
        </p>
      ) : null}
    </fieldset>
  )
}

export function RemoveRow({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <IconButton
      label={label}
      variant="ghost"
      size="sm"
      icon={<Trash2 />}
      onClick={onClick}
      className="mt-0.5 shrink-0"
    />
  )
}

// ----------------------------------------------------------------------------- labels

/** Edits a `key=value` map as rows. Rows with an empty key are kept on screen but left out of the map. */
export function LabelsEditor({
  legend,
  value,
  onChange,
  error,
  help,
}: {
  legend: string
  value: Record<string, string>
  onChange: (value: Record<string, string>) => void
  error?: string | undefined
  help?: ReactNode
}) {
  return (
    <PairRows
      legend={legend}
      itemName={t('label', 'label')}
      value={value}
      onChange={onChange}
      error={error}
      help={help}
    />
  )
}

type Row = { id: number; key: string; val: string }

function PairRows({
  legend,
  itemName,
  value,
  onChange,
  error,
  help,
}: {
  legend: string
  itemName: string
  value: Record<string, string>
  onChange: (value: Record<string, string>) => void
  error?: string | undefined
  help?: ReactNode
}) {
  const next = useRef(0)
  const make = (key: string, val: string): Row => ({ id: next.current++, key, val })
  const [rows, setRows] = useState<Row[]>(() => Object.entries(value).map(([k, v]) => make(k, v)))
  const toMap = (list: Row[]) =>
    Object.fromEntries(list.filter((r) => r.key !== '').map((r) => [r.key, r.val]))
  // The map changed from outside (a picker beside the rows, undo): show it. Rows with an empty key
  // are not part of the map, so they are left out of the comparison too (no render loop).
  const shown = Object.fromEntries(Object.entries(value).filter(([k]) => k !== ''))
  if (JSON.stringify(toMap(rows)) !== JSON.stringify(shown))
    setRows(Object.entries(value).map(([k, v]) => make(k, v)))
  const keys = rows.map((r) => r.key).filter((k) => k !== '')
  const duplicate = keys.find((k, i) => keys.indexOf(k) !== i)
  const emit = (list: Row[]) => {
    setRows(list)
    onChange(toMap(list))
  }
  const edit = (id: number, patch: Partial<Row>) =>
    emit(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  return (
    <RowGroup
      legend={legend}
      addLabel={t('addItem', 'Add {{item}}', { item: itemName })}
      onAdd={() => emit([...rows, make('', '')])}
      error={
        error ??
        (duplicate
          ? t(
              'pair.duplicate',
              '{{item}} key "{{key}}" is listed twice; only the last value is kept',
              {
                item: itemName,
                key: duplicate,
              },
            )
          : undefined)
      }
      help={help}
    >
      {rows.map((r, i) => (
        <div key={r.id} className="flex items-start gap-2">
          <Field
            label={t('pair.key', '{{item}} {{n}} key', { item: itemName, n: i + 1 })}
            hideLabel
            className="min-w-0 flex-1"
          >
            <Input
              mono
              placeholder="key"
              value={r.key}
              autoComplete="off"
              onChange={(e) => edit(r.id, { key: e.target.value.trim() })}
            />
          </Field>
          <Field
            label={t('pair.value', '{{item}} {{n}} value', { item: itemName, n: i + 1 })}
            hideLabel
            className="min-w-0 flex-1"
          >
            <Input
              mono
              placeholder="value"
              value={r.val}
              autoComplete="off"
              onChange={(e) => edit(r.id, { val: e.target.value.trim() })}
            />
          </Field>
          <RemoveRow
            label={t('removeItem', 'Remove {{item}} {{n}}', { item: itemName, n: i + 1 })}
            onClick={() => emit(rows.filter((x) => x.id !== r.id))}
          />
        </div>
      ))}
    </RowGroup>
  )
}
