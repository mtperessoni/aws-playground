/**
 * Data model of the workload editor (REQ-008.2 to .9), stored in `design.extensions.workloads`.
 *
 * The schemas here are structural: they say which fields exist and of what type, and fill
 * defaults. Whether a value is *acceptable* (a DNS-label name, a port in range, min <= max) is
 * decided by `validate.ts` and reported by the rules, so a saved file with a bad value still opens.
 */
import { z } from 'zod'
import type { Design } from '@/core/design/schema'
import type { JsonValue } from '@/core/json'
import { DEFAULT_NAMESPACE, WORKLOADS_KEY, WORKLOADS_VERSION } from './ids'

const int = z.number().int()

export const LabelsSchema = z.record(z.string(), z.string())

// ----------------------------------------------------------------------------- Kubernetes

export const ProbeSchema = z.object({
  /** `http` sends a GET to `path`; `tcp` only opens a connection. */
  kind: z.enum(['http', 'tcp']).default('http'),
  path: z.string().default('/'),
  port: int,
  initialDelaySeconds: int.default(0),
  periodSeconds: int.default(10),
  timeoutSeconds: int.default(1),
  successThreshold: int.default(1),
  failureThreshold: int.default(3),
})

export const ContainerPortSchema = z.object({
  name: z.string().optional(),
  containerPort: int,
  protocol: z.enum(['TCP', 'UDP']).default('TCP'),
})

export const ResourcesSchema = z.object({
  requests: z.object({ cpuMillis: int, memoryMiB: int }),
  limits: z.object({ cpuMillis: int.optional(), memoryMiB: int.optional() }).default({}),
})

/**
 * How the app inside the pods behaves. This is simulation input, never written into the manifest:
 * `startupSeconds` is the time the app needs before it can answer, `healthy: false` makes it answer
 * with errors for good (REQ-008.7).
 */
export const BehaviorSchema = z.object({
  startupSeconds: int.default(0),
  healthy: z.boolean().default(true),
})

export const DeploymentSchema = z.object({
  id: z.string().min(1),
  namespace: z.string().default(DEFAULT_NAMESPACE),
  name: z.string(),
  image: z.string(),
  replicas: int.default(1),
  /** Written to the selector, the pod template and the Deployment itself. */
  labels: LabelsSchema,
  resources: ResourcesSchema.default({ requests: { cpuMillis: 100, memoryMiB: 128 }, limits: {} }),
  ports: z.array(ContainerPortSchema).default([]),
  readinessProbe: ProbeSchema.optional(),
  livenessProbe: ProbeSchema.optional(),
  behavior: BehaviorSchema.default({ startupSeconds: 0, healthy: true }),
})

export const ServicePortSchema = z.object({
  name: z.string().optional(),
  port: int,
  targetPort: int,
  protocol: z.enum(['TCP', 'UDP']).default('TCP'),
  nodePort: int.optional(),
})

export const SERVICE_TYPES = ['ClusterIP', 'NodePort', 'LoadBalancer'] as const
export const SCHEMES = ['internal', 'internet-facing'] as const

export const ServiceSchema = z.object({
  id: z.string().min(1),
  namespace: z.string().default(DEFAULT_NAMESPACE),
  name: z.string(),
  type: z.enum(SERVICE_TYPES).default('ClusterIP'),
  selector: LabelsSchema,
  ports: z.array(ServicePortSchema).default([]),
  /** Only used by `LoadBalancer`: the AWS Load Balancer Controller scheme annotation. */
  scheme: z.enum(SCHEMES).default('internal'),
})

export const PATH_TYPES = ['Prefix', 'Exact', 'ImplementationSpecific'] as const

export const IngressPathSchema = z.object({
  path: z.string(),
  pathType: z.enum(PATH_TYPES).default('Prefix'),
  serviceName: z.string(),
  servicePort: int,
})

