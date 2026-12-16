/**
 * Semantic checks of one workload object: does the value satisfy what Kubernetes or ECS demand?
 * Pure functions that return issues; forms use them to disable "Create", and `rules.ts` turns the
 * same issues into findings, so a saved file with a bad value opens and is explained.
 */
import { LIMITS } from './ids'
import type {
  ClusterWorkloads,
  Deployment,
  EcsService,
  EcsTaskDefinition,
  Hpa,
  Ingress,
  KindMap,
  Probe,
  Service,
} from './model'

export type IssueCode =
  | 'name-invalid'
  | 'namespace-invalid'
  | 'image-empty'
  | 'labels-empty'
  | 'label-invalid'
  | 'replicas-range'
  | 'port-invalid'
  | 'port-duplicate'
  | 'port-name-invalid'
  | 'resources-invalid'
  | 'limit-below-request'
  | 'probe-invalid'
  | 'probe-success-threshold'
  | 'probe-port-undeclared'
  | 'service-port-name-required'
  | 'service-no-ports'
  | 'nodeport-invalid'
  | 'ingress-no-rules'
  | 'ingress-rule-no-paths'
  | 'ingress-path-invalid'
  | 'ingress-host-invalid'
  | 'hpa-min-max'
  | 'hpa-range'
  | 'hpa-target-range'
  | 'ecs-family-invalid'
  | 'ecs-fargate-size'
  | 'ecs-network-mode'
  | 'ecs-desired-count'
  | 'duplicate-name'
  | 'form-invalid'

export interface Issue {
  code: IssueCode
  /** Which field, in words the form can show next to the input. */
  field: string
  /** What is wrong with it, with the offending value. */
  detail: string
}

// ----------------------------------------------------------------------------- predicates

/** RFC 1123 label that starts with a letter, at most 63 characters (the strictest Kubernetes name). */
const DNS_LABEL = /^[a-z]([-a-z0-9]{0,61}[a-z0-9])?$/
const LABEL_NAME = /^[A-Za-z0-9]([-A-Za-z0-9_.]*[A-Za-z0-9])?$/
const LABEL_VALUE = /^([A-Za-z0-9]([-A-Za-z0-9_.]*[A-Za-z0-9])?)?$/
const DNS_SUBDOMAIN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$/
/** IANA service name used for named ports: at most 15 characters, lowercase, one letter at least. */
const PORT_NAME = /^(?=.*[a-z])[a-z0-9]+(-[a-z0-9]+)*$/
const ECS_NAME = /^[A-Za-z0-9_-]{1,255}$/

export const isDnsLabel = (v: string) => DNS_LABEL.test(v)
export const isPortName = (v: string) => v.length <= 15 && PORT_NAME.test(v)
export const isPort = (v: number) => Number.isInteger(v) && v >= 1 && v <= 65535
export const isEcsName = (v: string) => ECS_NAME.test(v)

export function isLabelKey(key: string): boolean {
  const slash = key.indexOf('/')
  const prefix = slash === -1 ? '' : key.slice(0, slash)
  const name = slash === -1 ? key : key.slice(slash + 1)
  if (name.length === 0 || name.length > 63 || !LABEL_NAME.test(name)) return false
  if (slash === -1) return true
  return prefix.length > 0 && prefix.length <= 253 && DNS_SUBDOMAIN.test(prefix)
}

export const isLabelValue = (v: string) => v.length <= 63 && LABEL_VALUE.test(v)

/** A host as an Ingress accepts it: a DNS subdomain, optionally with a leading `*.` wildcard. */
export function isHost(host: string): boolean {
  const bare = host.startsWith('*.') ? host.slice(2) : host
  return bare.length > 0 && host.length <= 253 && DNS_SUBDOMAIN.test(bare)
}

// ----------------------------------------------------------------------------- helpers

function issue(code: IssueCode, field: string, detail: string): Issue {
  return { code, field, detail }
}

