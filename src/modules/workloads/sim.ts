import type { Design } from '@/core/design/schema'
import { CLUSTER_DEFAULTS, type RouteSpec, type WorkloadSpec } from '@/core/sim/kinds/cluster'
import type { SimModel } from '@/core/sim/types'
import { clusterWorkloads, type Deployment } from './model'
import { backendsOf, endpointsOf, readiness } from './topology'

/**
 * What the simulation reads of the workload editor (PRD-008, REQ-008.7). The components themselves
 * (`eks-cluster`, `ecs-service`) belong to the containers module, which registers their models and
 * calls the functions below; this module has no component of its own, so its default export is empty.
 *
 *  - which pods exist: `replicas` of each Deployment, held by a HorizontalPodAutoscaler between its
 *    `minReplicas` and `maxReplicas` when one targets it (REQ-007.7);
 *  - when a new pod is Ready and when it answers: `readiness(deployment)` (REQ-008.7);
 *  - which pods a Service sends traffic to: `endpointsOf(design, service)`; only Ready pods receive
 *    requests, so a pod that is still starting or whose probe fails gets none.
 */

export interface PodTemplate {
  deployment: Deployment
  /** Seconds after the container started until the pod is Ready (`Infinity`: never). */
  readyAfterStartS: number
  /** Seconds after the container started until the app answers (`Infinity`: never). */
  servesAfterStartS: number
}

export interface WorkloadSimInput {
  workloads: Omit<WorkloadSpec, 'placement' | 'podCpuOverhead' | 'podMemoryOverheadMiB'>[]
  routes: RouteSpec[]
}

/** The Deployments of a cluster, their scalers and the ways traffic enters (Ingress, Service). */
export function workloadSimInput(design: Design, clusterId: string): WorkloadSimInput {
  const cluster = clusterWorkloads(design, clusterId)

  const workloads = cluster.deployments.map((d) => {
    const r = readiness(d)
    const hpa = cluster.hpas.find(
      (h) => h.namespace === d.namespace && h.targetDeployment === d.name,
    )
    return {
      id: d.id,
      name: d.name,
      replicas: hpa ? Math.max(hpa.minReplicas, Math.min(hpa.maxReplicas, d.replicas)) : d.replicas,
      cpuRequestMillis: d.resources.requests.cpuMillis,
      memoryRequestMiB: d.resources.requests.memoryMiB,
      cpuLimitMillis: d.resources.limits.cpuMillis,
      startS: CLUSTER_DEFAULTS.podStartS,
      readyAfterStartS: r.readyAtSeconds,
      servesAfterStartS: r.servingAtSeconds,
      registrationDelayS: 0,
      scaler: hpa
        ? {
            kind: 'hpa' as const,
            target: Math.max(0.01, hpa.cpuTargetPercent / 100),
            min: hpa.minReplicas,
            max: Math.max(hpa.minReplicas, hpa.maxReplicas),
            syncS: CLUSTER_DEFAULTS.hpaSyncS,
            stabilizationS: CLUSTER_DEFAULTS.hpaStabilizationS,
            tolerance: CLUSTER_DEFAULTS.hpaTolerance,
          }
        : undefined,
      unit: 'pod' as const,
    }
  })

  // Entry points: the Services an Ingress routes to and the Services of type LoadBalancer. Each
  // counts once per path or per Service; with none, every Service, else every Deployment.
  const weight = new Map<string, number>()
  for (const ing of cluster.ingresses)
    for (const b of backendsOf(cluster, ing))
      if (b.service) weight.set(b.service.id, (weight.get(b.service.id) ?? 0) + 1)
  for (const s of cluster.services)
    if (s.type === 'LoadBalancer' && !weight.has(s.id)) weight.set(s.id, 1)
  if (weight.size === 0) for (const s of cluster.services) weight.set(s.id, 1)

  const routes: RouteSpec[] = []
  for (const s of cluster.services) {
    const w = weight.get(s.id)
    if (!w) continue
    // The endpoints of the Service: the Deployments whose pods its selector matches (REQ-008.3).
    const deployments = endpointsOf(design, s).deployments
    if (deployments.length > 0)
      routes.push({ id: s.id, weight: w, workloadIds: deployments.map((d) => d.id) })
  }
  if (routes.length === 0)
    for (const d of cluster.deployments) routes.push({ id: d.id, weight: 1, workloadIds: [d.id] })
  return { workloads, routes }
}

/** The ECS task definition behind a service, matched by the service's name. */
export function ecsTaskBehavior(
  design: Design,
  clusterId: string,
  serviceName: string,
): { startupSeconds: number; healthy: boolean } | undefined {
  const cluster = clusterWorkloads(design, clusterId)
  const svc = cluster.ecsServices.find((s) => s.name === serviceName)
  const def = svc && cluster.taskDefinitions.find((t) => t.id === svc.taskDefinitionId)
  return def?.behavior
}

/** Data only: the models of the workload objects live in the containers module. */
const models: SimModel[] = []

export default models
