import { indexDesign } from '@/core/design/design'
import type { Design, DesignNode } from '@/core/design/schema'
import type { RuleContext } from '@/core/rules/types'
import { getInstanceType, type InstanceTypeSpec } from '@/modules/services/instanceTypes'
import { num, str } from '@/modules/services/topology'
import { CTR, clusterHasEc2 } from './ids'
import {
  distribute,
  type FargatePlacement,
  type FargateSelector,
  matchesSelector,
  type PlacementResult,
  type PodNode,
  parseLabels,
  placeFargatePods,
  placePods,
} from './pods'
import { baseFreeAddresses, pickSubnets } from './topology'
import { type Deployment, readWorkloads } from './workloads'

/**
 * The design-level numbers behind REQ-007.3: how many pods the workloads ask for, where they would
 * land (node groups or Fargate profiles) and how many stay Pending because a node is full or a
 * subnet is out of addresses. It is the static twin of what the simulation will do in time, and the
 * simulation round can start from the same `PodNode` lists.
 *
 * Two scenarios: `desired` (replicas on the desired node count) and `peak` (every HorizontalPod
 * Autoscaler at its maximum, every node group at its maximum unless the cluster has no node
 * autoscaler).
 */

export type Scenario = 'desired' | 'peak'

export interface NodeGroupInfo {
  node: DesignNode
  subnets: DesignNode[]
  instanceType: string
  /** Undefined when the instance type is not in the playground's table. */
  spec: InstanceTypeSpec | undefined
  minSize: number
  desiredSize: number
  maxSize: number
}

export interface FargateInfo {
  node: DesignNode
  subnets: DesignNode[]
  selector: FargateSelector
}

export interface ScenarioResult {
  scenario: Scenario
  /** Pods of the workloads that no Fargate profile takes. */
  podsOnNodes: number
  /** The nodes the scenario asks for, in the order they are filled. */
  nodes: PodNode[]
  /** Nodes asked for in groups whose instance type the playground does not know. */
  unknownNodes: number
  nodePlacement: PlacementResult
  fargate: { profile: FargateInfo; pods: number; placement: FargatePlacement }[]
  /** Free addresses of every subnet of the VPC once nodes and pods took theirs. */
  freeAfter: Record<string, number>
}

export interface ClusterAnalysis {
  cluster: DesignNode
  nodeGroups: NodeGroupInfo[]
  fargateProfiles: FargateInfo[]
  deployments: Deployment[]
  desired: ScenarioResult
  peak: ScenarioResult
  /** True when the peak scenario asks for more than the desired one (else it repeats it). */
  peakDiffers: boolean
}

export interface EcsUse {
  /** Addresses ECS tasks (awsvpc) and EC2 container instances take in each subnet, by scenario. */
  desired: Record<string, number>
  peak: Record<string, number>
}

export interface ContainerAnalysis {
  clusters: ClusterAnalysis[]
  ecs: EcsUse
}

const cache = new WeakMap<Design, ContainerAnalysis>()

function add(into: Record<string, number>, subnetIds: string[], total: number): void {
  const parts = distribute(total, subnetIds.length)
  subnetIds.forEach((id, i) => {
    into[id] = (into[id] ?? 0) + (parts[i] ?? 0)
  })
}

function ecsUse(ctx: RuleContext): EcsUse {
  const out: EcsUse = { desired: {}, peak: {} }
  for (const svc of ctx.index.nodesOfType(CTR.ecsService)) {
    if (str(svc.config, 'networkMode', 'awsvpc') !== 'awsvpc') continue
    const ids = pickSubnets(ctx, svc, 'private-first').subnets.map((s) => s.id)
    const desired = num(svc.config, 'desiredCount', 0)
    const scaling = str(svc.config, 'scalingMetric', 'none') !== 'none'
    add(out.desired, ids, desired)
    add(out.peak, ids, scaling ? Math.max(desired, num(svc.config, 'maxCount', desired)) : desired)
  }
  for (const cluster of ctx.index.nodesOfType(CTR.ecsCluster)) {
    if (!clusterHasEc2(cluster.config)) continue
    const ids = pickSubnets(ctx, cluster, 'private-first').subnets.map((s) => s.id)
    const desired = num(cluster.config, 'ec2DesiredSize', 0)
    add(out.desired, ids, desired)
    add(out.peak, ids, Math.max(desired, num(cluster.config, 'ec2MaxSize', desired)))
  }
  return out
}

function nodeGroupsOf(ctx: RuleContext, cluster: DesignNode): NodeGroupInfo[] {
  return ctx.index
    .children(cluster.id)
    .filter((n) => n.type === CTR.nodeGroup)
    .map((node) => {
      const instanceType = str(node.config, 'instanceType', 'm5.large')
      return {
        node,
        subnets: pickSubnets(ctx, node, 'private-first').subnets,
        instanceType,
        spec: getInstanceType(instanceType),
        minSize: num(node.config, 'minSize', 0),
        desiredSize: num(node.config, 'desiredSize', 0),
        maxSize: Math.max(num(node.config, 'maxSize', 0), num(node.config, 'desiredSize', 0)),
      }
    })
}

