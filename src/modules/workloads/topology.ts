/**
 * Read-side helpers for the cluster view and the simulation: which pods a Deployment has, which
 * pods back a Service, which of them are ready (REQ-008.1, .3, .4, .7).
 * Everything is pure and takes the design, so the same call serves the canvas, the rules and the
 * load simulation.
 */
import type { Design } from '@/core/design/schema'
import type { ClusterWorkloads, Deployment, Hpa, Ingress, Service } from './model'
import { readWorkloadsSafe } from './model'

export interface Located<T> {
  clusterId: string
  cluster: ClusterWorkloads
  object: T
}

/** Find a Deployment, Service, Ingress or HPA by id anywhere in the design. */
export function locate<K extends 'deployments' | 'services' | 'ingresses' | 'hpas'>(
  design: Design,
  list: K,
  id: string,
): Located<ClusterWorkloads[K][number]> | undefined {
  const state = readWorkloadsSafe(design)
  for (const [clusterId, cluster] of Object.entries(state.clusters)) {
    const object = (cluster[list] as { id: string }[]).find((o) => o.id === id)
    if (object) return { clusterId, cluster, object: object as ClusterWorkloads[K][number] }
  }
  return undefined
}

/** True when every key/value of `selector` is in `labels` (the way a Service selects pods). */
export function selectorMatches(
  selector: Record<string, string>,
  labels: Record<string, string>,
): boolean {
  const keys = Object.keys(selector)
  return keys.length > 0 && keys.every((k) => labels[k] === selector[k])
}

/** The Deployments of the same cluster and namespace whose pods a Service selector matches. */
export function matchingDeployments(cluster: ClusterWorkloads, service: Service): Deployment[] {
  return cluster.deployments.filter(
    (d) => d.namespace === service.namespace && selectorMatches(service.selector, d.labels),
  )
}

/**
 * Every `key=value` label pair present on the Deployments of a namespace, with the Deployments
 * that carry it: the choices a Service form offers for its selector (REQ-008.3).
 */
export function selectorChoices(
  cluster: ClusterWorkloads,
  namespace: string,
): { key: string; value: string; deployments: string[] }[] {
  const map = new Map<string, { key: string; value: string; deployments: string[] }>()
  for (const d of cluster.deployments) {
    if (d.namespace !== namespace) continue
    for (const [key, value] of Object.entries(d.labels)) {
      const id = `${key}=${value}`
      const entry = map.get(id) ?? { key, value, deployments: [] }
      entry.deployments.push(d.name)
      map.set(id, entry)
    }
  }
  return [...map.values()].sort((a, b) =>
    `${a.key}=${a.value}`.localeCompare(`${b.key}=${b.value}`),
  )
}

// ----------------------------------------------------------------------------- pods

export type PodPhase = 'Running' | 'CrashLoopBackOff'

export interface Pod {
  /** Stable across calls: `<deployment>-<hash>-<ordinal>`. */
  name: string
  deploymentId: string
  namespace: string
  labels: Record<string, string>
  phase: PodPhase
  /** Receives traffic from Services (the Ready condition). */
  ready: boolean
  /** The app inside answers requests successfully. A pod can be ready and not serving. */
  serving: boolean
  /** Why the pod is not ready, for the cluster view tooltip. */
  reason?: 'starting' | 'readiness-probe-failing' | 'restart-loop'
}

export interface PodTimeOptions {
  /** Seconds since the pods started. Omit for the steady state (pods are as old as they get). */
  ageSeconds?: number
}

/** Short stable hash (FNV-1a) used to give pods realistic, deterministic names. */
function hash5(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36).padStart(5, '0').slice(-5)
}

/**
 * Seconds after start at which a pod of this Deployment is Ready, and whether it ever gets there.
 * Rules of thumb used by the simulation (TRD-008 section 6):
 *  - no readiness probe: Ready as soon as the container runs, even before the app answers;
 *  - with one: Ready after the first successful probes, i.e. not before `initialDelaySeconds`, and
 *    never when the app is unhealthy;
 *  - a liveness probe that gives up before the app has started, or an unhealthy app with a liveness
 *    probe, ends in a restart loop: never Ready, never serving.
 */
