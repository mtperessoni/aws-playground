/**
 * Manifest generation (REQ-008.8, REQ-008.9): Kubernetes YAML and ECS task-definition JSON from the
 * workload objects. Output is deterministic: key order is fixed in this file, maps (labels,
 * selectors) are sorted by key, and a bundle lists objects by kind, namespace and name.
 * Kubernetes version and API versions: `ids.ts`, TRD-008 section 4.
 */
import { stringify } from 'yaml'
import { API_VERSIONS, DEFAULT_NAMESPACE } from './ids'
import type {
  ClusterWorkloads,
  Deployment,
  EcsService,
  EcsTaskDefinition,
  Hpa,
  Ingress,
  Probe,
  Service,
} from './model'

export type Manifest = Record<string, unknown>

const sortedMap = (m: Record<string, string>): Record<string, string> =>
  Object.fromEntries(
    Object.keys(m)
      .sort()
      .map((k) => [k, m[k] as string]),
  )

const cpu = (millis: number) => `${millis}m`
const mem = (mib: number) => `${mib}Mi`

function probeManifest(p: Probe): Manifest {
  return {
    ...(p.kind === 'http'
      ? { httpGet: { path: p.path, port: p.port } }
      : { tcpSocket: { port: p.port } }),
    initialDelaySeconds: p.initialDelaySeconds,
    periodSeconds: p.periodSeconds,
    timeoutSeconds: p.timeoutSeconds,
    successThreshold: p.successThreshold,
    failureThreshold: p.failureThreshold,
  }
}

export function namespaceManifest(name: string): Manifest {
  return { apiVersion: API_VERSIONS.namespace, kind: 'Namespace', metadata: { name } }
}

export function deploymentManifest(d: Deployment): Manifest {
  const { requests, limits } = d.resources
  const limitEntries: Record<string, string> = {}
  if (limits.cpuMillis !== undefined) limitEntries.cpu = cpu(limits.cpuMillis)
  if (limits.memoryMiB !== undefined) limitEntries.memory = mem(limits.memoryMiB)
  const labels = sortedMap(d.labels)
  const container: Manifest = {
    name: d.name,
    image: d.image,
    ...(d.ports.length > 0
      ? {
          ports: d.ports.map((p) => ({
            ...(p.name ? { name: p.name } : {}),
            containerPort: p.containerPort,
            protocol: p.protocol,
          })),
        }
      : {}),
    resources: {
      requests: { cpu: cpu(requests.cpuMillis), memory: mem(requests.memoryMiB) },
      ...(Object.keys(limitEntries).length > 0 ? { limits: limitEntries } : {}),
    },
    ...(d.readinessProbe ? { readinessProbe: probeManifest(d.readinessProbe) } : {}),
    ...(d.livenessProbe ? { livenessProbe: probeManifest(d.livenessProbe) } : {}),
  }
  return {
    apiVersion: API_VERSIONS.deployment,
    kind: 'Deployment',
    metadata: { name: d.name, namespace: d.namespace, labels },
    spec: {
      replicas: d.replicas,
      selector: { matchLabels: labels },
      template: { metadata: { labels }, spec: { containers: [container] } },
    },
  }
}

export function serviceManifest(s: Service): Manifest {
  const annotations =
    s.type === 'LoadBalancer'
      ? {
          'service.beta.kubernetes.io/aws-load-balancer-nlb-target-type': 'ip',
          'service.beta.kubernetes.io/aws-load-balancer-scheme': s.scheme,
          'service.beta.kubernetes.io/aws-load-balancer-type': 'external',
        }
      : undefined
  return {
    apiVersion: API_VERSIONS.service,
    kind: 'Service',
    metadata: {
      name: s.name,
      namespace: s.namespace,
      ...(annotations ? { annotations } : {}),
    },
    spec: {
      type: s.type,
      selector: sortedMap(s.selector),
      ports: s.ports.map((p) => ({
        ...(p.name ? { name: p.name } : {}),
        protocol: p.protocol,
        port: p.port,
        targetPort: p.targetPort,
        ...(p.nodePort !== undefined && s.type !== 'ClusterIP' ? { nodePort: p.nodePort } : {}),
      })),
    },
  }
}

export function ingressManifest(i: Ingress): Manifest {
  return {
    apiVersion: API_VERSIONS.ingress,
    kind: 'Ingress',
    metadata: {
      name: i.name,
      namespace: i.namespace,
      annotations: {
        'alb.ingress.kubernetes.io/scheme': i.scheme,
        'alb.ingress.kubernetes.io/target-type': 'ip',
      },
    },
    spec: {
      ingressClassName: 'alb',
      rules: i.rules
        .filter((r) => r.paths.length > 0)
        .map((r) => ({
          ...(r.host ? { host: r.host } : {}),
          http: {
            paths: r.paths.map((p) => ({
              path: p.path,
              pathType: p.pathType,
              backend: { service: { name: p.serviceName, port: { number: p.servicePort } } },
            })),
          },
        })),
    },
  }
}