function fargateProfilesOf(ctx: RuleContext, cluster: DesignNode): FargateInfo[] {
  return ctx.index
    .children(cluster.id)
    .filter((n) => n.type === CTR.fargateProfile)
    .map((node) => ({
      node,
      subnets: pickSubnets(ctx, node, 'private-only').subnets,
      selector: {
        namespace: str(node.config, 'namespace', 'default'),
        labels: parseLabels(str(node.config, 'labels')),
      },
    }))
    .sort((a, b) => a.node.name.localeCompare(b.node.name) || a.node.id.localeCompare(b.node.id))
}

function runScenario(
  scenario: Scenario,
  cluster: DesignNode,
  groups: NodeGroupInfo[],
  profiles: FargateInfo[],
  deployments: Deployment[],
  free: Record<string, number>,
): ScenarioResult {
  // Fargate takes a pod when its namespace and labels match a profile (first by name).
  const fargatePods = new Map<string, number>()
  let nodePods = 0
  for (const d of deployments) {
    const pods = scenario === 'peak' ? d.maxReplicas : d.replicas
    const profile = profiles.find((p) =>
      matchesSelector(p.selector, { namespace: d.namespace, labels: d.labels }),
    )
    if (profile) fargatePods.set(profile.node.id, (fargatePods.get(profile.node.id) ?? 0) + pods)
    else nodePods += pods
  }

  const autoscaled = str(cluster.config, 'nodeAutoscaler', 'cluster-autoscaler') !== 'none'
  const nodes: PodNode[] = []
  let unknownNodes = 0
  for (const g of groups) {
    const count = scenario === 'peak' && autoscaled ? g.maxSize : g.desiredSize
    if (!g.spec) {
      unknownNodes += count
      continue
    }
    const perSubnet = distribute(count, g.subnets.length)
    g.subnets.forEach((s, si) => {
      for (let i = 0; i < (perSubnet[si] ?? 0); i++)
        nodes.push({
          id: `${g.node.id}#${nodes.length}`,
          subnetId: s.id,
          spec: g.spec as InstanceTypeSpec,
          managed: true,
        })
    })
  }

  const nodePlacement = placePods(nodePods, nodes, free)
  for (const [subnet, n] of Object.entries(nodePlacement.subnetIpsUsed))
    free[subnet] = (free[subnet] ?? 0) - n

  const fargate: ScenarioResult['fargate'] = []
  for (const profile of profiles) {
    const pods = fargatePods.get(profile.node.id) ?? 0
    if (pods === 0) continue
    const placement = placeFargatePods(
      pods,
      profile.subnets.map((s) => s.id),
      free,
    )
    for (const [subnet, n] of Object.entries(placement.placed))
      free[subnet] = (free[subnet] ?? 0) - n
    fargate.push({ profile, pods, placement })
  }
  return {
    scenario,
    podsOnNodes: nodePods,
    nodes,
    unknownNodes,
    nodePlacement,
    fargate,
    freeAfter: { ...free },
  }
}

/** The container analysis of a design, computed once per design object. */
export function analyzeContainers(design: Design): ContainerAnalysis {
  const hit = cache.get(design)
  if (hit) return hit
  const ctx: RuleContext = { design, index: indexDesign(design) }
  const ecs = ecsUse(ctx)
  const workloads = readWorkloads(design)

  // Free addresses of every subnet in each scenario, shared by the clusters in id order so two
  // clusters in one VPC compete for the same addresses.
  const free: Record<Scenario, Record<string, number>> = { desired: {}, peak: {} }
  for (const subnet of ctx.index.nodesOfType('subnet')) {
    const base = baseFreeAddresses(ctx, subnet)
    free.desired[subnet.id] = base - (ecs.desired[subnet.id] ?? 0)
    free.peak[subnet.id] = base - (ecs.peak[subnet.id] ?? 0)
  }

  const clusters = [...ctx.index.nodesOfType(CTR.eksCluster)]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((cluster): ClusterAnalysis => {
      const groups = nodeGroupsOf(ctx, cluster)
      const profiles = fargateProfilesOf(ctx, cluster)
      const deployments = workloads.deployments.filter((d) => d.clusterId === cluster.id)
      const desired = runScenario('desired', cluster, groups, profiles, deployments, free.desired)
      const peak = runScenario('peak', cluster, groups, profiles, deployments, free.peak)
      const peakDiffers =
        peak.nodes.length !== desired.nodes.length ||
        peak.podsOnNodes !== desired.podsOnNodes ||
        peak.fargate.reduce((s, f) => s + f.pods, 0) !==
          desired.fargate.reduce((s, f) => s + f.pods, 0)
      return {
        cluster,
        nodeGroups: groups,
        fargateProfiles: profiles,
        deployments,
        desired,
        peak,
        peakDiffers,
      }
    })

  const out = { clusters, ecs }
  cache.set(design, out)
  return out
}
