/** Row editors of the workload forms: container ports, Service ports, probes. */
import type { ReactNode } from 'react'
import type { ContainerPort, Probe, Service, ServicePort } from '@/modules/workloads'
import { Field, Input } from '@/ui'
import { t } from '../strings'
import { ChoiceField, IntField, RemoveRow, RowGroup } from './controls'

const PROTOCOLS = ['TCP', 'UDP'] as const

// ----------------------------------------------------------------------------- container ports

export function ContainerPortsEditor({
  value,
  onChange,
  error,
  help,
}: {
  value: ContainerPort[]
  onChange: (value: ContainerPort[]) => void
  error?: string | undefined
  help?: ReactNode
}) {
  const edit = (i: number, patch: Partial<ContainerPort>) =>
    onChange(value.map((p, j) => (j === i ? { ...p, ...patch } : p)))
  return (
    <RowGroup
      legend={t('ports', 'Container ports')}
      addLabel={t('ports.add', 'Add port')}
      onAdd={() => onChange([...value, { containerPort: 8080, protocol: 'TCP' }])}
      error={error}
      help={help}
    >
      {value.map((p, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: rows have no identity; the list is short and edited in place
        <div key={i} className="flex items-start gap-2">
          <Field label={t('ports.name', 'Port {{n}} name', { n: i + 1 })} hideLabel>
            <Input
              mono
              placeholder="name (optional)"
              value={p.name ?? ''}
              autoComplete="off"
              onChange={(e) => {
                const name = e.target.value.trim()
                const { name: _drop, ...rest } = p
                onChange(value.map((q, j) => (j === i ? (name ? { ...rest, name } : rest) : q)))
              }}
            />
          </Field>
          <IntField
            label={t('ports.number', 'Port {{n}} number', { n: i + 1 })}
            hideLabel
            value={p.containerPort}
            min={1}
            max={65535}
            onChange={(containerPort) => edit(i, { containerPort })}
          />
          <ProtocolSelect
            label={t('ports.protocol', 'Port {{n}} protocol', { n: i + 1 })}
            value={p.protocol}
            onChange={(protocol) => edit(i, { protocol })}
          />
          <RemoveRow
            label={t('ports.remove', 'Remove port {{n}}', { n: i + 1 })}
            onClick={() => onChange(value.filter((_, j) => j !== i))}
          />
        </div>
      ))}
    </RowGroup>
  )
}

function ProtocolSelect({
  label,
  value,
  onChange,
}: {
  label: string
  value: 'TCP' | 'UDP'
  onChange: (value: 'TCP' | 'UDP') => void
}) {
  return (
    <div className="w-24 shrink-0">
      <ChoiceField label={label} value={value} options={PROTOCOLS} onChange={onChange} />
    </div>
  )
}

// ----------------------------------------------------------------------------- service ports

export function ServicePortsEditor({
  type,
  value,
  onChange,
  error,
  help,
}: {
  type: Service['type']
  value: ServicePort[]
  onChange: (value: ServicePort[]) => void
  error?: string | undefined
  help?: ReactNode
}) {
  const edit = (i: number, patch: Partial<ServicePort>) =>
    onChange(value.map((p, j) => (j === i ? { ...p, ...patch } : p)))
  return (
    <RowGroup
      legend={t('svcPorts', 'Service ports')}
      addLabel={t('svcPorts.add', 'Add Service port')}
      onAdd={() => onChange([...value, { port: 80, targetPort: 80, protocol: 'TCP' }])}
      error={error}
      help={help}
    >
      {value.map((p, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: rows have no identity; the list is short and edited in place
        <div key={i} className="flex flex-wrap items-start gap-2">
          <Field label={t('svcPorts.name', 'Service port {{n}} name', { n: i + 1 })} hideLabel>
            <Input
              mono
              placeholder="name"
              value={p.name ?? ''}
              autoComplete="off"
              className="w-28"
              onChange={(e) => {
                const name = e.target.value.trim()
                const { name: _drop, ...rest } = p
                onChange(value.map((q, j) => (j === i ? (name ? { ...rest, name } : rest) : q)))
              }}
            />
          </Field>
          <IntField
            label={t('svcPorts.port', 'Service port {{n}}', { n: i + 1 })}
            value={p.port}
            min={1}
            max={65535}
            className="w-24"
            onChange={(port) => edit(i, { port })}
          />
          <IntField
            label={t('svcPorts.target', 'Target port {{n}}', { n: i + 1 })}
            value={p.targetPort}
            min={1}
            max={65535}
            className="w-24"
            onChange={(targetPort) => edit(i, { targetPort })}
          />
          {type === 'ClusterIP' ? null : (
            <NodePortField
              label={t('svcPorts.nodePort', 'Node port {{n}}', { n: i + 1 })}
              value={p.nodePort}
              onChange={(nodePort) => {
                const { nodePort: _drop, ...rest } = p
                onChange(
                  value.map((q, j) =>
                    j === i ? (nodePort === undefined ? rest : { ...rest, nodePort }) : q,
                  ),
                )
              }}
            />
          )}
          <ProtocolSelect
            label={t('svcPorts.protocol', 'Service port {{n}} protocol', { n: i + 1 })}
            value={p.protocol}
            onChange={(protocol) => edit(i, { protocol })}
          />
          <RemoveRow
            label={t('svcPorts.remove', 'Remove Service port {{n}}', { n: i + 1 })}
            onClick={() => onChange(value.filter((_, j) => j !== i))}
          />
        </div>
      ))}
    </RowGroup>
  )
}