export const IngressRuleSchema = z.object({
  /** Empty or absent: the rule applies to every host. */
  host: z.string().optional(),
  paths: z.array(IngressPathSchema).default([]),
})

export const IngressSchema = z.object({
  id: z.string().min(1),
  namespace: z.string().default(DEFAULT_NAMESPACE),
  name: z.string(),
  /** `alb.ingress.kubernetes.io/scheme`; the controller's own default is `internal`. */
  scheme: z.enum(SCHEMES).default('internal'),
  rules: z.array(IngressRuleSchema).default([]),
})

export const HpaSchema = z.object({
  id: z.string().min(1),
  namespace: z.string().default(DEFAULT_NAMESPACE),
  name: z.string(),
  /** Name of the Deployment (same namespace) the autoscaler scales. */
  targetDeployment: z.string(),
  minReplicas: int.default(1),
  maxReplicas: int.default(10),
  /** Average CPU utilization, in percent of the pods' CPU request. */
  cpuTargetPercent: int.default(70),
})

// ----------------------------------------------------------------------------- ECS

export const ECS_LAUNCH_TYPES = ['FARGATE', 'EC2'] as const
export const ECS_NETWORK_MODES = ['awsvpc', 'bridge', 'host'] as const

export const EcsTaskDefinitionSchema = z.object({
  id: z.string().min(1),
  /** Family name; also the container name. */
  family: z.string(),
  image: z.string(),
  /** Task CPU in CPU units (1024 = 1 vCPU). */
  cpu: int.default(256),
  /** Task memory in MiB. */
  memory: int.default(512),
  containerPort: int.default(80),
  networkMode: z.enum(ECS_NETWORK_MODES).default('awsvpc'),
  /** The capacity the definition is validated against (`requiresCompatibilities`). */
  compatibility: z.enum(ECS_LAUNCH_TYPES).default('FARGATE'),
  behavior: BehaviorSchema.default({ startupSeconds: 0, healthy: true }),
})

export const EcsServiceSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  /** Id of the task definition (an `EcsTaskDefinition.id`) the service runs. */
  taskDefinitionId: z.string(),
  desiredCount: int.default(2),
  launchType: z.enum(ECS_LAUNCH_TYPES).default('FARGATE'),
})

// ----------------------------------------------------------------------------- state

export const ClusterWorkloadsSchema = z.looseObject({
  namespaces: z.array(z.string()).default([DEFAULT_NAMESPACE]),
  deployments: z.array(DeploymentSchema).default([]),
  services: z.array(ServiceSchema).default([]),
  ingresses: z.array(IngressSchema).default([]),
  hpas: z.array(HpaSchema).default([]),
  taskDefinitions: z.array(EcsTaskDefinitionSchema).default([]),
  ecsServices: z.array(EcsServiceSchema).default([]),
})

export const WorkloadsStateSchema = z.looseObject({
  version: int.default(WORKLOADS_VERSION),
  /** Workloads per cluster node id (an `eks-cluster` or an `ecs-cluster` node). */
  clusters: z.record(z.string(), ClusterWorkloadsSchema).default({}),
})

export type Probe = z.output<typeof ProbeSchema>
export type ContainerPort = z.output<typeof ContainerPortSchema>
export type Behavior = z.output<typeof BehaviorSchema>
export type Deployment = z.output<typeof DeploymentSchema>
export type Service = z.output<typeof ServiceSchema>
export type ServicePort = z.output<typeof ServicePortSchema>
export type IngressPath = z.output<typeof IngressPathSchema>
export type IngressRule = z.output<typeof IngressRuleSchema>
export type Ingress = z.output<typeof IngressSchema>
export type Hpa = z.output<typeof HpaSchema>
export type EcsTaskDefinition = z.output<typeof EcsTaskDefinitionSchema>
export type EcsService = z.output<typeof EcsServiceSchema>
export type ClusterWorkloads = z.output<typeof ClusterWorkloadsSchema>
export type WorkloadsState = z.output<typeof WorkloadsStateSchema>

