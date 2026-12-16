import type { DesignNode } from '@/core/design/schema'
import { assume, cite, DOCS } from '@/core/sim/constants'
import { overheadConstants, overheadShare } from '@/core/sim/extensions'
import {
  CLUSTER_DEFAULTS,
  type ClusterParams,
  clusterConstants,
  clusterInstance,
  type PoolSpec,
  ScheduledCluster,
  type WorkloadSpec,
} from '@/core/sim/kinds/cluster'
import { num } from '@/core/sim/kinds/common'
import type { ModelContext, ModelInstance, SimModel } from '@/core/sim/types'
import { getInstanceType, type InstanceTypeSpec } from '@/modules/services/instanceTypes'
import { clusterWorkloads } from '@/modules/workloads/model'
import { ecsTaskBehavior, workloadSimInput } from '@/modules/workloads/sim'
import { analyzeContainers, type NodeGroupInfo } from './analysis'
import { CTR } from './ids'
import { appPodCapacity, ipsConsumedByNode, matchesSelector, maxPodsPerNode } from './pods'
import { baseFreeAddresses, pickSubnets } from './topology'

/**
 * Simulation models of the container components (PRD-007). An EKS cluster is one canvas node whose
 * pods, nodes and autoscalers run inside `ScheduledCluster`; an ECS service is one node whose
 * tasks run on Fargate or on the container instances of its cluster. The Kubernetes objects come
 * from the workloads module (`design.extensions.workloads`).
 */

const SCHEDULING_DOC =
  'https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/'
const MAX_PODS_DOC = 'https://docs.aws.amazon.com/eks/latest/userguide/choosing-instance-type.html'
const ECS_TASK_SIZE_DOC =
  'https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html'

/** CPU the kubelet keeps for the system: 6 % of the first core, 1 % of the second, 0.5 % of the next two, 0.25 % above. */
export function kubeReservedCpuMillis(vcpu: number): number {
  const bands: [number, number][] = [
    [1, 0.06],
    [1, 0.01],
    [2, 0.005],
    [Number.POSITIVE_INFINITY, 0.0025],
  ]
  let left = vcpu
  let reserved = 0
  for (const [cores, share] of bands) {
    const take = Math.min(left, cores)
    reserved += take * 1000 * share
    left -= take
    if (left <= 0) break
  }
  return reserved
}

/** Memory the kubelet keeps: 255 MiB plus 11 MiB per possible pod, and the 100 MiB hard eviction threshold. */
export function kubeReservedMemoryMiB(maxPods: number): number {
  return 255 + 11 * maxPods + 100
}

function podCpuAndMemory(
  spec: InstanceTypeSpec,
  groupId: string,
  ctx: ModelContext,
): Pick<PoolSpec, 'cpuMillis' | 'memoryMiB' | 'podCapacity'> {
  const maxPods = maxPodsPerNode(spec, { managed: true })
  const agents = overheadShare(ctx.overhead, 'node', { groupId })
  return {
    cpuMillis: Math.max(
      0,
      spec.vcpu * 1000 - kubeReservedCpuMillis(spec.vcpu) - agents.cpuFraction * spec.vcpu * 1000,
    ),
    memoryMiB: Math.max(
      0,
      spec.memoryGiB * 1024 - kubeReservedMemoryMiB(maxPods) - agents.memoryMb,
    ),
    podCapacity: appPodCapacity(spec, { managed: true }),
  }
}

function eksPool(g: NodeGroupInfo, ctx: ModelContext): PoolSpec | undefined {
  const spec = g.spec
  if (!spec) return undefined
  const spaces = podCpuAndMemory(spec, g.node.id, ctx)
  return {
    id: g.node.id,
    label: g.node.name || g.node.id,
    ...spaces,
    subnets: g.subnets.map((s) => s.id),
    ipsFor: (pods) => ipsConsumedByNode(spec, pods),
    min: g.minSize,
    desired: g.desiredSize,
    max: Math.max(g.maxSize, g.desiredSize),
  }
}

function subnetFreeOf(ctx: ModelContext, subnetIds: string[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const id of subnetIds) {
    const node = ctx.index.node(id)
    if (node) out[id] = baseFreeAddresses({ design: ctx.design, index: ctx.index }, node)
  }
  return out
}

