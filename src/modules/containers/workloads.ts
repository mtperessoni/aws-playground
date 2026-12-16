import { z } from 'zod'
import type { Design } from '@/core/design/schema'
import { WORKLOADS_EXTENSION } from './ids'

/**
 * What this module reads of the Kubernetes objects the workload editor (PRD-008) keeps in
 * `design.extensions.workloads`. Every field is optional on disk and the reader fills defaults, so
 * a hand-edited file or a later editor that adds fields never breaks the rules; an item that is
 * not an object with an `id` and a `clusterId` is ignored.
 *
 *   extensions.workloads = {
 *     deployments: [{ id, name?, clusterId, namespace?, replicas?, labels?, maxReplicas? | hpa?: { maxReplicas } }],
 *     services:    [{ id, name?, clusterId, namespace?, type?, selector?, loadBalancerClass?,
 *                     scheme?, targetType?, subnets?, annotations? }],
 *     ingresses:   [{ id, name?, clusterId, namespace?, className?, groupName?, scheme?, targetType?,
 *                     subnets?, annotations?, serviceIds? }],
 *   }
 *
 * `clusterId` is the node id of an `eks-cluster`. The named fields win over the same setting given
 * as an annotation (`alb.ingress.kubernetes.io/scheme` and its siblings).
 */

export type Scheme = 'internal' | 'internet-facing'
export type TargetType = 'ip' | 'instance'
export type ServiceType = 'ClusterIP' | 'NodePort' | 'LoadBalancer'

export interface Deployment {
  id: string
  name: string
  clusterId: string
  namespace: string
  replicas: number
  /** The most replicas a HorizontalPodAutoscaler can reach (equals `replicas` without one). */
  maxReplicas: number
  labels: Record<string, string>
}

export interface KubeService {
  id: string
  name: string
  clusterId: string
  namespace: string
  type: ServiceType
  selector: Record<string, string>
  loadBalancerClass?: string
  scheme?: Scheme
  targetType?: TargetType
  subnets: string[]
  annotations: Record<string, string>
}

export interface Ingress {
  id: string
  name: string
  clusterId: string
  namespace: string
  /** `alb` unless the object says otherwise: the controller ignores other classes. */
  className: string
  groupName?: string
  scheme?: Scheme
  targetType?: TargetType
  subnets: string[]
  annotations: Record<string, string>
  serviceIds: string[]
}

export interface Workloads {
  deployments: Deployment[]
  services: KubeService[]
  ingresses: Ingress[]
}

export const ANNOTATION = {
  ingressScheme: 'alb.ingress.kubernetes.io/scheme',
  ingressTargetType: 'alb.ingress.kubernetes.io/target-type',
  ingressSubnets: 'alb.ingress.kubernetes.io/subnets',
  ingressGroup: 'alb.ingress.kubernetes.io/group.name',
  ingressClass: 'kubernetes.io/ingress.class',
  serviceType: 'service.beta.kubernetes.io/aws-load-balancer-type',
  serviceScheme: 'service.beta.kubernetes.io/aws-load-balancer-scheme',
  serviceTargetType: 'service.beta.kubernetes.io/aws-load-balancer-nlb-target-type',
  serviceSubnets: 'service.beta.kubernetes.io/aws-load-balancer-subnets',
} as const

/** The class that makes the AWS Load Balancer Controller provision an NLB for a Service. */
export const NLB_CLASS = 'service.k8s.aws/nlb'

const labels = z.record(z.string(), z.string()).catch({})
const idText = z.string().min(1)
const optText = z.string().min(1).optional().catch(undefined)
const scheme = z.enum(['internal', 'internet-facing']).optional().catch(undefined)
const targetType = z.enum(['ip', 'instance']).optional().catch(undefined)
const textList = z
  .union([z.array(z.string()), z.string()])
  .transform((v) => (Array.isArray(v) ? v : v.split(/[\s,]+/)).map((s) => s.trim()).filter(Boolean))
  .catch([])

const deploymentSchema = z.looseObject({
  id: idText,
  name: z.string().catch(''),
  clusterId: idText,
  namespace: z.string().min(1).catch('default'),
  replicas: z.number().int().min(0).catch(1),
  maxReplicas: z.number().int().min(0).optional().catch(undefined),
  hpa: z
    .looseObject({ maxReplicas: z.number().int().min(0).optional().catch(undefined) })
    .optional()
    .catch(undefined),
  labels,
})

const serviceSchema = z.looseObject({
  id: idText,
  name: z.string().catch(''),
  clusterId: idText,
  namespace: z.string().min(1).catch('default'),
  type: z.enum(['ClusterIP', 'NodePort', 'LoadBalancer']).catch('ClusterIP'),
  selector: labels,
  loadBalancerClass: optText,
  scheme,
  targetType,
  subnets: textList,
  annotations: labels,
})

const ingressSchema = z.looseObject({
  id: idText,
  name: z.string().catch(''),
  clusterId: idText,
  namespace: z.string().min(1).catch('default'),
  className: optText,
  groupName: optText,
  scheme,
  targetType,
  subnets: textList,
  annotations: labels,
  serviceIds: textList,
})

function parseList<T>(raw: unknown, schema: z.ZodType<T>): T[] {
  if (!Array.isArray(raw)) return []
  const out: T[] = []
  for (const item of raw) {
    const r = schema.safeParse(item)
    if (r.success) out.push(r.data)
  }
  return out
}

function asScheme(v: string | undefined): Scheme | undefined {
  return v === 'internal' || v === 'internet-facing' ? v : undefined
}

function asTarget(v: string | undefined): TargetType | undefined {
  return v === 'ip' || v === 'instance' ? v : undefined
}