export function hpaManifest(h: Hpa): Manifest {
  return {
    apiVersion: API_VERSIONS.hpa,
    kind: 'HorizontalPodAutoscaler',
    metadata: { name: h.name, namespace: h.namespace },
    spec: {
      scaleTargetRef: {
        apiVersion: API_VERSIONS.deployment,
        kind: 'Deployment',
        name: h.targetDeployment,
      },
      minReplicas: h.minReplicas,
      maxReplicas: h.maxReplicas,
      metrics: [
        {
          type: 'Resource',
          resource: {
            name: 'cpu',
            target: { type: 'Utilization', averageUtilization: h.cpuTargetPercent },
          },
        },
      ],
    },
  }
}

const byNs = <T extends { namespace: string; name: string }>(a: T, b: T) =>
  a.namespace.localeCompare(b.namespace, 'en') || a.name.localeCompare(b.name, 'en')

/** Every Kubernetes object of a cluster, in bundle order: namespaces, Deployments, Services, Ingresses, HPAs. */
export function clusterManifests(cluster: ClusterWorkloads): Manifest[] {
  const namespaces = [...new Set(cluster.namespaces)]
    .filter((n) => n !== DEFAULT_NAMESPACE)
    .sort((a, b) => a.localeCompare(b, 'en'))
  return [
    ...namespaces.map(namespaceManifest),
    ...[...cluster.deployments].sort(byNs).map(deploymentManifest),
    ...[...cluster.services].sort(byNs).map(serviceManifest),
    ...[...cluster.ingresses].sort(byNs).map(ingressManifest),
    ...[...cluster.hpas].sort(byNs).map(hpaManifest),
  ]
}

/**
 * YAML text of one object. Written as YAML 1.1 on purpose: kubectl reads manifests with a 1.1
 * parser, where `yes`, `on` or `n` are booleans, so those strings (a label value `yes`) must be quoted.
 */
export function toYaml(manifest: Manifest): string {
  return stringify(manifest, { lineWidth: 0, version: '1.1' })
}

/** A multi-document YAML stream, ready for `kubectl apply -f`. Empty when the cluster has no objects. */
export function clusterYaml(cluster: ClusterWorkloads): string {
  return clusterManifests(cluster).map(toYaml).join('---\n')
}

// ----------------------------------------------------------------------------- ECS

/** The body of `aws ecs register-task-definition` for one task definition (REQ-008.9). */
export function taskDefinitionJson(t: EcsTaskDefinition): Manifest {
  const port: Manifest = { containerPort: t.containerPort, protocol: 'tcp' }
  // host mode needs an explicit host port; awsvpc ignores it (the task has its own interface) and
  // bridge picks a dynamic host port when it is left out.
  if (t.networkMode === 'host') port.hostPort = t.containerPort
  return {
    family: t.family,
    networkMode: t.networkMode,
    requiresCompatibilities: [t.compatibility],
    cpu: String(t.cpu),
    memory: String(t.memory),
    containerDefinitions: [
      {
        name: t.family,
        image: t.image,
        essential: true,
        portMappings: [port],
      },
    ],
  }
}

/** The body of `aws ecs create-service`, without the network configuration (the subnets come from the canvas). */
export function ecsServiceJson(
  s: EcsService,
  taskDefinition: Pick<EcsTaskDefinition, 'family'> | undefined,
  clusterName: string,
): Manifest {
  return {
    cluster: clusterName,
    serviceName: s.name,
    taskDefinition: taskDefinition?.family ?? '',
    desiredCount: s.desiredCount,
    launchType: s.launchType,
    schedulingStrategy: 'REPLICA',
  }
}

export function toJsonText(manifest: Manifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`
}

/** Text shown beside the form of one object (REQ-008.8): YAML for Kubernetes kinds, JSON for ECS. */
export function manifestText(
  kind: 'deployment' | 'service' | 'ingress' | 'hpa' | 'taskDefinition' | 'ecsService',
  obj: Deployment | Service | Ingress | Hpa | EcsTaskDefinition | EcsService,
  cluster?: ClusterWorkloads,
  clusterName = 'default',
): { format: 'yaml' | 'json'; text: string } {
  switch (kind) {
    case 'deployment':
      return { format: 'yaml', text: toYaml(deploymentManifest(obj as Deployment)) }
    case 'service':
      return { format: 'yaml', text: toYaml(serviceManifest(obj as Service)) }
    case 'ingress':
      return { format: 'yaml', text: toYaml(ingressManifest(obj as Ingress)) }
    case 'hpa':
      return { format: 'yaml', text: toYaml(hpaManifest(obj as Hpa)) }
    case 'taskDefinition':
      return { format: 'json', text: toJsonText(taskDefinitionJson(obj as EcsTaskDefinition)) }
    default: {
      const svc = obj as EcsService
      const td = cluster?.taskDefinitions.find((t) => t.id === svc.taskDefinitionId)
      return { format: 'json', text: toJsonText(ecsServiceJson(svc, td, clusterName)) }
    }
  }
}
