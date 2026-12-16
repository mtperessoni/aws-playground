import { z } from 'zod'
import type { ComponentDefinition, SettingField } from '@/core/catalog/types'
import { INSTANCE_TYPE_OPTIONS } from '@/modules/services/instanceTypes'
import { CTR } from './ids'

/**
 * The five container components of PRD-007. Config keys are a contract with the simulation,
 * Terraform export, templates and lessons: document every change in
 * docs/trds/TRD-007-container-clusters/README.md.
 *
 * Placement: `eks-cluster` and `ecs-cluster` sit in a VPC (a container each); node groups and
 * Fargate profiles sit in an EKS cluster, ECS services in an ECS cluster. Like the services module,
 * components that span subnets list them in `subnetIds` (node ids, or comma separated text because
 * the settings form has no node picker yet); empty means "chosen automatically".
 */

type ConfigSchema = ComponentDefinition['configSchema']

const idListSchema = z.union([z.array(z.string()), z.string()])

function schema(shape: z.ZodRawShape): ConfigSchema {
  return z.looseObject(shape) as unknown as ConfigSchema
}

const subnetIdsField = (help: string): SettingField => ({
  kind: 'text',
  key: 'subnetIds',
  label: 'Subnets',
  help,
  placeholder: 'automatic',
})

const NODE_SIZE = { width: 170, height: 72 }
const CLUSTER_SIZE = { width: 520, height: 300 }
const CLUSTER_MIN = { width: 300, height: 180 }

export const NODE_AUTOSCALERS = ['none', 'cluster-autoscaler', 'karpenter'] as const
export const LAUNCH_TYPES = ['FARGATE', 'EC2'] as const
export const CLUSTER_CAPACITY = ['FARGATE', 'EC2', 'BOTH'] as const
export const NETWORK_MODES = ['awsvpc', 'bridge', 'host', 'none'] as const
export const ECS_SCALING_METRICS = ['none', 'cpu', 'memory'] as const

const sizeOrder = (c: { minSize: number; desiredSize: number; maxSize: number }) =>
  c.minSize <= c.desiredSize && c.desiredSize <= c.maxSize

const eksCluster: ComponentDefinition = {
  id: CTR.eksCluster,
  category: 'containers',
  label: 'EKS cluster',
  aliases: ['kubernetes', 'k8s', 'eks', 'cluster', 'control plane'],
  summary:
    'A managed Kubernetes control plane in your VPC. Pods get VPC addresses; compute comes from node groups or Fargate profiles.',
  icon: CTR.eksCluster,
  container: true,
  defaultSize: CLUSTER_SIZE,
  minSize: CLUSTER_MIN,
  defaultConfig: {
    subnetIds: [],
    loadBalancerController: true,
    nodeAutoscaler: 'cluster-autoscaler',
    privateEndpointOnly: false,
  },
  configSchema: schema({
    subnetIds: idListSchema,
    loadBalancerController: z.boolean(),
    nodeAutoscaler: z.enum(NODE_AUTOSCALERS),
    privateEndpointOnly: z.boolean().optional(),
  }),
  settings: [
    subnetIdsField(
      'Subnets for the cluster network interfaces, in two AZs at least. Empty: every subnet of the VPC.',
    ),
    {
      kind: 'switch',
      key: 'loadBalancerController',
      label: 'AWS Load Balancer Controller',
      help: 'Creates an ALB for each Ingress and an NLB for Services that ask for one.',
    },
    {
      kind: 'select',
      key: 'nodeAutoscaler',
      label: 'Node autoscaler',
      options: [
        { value: 'none', label: 'None (fixed node count)' },
        { value: 'cluster-autoscaler', label: 'Cluster Autoscaler' },
        { value: 'karpenter', label: 'Karpenter' },
      ],
    },
    {
      kind: 'switch',
      key: 'privateEndpointOnly',
      label: 'Private API endpoint only',
      help: 'The Kubernetes API answers only inside the VPC. Off: it is also reachable from the internet, the EKS default.',
    },
  ],
  phase: 'next',
}

const eksNodeGroup: ComponentDefinition = {
  id: CTR.nodeGroup,
  category: 'containers',
  label: 'EKS managed node group',
  aliases: ['node group', 'nodes', 'worker nodes', 'managed nodes', 'ec2 nodes'],
  summary:
    'EC2 worker nodes that EKS creates and updates for you, spread over the subnets you pick. Each pod takes an IP from the node subnet.',
  icon: CTR.nodeGroup,
  container: false,
  defaultSize: NODE_SIZE,
  defaultConfig: {
    subnetIds: [],
    instanceType: 'm5.large',
    capacityType: 'on-demand',
    minSize: 1,
    desiredSize: 2,
    maxSize: 4,
  },
  configSchema: z
    .looseObject({
      subnetIds: idListSchema,
      instanceType: z.string().min(1),
      capacityType: z.enum(['on-demand', 'spot']),
      minSize: z.number().int().min(0),
      desiredSize: z.number().int().min(0),
      maxSize: z.number().int().min(1),
    })
    .refine(sizeOrder, {
      message: 'Desired size must be between the minimum and maximum size',
    }) as unknown as ConfigSchema,
  settings: [
    subnetIdsField(
      'Subnets the nodes spread over (one VPC). Empty: the private subnets of the VPC.',
    ),
    { kind: 'select', key: 'instanceType', label: 'Instance type', options: INSTANCE_TYPE_OPTIONS },
    {
      kind: 'select',
      key: 'capacityType',
      label: 'Capacity type',
      options: [
        { value: 'on-demand', label: 'On-Demand' },
        { value: 'spot', label: 'Spot' },
      ],
    },
    { kind: 'number', key: 'minSize', label: 'Minimum nodes', min: 0, step: 1 },
    { kind: 'number', key: 'desiredSize', label: 'Desired nodes', min: 0, step: 1 },
    { kind: 'number', key: 'maxSize', label: 'Maximum nodes', min: 1, step: 1 },
  ],
  phase: 'next',
}