function eksCluster(ctx: ModelContext): ClusterParams {
  const analysis = analyzeContainers(ctx.design).clusters.find((c) => c.cluster.id === ctx.node.id)
  const groups = analysis?.nodeGroups ?? []
  const profiles = analysis?.fargateProfiles ?? []
  const pools = groups.flatMap((g) => eksPool(g, ctx) ?? [])
  const input = workloadSimInput(ctx.design, ctx.node.id)
  const specs = workloadsWithPlacement(ctx, input.workloads, profiles)

  const autoscaler = text(ctx.config, 'nodeAutoscaler', 'cluster-autoscaler') as
    | 'none'
    | 'cluster-autoscaler'
    | 'karpenter'
  const subnetIds = [
    ...new Set([
      ...groups.flatMap((g) => g.subnets.map((s) => s.id)),
      ...profiles.flatMap((p) => p.subnets.map((s) => s.id)),
    ]),
  ]
  const scaler = {
    kind: autoscaler,
    scanS: CLUSTER_DEFAULTS.scanS,
    launchS: CLUSTER_DEFAULTS.nodeLaunchS,
  }
  return {
    label: ctx.node.name || 'Cluster',
    pools,
    workloads: specs,
    routes: input.routes,
    autoscaler: scaler,
    subnetFree: subnetFreeOf(ctx, subnetIds),
    faults: ctx.faults,
    nodeMonitorGraceS: CLUSTER_DEFAULTS.nodeMonitorGraceS,
    evictionS: CLUSTER_DEFAULTS.evictionS,
    replaceDetectS: CLUSTER_DEFAULTS.replaceDetectS,
    nodeKind: 'node',
    constants: [
      ...clusterConstants({
        hasHpa: specs.some((w) => w.scaler?.kind === 'hpa'),
        hasTracking: false,
        autoscaler: scaler,
        startS: CLUSTER_DEFAULTS.podStartS,
      }),
      assume(
        'cluster.kube-reserved',
        'CPU and memory the kubelet keeps for the system',
        '6 % / 1 % / 0.5 % / 0.25 % of the cores; 255 MiB + 11 MiB per pod slot + 100 MiB',
        'The EKS AMI reserves resources for the kubelet and the system with these rules of thumb; AWS publishes no table per instance type.',
        { docUrl: SCHEDULING_DOC },
      ),
      cite(
        'cluster.max-pods',
        'Pods per node: ENIs x (IPv4 per ENI - 1) + 2, capped at 110 or 250',
        'by instance type',
        MAX_PODS_DOC,
      ),
      ...overheadConstants(ctx.overhead),
    ],
  }
}

function text(config: Record<string, unknown>, key: string, fallback: string): string {
  const v = config[key]
  return typeof v === 'string' && v ? v : fallback
}

function workloadsWithPlacement(
  ctx: ModelContext,
  input: ReturnType<typeof workloadSimInput>['workloads'],
  profiles: ReturnType<typeof analyzeContainers>['clusters'][number]['fargateProfiles'],
): WorkloadSpec[] {
  const deployments = new Map(
    clusterWorkloads(ctx.design, ctx.node.id).deployments.map((d) => [d.id, d] as const),
  )
  // The first Fargate profile (by name) whose namespace and labels match takes the pods.
  return input.map((w) => {
    const d = deployments.get(w.id)
    const profile = d
      ? profiles.find((p) =>
          matchesSelector(p.selector, { namespace: d.namespace, labels: d.labels }),
        )
      : undefined
    const podShare = overheadShare(ctx.overhead, 'pod', { profileId: profile?.node.id })
    return {
      ...w,
      startS: profile ? CLUSTER_DEFAULTS.fargateStartS : w.startS,
      podCpuOverhead: podShare.cpuFraction,
      podMemoryOverheadMiB: podShare.memoryMb,
      placement: profile
        ? { kind: 'fargate', profileId: profile.node.id, subnets: profile.subnets.map((s) => s.id) }
        : { kind: 'nodes' },
    } satisfies WorkloadSpec
  })
}

