import { designBuilder } from '@/core/design/builder'
import type { Design } from '@/core/design/schema'
import { asSmallExample } from '@/core/rules/practices'
import { CTR } from './ids'

/** A minimal valid design for one component, offered by the "Try it" button (PRD-005). */
export interface Example {
  componentId: string
  title: string
  build(): Design
}

type Builder = ReturnType<typeof designBuilder>

interface Network {
  vpc: string
  subnetA: string
  subnetB: string
}

/**
 * Region > VPC > two AZs > one private subnet each. Network config keys (`cidr`, `zone`) follow the
 * network module's contract (docs/trds/TRD-002-rules-engine/README.md).
 */
function network(b: Builder): Network {
  const region = b.node('region', { name: 'us-east-1' })
  const vpc = b.node('vpc', { parent: region, name: 'app-vpc', config: { cidr: '10.0.0.0/16' } })
  const azA = b.node('az', { parent: vpc, name: 'us-east-1a', config: { zone: 'a' } })
  const azB = b.node('az', { parent: vpc, name: 'us-east-1b', config: { zone: 'b' } })
  const subnetA = b.node('subnet', {
    parent: azA,
    name: 'private-a',
    config: { cidr: '10.0.1.0/24' },
  })
  const subnetB = b.node('subnet', {
    parent: azB,
    name: 'private-b',
    config: { cidr: '10.0.2.0/24' },
  })
  return { vpc, subnetA, subnetB }
}

function eksCluster(b: Builder, n: Network): string {
  return b.node(CTR.eksCluster, {
    parent: n.vpc,
    name: 'app-cluster',
    config: { subnetIds: [n.subnetA, n.subnetB] },
  })
}

const examples: Example[] = [
  {
    componentId: CTR.eksCluster,
    title: 'An EKS cluster whose Ingress creates an internal ALB',
    build() {
      const b = designBuilder('EKS cluster with an Ingress')
      const n = network(b)
      const cluster = eksCluster(b, n)
      b.node(CTR.nodeGroup, {
        parent: cluster,
        name: 'workers',
        config: { subnetIds: [n.subnetA, n.subnetB] },
      })
      b.extension('workloads', {
        deployments: [
          { id: 'web', name: 'web', clusterId: cluster, replicas: 3, labels: { app: 'web' } },
        ],
        services: [
          {
            id: 'web-svc',
            name: 'web',
            clusterId: cluster,
            type: 'ClusterIP',
            selector: { app: 'web' },
          },
        ],
        ingresses: [{ id: 'web-ing', name: 'web', clusterId: cluster, serviceIds: ['web-svc'] }],
      })
      return b.build()
    },
  },
  {
    componentId: CTR.nodeGroup,
    title: 'A managed node group of two nodes over two AZs',
    build() {
      const b = designBuilder('EKS managed node group')
      const n = network(b)
      const cluster = eksCluster(b, n)
      b.node(CTR.nodeGroup, {
        parent: cluster,
        name: 'workers',
        config: { subnetIds: [n.subnetA, n.subnetB], instanceType: 'm5.large', desiredSize: 2 },
      })
      return b.build()
    },
  },
  {
    componentId: CTR.fargateProfile,
    title: 'A Fargate profile that runs the default namespace in private subnets',
    build() {
      const b = designBuilder('EKS Fargate profile')
      const n = network(b)
      const cluster = eksCluster(b, n)
      b.node(CTR.fargateProfile, {
        parent: cluster,
        name: 'serverless',
        config: { subnetIds: [n.subnetA, n.subnetB], namespace: 'default' },
      })
      b.extension('workloads', {
        deployments: [
          { id: 'api', name: 'api', clusterId: cluster, replicas: 2, labels: { app: 'api' } },
        ],
      })
      return b.build()
    },
  },
  {
    componentId: CTR.ecsCluster,
    title: 'An ECS cluster on Fargate with one service',
    build() {
      const b = designBuilder('ECS cluster')
      const n = network(b)
      const cluster = b.node(CTR.ecsCluster, { parent: n.vpc, name: 'app-ecs' })
      b.node(CTR.ecsService, {
        parent: cluster,
        name: 'web',
        config: { subnetIds: [n.subnetA, n.subnetB] },
      })
      return b.build()
    },
  },
  {
    componentId: CTR.ecsCluster,
    title: 'An ECS cluster on EC2 container instances with a bridge-mode service',
    build() {
      const b = designBuilder('ECS cluster on EC2')
      const n = network(b)
      const cluster = b.node(CTR.ecsCluster, {
        parent: n.vpc,
        name: 'app-ecs-ec2',
        config: { launchType: 'EC2', subnetIds: [n.subnetA, n.subnetB] },
      })
      b.node(CTR.ecsService, {
        parent: cluster,
        name: 'web',
        config: { launchType: 'EC2', networkMode: 'bridge', cpu: 256, memoryMiB: 512 },
      })
      return b.build()
    },
  },
  {
    componentId: CTR.ecsService,
    title: 'An ECS Fargate service behind an internal ALB',
    build() {
      const b = designBuilder('ECS service behind an ALB')
      const n = network(b)
      const cluster = b.node(CTR.ecsCluster, { parent: n.vpc, name: 'app-ecs' })
      const service = b.node(CTR.ecsService, {
        parent: cluster,
        name: 'web',
        config: { subnetIds: [n.subnetA, n.subnetB], desiredCount: 2 },
      })
      const alb = b.node('alb', {
        parent: n.vpc,
        name: 'web-alb',
        config: { scheme: 'internal', subnetIds: [n.subnetA, n.subnetB] },
      })
      b.edge(alb, service)
      return b.build()
    },
  },
]

/** Examples open at the `essentials` best-practice level (`core/rules/practices.ts`). */
export default examples.map(asSmallExample)