const fargateProfile: ComponentDefinition = {
  id: CTR.fargateProfile,
  category: 'containers',
  label: 'Fargate profile',
  aliases: ['fargate', 'serverless pods', 'serverless nodes'],
  summary:
    'Tells EKS which pods run on Fargate, one microVM each, in private subnets. Pods that match its namespace and labels skip the node groups.',
  icon: CTR.fargateProfile,
  container: false,
  defaultSize: NODE_SIZE,
  defaultConfig: { subnetIds: [], namespace: 'default', labels: '' },
  configSchema: schema({
    subnetIds: idListSchema,
    namespace: z.string().min(1),
    labels: z.string(),
  }),
  settings: [
    subnetIdsField('Private subnets for the pods. Empty: the private subnets of the VPC.'),
    {
      kind: 'text',
      key: 'namespace',
      label: 'Namespace selector',
      help: 'Namespace of the pods to run on Fargate. * and ? are wildcards.',
      placeholder: 'default',
    },
    {
      kind: 'text',
      key: 'labels',
      label: 'Label selector',
      help: 'Optional key=value pairs separated by commas; a pod needs all of them.',
      placeholder: 'app=web',
    },
  ],
  phase: 'next',
}

const ecsCluster: ComponentDefinition = {
  id: CTR.ecsCluster,
  category: 'containers',
  label: 'ECS cluster',
  aliases: ['ecs', 'elastic container service', 'docker', 'cluster', 'containers'],
  summary:
    'A group of ECS services and tasks, run on Fargate, on EC2 container instances you manage, or both. Drawn in the VPC its tasks use.',
  icon: CTR.ecsCluster,
  container: true,
  defaultSize: CLUSTER_SIZE,
  minSize: CLUSTER_MIN,
  defaultConfig: {
    subnetIds: [],
    launchType: 'FARGATE',
    ec2InstanceType: 'm5.large',
    ec2MinSize: 1,
    ec2DesiredSize: 2,
    ec2MaxSize: 4,
  },
  configSchema: z
    .looseObject({
      subnetIds: idListSchema,
      launchType: z.enum(CLUSTER_CAPACITY),
      ec2InstanceType: z.string().min(1),
      ec2MinSize: z.number().int().min(0),
      ec2DesiredSize: z.number().int().min(0),
      ec2MaxSize: z.number().int().min(1),
    })
    .refine((c) => c.ec2MinSize <= c.ec2DesiredSize && c.ec2DesiredSize <= c.ec2MaxSize, {
      message: 'Desired instances must be between the minimum and maximum',
    }) as unknown as ConfigSchema,
  settings: [
    subnetIdsField(
      'Subnets of the EC2 container instances. Empty: the private subnets of the VPC.',
    ),
    {
      kind: 'select',
      key: 'launchType',
      label: 'Capacity',
      help: 'Fargate: AWS owns the servers. EC2: container instances that you size and patch.',
      options: [
        { value: 'FARGATE', label: 'Fargate' },
        { value: 'EC2', label: 'EC2 container instances' },
        { value: 'BOTH', label: 'Fargate and EC2' },
      ],
    },
    {
      kind: 'select',
      key: 'ec2InstanceType',
      label: 'Container instance type',
      options: INSTANCE_TYPE_OPTIONS,
      visibleWhen: (c) => c.launchType !== 'FARGATE',
    },
    {
      kind: 'number',
      key: 'ec2MinSize',
      label: 'Minimum instances',
      min: 0,
      step: 1,
      visibleWhen: (c) => c.launchType !== 'FARGATE',
    },
    {
      kind: 'number',
      key: 'ec2DesiredSize',
      label: 'Desired instances',
      min: 0,
      step: 1,
      visibleWhen: (c) => c.launchType !== 'FARGATE',
    },
    {
      kind: 'number',
      key: 'ec2MaxSize',
      label: 'Maximum instances',
      min: 1,
      step: 1,
      visibleWhen: (c) => c.launchType !== 'FARGATE',
    },
  ],
  phase: 'next',
}

