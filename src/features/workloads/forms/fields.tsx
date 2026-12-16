/**
 * The fields of each workload form (REQ-008.2, .3, .5, .6, .9). A `*Fields` component only draws
 * controls: the shell around it (`ObjectEditor`) owns validation, the manifest pane and submit.
 */
import { Plus, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import {
  type ClusterWorkloads,
  type Deployment,
  ECS_LAUNCH_TYPES,
  ECS_NETWORK_MODES,
  type EcsService,
  type EcsTaskDefinition,
  FARGATE_SIZES,
  type Hpa,
  type Ingress,
  LESSON_IDS,
  PATH_TYPES,
  SCHEMES,
  SERVICE_TYPES,
  type Service,
  selectorChoices,
} from '@/modules/workloads'
import { Button, Field, IconButton, Input } from '@/ui'
import { t } from '../strings'
import {
  ChoiceField,
  IntField,
  LabelsEditor,
  LessonButton,
  OptionalSection,
  SelectField,
} from './controls'
import { ContainerPortsEditor, defaultProbe, ProbeEditor, ServicePortsEditor } from './editors'

export interface FieldsProps<T> {
  draft: T
  set: (patch: Partial<T>) => void
  /** The inline error text for these fields (joined), or undefined. */
  err: (...fields: string[]) => string | undefined
  cluster: ClusterWorkloads
}

const opt = (values: readonly string[]) => values.map((v) => ({ value: v, label: v }))

function NameField({
  label,
  value,
  onChange,
  error,
  help,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  error?: string | undefined
  help?: ReactNode
}) {
  return (
    <Field label={label} error={error} help={help} required>
      <Input
        mono
        value={value}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value.trim())}
      />
    </Field>
  )
}

function NamespaceField({
  value,
  onChange,
  cluster,
  error,
}: {
  value: string
  onChange: (value: string) => void
  cluster: ClusterWorkloads
  error?: string | undefined
}) {
  const names = cluster.namespaces.includes(value)
    ? cluster.namespaces
    : [...cluster.namespaces, value]
  return (
    <SelectField
      label={t('namespace', 'Namespace')}
      value={value}
      onChange={onChange}
      options={opt(names)}
      error={error}
    />
  )
}

// ----------------------------------------------------------------------------- Deployment