/** Optional: empty means "the cluster picks one". */
function NodePortField({
  label,
  value,
  onChange,
}: {
  label: string
  value: number | undefined
  onChange: (value: number | undefined) => void
}) {
  return (
    <Field label={label} help={t('nodePort.help', '30000 to 32767, or empty')} className="w-32">
      <Input
        mono
        inputMode="numeric"
        autoComplete="off"
        placeholder="automatic"
        value={value === undefined ? '' : String(value)}
        onChange={(e) => {
          const text = e.target.value.trim()
          if (text === '') onChange(undefined)
          else if (/^\d{1,9}$/.test(text)) onChange(Number(text))
        }}
      />
    </Field>
  )
}

// ----------------------------------------------------------------------------- probes

export const defaultProbe = (port: number): Probe => ({
  kind: 'http',
  path: '/',
  port,
  initialDelaySeconds: 5,
  periodSeconds: 10,
  timeoutSeconds: 1,
  successThreshold: 1,
  failureThreshold: 3,
})

/** The fields of one probe. `name` ("Readiness") prefixes every label so two probes stay distinct. */
export function ProbeEditor({
  name,
  value,
  onChange,
  error,
}: {
  name: string
  value: Probe
  onChange: (value: Probe) => void
  error?: string | undefined
}) {
  const set = (patch: Partial<Probe>) => onChange({ ...value, ...patch })
  const l = (text: string) => `${name} ${text}`
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3">
        <ChoiceField
          label={l(t('probe.kind', 'check'))}
          value={value.kind}
          options={['http', 'tcp']}
          onChange={(kind) => set({ kind })}
        />
        <IntField
          label={l(t('probe.port', 'port'))}
          value={value.port}
          min={1}
          max={65535}
          onChange={(port) => set({ port })}
        />
      </div>
      {value.kind === 'http' ? (
        <Field label={l(t('probe.path', 'path'))}>
          <Input
            mono
            value={value.path}
            autoComplete="off"
            onChange={(e) => set({ path: e.target.value.trim() })}
          />
        </Field>
      ) : null}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <IntField
          label={l(t('probe.delay', 'initial delay'))}
          unit="s"
          value={value.initialDelaySeconds}
          min={0}
          onChange={(initialDelaySeconds) => set({ initialDelaySeconds })}
        />
        <IntField
          label={l(t('probe.period', 'period'))}
          unit="s"
          value={value.periodSeconds}
          min={1}
          onChange={(periodSeconds) => set({ periodSeconds })}
        />
        <IntField
          label={l(t('probe.timeout', 'timeout'))}
          unit="s"
          value={value.timeoutSeconds}
          min={1}
          onChange={(timeoutSeconds) => set({ timeoutSeconds })}
        />
        <IntField
          label={l(t('probe.success', 'success threshold'))}
          value={value.successThreshold}
          min={1}
          onChange={(successThreshold) => set({ successThreshold })}
        />
        <IntField
          label={l(t('probe.failure', 'failure threshold'))}
          value={value.failureThreshold}
          min={1}
          onChange={(failureThreshold) => set({ failureThreshold })}
        />
      </div>
      {error ? (
        <p role="alert" className="text-xs font-medium text-fail-fg">
          {error}
        </p>
      ) : null}
    </div>
  )
}
