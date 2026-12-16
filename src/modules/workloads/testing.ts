/**
 * Test support for the workloads module (not discovered by bootstrap: the file name is not a
 * convention). Schema validation of generated manifests, a small scene builder and fixtures.
 * Imports `ajv` (a dev dependency): never import this file from production code.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import Ajv, { type ValidateFunction } from 'ajv'
import { z } from 'zod'
import { designBuilder } from '@/core/design/builder'
import type { Design } from '@/core/design/schema'
import { evaluateDesign } from '@/core/rules/engine'
import type { Finding, Rule } from '@/core/rules/types'
import { addObject } from './edit'
import { ECS_CLUSTER_ID, EKS_CLUSTER_ID, WORKLOADS_KEY } from './ids'
import type { Manifest } from './manifests'
import {
  type ClusterWorkloads,
  emptyCluster,
  type KindMap,
  type NewObject,
  readWorkloads,
  serializeWorkloads,
} from './model'

// ----------------------------------------------------------------------------- schema check

/** The committed schema files, by `<kind>:<apiVersion>`. Source and version: `__schemas__/README.md`. */
const SCHEMA_FILES: Record<string, string> = {
  'Namespace:v1': 'namespace-v1.json',
  'Deployment:apps/v1': 'deployment-apps-v1.json',
  'Service:v1': 'service-v1.json',
  'Ingress:networking.k8s.io/v1': 'ingress-networking-v1.json',
  'HorizontalPodAutoscaler:autoscaling/v2': 'horizontalpodautoscaler-autoscaling-v2.json',
}

const ajv = new Ajv({ strict: false, validateFormats: false, allErrors: false })
const compiled = new Map<string, ValidateFunction>()

function validatorFor(manifest: Manifest): ValidateFunction | string {
  const key = `${String(manifest.kind)}:${String(manifest.apiVersion)}`
  const file = SCHEMA_FILES[key]
  if (!file) return `no schema for ${key}`
  let fn = compiled.get(key)
  if (!fn) {
    const path = join(process.cwd(), 'src', 'modules', 'workloads', '__schemas__', file)
    fn = ajv.compile(JSON.parse(readFileSync(path, 'utf8')))
    compiled.set(key, fn)
  }
  return fn
}

/**
 * Validate one generated Kubernetes object against the official JSON schema of the targeted
 * version (`kubeconform` equivalent: strict, unknown fields rejected). Returns the error messages.
 */