export function DeploymentFields({ draft, set, err, cluster }: FieldsProps<Deployment>) {
  const { requests, limits } = draft.resources
  const setResources = (patch: {
    requests?: Partial<typeof requests>
    limits?: Partial<typeof limits>
  }) =>
    set({
      resources: {
        requests: { ...requests, ...patch.requests },
        limits: { ...limits, ...patch.limits },
      },
    })
  const limitField = (key: 'cpuMillis' | 'memoryMiB', label: string, unit: string) => (
    <IntField
      label={label}
      unit={unit}
      min={1}
      value={limits[key] ?? Number.NaN}
      help={t('limit.help', 'Leave empty for no limit')}
      required={false}
      onChange={(v) => {
        const { [key]: _drop, ...rest } = limits
        set({
          resources: {
            requests,
            limits: Number.isNaN(v) ? rest : { ...rest, [key]: v },
          },
        })
      }}
    />
  )
  const setProbe = (
    kind: 'readinessProbe' | 'livenessProbe',
    value: Deployment['readinessProbe'],
  ) => set(kind === 'readinessProbe' ? { readinessProbe: value } : { livenessProbe: value })
  const probe = (kind: 'readinessProbe' | 'livenessProbe', name: string, description: string) => {
    const value = draft[kind]
    return (
      <OptionalSection
        label={name}
        description={description}
        enabled={value !== undefined}
        onToggle={(on) =>
          setProbe(kind, on ? defaultProbe(draft.ports[0]?.containerPort ?? 80) : undefined)
        }
        action={
          kind === 'readinessProbe' ? (
            <LessonButton lessonId={LESSON_IDS.probes} label={t('probes', 'probes')} />
          ) : undefined
        }
      >
        {value ? (
          <ProbeEditor
            name={name}
            value={value}
            onChange={(p) => setProbe(kind, p)}
            error={err(kind)}
          />
        ) : null}
      </OptionalSection>
    )
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3">
        <NameField
          label={t('name', 'Name')}
          value={draft.name}
          onChange={(name) => set({ name })}
          error={err('name')}
        />
        <NamespaceField
          value={draft.namespace}
          onChange={(namespace) => set({ namespace })}
          cluster={cluster}
          error={err('namespace')}
        />
      </div>
      <Field label={t('image', 'Container image')} error={err('image')} required>
        <Input
          mono
          value={draft.image}
          autoComplete="off"
          onChange={(e) => set({ image: e.target.value.trim() })}
        />
      </Field>
      <IntField
        label={t('replicas', 'Replicas')}
        help={t('replicas.help', 'How many pods the Deployment keeps running')}
        value={draft.replicas}
        min={0}
        max={1000}
        error={err('replicas')}
        onChange={(replicas) => set({ replicas })}
      />
      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className="mb-1 text-sm font-medium leading-5 text-fg">
          {t('resources', 'CPU and memory')}
        </legend>
        <div className="grid grid-cols-2 gap-3">
          <IntField
            label={t('cpuRequest', 'CPU request')}
            unit="m"
            min={1}
            value={requests.cpuMillis}
            onChange={(cpuMillis) => setResources({ requests: { cpuMillis } })}
          />
          <IntField
            label={t('memoryRequest', 'Memory request')}
            unit="MiB"
            min={1}
            value={requests.memoryMiB}
            onChange={(memoryMiB) => setResources({ requests: { memoryMiB } })}
          />
          {limitField('cpuMillis', t('cpuLimit', 'CPU limit'), 'm')}
          {limitField('memoryMiB', t('memoryLimit', 'Memory limit'), 'MiB')}
        </div>
        {err('resources') ? (
          <p role="alert" className="text-xs font-medium text-fail-fg">
            {err('resources')}
          </p>
        ) : null}
      </fieldset>
      <ContainerPortsEditor
        value={draft.ports}
        onChange={(ports) => set({ ports })}
        error={err('ports')}
      />
      <LabelsEditor
        legend={t('labels', 'Labels')}
        value={draft.labels}
        onChange={(labels) => set({ labels })}
        error={err('labels')}
        help={t('labels.help', 'Services find these pods through their labels')}
      />
      {probe(
        'readinessProbe',
        t('readiness', 'Readiness probe'),
        t('readiness.help', 'A pod receives Service traffic only while this check passes'),
      )}
      {probe(
        'livenessProbe',
        t('liveness', 'Liveness probe'),
        t('liveness.help', 'The kubelet restarts the container when this check keeps failing'),
      )}
    </div>
  )
}

// ----------------------------------------------------------------------------- Service

/** Toggle buttons for the `key=value` pairs the Deployments of the namespace carry (REQ-008.3). */
function SelectorPicker({
  cluster,
  namespace,
  value,
  onChange,
}: {
  cluster: ClusterWorkloads
  namespace: string
  value: Record<string, string>
  onChange: (value: Record<string, string>) => void
}) {
  const choices = selectorChoices(cluster, namespace).filter((c) => c.key !== '')
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-1 text-sm font-medium leading-5 text-fg">
        {t('selector.pick', 'Pick labels from your Deployments')}
      </legend>
      {choices.length === 0 ? (
        <p className="text-xs text-fg-muted">
          {t(
            'selector.none',
            'No Deployment in namespace "{{namespace}}" has labels yet. Create one first, or type a selector below.',
            { namespace },
          )}
        </p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {choices.map((c) => {
            const on = value[c.key] === c.value
            return (
              <li key={`${c.key}=${c.value}`}>
                <Button
                  size="sm"
                  variant={on ? 'subtle' : 'secondary'}
                  aria-pressed={on}
                  title={t('selector.carriedBy', 'Carried by {{names}}', {
                    names: c.deployments.join(', '),
                  })}
                  onClick={() => {
                    if (on) {
                      const { [c.key]: _drop, ...rest } = value
                      onChange(rest)
                    } else onChange({ ...value, [c.key]: c.value })
                  }}
                >
                  <span className="font-mono">{`${c.key}=${c.value}`}</span>
                  <span className="text-fg-muted">({c.deployments.join(', ')})</span>
                </Button>
              </li>
            )
          })}
        </ul>
      )}
    </fieldset>
  )
}

