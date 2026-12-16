import { indexDesign } from '@/core/design/design'
import type { Design, DesignNode } from '@/core/design/schema'
import { isPublicSubnet } from '@/core/reachability'
import type { RuleContext } from '@/core/rules/types'
import { azOf, flag, vpcOf } from '@/modules/services/topology'
import { analyzeContainers } from './analysis'
import { CTR } from './ids'
import { matchesSelector } from './pods'
import { baseFreeAddresses } from './topology'
import {
  ANNOTATION,
  type Deployment,
  type Ingress,
  isControllerService,
  isInTreeService,
  type KubeService,
  readWorkloads,
  type Scheme,
  type TargetType,
} from './workloads'

/**
 * REQ-007.4, the placement side: which load balancers the AWS Load Balancer Controller would
 * create for the Ingresses and Services of a design.
 *
 *  - An Ingress of class `alb` becomes an ALB; Ingresses of one `group.name` share one ALB.
 *  - A Service of type LoadBalancer becomes an NLB (from controller version 2.5 the controller claims
 *    every such Service by default). Without the controller the in-tree cloud provider keeps it and
 *    makes a Classic Load Balancer, which the playground does not draw (`inTreeLoadBalancerServices`).
 *  - The scheme is internal unless the object says internet-facing. Internal load balancers go to
 *    the VPC's private subnets, internet-facing ones to its public subnets, one subnet per AZ with
 *    at least 8 free addresses and the lowest id; a `subnets` annotation overrides the discovery.
 *  - The target type is `instance` unless the object says `ip`; pods on Fargate need `ip`.
 *
 * Sources (read on 2026-12-16):
 *   https://kubernetes-sigs.github.io/aws-load-balancer-controller/latest/guide/ingress/annotations/
 *   https://kubernetes-sigs.github.io/aws-load-balancer-controller/latest/deploy/subnet_discovery/
 *   https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html
 *   https://docs.aws.amazon.com/eks/latest/userguide/network-load-balancing.html
 *
 * The playground has no subnet role tags: public and private come from the routes, as in the
 * controller's reachability fallback.
 */

export interface PlannedLoadBalancer {
  /** Stable id, also the id of the node `plannedDesign` adds for it. */
  id: string
  clusterId: string
  kind: 'alb' | 'nlb'
  scheme: Scheme
  /** Subnets it would use: the annotation's, or one per AZ found by discovery. */
  subnetIds: string[]
  subnetsFrom: 'annotation' | 'discovery'
  targetType: TargetType
  /** True when some pod behind it runs on Fargate (which needs IP targets). */
  fargateTargets: boolean
  sources: { kind: 'ingress' | 'service'; id: string; name: string }[]
}

const MIN_FREE_ADDRESSES = 8

function podsBehind(
  deployments: Deployment[],
  namespace: string,
  selector: Record<string, string>,
): Deployment[] {
  const entries = Object.entries(selector)
  if (entries.length === 0) return []
  return deployments.filter(
    (d) => d.namespace === namespace && entries.every(([k, v]) => d.labels[k] === v),
  )
}

function discoverSubnets(ctx: RuleContext, vpc: DesignNode, scheme: Scheme): DesignNode[] {
  const perAz = new Map<string, DesignNode>()
  for (const s of ctx.index.descendants(vpc.id)) {
    if (s.type !== 'subnet') continue
    const pub = isPublicSubnet(ctx.design, s.id)
    if ((scheme === 'internet-facing') !== pub) continue
    if (baseFreeAddresses(ctx, s) < MIN_FREE_ADDRESSES) continue
    const az = azOf(ctx, s)?.id ?? ''
    const current = perAz.get(az)
    if (!current || s.id.localeCompare(current.id) < 0) perAz.set(az, s)
  }
  return [...perAz.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, s]) => s)
}

/** Services of type LoadBalancer in clusters without the controller: the in-tree provider makes a Classic Load Balancer. */
export function inTreeLoadBalancerServices(design: Design): KubeService[] {
  const index = indexDesign(design)
  return readWorkloads(design).services.filter((s) => {
    const cluster = index.node(s.clusterId)
    if (cluster?.type !== CTR.eksCluster) return false
    return isInTreeService(s, flag(cluster.config, 'loadBalancerController', true))
  })
}