function ecsService(ctx: ModelContext): ClusterParams {
  const node = ctx.node
  const cluster = ctx.index.parent(node.id)
  const launch = text(node.config, 'launchType', 'FARGATE') === 'EC2' ? 'EC2' : 'FARGATE'
  const units = num(node.config, 'cpu', 256)
  const memory = num(node.config, 'memoryMiB', 512)
  const cpuMillis = (units * 1000) / 1024
  const desired = Math.max(0, Math.floor(num(node.config, 'desiredCount', 2)))
  const metric = text(node.config, 'scalingMetric', 'none')
  const behavior = cluster ? ecsTaskBehavior(ctx.design, cluster.id, node.name) : undefined
  const startup = behavior?.startupSeconds ?? 0
  const healthy = behavior?.healthy ?? true

  // Behind a load balancer a task receives traffic only after its first passed health checks.
  const lbNode = ctx.upstream
    .map((u) => ctx.index.node(u.nodeId))
    .find((n): n is DesignNode => !!n && (n.type === 'alb' || n.type === 'nlb'))
  const threshold = lbNode ? Math.max(1, num(lbNode.config, 'healthyThreshold', 5)) : 0
  const interval = lbNode ? num(lbNode.config, 'healthCheckIntervalSeconds', 30) : 0
  const registration = threshold * interval

  const subnets = pickSubnets(
    { design: ctx.design, index: ctx.index },
    node,
    'private-first',
  ).subnets.map((s) => s.id)
  const pools: PoolSpec[] = []
  if (launch === 'EC2' && cluster) {
    const type = text(cluster.config, 'ec2InstanceType', 'm5.large')
    const spec = getInstanceType(type)
    if (spec) {
      const awsvpc = text(node.config, 'networkMode', 'awsvpc') === 'awsvpc'
      const agents = overheadShare(ctx.overhead, 'node')
      const clusterSubnets = pickSubnets(
        { design: ctx.design, index: ctx.index },
        cluster,
        'private-first',
      ).subnets.map((s) => s.id)
      pools.push({
        id: cluster.id,
        label: cluster.name || cluster.id,
        cpuMillis: spec.vcpu * 1000 * (1 - agents.cpuFraction),
        memoryMiB: Math.max(0, spec.memoryGiB * 1024 - ECS_AGENT_RESERVED_MIB - agents.memoryMb),
        // awsvpc: a task takes one network interface; the instance keeps one for itself.
        podCapacity: awsvpc ? Math.max(0, spec.maxEnis - 1) : 1000,
        subnets: clusterSubnets.length > 0 ? clusterSubnets : subnets,
        ipsFor: (pods) => 1 + (awsvpc ? pods : 0),
        min: num(cluster.config, 'ec2MinSize', 1),
        desired: num(cluster.config, 'ec2DesiredSize', 2),
        max: num(cluster.config, 'ec2MaxSize', 4),
      })
    }
  }
  const share = overheadShare(ctx.overhead, 'pod')
  const scaler =
    metric === 'cpu' || metric === 'memory'
      ? ({
          kind: 'target-tracking',
          metric,
          target: Math.max(0.01, num(node.config, 'targetValue', 60) / 100),
          min: num(node.config, 'minCount', 1),
          max: Math.max(num(node.config, 'minCount', 1), num(node.config, 'maxCount', 10)),
          periodS: 60,
          outPeriods: 3,
          inPeriods: 15,
          cooldownOutS: num(node.config, 'scaleOutCooldownSeconds', 60),
          cooldownInS: num(node.config, 'scaleInCooldownSeconds', 300),
        } as const)
      : undefined
  const workload: WorkloadSpec = {
    id: node.id,
    name: node.name || node.id,
    replicas: scaler ? Math.max(scaler.min, Math.min(scaler.max, desired)) : desired,
    cpuRequestMillis: cpuMillis,
    memoryRequestMiB: memory,
    podCpuOverhead: share.cpuFraction,
    podMemoryOverheadMiB: share.memoryMb,
    startS: launch === 'FARGATE' ? CLUSTER_DEFAULTS.fargateStartS : CLUSTER_DEFAULTS.ecsEc2StartS,
    // ECS has no readiness probe: the task is registered when it runs, and the load balancer
    // waits for its health checks before it sends traffic.
    readyAfterStartS: healthy ? startup : Number.POSITIVE_INFINITY,
    servesAfterStartS: healthy ? startup : Number.POSITIVE_INFINITY,
    registrationDelayS: registration,
    placement:
      launch === 'FARGATE' ? { kind: 'fargate', profileId: node.id, subnets } : { kind: 'nodes' },
    scaler,
    unit: 'task',
  }
  const autoscaler = {
    kind: 'none' as const,
    scanS: CLUSTER_DEFAULTS.scanS,
    launchS: CLUSTER_DEFAULTS.nodeLaunchS,
  }
  return {
    label: node.name || 'ECS service',
    pools,
    workloads: [workload],
    routes: [{ id: node.id, weight: 1, workloadIds: [node.id] }],
    autoscaler,
    subnetFree: subnetFreeOf(ctx, [...subnets, ...pools.flatMap((p) => p.subnets)]),
    faults: ctx.faults,
    nodeMonitorGraceS: 0,
    evictionS: 0,
    replaceDetectS: CLUSTER_DEFAULTS.replaceDetectS,
    nodeKind: 'instance',
    constants: [
      ...clusterConstants({
        hasHpa: false,
        hasTracking: !!scaler,
        autoscaler,
        startS: workload.startS,
      }),
      cite('ecs.task-size', 'Task CPU: 1,024 units are one vCPU', units, ECS_TASK_SIZE_DOC, {
        unit: 'CPU units',
      }),
      ...(registration > 0
        ? [
            cite(
              'ecs.registration',
              'Health checks before a task receives traffic (healthy threshold x interval)',
              registration,
              DOCS.albHealthChecks,
              {
                unit: 's',
                note: 'Defaults: 5 passed checks, 30 s apart.',
              },
            ),
          ]
        : []),
      ...overheadConstants(ctx.overhead),
    ],
  }
}

/** The ECS agent and the operating system keep some memory of a container instance (`assumed`). */
const ECS_AGENT_RESERVED_MIB = 256

function modelFor(type: string, make: (ctx: ModelContext) => ClusterParams): SimModel {
  return {
    type,
    role: 'compute',
    create(ctx): ModelInstance {
      return clusterInstance(new ScheduledCluster(make(ctx)))
    },
  }
}

const models: SimModel[] = [
  modelFor(CTR.eksCluster, eksCluster),
  modelFor(CTR.ecsService, ecsService),
]

export default models