function nameIssues(kind: string, name: string): Issue[] {
  return isDnsLabel(name)
    ? []
    : [
        issue(
          'name-invalid',
          'name',
          `${kind} name "${name}" must be lowercase letters, digits and "-", start with a letter, end with a letter or digit, and have at most ${LIMITS.nameMax} characters`,
        ),
      ]
}

function namespaceIssues(namespace: string): Issue[] {
  return isDnsLabel(namespace)
    ? []
    : [
        issue(
          'namespace-invalid',
          'namespace',
          `Namespace "${namespace}" must be a DNS label: lowercase letters, digits and "-", at most ${LIMITS.nameMax} characters`,
        ),
      ]
}

export function labelIssues(field: string, labels: Record<string, string>): Issue[] {
  const out: Issue[] = []
  for (const [k, v] of Object.entries(labels)) {
    if (!isLabelKey(k))
      out.push(
        issue('label-invalid', field, `Label key "${k}" is not a valid Kubernetes label key`),
      )
    if (!isLabelValue(v))
      out.push(
        issue('label-invalid', field, `Label value "${v}" of "${k}" is not a valid label value`),
      )
  }
  return out
}

function portsIssues(field: string, ports: { port: number; protocol: string }[]): Issue[] {
  const out: Issue[] = []
  const seen = new Set<string>()
  for (const p of ports) {
    if (!isPort(p.port))
      out.push(
        issue('port-invalid', field, `Port ${p.port} must be a whole number from 1 to 65535`),
      )
    const key = `${p.port}/${p.protocol}`
    if (seen.has(key)) out.push(issue('port-duplicate', field, `Port ${key} is listed twice`))
    seen.add(key)
  }
  return out
}

export function probeIssues(kind: 'readiness' | 'liveness', p: Probe): Issue[] {
  const field = `${kind}Probe`
  const out: Issue[] = []
  if (!isPort(p.port))
    out.push(issue('port-invalid', field, `Probe port ${p.port} must be from 1 to 65535`))
  if (p.kind === 'http' && !p.path.startsWith('/'))
    out.push(issue('probe-invalid', field, `HTTP probe path "${p.path}" must start with "/"`))
  if (p.initialDelaySeconds < 0)
    out.push(issue('probe-invalid', field, 'initialDelaySeconds must be 0 or more'))
  for (const f of [
    'periodSeconds',
    'timeoutSeconds',
    'successThreshold',
    'failureThreshold',
  ] as const)
    if (p[f] < 1) out.push(issue('probe-invalid', field, `${f} must be 1 or more`))
  if (kind === 'liveness' && p.successThreshold !== 1)
    out.push(
      issue(
        'probe-success-threshold',
        field,
        `A liveness probe must have successThreshold 1, not ${p.successThreshold}`,
      ),
    )
  return out
}

// ----------------------------------------------------------------------------- objects