export function ServiceFields({ draft, set, err, cluster }: FieldsProps<Service>) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3">
        <NameField
          label={t('name', 'Name')}
          value={draft.name}
          onChange={(name) => set({ name })}
          error={err('name')}
        />
        <NamespaceField
          value={draft.namespace}
          onChange={(namespace) => set({ namespace })}
          cluster={cluster}
          error={err('namespace')}
        />
      </div>
      <ChoiceField
        label={t('service.type', 'Service type')}
        value={draft.type}
        options={SERVICE_TYPES}
        onChange={(type) => set({ type })}
        help={
          draft.type === 'ClusterIP'
            ? t('service.type.clusterIp', 'Reachable only from inside the cluster')
            : draft.type === 'NodePort'
              ? t('service.type.nodePort', 'Opens a port on every node')
              : t('service.type.lb', 'Creates a network load balancer in front of the pods')
        }
      />
      {draft.type === 'LoadBalancer' ? (
        <ChoiceField
          label={t('scheme', 'Load balancer scheme')}
          value={draft.scheme}
          options={SCHEMES}
          onChange={(scheme) => set({ scheme })}
          help={t('scheme.help', 'Written as the aws-load-balancer-scheme annotation')}
        />
      ) : null}
      <SelectorPicker
        cluster={cluster}
        namespace={draft.namespace}
        value={draft.selector}
        onChange={(selector) => set({ selector })}
      />
      <LabelsEditor
        legend={t('selector', 'Selector')}
        value={draft.selector}
        onChange={(selector) => set({ selector })}
        error={err('selector')}
        help={t(
          'selector.help',
          'The Service sends traffic to pods that carry all of these labels',
        )}
      />
      <ServicePortsEditor
        type={draft.type}
        value={draft.ports}
        onChange={(ports) => set({ ports })}
        error={err('ports')}
      />
    </div>
  )
}

// ----------------------------------------------------------------------------- Ingress

type IngressRule = Ingress['rules'][number]
type IngressPath = IngressRule['paths'][number]