function splitList(v: string | undefined): string[] {
  return (v ?? '')
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObj) : [])

/**
 * Both shapes of the extension, as one set of flat lists: the per-cluster shape the workload editor
 * (PRD-008) writes, ,
 * and the flat lists (each item carrying its ) that hand-written designs may use.
 */
function flatten(
  doc: Record<string, unknown>,
): Record<'deployments' | 'services' | 'ingresses', unknown[]> {
  const out = {
    deployments: [...list(doc.deployments)],
    services: [...list(doc.services)],
    ingresses: [...list(doc.ingresses)],
  } as Record<'deployments' | 'services' | 'ingresses', Record<string, unknown>[]>
  if (!isObj(doc.clusters)) return out
  for (const [clusterId, raw] of Object.entries(doc.clusters)) {
    if (!isObj(raw)) continue
    const ns = (o: Record<string, unknown>) =>
      typeof o.namespace === 'string' ? o.namespace : 'default'
    const hpas = list(raw.hpas)
    const services = list(raw.services)
    for (const d of list(raw.deployments)) {
      const caps = hpas
        .filter((h) => h.targetDeployment === d.name && ns(h) === ns(d))
        .map((h) => Number(h.maxReplicas))
        .filter(Number.isFinite)
      out.deployments.push({
        ...d,
        clusterId,
        ...(caps.length ? { maxReplicas: Math.max(...caps) } : {}),
      })
    }
    for (const sv of services) out.services.push({ ...sv, clusterId })
    for (const ing of list(raw.ingresses)) {
      const serviceIds = list(ing.rules)
        .flatMap((r) => list(r.paths))
        .map((p) => services.find((sv) => sv.name === p.serviceName && ns(sv) === ns(ing))?.id)
        .filter((id): id is string => typeof id === 'string')
      out.ingresses.push({ ...ing, clusterId, serviceIds: [...new Set(serviceIds)] })
    }
  }
  return out
}

const cache = new WeakMap<Design, Workloads>()

/** Reads the workload objects of a design, tolerating anything the editor may leave out. */
export function readWorkloads(design: Design): Workloads {
  const hit = cache.get(design)
  if (hit) return hit
  const raw = design.extensions?.[WORKLOADS_EXTENSION]
  const doc = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const flat = flatten(doc as Record<string, unknown>)
  const get = (key: 'deployments' | 'services' | 'ingresses'): unknown => flat[key]

  const deployments = parseList(get('deployments'), deploymentSchema).map(
    (d): Deployment => ({
      id: d.id,
      name: d.name || d.id,
      clusterId: d.clusterId,
      namespace: d.namespace,
      replicas: d.replicas,
      maxReplicas: Math.max(d.replicas, d.maxReplicas ?? d.hpa?.maxReplicas ?? d.replicas),
      labels: d.labels,
    }),
  )
  const services = parseList(get('services'), serviceSchema).map(
    (s): KubeService => ({
      id: s.id,
      name: s.name || s.id,
      clusterId: s.clusterId,
      namespace: s.namespace,
      type: s.type,
      selector: s.selector,
      loadBalancerClass: s.loadBalancerClass,
      scheme: s.scheme ?? asScheme(s.annotations[ANNOTATION.serviceScheme]),
      targetType: s.targetType ?? asTarget(s.annotations[ANNOTATION.serviceTargetType]),
      subnets:
        s.subnets.length > 0 ? s.subnets : splitList(s.annotations[ANNOTATION.serviceSubnets]),
      annotations: s.annotations,
    }),
  )
  const ingresses = parseList(get('ingresses'), ingressSchema).map(
    (i): Ingress => ({
      id: i.id,
      name: i.name || i.id,
      clusterId: i.clusterId,
      namespace: i.namespace,
      className: i.className ?? i.annotations[ANNOTATION.ingressClass] ?? 'alb',
      groupName: i.groupName ?? i.annotations[ANNOTATION.ingressGroup],
      scheme: i.scheme ?? asScheme(i.annotations[ANNOTATION.ingressScheme]),
      targetType: i.targetType ?? asTarget(i.annotations[ANNOTATION.ingressTargetType]),
      subnets:
        i.subnets.length > 0 ? i.subnets : splitList(i.annotations[ANNOTATION.ingressSubnets]),
      annotations: i.annotations,
      serviceIds: i.serviceIds,
    }),
  )
  const out = { deployments, services, ingresses }
  cache.set(design, out)
  return out
}

/**
 * True when the AWS Load Balancer Controller creates an NLB for a Service of type LoadBalancer.
 * From version 2.5 the controller's mutating webhook sets `loadBalancerClass: service.k8s.aws/nlb`
 * on every new Service of that type, so with the controller installed (the cluster setting) a
 * Service gets an NLB unless it names another class.
 * https://docs.aws.amazon.com/eks/latest/userguide/aws-load-balancer-controller.html
 */
export function isControllerService(s: KubeService): boolean {
  return (
    s.type === 'LoadBalancer' &&
    (s.loadBalancerClass === undefined || s.loadBalancerClass === NLB_CLASS)
  )
}

/**
 * True for a Service of type LoadBalancer that the in-tree AWS cloud provider keeps because the
 * controller is not installed: it creates a Classic Load Balancer by default (an NLB only when the
 * in-tree type annotation asks for one).
 */
export function isInTreeService(s: KubeService, controllerInstalled: boolean): boolean {
  return (
    s.type === 'LoadBalancer' &&
    !controllerInstalled &&
    s.loadBalancerClass === undefined &&
    s.annotations[ANNOTATION.serviceType] !== 'nlb'
  )
}