export function deploymentIssues(d: Deployment): Issue[] {
  const out: Issue[] = [...nameIssues('Deployment', d.name), ...namespaceIssues(d.namespace)]
  if (d.image.trim() === '' || /\s/.test(d.image))
    out.push(
      issue('image-empty', 'image', 'The image must be a name without spaces, e.g. nginx:1.27'),
    )
  if (Object.keys(d.labels).length === 0)
    out.push(
      issue('labels-empty', 'labels', 'A Deployment needs at least one label to select its pods'),
    )
  out.push(...labelIssues('labels', d.labels))
  if (!Number.isInteger(d.replicas) || d.replicas < 0 || d.replicas > LIMITS.maxReplicas)
    out.push(
      issue(
        'replicas-range',
        'replicas',
        `Replicas ${d.replicas} must be from 0 to ${LIMITS.maxReplicas}`,
      ),
    )

  out.push(
    ...portsIssues(
      'ports',
      d.ports.map((p) => ({ port: p.containerPort, protocol: p.protocol })),
    ),
  )
  const names = new Set<string>()
  for (const p of d.ports) {
    if (p.name === undefined || p.name === '') continue
    if (!isPortName(p.name))
      out.push(
        issue(
          'port-name-invalid',
          'ports',
          `Port name "${p.name}" must be lowercase letters, digits and "-", with at most 15 characters`,
        ),
      )
    if (names.has(p.name))
      out.push(issue('port-duplicate', 'ports', `Port name "${p.name}" is used twice`))
    names.add(p.name)
  }

  const { requests, limits } = d.resources
  if (requests.cpuMillis < 1 || requests.memoryMiB < 1)
    out.push(issue('resources-invalid', 'resources', 'CPU and memory requests must be 1 or more'))
  if (limits.cpuMillis !== undefined && limits.cpuMillis < 1)
    out.push(issue('resources-invalid', 'resources', 'The CPU limit must be 1 or more'))
  if (limits.memoryMiB !== undefined && limits.memoryMiB < 1)
    out.push(issue('resources-invalid', 'resources', 'The memory limit must be 1 or more'))
  if (limits.cpuMillis !== undefined && limits.cpuMillis < requests.cpuMillis)
    out.push(
      issue(
        'limit-below-request',
        'resources',
        `The CPU limit (${limits.cpuMillis}m) is below the request (${requests.cpuMillis}m)`,
      ),
    )
  if (limits.memoryMiB !== undefined && limits.memoryMiB < requests.memoryMiB)
    out.push(
      issue(
        'limit-below-request',
        'resources',
        `The memory limit (${limits.memoryMiB}Mi) is below the request (${requests.memoryMiB}Mi)`,
      ),
    )

  const declared = new Set(d.ports.map((p) => p.containerPort))
  for (const [kind, probe] of [
    ['readiness', d.readinessProbe],
    ['liveness', d.livenessProbe],
  ] as const) {
    if (!probe) continue
    out.push(...probeIssues(kind, probe))
    if (isPort(probe.port) && !declared.has(probe.port))
      out.push(
        issue(
          'probe-port-undeclared',
          `${kind}Probe`,
          `The ${kind} probe checks port ${probe.port}, which the container does not declare`,
        ),
      )
  }
  return out
}

export function serviceIssues(s: Service): Issue[] {
  const out: Issue[] = [...nameIssues('Service', s.name), ...namespaceIssues(s.namespace)]
  out.push(...labelIssues('selector', s.selector))
  if (s.ports.length === 0)
    out.push(issue('service-no-ports', 'ports', 'A Service needs at least one port'))
  out.push(...portsIssues('ports', s.ports))
  for (const p of s.ports)
    if (!isPort(p.targetPort))
      out.push(
        issue('port-invalid', 'ports', `Target port ${p.targetPort} must be from 1 to 65535`),
      )
  if (s.ports.length > 1) {
    const names = s.ports.map((p) => p.name ?? '')
    if (names.some((n) => n === '') || new Set(names).size !== names.length)
      out.push(
        issue(
          'service-port-name-required',
          'ports',
          'A Service with several ports needs a unique name on each port',
        ),
      )
  }
  for (const p of s.ports) {
    if (p.name !== undefined && p.name !== '' && !isPortName(p.name))
      out.push(
        issue(
          'port-name-invalid',
          'ports',
          `Port name "${p.name}" must be lowercase letters, digits and "-", with at most 15 characters`,
        ),
      )
    if (p.nodePort === undefined) continue
    if (s.type === 'ClusterIP')
      out.push(issue('nodeport-invalid', 'ports', 'A ClusterIP Service cannot set a nodePort'))
    else if (
      !Number.isInteger(p.nodePort) ||
      p.nodePort < LIMITS.nodePortMin ||
      p.nodePort > LIMITS.nodePortMax
    )
      out.push(
        issue(
          'nodeport-invalid',
          'ports',
          `nodePort ${p.nodePort} must be from ${LIMITS.nodePortMin} to ${LIMITS.nodePortMax}`,
        ),
      )
  }
  return out
}