export function IngressFields({ draft, set, err, cluster }: FieldsProps<Ingress>) {
  const services = cluster.services.filter((s) => s.namespace === draft.namespace)
  const setRule = (i: number, rule: IngressRule) =>
    set({ rules: draft.rules.map((r, j) => (j === i ? rule : r)) })
  const serviceOptions = (current: string) => {
    const names = services.map((s) => s.name)
    const all = current === '' || names.includes(current) ? names : [...names, current]
    return opt(all)
  }
  const setPath = (i: number, k: number, patch: Partial<IngressPath>) => {
    const rule = draft.rules[i]
    if (!rule) return
    setRule(i, { ...rule, paths: rule.paths.map((p, j) => (j === k ? { ...p, ...patch } : p)) })
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3">
        <NameField
          label={t('name', 'Name')}
          value={draft.name}
          onChange={(name) => set({ name })}
          error={err('name')}
        />
        <NamespaceField
          value={draft.namespace}
          onChange={(namespace) => set({ namespace })}
          cluster={cluster}
          error={err('namespace')}
        />
      </div>
      <ChoiceField
        label={t('ingress.scheme', 'Load balancer scheme')}
        value={draft.scheme}
        options={SCHEMES}
        onChange={(scheme) => set({ scheme })}
        help={t(
          'ingress.scheme.help',
          'Written as the alb.ingress.kubernetes.io/scheme annotation',
        )}
      />
      {draft.rules.map((rule, i) => (
        <fieldset
          // biome-ignore lint/suspicious/noArrayIndexKey: rules have no identity; edited in place
          key={i}
          className="flex min-w-0 flex-col gap-3 rounded-md border border-border p-3"
        >
          <legend className="px-1 text-sm font-medium leading-5 text-fg">
            {t('rule', 'Rule {{n}}', { n: i + 1 })}
          </legend>
          <div className="flex items-start gap-2">
            <Field
              label={t('host', 'Rule {{n}} host', { n: i + 1 })}
              help={t('host.help', 'Optional. Empty matches every host')}
              className="min-w-0 flex-1"
            >
              <Input
                mono
                placeholder="shop.example.com"
                autoComplete="off"
                value={rule.host ?? ''}
                onChange={(e) => {
                  const host = e.target.value.trim()
                  const { host: _drop, ...rest } = rule
                  setRule(i, host ? { ...rest, host } : rest)
                }}
              />
            </Field>
            {draft.rules.length > 1 ? (
              <IconButton
                label={t('rule.remove', 'Remove rule {{n}}', { n: i + 1 })}
                icon={<Trash2 />}
                size="sm"
                className="mt-6"
                onClick={() => set({ rules: draft.rules.filter((_, j) => j !== i) })}
              />
            ) : null}
          </div>
          {rule.paths.map((p, k) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: paths have no identity; edited in place
            <div key={k} className="flex flex-wrap items-start gap-2">
              <Field
                label={t('path', 'Rule {{n}} path {{k}}', { n: i + 1, k: k + 1 })}
                className="w-32"
              >
                <Input
                  mono
                  autoComplete="off"
                  value={p.path}
                  onChange={(e) => setPath(i, k, { path: e.target.value.trim() })}
                />
              </Field>
              <SelectField
                label={t('pathType', 'Rule {{n}} path {{k}} match', { n: i + 1, k: k + 1 })}
                value={p.pathType}
                options={opt(PATH_TYPES)}
                onChange={(pathType) =>
                  setPath(i, k, { pathType: pathType as IngressPath['pathType'] })
                }
                className="w-40"
              />
              <SelectField
                label={t('backend', 'Rule {{n}} path {{k}} Service', { n: i + 1, k: k + 1 })}
                value={p.serviceName}
                options={serviceOptions(p.serviceName)}
                placeholder={t('backend.none', 'Pick a Service')}
                className="w-40"
                onChange={(serviceName) => {
                  const svc = services.find((s) => s.name === serviceName)
                  setPath(i, k, {
                    serviceName,
                    ...(svc?.ports[0] ? { servicePort: svc.ports[0].port } : {}),
                  })
                }}
              />
              <IntField
                label={t('backendPort', 'Rule {{n}} path {{k}} port', { n: i + 1, k: k + 1 })}
                value={p.servicePort}
                min={1}
                max={65535}
                className="w-24"
                onChange={(servicePort) => setPath(i, k, { servicePort })}
              />
              {rule.paths.length > 1 ? (
                <IconButton
                  label={t('path.remove', 'Remove rule {{n}} path {{k}}', { n: i + 1, k: k + 1 })}
                  icon={<Trash2 />}
                  size="sm"
                  className="mt-6"
                  onClick={() =>
                    setRule(i, { ...rule, paths: rule.paths.filter((_, j) => j !== k) })
                  }
                />
              ) : null}
            </div>
          ))}
          <div>
            <Button
              size="sm"
              leadingIcon={<Plus />}
              onClick={() =>
                setRule(i, {
                  ...rule,
                  paths: [
                    ...rule.paths,
                    {
                      path: '/',
                      pathType: 'Prefix',
                      serviceName: services[0]?.name ?? '',
                      servicePort: services[0]?.ports[0]?.port ?? 80,
                    },
                  ],
                })
              }
            >
              {t('path.add', 'Add path to rule {{n}}', { n: i + 1 })}
            </Button>
          </div>
        </fieldset>
      ))}
      <div className="flex flex-col gap-1.5">
        <div>
          <Button
            size="sm"
            leadingIcon={<Plus />}
            onClick={() => set({ rules: [...draft.rules, { paths: [] }] })}
          >
            {t('rule.add', 'Add rule')}
          </Button>
        </div>
        {err('rules') ? (
          <p role="alert" className="text-xs font-medium text-fail-fg">
            {err('rules')}
          </p>
        ) : null}
      </div>
    </div>
  )
}