export function readiness(d: Deployment): {
  restartLoop: boolean
  readyAtSeconds: number
  servingAtSeconds: number
} {
  const { startupSeconds, healthy } = d.behavior
  const live = d.livenessProbe
  const livenessGivesUpAt = live
    ? live.initialDelaySeconds + live.failureThreshold * live.periodSeconds
    : 0
  const restartLoop = !!live && (!healthy || livenessGivesUpAt < startupSeconds)
  if (restartLoop)
    return {
      restartLoop,
      readyAtSeconds: Number.POSITIVE_INFINITY,
      servingAtSeconds: Number.POSITIVE_INFINITY,
    }
  const servingAtSeconds = healthy ? startupSeconds : Number.POSITIVE_INFINITY
  const probe = d.readinessProbe
  if (!probe) return { restartLoop, readyAtSeconds: 0, servingAtSeconds }
  if (!healthy) return { restartLoop, readyAtSeconds: Number.POSITIVE_INFINITY, servingAtSeconds }
  // The first probe runs at initialDelaySeconds, then every periodSeconds; the pod turns Ready
  // after successThreshold consecutive successes.
  const period = Math.max(1, probe.periodSeconds)
  const wait = Math.max(0, startupSeconds - probe.initialDelaySeconds)
  const firstSuccess = probe.initialDelaySeconds + Math.ceil(wait / period) * period
  return {
    restartLoop,
    readyAtSeconds: firstSuccess + (Math.max(1, probe.successThreshold) - 1) * period,
    servingAtSeconds,
  }
}

/** The pods a Deployment runs: one per replica (REQ-008.2). */
export function podsOf(design: Design, deployment: Deployment, opts: PodTimeOptions = {}): Pod[] {
  const located = locate(design, 'deployments', deployment.id)
  // Use the stored object when there is one, so a stale copy held by a form does not disagree with the canvas.
  const d = located?.object ?? deployment
  return podsOfDeployment(d, opts)
}

/** `podsOf` for a Deployment you already hold, without a design. */
export function podsOfDeployment(d: Deployment, opts: PodTimeOptions = {}): Pod[] {
  const age = opts.ageSeconds ?? Number.POSITIVE_INFINITY
  const r = readiness(d)
  const count = Math.max(0, d.replicas)
  const base = hash5(d.id)
  return Array.from({ length: count }, (_, i): Pod => {
    const ready = Number.isFinite(r.readyAtSeconds) && age >= r.readyAtSeconds
    const serving = Number.isFinite(r.servingAtSeconds) && age >= r.servingAtSeconds
    const reason: Pod['reason'] = r.restartLoop
      ? 'restart-loop'
      : ready
        ? undefined
        : d.behavior.healthy
          ? 'starting'
          : 'readiness-probe-failing'
    return {
      name: `${d.name}-${base}-${hash5(`${d.id}/${i}`)}`,
      deploymentId: d.id,
      namespace: d.namespace,
      labels: d.labels,
      phase: r.restartLoop ? 'CrashLoopBackOff' : 'Running',
      ready,
      serving,
      ...(reason ? { reason } : {}),
    }
  })
}

/** Only these pods receive traffic (REQ-008.7). */
export function readyPods(design: Design, deployment: Deployment, opts?: PodTimeOptions): Pod[] {
  return podsOf(design, deployment, opts).filter((p) => p.ready)
}

// ----------------------------------------------------------------------------- endpoints

export interface Endpoints {
  /** Deployments whose pods the selector matches. */
  deployments: Deployment[]
  /** Every matching pod. */
  pods: Pod[]
  /** Pods in the endpoints list: they receive the Service's traffic. */
  ready: Pod[]
  /** Matching pods kept out of the endpoints because they are not ready. */
  notReady: Pod[]
}

/**
 * Which pods a Service sends traffic to: those of the Deployments (same cluster and namespace)
 * whose labels contain every selector pair, minus pods that are not ready (REQ-008.3, .4, .7).
 */
export function endpointsOf(
  design: Design,
  service: Service,
  opts: PodTimeOptions = {},
): Endpoints {
  const located = locate(design, 'services', service.id)
  const cluster = located?.cluster
  const s = located?.object ?? service
  const deployments = cluster ? matchingDeployments(cluster, s) : []
  const pods = deployments.flatMap((d) => podsOfDeployment(d, opts))
  return {
    deployments,
    pods,
    ready: pods.filter((p) => p.ready),
    notReady: pods.filter((p) => !p.ready),
  }
}

/** The Services (same cluster and namespace) an Ingress routes to, by backend name. */
export function backendsOf(
  cluster: ClusterWorkloads,
  ingress: Ingress,
): { host?: string; path: string; serviceName: string; servicePort: number; service?: Service }[] {
  return ingress.rules.flatMap((r) =>
    r.paths.map((p) => ({
      ...(r.host ? { host: r.host } : {}),
      path: p.path,
      serviceName: p.serviceName,
      servicePort: p.servicePort,
      service: cluster.services.find(
        (s) => s.namespace === ingress.namespace && s.name === p.serviceName,
      ),
    })),
  )
}

/** The Deployment an HPA scales, when it exists. */
export function targetOf(cluster: ClusterWorkloads, hpa: Hpa): Deployment | undefined {
  return cluster.deployments.find(
    (d) => d.namespace === hpa.namespace && d.name === hpa.targetDeployment,
  )
}