export function ingressIssues(i: Ingress): Issue[] {
  const out: Issue[] = [...nameIssues('Ingress', i.name), ...namespaceIssues(i.namespace)]
  const paths = i.rules.flatMap((r) => r.paths)
  if (paths.length === 0)
    out.push(issue('ingress-no-rules', 'rules', 'An Ingress needs at least one host/path rule'))
  for (const r of i.rules)
    if (r.paths.length === 0)
      out.push(
        issue(
          'ingress-rule-no-paths',
          'rules',
          `The rule for ${r.host ? `host "${r.host}"` : 'all hosts'} has no path; every rule needs at least one`,
        ),
      )
  for (const r of i.rules)
    if (r.host !== undefined && r.host !== '' && !isHost(r.host))
      out.push(issue('ingress-host-invalid', 'rules', `Host "${r.host}" is not a valid DNS name`))
  for (const p of paths) {
    if (p.pathType !== 'ImplementationSpecific' && !p.path.startsWith('/'))
      out.push(
        issue(
          'ingress-path-invalid',
          'rules',
          `Path "${p.path}" must start with "/" for ${p.pathType}`,
        ),
      )
    if (p.path.trim() === '')
      out.push(issue('ingress-path-invalid', 'rules', 'A path cannot be empty'))
    if (!isDnsLabel(p.serviceName))
      out.push(
        issue(
          'name-invalid',
          'rules',
          `Backend Service name "${p.serviceName}" is not a valid name`,
        ),
      )
    if (!isPort(p.servicePort))
      out.push(
        issue('port-invalid', 'rules', `Backend port ${p.servicePort} must be from 1 to 65535`),
      )
  }
  return out
}

export function hpaIssues(h: Hpa): Issue[] {
  const out: Issue[] = [...nameIssues('HPA', h.name), ...namespaceIssues(h.namespace)]
  if (!isDnsLabel(h.targetDeployment))
    out.push(
      issue(
        'name-invalid',
        'targetDeployment',
        `Target "${h.targetDeployment}" is not a valid name`,
      ),
    )
  if (h.minReplicas < 1 || h.maxReplicas < 1)
    out.push(issue('hpa-range', 'replicas', 'Min and max replicas must be 1 or more'))
  if (h.maxReplicas < h.minReplicas)
    out.push(
      issue(
        'hpa-min-max',
        'maxReplicas',
        `Max replicas (${h.maxReplicas}) is below min replicas (${h.minReplicas})`,
      ),
    )
  if (h.cpuTargetPercent < 1 || h.cpuTargetPercent > 1000)
    out.push(
      issue(
        'hpa-target-range',
        'cpuTargetPercent',
        'The CPU target must be from 1 to 1000 percent',
      ),
    )
  return out
}

// ECS -----------------------------------------------------------------------------------------

const range = (from: number, to: number, step: number): number[] => {
  const out: number[] = []
  for (let m = from; m <= to; m += step) out.push(m)
  return out
}

/**
 * Valid Fargate task CPU (units) and memory (MiB) pairs up to 16 vCPU, from
 * https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html
 */
export const FARGATE_SIZES: Readonly<Record<number, readonly number[]>> = {
  256: [512, 1024, 2048],
  512: range(1024, 4096, 1024),
  1024: range(2048, 8192, 1024),
  2048: range(4096, 16384, 1024),
  4096: range(8192, 30720, 1024),
  8192: range(16384, 61440, 4096),
  16384: range(32768, 122880, 8192),
}