/** Maps an object kind to the key of its list in `ClusterWorkloads` and to its type. */
export interface KindMap {
  deployment: Deployment
  service: Service
  ingress: Ingress
  hpa: Hpa
  taskDefinition: EcsTaskDefinition
  ecsService: EcsService
}

export const KIND_LIST_KEY = {
  deployment: 'deployments',
  service: 'services',
  ingress: 'ingresses',
  hpa: 'hpas',
  taskDefinition: 'taskDefinitions',
  ecsService: 'ecsServices',
} as const

export const KIND_SCHEMAS = {
  deployment: DeploymentSchema,
  service: ServiceSchema,
  ingress: IngressSchema,
  hpa: HpaSchema,
  taskDefinition: EcsTaskDefinitionSchema,
  ecsService: EcsServiceSchema,
} as const

/** What a form hands over for a new object: everything but the id (which may be fixed). */
export type NewObject<K extends keyof KindMap> = Omit<z.input<(typeof KIND_SCHEMAS)[K]>, 'id'> & {
  id?: string
}

// ----------------------------------------------------------------------------- persistence

/**
 * `MIGRATIONS[n]` upgrades the raw extension from version n to n + 1. Keep old entries forever:
 * learners keep old files (docs/engineering/README.md section 5, Files).
 */
export const MIGRATIONS: Record<
  number,
  (raw: Record<string, JsonValue>) => Record<string, JsonValue>
> = {}

export class WorkloadsFormatError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'WorkloadsFormatError'
  }
}

export function emptyCluster(): ClusterWorkloads {
  return ClusterWorkloadsSchema.parse({})
}

export function emptyWorkloads(): WorkloadsState {
  return { version: WORKLOADS_VERSION, clusters: {} }
}

export type ParseResult =
  { ok: true; state: WorkloadsState } | { ok: false; error: string; unreadable: true }

/** Migrate and parse the raw extension value. `undefined` (no workloads yet) is an empty state. */
export function parseWorkloads(raw: unknown): ParseResult {
  if (raw === undefined || raw === null) return { ok: true, state: emptyWorkloads() }
  if (typeof raw !== 'object' || Array.isArray(raw))
    return { ok: false, unreadable: true, error: 'The workloads data is not an object.' }
  let obj = raw as Record<string, JsonValue>
  const version = typeof obj.version === 'number' ? obj.version : WORKLOADS_VERSION
  if (version > WORKLOADS_VERSION)
    return {
      ok: false,
      unreadable: true,
      error: `The workloads data is version ${version}; this app reads up to ${WORKLOADS_VERSION}.`,
    }
  for (let v = version; v < WORKLOADS_VERSION; v++) {
    const migrate = MIGRATIONS[v]
    if (migrate) obj = migrate(obj)
  }
  const parsed = WorkloadsStateSchema.safeParse({ ...obj, version: WORKLOADS_VERSION })
  if (!parsed.success)
    return {
      ok: false,
      unreadable: true,
      error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
    }
  return { ok: true, state: parsed.data }
}

/** The workloads of a design. Throws `WorkloadsFormatError` when the stored data is unreadable. */
export function readWorkloads(design: Design): WorkloadsState {
  const result = parseWorkloads(design.extensions[WORKLOADS_KEY])
  if (!result.ok) throw new WorkloadsFormatError(result.error)
  return result.state
}

const safeCache = new WeakMap<object, WorkloadsState>()

/** Unreadable data read cluster by cluster: readable clusters are kept, the others read as empty. */
function salvageWorkloads(design: Design): WorkloadsState {
  const editable = editableWorkloads(design)
  if (!editable) return emptyWorkloads()
  const clusters: WorkloadsState['clusters'] = {}
  for (const [id, entry] of Object.entries(editable.rawClusters)) {
    const parsed = ClusterWorkloadsSchema.safeParse(entry)
    if (parsed.success) clusters[id] = parsed.data
  }
  return { version: WORKLOADS_VERSION, clusters }
}

