/** Starting values of each form. They are valid, so a new form opens without a single error. */
import { newId } from '@/core/design/ids'
import {
  type ClusterWorkloads,
  type KindMap,
  selectorChoices,
  type WorkloadKind,
} from '@/modules/workloads'

export const ID_PREFIX: Record<WorkloadKind, string> = {
  deployment: 'dep',
  service: 'svc',
  ingress: 'ing',
  hpa: 'hpa',
  taskDefinition: 'td',
  ecsService: 'ecs',
}

/** `base`, `base-2`, `base-3`... the first name not in `taken`. */
export function freshName(base: string, taken: readonly string[]): string {
  if (!taken.includes(base)) return base
  for (let n = 2; ; n++) if (!taken.includes(`${base}-${n}`)) return `${base}-${n}`
}

export function blankDraft<K extends WorkloadKind>(
  kind: K,
  cluster: ClusterWorkloads,
  namespace: string,
): KindMap[K] {
  const id = newId(ID_PREFIX[kind])
  const here = <T extends { namespace: string; name: string }>(list: T[]) =>
    list.filter((o) => o.namespace === namespace).map((o) => o.name)
  const draft: KindMap[WorkloadKind] = (() => {
    switch (kind) {
      case 'deployment': {
        const name = freshName('web', here(cluster.deployments))
        return {
          id,
          namespace,
          name,
          image: 'nginx:1.27',
          replicas: 3,
          labels: { app: name },
          resources: {
            requests: { cpuMillis: 100, memoryMiB: 128 },
            limits: { cpuMillis: 200, memoryMiB: 256 },
          },
          ports: [{ name: 'http', containerPort: 80, protocol: 'TCP' }],
          behavior: { startupSeconds: 0, healthy: true },
        }
      }
      case 'service': {
        const dep = cluster.deployments.find((d) => d.namespace === namespace)
        const choice = selectorChoices(cluster, namespace)
        const pick = choice.find((c) => c.key === 'app') ?? choice[0]
        const target = dep?.ports[0]?.containerPort ?? 80
        return {
          id,
          namespace,
          name: freshName(dep?.name ?? 'web', here(cluster.services)),
          type: 'ClusterIP',
          selector: pick ? { [pick.key]: pick.value } : {},
          ports: [{ port: 80, targetPort: target, protocol: 'TCP' }],
          scheme: 'internal',
        }
      }
      case 'ingress': {
        const svc = cluster.services.find((s) => s.namespace === namespace)
        return {
          id,
          namespace,
          name: freshName('web', here(cluster.ingresses)),
          scheme: 'internet-facing',
          rules: [
            {
              paths: [
                {
                  path: '/',
                  pathType: 'Prefix',
                  serviceName: svc?.name ?? '',
                  servicePort: svc?.ports[0]?.port ?? 80,
                },
              ],
            },
          ],
        }
      }
      case 'hpa': {
        const dep = cluster.deployments.find((d) => d.namespace === namespace)
        return {
          id,
          namespace,
          name: freshName(dep?.name ?? 'web', here(cluster.hpas)),
          targetDeployment: dep?.name ?? '',
          minReplicas: 2,
          maxReplicas: 10,
          cpuTargetPercent: 70,
        }
      }
      case 'taskDefinition':
        return {
          id,
          family: freshName(
            'api',
            cluster.taskDefinitions.map((t) => t.family),
          ),
          image: 'public.ecr.aws/nginx/nginx:1.27',
          cpu: 256,
          memory: 512,
          containerPort: 80,
          networkMode: 'awsvpc',
          compatibility: 'FARGATE',
          behavior: { startupSeconds: 0, healthy: true },
        }
      default: {
        const td = cluster.taskDefinitions[0]
        return {
          id,
          name: freshName(
            td?.family ?? 'api',
            cluster.ecsServices.map((s) => s.name),
          ),
          taskDefinitionId: td?.id ?? '',
          desiredCount: 2,
          launchType: td?.compatibility ?? 'FARGATE',
        }
      }
    }
  })()
  return draft as KindMap[K]
}