// ----------------------------------------------------------------------------- HPA

export function HpaFields({ draft, set, err, cluster }: FieldsProps<Hpa>) {
  const targets = cluster.deployments
    .filter((d) => d.namespace === draft.namespace)
    .map((d) => d.name)
  const options = opt(
    draft.targetDeployment === '' || targets.includes(draft.targetDeployment)
      ? targets
      : [...targets, draft.targetDeployment],
  )
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3">
        <NameField
          label={t('name', 'Name')}
          value={draft.name}
          onChange={(name) => set({ name })}
          error={err('name')}
        />
        <NamespaceField
          value={draft.namespace}
          onChange={(namespace) => set({ namespace })}
          cluster={cluster}
          error={err('namespace')}
        />
      </div>
      <SelectField
        label={t('hpa.target', 'Target Deployment')}
        value={draft.targetDeployment}
        options={options}
        placeholder={t('hpa.target.none', 'Pick a Deployment')}
        onChange={(targetDeployment) => set({ targetDeployment })}
        error={err('targetDeployment')}
        help={t('hpa.target.help', 'The autoscaler changes this Deployment replica count')}
      />
      <div className="grid grid-cols-2 gap-3">
        <IntField
          label={t('hpa.min', 'Min replicas')}
          value={draft.minReplicas}
          min={1}
          onChange={(minReplicas) => set({ minReplicas })}
          error={err('replicas', 'minReplicas')}
        />
        <IntField
          label={t('hpa.max', 'Max replicas')}
          value={draft.maxReplicas}
          min={1}
          onChange={(maxReplicas) => set({ maxReplicas })}
          error={err('maxReplicas')}
        />
      </div>
      <IntField
        label={t('hpa.cpu', 'CPU target')}
        unit="%"
        value={draft.cpuTargetPercent}
        min={1}
        max={1000}
        help={t('hpa.cpu.help', 'Average CPU use, as a percentage of the CPU the pods request')}
        error={err('cpuTargetPercent')}
        onChange={(cpuTargetPercent) => set({ cpuTargetPercent })}
      />
    </div>
  )
}

// ----------------------------------------------------------------------------- ECS

/** The list plus the current value, so a loaded value the list does not know still shows. */
const withCurrent = (values: string[], current: string) =>
  values.includes(current) ? values : [...values, current]

const fargateMemories = (cpu: number): readonly number[] => FARGATE_SIZES[cpu] ?? []