const ecsService: ComponentDefinition = {
  id: CTR.ecsService,
  category: 'containers',
  label: 'ECS service',
  aliases: ['task', 'service', 'ecs task', 'fargate task', 'container service'],
  summary:
    'Keeps a number of identical tasks running in an ECS cluster. Fargate tasks need the awsvpc network mode and one subnet address each.',
  icon: CTR.ecsService,
  container: false,
  defaultSize: NODE_SIZE,
  defaultConfig: {
    launchType: 'FARGATE',
    networkMode: 'awsvpc',
    desiredCount: 2,
    cpu: 256,
    memoryMiB: 512,
    subnetIds: [],
    assignPublicIp: false,
    scalingMetric: 'cpu',
    targetValue: 60,
    minCount: 1,
    maxCount: 10,
    scaleOutCooldownSeconds: 60,
    scaleInCooldownSeconds: 300,
  },
  configSchema: z
    .looseObject({
      launchType: z.enum(LAUNCH_TYPES),
      networkMode: z.enum(NETWORK_MODES),
      desiredCount: z.number().int().min(0),
      cpu: z.number().int().min(1),
      memoryMiB: z.number().int().min(1),
      subnetIds: idListSchema,
      assignPublicIp: z.boolean(),
      scalingMetric: z.enum(ECS_SCALING_METRICS),
      targetValue: z.number().positive(),
      minCount: z.number().int().min(0),
      maxCount: z.number().int().min(1),
      scaleOutCooldownSeconds: z.number().int().min(0),
      scaleInCooldownSeconds: z.number().int().min(0),
    })
    .refine(
      (c) =>
        c.scalingMetric === 'none' ||
        (c.minCount <= c.desiredCount && c.desiredCount <= c.maxCount),
      { message: 'With scaling on, the desired count must be between the minimum and maximum' },
    ) as unknown as ConfigSchema,
  settings: [
    {
      kind: 'select',
      key: 'launchType',
      label: 'Launch type',
      options: [
        { value: 'FARGATE', label: 'Fargate' },
        { value: 'EC2', label: 'EC2' },
      ],
    },
    {
      kind: 'select',
      key: 'networkMode',
      label: 'Network mode',
      help: 'Fargate tasks must use awsvpc: every task gets its own network interface.',
      options: [
        { value: 'awsvpc', label: 'awsvpc' },
        { value: 'bridge', label: 'bridge' },
        { value: 'host', label: 'host' },
        { value: 'none', label: 'none' },
      ],
    },
    { kind: 'number', key: 'desiredCount', label: 'Desired tasks', min: 0, step: 1 },
    {
      kind: 'number',
      key: 'cpu',
      label: 'Task CPU',
      unit: 'units',
      help: 'Fargate takes 256, 512, 1024, 2048, 4096, 8192 or 16384.',
      min: 1,
      step: 1,
    },
    { kind: 'number', key: 'memoryMiB', label: 'Task memory', unit: 'MiB', min: 1, step: 1 },
    subnetIdsField(
      'Subnets of the task network interfaces (awsvpc). Empty: the private subnets of the VPC.',
    ),
    {
      kind: 'switch',
      key: 'assignPublicIp',
      label: 'Public IP for tasks',
      help: 'Only useful in a public subnet; a private subnet reaches the internet through a NAT gateway.',
    },
    {
      kind: 'select',
      key: 'scalingMetric',
      label: 'Service auto scaling',
      options: [
        { value: 'none', label: 'None (fixed count)' },
        { value: 'cpu', label: 'Target average CPU' },
        { value: 'memory', label: 'Target average memory' },
      ],
    },
    {
      kind: 'number',
      key: 'targetValue',
      label: 'Scaling target',
      unit: '%',
      min: 1,
      visibleWhen: (c) => c.scalingMetric !== 'none',
    },
    {
      kind: 'number',
      key: 'minCount',
      label: 'Minimum tasks',
      min: 0,
      step: 1,
      visibleWhen: (c) => c.scalingMetric !== 'none',
    },
    {
      kind: 'number',
      key: 'maxCount',
      label: 'Maximum tasks',
      min: 1,
      step: 1,
      visibleWhen: (c) => c.scalingMetric !== 'none',
    },
    {
      kind: 'number',
      key: 'scaleOutCooldownSeconds',
      label: 'Scale-out cooldown',
      unit: 's',
      min: 0,
      visibleWhen: (c) => c.scalingMetric !== 'none',
    },
    {
      kind: 'number',
      key: 'scaleInCooldownSeconds',
      label: 'Scale-in cooldown',
      unit: 's',
      min: 0,
      visibleWhen: (c) => c.scalingMetric !== 'none',
    },
  ],
  phase: 'next',
}

const components: ComponentDefinition[] = [
  eksCluster,
  eksNodeGroup,
  fargateProfile,
  ecsCluster,
  ecsService,
]

export default components

/** The default config of a component of this module (tests and examples build on it). */
export function defaultConfigOf(id: string): ComponentDefinition['defaultConfig'] {
  const def = components.find((c) => c.id === id)
  if (!def) throw new Error(`Unknown container component ${id}`)
  return def.defaultConfig
}
