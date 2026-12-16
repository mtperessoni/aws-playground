import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { SettingField } from '@/core/catalog/types'
import type { Design, DesignNode } from '@/core/design/schema'
import type { JsonObject, JsonValue } from '@/core/json'
import { Button, IconButton } from '@/ui'
import { applyConfigPatch, applyRow, type EditOutcome, liveList } from './edit'
import { FieldControl } from './FieldControl'
import { OutcomeView } from './Outcome'
import { t } from './strings'
import { useDraft } from './useDraft'

type ListSetting = Extract<SettingField, { kind: 'list' }>

const isObject = (v: JsonValue | undefined): v is JsonObject =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const visibleFields = (field: ListSetting, row: JsonObject) =>
  field.itemFields.filter((f) => !f.visibleWhen || f.visibleWhen(row))

/** The row a new item starts as: the first option of a select, the lowest number, off, empty text. */
function defaultItem(fields: SettingField[]): JsonObject {
  const row: JsonObject = {}
  for (const f of fields) {
    if (f.kind === 'select') row[f.key] = f.options[0]?.value ?? ''
    else if (f.kind === 'number') row[f.key] = f.min ?? 0
    else if (f.kind === 'switch') row[f.key] = false
    else row[f.key] = f.kind === 'node-refs' && f.multiple ? [] : ''
  }
  return row
}

/**
 * A new row as stored: the fields that apply, without the empty ones. A field hidden by
 * `visibleWhen` keeps its number or choice, because the component schema may still require it
 * (an "all traffic" rule has no port inputs but is stored with ports 0 to 65535).
 */
function tidy(field: ListSetting, row: JsonObject): JsonObject {
  const out: JsonObject = {}
  const shown = new Set(visibleFields(field, row).map((f) => f.key))
  for (const f of field.itemFields) {
    let v = row[f.key]
    if (!shown.has(f.key)) {
      if (f.kind !== 'number' && f.kind !== 'select' && f.kind !== 'switch') continue
      if (f.kind === 'number' && /^to/i.test(f.key) && f.max !== undefined) v = f.max
    }
    if (v === undefined || v === '' || (Array.isArray(v) && v.length === 0)) continue
    out[f.key] = v
  }
  return out
}

function RowFields({
  field,
  row,
  design,
  onChange,
  onCommit,
  onRevert,
}: {
  field: ListSetting
  row: JsonObject
  design: Design
  onChange: (row: JsonObject, mode?: 'typing' | 'now') => void
  onCommit?: () => void
  onRevert?: () => void
}) {
  return (
    <div className="grid grid-cols-1 gap-2">
      {visibleFields(field, row).map((sub) => (
        <FieldControl
          key={sub.key}
          field={sub}
          value={row[sub.key]}
          design={design}
          onChange={(v, mode) => onChange({ ...row, [sub.key]: v }, mode)}
          onCommit={onCommit}
          onRevert={onRevert}
        />
      ))}
    </div>
  )
}

function ListRow({
  nodeId,
  field,
  index,
  count,
  row,
  design,
  onMove,
  onRemove,
}: {
  nodeId: string
  field: ListSetting
  index: number
  count: number
  row: JsonValue
  design: Design
  onMove: (from: number, to: number) => void
  onRemove: (index: number) => void
}) {
  const stored = isObject(row) ? row : {}
  const draft = useDraft<JsonObject>(stored, (r) => applyRow(nodeId, field.key, index, r))
  const name = `${field.itemLabel ?? t('item', 'Item')} ${index + 1}`
  return (
    <li
      aria-label={name}
      className="flex flex-col gap-2 rounded-md border border-border bg-surface-raised p-2"
    >
      <div className="flex items-center justify-between gap-1">
        <span className="text-sm font-medium text-fg">{name}</span>
        <span className="flex items-center">
          <IconButton
            size="sm"
            label={t('moveUp', 'Move {{name}} up', { name })}
            icon={<ArrowUp />}
            disabled={index === 0}
            onClick={() => onMove(index, index - 1)}
          />
          <IconButton
            size="sm"
            label={t('moveDown', 'Move {{name}} down', { name })}
            icon={<ArrowDown />}
            disabled={index === count - 1}
            onClick={() => onMove(index, index + 1)}
          />
          <IconButton
            size="sm"
            label={t('remove', 'Remove {{name}}', { name })}
            icon={<Trash2 />}
            onClick={() => onRemove(index)}
          />
        </span>
      </div>
      {isObject(row) ? (
        <fieldset className="contents">
          <legend className="sr-only">{name}</legend>
          <RowFields
            field={field}
            row={draft.value}
            design={design}
            onChange={draft.change}
            onCommit={draft.flush}
            onRevert={draft.revert}
          />
        </fieldset>
      ) : (
        <p className="text-xs text-fail-fg">{t('badRow', 'This entry is not valid. Remove it.')}</p>
      )}
      {draft.outcome?.error ? (
        <p role="alert" className="text-xs font-medium text-fail-fg">
          {draft.outcome.error}
        </p>
      ) : null}
      <OutcomeView outcome={draft.outcome} />
    </li>
  )
}