/**
 * Like `readWorkloads`, but never throws: unreadable data reads as empty (rules report it).
 * Memoised on the stored value, which is immutable inside a design: do not mutate the result.
 */
export function readWorkloadsSafe(design: Design): WorkloadsState {
  const raw = design.extensions[WORKLOADS_KEY]
  if (raw === undefined || raw === null || typeof raw !== 'object') return emptyWorkloads()
  const hit = safeCache.get(raw)
  if (hit) return hit
  const result = parseWorkloads(raw)
  const state = result.ok ? result.state : salvageWorkloads(design)
  safeCache.set(raw, state)
  return state
}

/** The reason the stored workloads cannot be read, or undefined when they can (or are absent). */
export function workloadsProblem(design: Design): string | undefined {
  const result = parseWorkloads(design.extensions[WORKLOADS_KEY])
  return result.ok ? undefined : result.error
}

/** The workloads of one cluster (an empty record when the cluster has none yet). */
export function clusterWorkloads(design: Design, clusterId: string): ClusterWorkloads {
  return readWorkloadsSafe(design).clusters[clusterId] ?? emptyCluster()
}

/** JSON-clean copy of a state: undefined fields dropped, ready for `design.extensions`. */
export function serializeWorkloads(state: WorkloadsState | ClusterWorkloads): JsonValue {
  return JSON.parse(JSON.stringify(state)) as JsonValue
}

// ----------------------------------------------------------------------------- total reading for edits

/**
 * The stored extension prepared for an edit: the raw top-level object (unknown keys kept) and its
 * raw per-cluster entries. Never throws. `undefined` means the data cannot be edited safely (not an
 * object, or written by a newer version): edits then change nothing instead of overwriting it.
 */
export interface EditableWorkloads {
  base: Record<string, JsonValue>
  rawClusters: Record<string, JsonValue>
}

export function editableWorkloads(design: Design): EditableWorkloads | undefined {
  const raw = design.extensions[WORKLOADS_KEY]
  if (raw === undefined || raw === null)
    return { base: { version: WORKLOADS_VERSION }, rawClusters: {} }
  if (typeof raw !== 'object' || Array.isArray(raw)) return undefined
  let obj = raw as Record<string, JsonValue>
  const version = typeof obj.version === 'number' ? obj.version : WORKLOADS_VERSION
  if (version > WORKLOADS_VERSION) return undefined
  try {
    for (let v = version; v < WORKLOADS_VERSION; v++) {
      const migrate = MIGRATIONS[v]
      if (migrate) obj = migrate(obj)
    }
  } catch {
    return undefined
  }
  const clusters = obj.clusters
  const rawClusters =
    clusters && typeof clusters === 'object' && !Array.isArray(clusters)
      ? (clusters as Record<string, JsonValue>)
      : {}
  return { base: obj, rawClusters }
}

/** One cluster's workloads from its raw entry; an unreadable entry reads as empty. */
export function readClusterLenient(
  rawClusters: Record<string, JsonValue>,
  clusterId: string,
): ClusterWorkloads {
  const parsed = ClusterWorkloadsSchema.safeParse(rawClusters[clusterId] ?? {})
  return parsed.success ? parsed.data : emptyCluster()
}

/** The extension value with one cluster replaced; every other key and cluster is kept as stored. */
export function withClusterWritten(
  editable: EditableWorkloads,
  clusterId: string,
  cluster: ClusterWorkloads,
): JsonValue {
  return {
    ...editable.base,
    version: WORKLOADS_VERSION,
    clusters: { ...editable.rawClusters, [clusterId]: serializeWorkloads(cluster) },
  }
}

/** The extension value without one cluster. */
export function withClusterDropped(editable: EditableWorkloads, clusterId: string): JsonValue {
  const { [clusterId]: _gone, ...rest } = editable.rawClusters
  return { ...editable.base, version: WORKLOADS_VERSION, clusters: rest }
}