export function TaskDefinitionFields({ draft, set, err }: FieldsProps<EcsTaskDefinition>) {
  const fargate = draft.compatibility === 'FARGATE'
  return (
    <div className="flex flex-col gap-4">
      <NameField
        label={t('ecs.family', 'Family')}
        value={draft.family}
        onChange={(family) => set({ family })}
        error={err('family')}
        help={t('ecs.family.help', 'The name of the task definition; the container uses it too')}
      />
      <Field label={t('image', 'Container image')} error={err('image')} required>
        <Input
          mono
          value={draft.image}
          autoComplete="off"
          onChange={(e) => set({ image: e.target.value.trim() })}
        />
      </Field>
      <ChoiceField
        label={t('ecs.compat', 'Launch type')}
        value={draft.compatibility}
        options={ECS_LAUNCH_TYPES}
        onChange={(compatibility) => {
          if (compatibility === 'FARGATE') {
            const memories = fargateMemories(draft.cpu)
            const cpu = memories.length > 0 ? draft.cpu : 256
            set({
              compatibility,
              networkMode: 'awsvpc',
              cpu,
              memory: fargateMemories(cpu).includes(draft.memory)
                ? draft.memory
                : (fargateMemories(cpu)[0] ?? 512),
            })
          } else set({ compatibility })
        }}
        help={
          fargate
            ? t('ecs.compat.fargate', 'Serverless: AWS runs the task, no instances to manage')
            : t('ecs.compat.ec2', 'Runs on the EC2 instances of the cluster')
        }
      />
      <div className="grid grid-cols-2 gap-3">
        {fargate ? (
          <>
            <SelectField
              label={t('ecs.cpu', 'CPU (units)')}
              value={String(draft.cpu)}
              options={opt(withCurrent(Object.keys(FARGATE_SIZES), String(draft.cpu)))}
              onChange={(v) => {
                const cpu = Number(v)
                const memories = fargateMemories(cpu)
                set({
                  cpu,
                  memory: memories.includes(draft.memory) ? draft.memory : (memories[0] ?? 512),
                })
              }}
              error={err('cpu', 'resources')}
              help={t('ecs.cpu.help', '1024 units = 1 vCPU')}
            />
            <SelectField
              label={t('ecs.memory', 'Memory (MiB)')}
              value={String(draft.memory)}
              options={opt(
                withCurrent(fargateMemories(draft.cpu).map(String), String(draft.memory)),
              )}
              onChange={(v) => set({ memory: Number(v) })}
              error={err('memory')}
              help={t('ecs.memory.help', 'Fargate offers fixed pairs of CPU and memory')}
            />
          </>
        ) : (
          <>
            <IntField
              label={t('ecs.cpu', 'CPU (units)')}
              value={draft.cpu}
              min={1}
              error={err('cpu', 'resources')}
              onChange={(cpu) => set({ cpu })}
              help={t('ecs.cpu.help', '1024 units = 1 vCPU')}
            />
            <IntField
              label={t('ecs.memory', 'Memory (MiB)')}
              value={draft.memory}
              min={1}
              error={err('memory')}
              onChange={(memory) => set({ memory })}
            />
          </>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <IntField
          label={t('ecs.port', 'Container port')}
          value={draft.containerPort}
          min={1}
          max={65535}
          error={err('containerPort')}
          onChange={(containerPort) => set({ containerPort })}
        />
        <SelectField
          label={t('ecs.network', 'Network mode')}
          value={draft.networkMode}
          options={opt(ECS_NETWORK_MODES).map((o) => ({
            ...o,
            disabled: fargate && o.value !== 'awsvpc',
          }))}
          onChange={(networkMode) =>
            set({ networkMode: networkMode as EcsTaskDefinition['networkMode'] })
          }
          error={err('networkMode')}
          help={fargate ? t('ecs.network.fargate', 'Fargate always uses awsvpc') : undefined}
        />
      </div>
    </div>
  )
}

export function EcsServiceFields({ draft, set, err, cluster }: FieldsProps<EcsService>) {
  const known = cluster.taskDefinitions.some((td) => td.id === draft.taskDefinitionId)
  return (
    <div className="flex flex-col gap-4">
      <NameField
        label={t('ecs.service.name', 'Service name')}
        value={draft.name}
        onChange={(name) => set({ name })}
        error={err('name')}
      />
      <SelectField
        label={t('ecs.service.td', 'Task definition')}
        value={known ? draft.taskDefinitionId : ''}
        placeholder={t('ecs.service.td.none', 'Pick a task definition')}
        options={cluster.taskDefinitions.map((td) => ({ value: td.id, label: td.family }))}
        onChange={(taskDefinitionId) => {
          const td = cluster.taskDefinitions.find((x) => x.id === taskDefinitionId)
          set({ taskDefinitionId, ...(td ? { launchType: td.compatibility } : {}) })
        }}
        error={err('taskDefinitionId')}
        help={
          cluster.taskDefinitions.length === 0
            ? t('ecs.service.td.empty', 'Create a task definition first')
            : undefined
        }
      />
      <IntField
        label={t('ecs.desired', 'Desired count')}
        help={t('ecs.desired.help', 'How many tasks the service keeps running')}
        value={draft.desiredCount}
        min={0}
        max={1000}
        error={err('desiredCount')}
        onChange={(desiredCount) => set({ desiredCount })}
      />
      <ChoiceField
        label={t('ecs.service.launch', 'Service launch type')}
        value={draft.launchType}
        options={ECS_LAUNCH_TYPES}
        onChange={(launchType) => set({ launchType })}
      />
    </div>
  )
}