function PendingRow({
  field,
  design,
  onAdd,
  onCancel,
}: {
  field: ListSetting
  design: Design
  onAdd: (row: JsonObject) => void
  onCancel: () => void
}) {
  const [row, setRow] = useState<JsonObject>(() => defaultItem(field.itemFields))
  const name = t('newItem', 'New {{item}}', {
    item: (field.itemLabel ?? t('item', 'Item')).toLowerCase(),
  })
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-2 rounded-md border border-dashed border-border-strong bg-surface-sunken p-2">
      <legend className="px-1 text-sm font-medium text-fg">{name}</legend>
      <RowFields field={field} row={row} design={design} onChange={(r) => setRow(r)} />
      <div className="flex gap-2">
        <Button variant="primary" size="sm" onClick={() => onAdd(row)}>
          {t('add', 'Add')}
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          {t('cancel', 'Cancel')}
        </Button>
      </div>
    </fieldset>
  )
}

/**
 * A list of small records (route table routes, security group rules): edit a row in place, add,
 * remove and reorder. Every change goes through the same checks as any other edit, so a rule that
 * forbids the new list (the local route, a rule with a CIDR and a group) explains itself here.
 */
export function ListField({
  node,
  field,
  design,
}: {
  node: DesignNode
  field: ListSetting
  design: Design
}) {
  const raw = node.config[field.key]
  const rows: JsonValue[] = Array.isArray(raw) ? raw : []
  const [outcome, setOutcome] = useState<EditOutcome | null>(null)
  const [adding, setAdding] = useState(false)

  const write = (next: JsonValue[]): EditOutcome => {
    const out = applyConfigPatch(node.id, { [field.key]: next })
    setOutcome(out)
    return out
  }
  const move = (from: number, to: number) => {
    const next = liveList(node.id, field.key).slice()
    const [item] = next.splice(from, 1)
    if (item === undefined) return
    next.splice(to, 0, item)
    write(next)
  }
  const remove = (index: number) => {
    write(liveList(node.id, field.key).filter((_, i) => i !== index))
  }
  const add = (row: JsonObject) => {
    const out = write([...liveList(node.id, field.key), tidy(field, row)])
    if (out.committed) setAdding(false)
  }

  return (
    <section aria-label={field.label} className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-medium leading-5 text-fg">{field.label}</h4>
        {adding ? null : (
          <Button
            size="sm"
            leadingIcon={<Plus />}
            onClick={() => {
              setOutcome(null)
              setAdding(true)
            }}
          >
            {field.addLabel ?? t('addItem', 'Add')}
          </Button>
        )}
      </div>
      {field.help ? <p className="text-xs text-fg-muted">{field.help}</p> : null}
      {rows.length === 0 && !adding ? (
        <p className="text-xs text-fg-muted">{t('empty', 'Nothing here yet.')}</p>
      ) : null}
      {rows.length > 0 ? (
        <ol className="flex flex-col gap-2">
          {rows.map((row, i) => (
            <ListRow
              // Rows have no id of their own: the position is the identity (finding keys use it too).
              // biome-ignore lint/suspicious/noArrayIndexKey: see above
              key={i}
              nodeId={node.id}
              field={field}
              index={i}
              count={rows.length}
              row={row}
              design={design}
              onMove={move}
              onRemove={remove}
            />
          ))}
        </ol>
      ) : null}
      {adding ? (
        <PendingRow
          field={field}
          design={design}
          onAdd={add}
          onCancel={() => {
            setOutcome(null)
            setAdding(false)
          }}
        />
      ) : null}
      {outcome?.error ? (
        <p role="alert" className="text-xs font-medium text-fail-fg">
          {outcome.error}
        </p>
      ) : null}
      <OutcomeView outcome={outcome} />
    </section>
  )
}