export function loadBalancersFor(design: Design): PlannedLoadBalancer[] {
  const ctx: RuleContext = { design, index: indexDesign(design) }
  const workloads = readWorkloads(design)
  const analysis = analyzeContainers(design)
  const out: PlannedLoadBalancer[] = []

  const clusters = [...ctx.index.nodesOfType(CTR.eksCluster)].sort((a, b) =>
    a.id.localeCompare(b.id),
  )
  for (const cluster of clusters) {
    if (!flag(cluster.config, 'loadBalancerController', true)) continue
    const vpc = vpcOf(ctx, cluster)
    if (!vpc) continue
    const info = analysis.clusters.find((c) => c.cluster.id === cluster.id)
    const profiles = info?.fargateProfiles ?? []
    const deployments = workloads.deployments.filter((d) => d.clusterId === cluster.id)
    const services = workloads.services.filter((s) => s.clusterId === cluster.id)
    const isFargate = (pods: Deployment[]) =>
      pods.some((d) =>
        profiles.some((p) =>
          matchesSelector(p.selector, { namespace: d.namespace, labels: d.labels }),
        ),
      )

    const plan = (
      id: string,
      kind: 'alb' | 'nlb',
      first: { scheme?: Scheme; subnets: string[]; targetType?: TargetType },
      sources: PlannedLoadBalancer['sources'],
      pods: Deployment[],
      fallbackTarget: TargetType,
    ): PlannedLoadBalancer => {
      const scheme: Scheme = first.scheme ?? 'internal'
      const explicit = first.subnets.length > 0
      return {
        id,
        clusterId: cluster.id,
        kind,
        scheme,
        subnetIds: explicit ? first.subnets : discoverSubnets(ctx, vpc, scheme).map((s) => s.id),
        subnetsFrom: explicit ? 'annotation' : 'discovery',
        targetType: first.targetType ?? fallbackTarget,
        fargateTargets: isFargate(pods),
        sources,
      }
    }

    // Ingresses: grouped by group.name, one ALB per group or per Ingress.
    const groups = new Map<string, Ingress[]>()
    for (const ing of workloads.ingresses
      .filter((i) => i.clusterId === cluster.id && i.className === 'alb')
      .sort((a, b) => a.id.localeCompare(b.id))) {
      const key = ing.groupName ? `group:${ing.groupName}` : `ingress:${ing.id}`
      groups.set(key, [...(groups.get(key) ?? []), ing])
    }
    for (const [key, members] of groups) {
      const first = members[0] as Ingress
      const pods = members.flatMap((m) =>
        m.serviceIds.flatMap((sid) => {
          const svc = services.find((s) => s.id === sid)
          return svc ? podsBehind(deployments, svc.namespace, svc.selector) : []
        }),
      )
      out.push(
        plan(
          `lb:${cluster.id}:${key}`,
          'alb',
          first,
          members.map((m) => ({ kind: 'ingress' as const, id: m.id, name: m.name })),
          pods,
          'instance',
        ),
      )
    }

    // Services of type LoadBalancer owned by the controller: one NLB each.
    for (const svc of services
      .filter(isControllerService)
      .sort((a, b) => a.id.localeCompare(b.id))) {
      const legacyIp = svc.annotations[ANNOTATION.serviceType] === 'nlb-ip'
      out.push(
        plan(
          `lb:${cluster.id}:service:${svc.id}`,
          'nlb',
          svc,
          [{ kind: 'service', id: svc.id, name: svc.name }],
          podsBehind(deployments, svc.namespace, svc.selector),
          legacyIp ? 'ip' : 'instance',
        ),
      )
    }
  }
  return out
}

/**
 * The design with each planned load balancer added as an `alb` or `nlb` node in the cluster's VPC,
 * listing the subnets it would use, so the services module's own rules can judge it. A load
 * balancer with no subnet at all is left out (nothing can be judged); `ctr.lb.subnets` reports it.
 */
export function plannedDesign(design: Design): {
  design: Design
  loadBalancers: PlannedLoadBalancer[]
} {
  const hit = plannedCache.get(design)
  if (hit) return hit
  const result = buildPlannedDesign(design)
  plannedCache.set(design, result)
  return result
}

const plannedCache = new WeakMap<Design, { design: Design; loadBalancers: PlannedLoadBalancer[] }>()

function buildPlannedDesign(design: Design): {
  design: Design
  loadBalancers: PlannedLoadBalancer[]
} {
  const loadBalancers = loadBalancersFor(design)
  if (loadBalancers.length === 0) return { design, loadBalancers }
  const index = indexDesign(design)
  const nodes: DesignNode[] = []
  for (const lb of loadBalancers) {
    if (lb.subnetIds.length === 0) continue
    const cluster = index.node(lb.clusterId)
    const vpc = cluster ? index.ancestorOfType(cluster.id, 'vpc') : undefined
    if (!vpc) continue
    nodes.push({
      id: lb.id,
      type: lb.kind,
      parentId: vpc.id,
      position: { x: 0, y: 0 },
      name: `${lb.kind.toUpperCase()} of ${lb.sources.map((s) => s.name).join(', ')}`,
      config:
        lb.kind === 'alb'
          ? {
              scheme: lb.scheme,
              subnetIds: lb.subnetIds,
              listenerProtocol: 'HTTP',
              listenerPort: 80,
              idleTimeoutSeconds: 60,
            }
          : {
              scheme: lb.scheme,
              subnetIds: lb.subnetIds,
              listenerProtocol: 'TCP',
              listenerPort: 80,
              crossZone: false,
            },
    })
  }
  return { design: { ...design, nodes: [...design.nodes, ...nodes] }, loadBalancers }
}