export function schemaErrors(manifest: Manifest): string[] {
  const fn = validatorFor(manifest)
  if (typeof fn === 'string') return [fn]
  if (!fn(manifest))
    return (fn.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message ?? 'invalid'}`)
  return apiConstraints(manifest)
}

/**
 * Constraints the API server enforces that the published JSON schema does not express (it has no
 * `minItems`): an Ingress HTTP rule needs at least one path.
 */
function apiConstraints(manifest: Manifest): string[] {
  if (manifest.kind !== 'Ingress') return []
  const rules =
    (manifest.spec as { rules?: { http?: { paths?: unknown[] } }[] } | undefined)?.rules ?? []
  return rules.flatMap((r, i) =>
    (r.http?.paths?.length ?? 0) === 0
      ? [`/spec/rules/${i}/http/paths must have at least 1 item`]
      : [],
  )
}

// ----------------------------------------------------------------------------- ECS check

const CONTAINER_DEFINITION = z.strictObject({
  name: z.string().min(1),
  image: z.string().min(1),
  essential: z.boolean(),
  portMappings: z.array(
    z.strictObject({
      containerPort: z.number().int().min(1).max(65535),
      hostPort: z.number().int().min(0).max(65535).optional(),
      protocol: z.enum(['tcp', 'udp']),
    }),
  ),
})

/** The `register-task-definition` body as the ECS API documents it, for the keys this module writes. */
export const TASK_DEFINITION_JSON = z.strictObject({
  family: z.string().regex(/^[A-Za-z0-9_-]{1,255}$/),
  networkMode: z.enum(['awsvpc', 'bridge', 'host']),
  requiresCompatibilities: z.array(z.enum(['FARGATE', 'EC2'])).min(1),
  cpu: z.string().regex(/^\d+$/),
  memory: z.string().regex(/^\d+$/),
  containerDefinitions: z.array(CONTAINER_DEFINITION).min(1),
})

export const ECS_SERVICE_JSON = z.strictObject({
  cluster: z.string().min(1),
  serviceName: z.string().regex(/^[A-Za-z0-9_-]{1,255}$/),
  taskDefinition: z.string().min(1),
  desiredCount: z.number().int().min(0),
  launchType: z.enum(['FARGATE', 'EC2']),
  schedulingStrategy: z.literal('REPLICA'),
})

// ----------------------------------------------------------------------------- scenes

export interface Scene {
  design: Design
  eks: string
  ecs: string
}

/** A design with one EKS cluster node (`eks`) and one ECS cluster node (`ecs`). */
export function scene(): Scene {
  const b = designBuilder('workloads test')
  const eks = b.node(EKS_CLUSTER_ID, { id: 'eks', name: 'prod-eks' })
  const ecs = b.node(ECS_CLUSTER_ID, { id: 'ecs', name: 'prod-ecs' })
  return { design: b.build(), eks, ecs }
}

/** `addObject` that fails the test on a refusal. */
export function add<K extends keyof KindMap>(
  design: Design,
  clusterId: string,
  kind: K,
  input: NewObject<K>,
): Design {
  const r = addObject(design, clusterId, kind, input)
  if (!r.ok) throw new Error(`addObject refused: ${r.issues.map((i) => i.detail).join('; ')}`)
  return r.design
}

export const WEB_LABELS = { app: 'web', tier: 'frontend' }

/** The usual web app: a Deployment with probes, a Service, an Ingress and an HPA. */
export function webApp(base: Design, clusterId: string): Design {
  let d = base
  d = add(d, clusterId, 'deployment', {
    id: 'dep-web',
    name: 'web',
    image: 'nginx:1.27',
    replicas: 3,
    labels: WEB_LABELS,
    resources: {
      requests: { cpuMillis: 250, memoryMiB: 256 },
      limits: { cpuMillis: 500, memoryMiB: 512 },
    },
    ports: [{ name: 'http', containerPort: 8080, protocol: 'TCP' }],
    readinessProbe: {
      kind: 'http',
      path: '/ready',
      port: 8080,
      initialDelaySeconds: 5,
      periodSeconds: 10,
      timeoutSeconds: 1,
      successThreshold: 1,
      failureThreshold: 3,
    },
    livenessProbe: {
      kind: 'http',
      path: '/healthz',
      port: 8080,
      initialDelaySeconds: 15,
      periodSeconds: 10,
      timeoutSeconds: 1,
      successThreshold: 1,
      failureThreshold: 3,
    },
  })
  d = add(d, clusterId, 'service', {
    id: 'svc-web',
    name: 'web',
    type: 'ClusterIP',
    selector: { app: 'web' },
    ports: [{ name: 'http', port: 80, targetPort: 8080, protocol: 'TCP' }],
  })
  d = add(d, clusterId, 'ingress', {
    id: 'ing-web',
    name: 'web',
    scheme: 'internet-facing',
    rules: [
      {
        host: 'shop.example.com',
        paths: [{ path: '/', pathType: 'Prefix', serviceName: 'web', servicePort: 80 }],
      },
    ],
  })
  d = add(d, clusterId, 'hpa', {
    id: 'hpa-web',
    name: 'web',
    targetDeployment: 'web',
    minReplicas: 2,
    maxReplicas: 10,
    cpuTargetPercent: 70,
  })
  return d
}

/** A Fargate task definition and a service running it. */
export function ecsApp(base: Design, clusterId: string): Design {
  let d = base
  d = add(d, clusterId, 'taskDefinition', {
    id: 'td-api',
    family: 'api',
    image: 'public.ecr.aws/nginx/nginx:1.27',
    cpu: 512,
    memory: 1024,
    containerPort: 80,
    networkMode: 'awsvpc',
    compatibility: 'FARGATE',
  })
  d = add(d, clusterId, 'ecsService', {
    id: 'ecs-api',
    name: 'api',
    taskDefinitionId: 'td-api',
    desiredCount: 2,
    launchType: 'FARGATE',
  })
  return d
}

export function run(design: Design, rule: Rule): Finding[] {
  return evaluateDesign(design, [rule])
}

export const blocks = (f: Finding[]) => f.filter((x) => x.severity === 'block')
export const warns = (f: Finding[]) => f.filter((x) => x.severity === 'warn')

// ----------------------------------------------------------------------------- unchecked edits

type ListKey = 'deployments' | 'services' | 'ingresses' | 'hpas' | 'taskDefinitions' | 'ecsServices'

/** Change an object without validation, to build the invalid designs the rules must catch. */
export function force(
  design: Design,
  clusterId: string,
  list: ListKey,
  id: string,
  patch: Record<string, unknown>,
): Design {
  const state = readWorkloads(design)
  const cluster = state.clusters[clusterId] as ClusterWorkloads
  const next = {
    ...state,
    clusters: {
      ...state.clusters,
      [clusterId]: {
        ...cluster,
        [list]: (cluster[list] as { id: string }[]).map((o) =>
          o.id === id ? { ...o, ...patch } : o,
        ),
      },
    },
  }
  return {
    ...design,
    extensions: { ...design.extensions, [WORKLOADS_KEY]: serializeWorkloads(next) },
  }
}

/** Append an object without validation or name checks. */
export function forceAdd(
  design: Design,
  clusterId: string,
  list: ListKey,
  object: Record<string, unknown>,
): Design {
  const state = readWorkloads(design)
  const cluster = state.clusters[clusterId] ?? emptyCluster()
  const next = {
    ...state,
    clusters: {
      ...state.clusters,
      [clusterId]: { ...cluster, [list]: [...(cluster[list] as unknown[]), object] },
    },
  }
  return {
    ...design,
    extensions: { ...design.extensions, [WORKLOADS_KEY]: serializeWorkloads(next) },
  }
}