export function taskDefinitionIssues(t: EcsTaskDefinition): Issue[] {
  const out: Issue[] = []
  if (!isEcsName(t.family))
    out.push(
      issue(
        'ecs-family-invalid',
        'family',
        `Family "${t.family}" may hold letters, digits, hyphens and underscores, up to 255 characters`,
      ),
    )
  if (t.image.trim() === '' || /\s/.test(t.image))
    out.push(issue('image-empty', 'image', 'The image must be a name without spaces'))
  if (!isPort(t.containerPort))
    out.push(
      issue('port-invalid', 'containerPort', `Port ${t.containerPort} must be from 1 to 65535`),
    )
  if (t.cpu < 1 || t.memory < 1)
    out.push(issue('resources-invalid', 'resources', 'CPU and memory must be 1 or more'))
  if (t.compatibility === 'FARGATE') {
    if (t.networkMode !== 'awsvpc')
      out.push(
        issue(
          'ecs-network-mode',
          'networkMode',
          `A Fargate task needs the awsvpc network mode, not ${t.networkMode}`,
        ),
      )
    const memories = FARGATE_SIZES[t.cpu]
    if (!memories?.includes(t.memory))
      out.push(
        issue(
          'ecs-fargate-size',
          'cpu',
          memories
            ? `${t.cpu} CPU units with ${t.memory} MiB is not a Fargate size; use ${memories.join(', ')} MiB`
            : `${t.cpu} CPU units is not a Fargate size; use ${Object.keys(FARGATE_SIZES).join(', ')}`,
        ),
      )
  }
  return out
}

export function ecsServiceIssues(s: EcsService): Issue[] {
  const out: Issue[] = []
  if (!isEcsName(s.name))
    out.push(
      issue(
        'name-invalid',
        'name',
        `Service name "${s.name}" may hold letters, digits, hyphens and underscores, up to 255 characters`,
      ),
    )
  if (
    !Number.isInteger(s.desiredCount) ||
    s.desiredCount < 0 ||
    s.desiredCount > LIMITS.maxReplicas
  )
    out.push(
      issue(
        'ecs-desired-count',
        'desiredCount',
        `Desired count ${s.desiredCount} must be from 0 to ${LIMITS.maxReplicas}`,
      ),
    )
  return out
}

/** Namespace names as a form field. */
export function namespaceNameIssues(name: string): Issue[] {
  return namespaceIssues(name)
}

export function issuesOf<K extends keyof KindMap>(kind: K, obj: KindMap[K]): Issue[] {
  switch (kind) {
    case 'deployment':
      return deploymentIssues(obj as Deployment)
    case 'service':
      return serviceIssues(obj as Service)
    case 'ingress':
      return ingressIssues(obj as Ingress)
    case 'hpa':
      return hpaIssues(obj as Hpa)
    case 'taskDefinition':
      return taskDefinitionIssues(obj as EcsTaskDefinition)
    default:
      return ecsServiceIssues(obj as EcsService)
  }
}

/** Issues that make the object impossible to apply (everything except advisory ones). */
export const ADVISORY_CODES: ReadonlySet<IssueCode> = new Set(['probe-port-undeclared'])

export function blockingIssues(issues: Issue[]): Issue[] {
  return issues.filter((i) => !ADVISORY_CODES.has(i.code))
}

/** Same-kind objects of one cluster that share a namespace and a name. */
export function duplicateNames(cluster: ClusterWorkloads): { kind: keyof KindMap; name: string }[] {
  const out: { kind: keyof KindMap; name: string }[] = []
  const check = <T extends { name: string; namespace?: string }>(
    kind: keyof KindMap,
    items: readonly T[],
  ) => {
    const seen = new Set<string>()
    for (const it of items) {
      const key = `${it.namespace ?? ''}/${it.name}`
      if (seen.has(key)) out.push({ kind, name: it.name })
      seen.add(key)
    }
  }
  check('deployment', cluster.deployments)
  check('service', cluster.services)
  check('ingress', cluster.ingresses)
  check('hpa', cluster.hpas)
  check('ecsService', cluster.ecsServices)
  const families = new Set<string>()
  for (const t of cluster.taskDefinitions) {
    if (families.has(t.family)) out.push({ kind: 'taskDefinition', name: t.family })
    families.add(t.family)
  }
  return out
}
