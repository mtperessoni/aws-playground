import '@/core/bootstrap'
import { describe, expect, it } from 'vitest'
import { explain } from '@/core/i18n'
import { proposeConfig, proposePlacement } from '@/core/rules/proposals'
import { listRules } from '@/core/rules/registry'
import type { Rule } from '@/core/rules/types'
import rules from './rules'
import { blocks, fired, run, type Scene, scene, warns } from './testing'

const byId = (id: string): Rule => {
  const rule = rules.find((r) => r.id === id)
  if (!rule) throw new Error(`no rule ${id}`)
  return rule
}

/** Adds an EKS cluster over the private subnets (or the ones given) and returns its id. */
function eks(s: Scene, config: Record<string, unknown> = {}, parent = s.vpc): string {
  return s.b.node('eks-cluster', {
    id: 'eks',
    parent,
    name: 'app-cluster',
    config: { subnetIds: [s.privA, s.privB], ...config } as never,
  })
}

function nodeGroup(
  s: Scene,
  cluster: string,
  config: Record<string, unknown> = {},
  id = 'ng',
): string {
  return s.b.node('eks-node-group', {
    id,
    parent: cluster,
    name: id,
    config: { subnetIds: [s.privA, s.privB], ...config } as never,
  })
}

describe('module registration', () => {
  it('registers every rule with a doc URL, a REQ id and a lesson reference', () => {
    const registered = new Set(listRules().map((r) => r.id))
    for (const r of rules) {
      expect(registered.has(r.id), r.id).toBe(true)
      expect(r.id).toMatch(/^ctr\.[a-z]+\.[a-z0-9.-]+$/)
      expect(r.docUrl, r.id).toMatch(
        /^https:\/\/(docs\.aws\.amazon\.com|kubernetes-sigs\.github\.io)\//,
      )
      expect(r.req, r.id).toMatch(/^REQ-007\.\d+$/)
      expect(r.lesson?.lessonId, r.id).toBeTruthy()
    }
    expect(new Set(rules.map((r) => r.id)).size).toBe(rules.length)
  })
})

describe('REQ-007.1 EKS accepts only a VPC that meets the network requirements', () => {
  it('accepts a cluster in a VPC with subnets in two AZs', () => {
    const s = scene()
    eks(s)
    expect(run(s.b.build(), byId('ctr.eks.two-azs'))).toEqual([])
  })

  it('refuses a cluster whose subnets are all in one AZ', () => {
    const s = scene({ oneAz: true, noPublic: true })
    eks(s)
    const found = blocks(run(s.b.build(), byId('ctr.eks.two-azs')))
    expect(found).toHaveLength(1)
    expect(explain(found[0]?.what as never)).toContain('at least two')
  })

  it('refuses a cluster that lists a subnet of another VPC or one that does not exist', () => {
    const s = scene()
    const other = s.b.node('vpc', { id: 'vpc2', parent: s.region, config: { cidr: '10.1.0.0/16' } })
    const az = s.b.node('az', { id: 'az2', parent: other, config: { zone: 'a' } })
    const foreign = s.b.node('subnet', {
      id: 'foreign',
      parent: az,
      config: { cidr: '10.1.1.0/24' },
    })
    eks(s, { subnetIds: [s.privA, foreign, 'nope'] })
    const found = blocks(run(s.b.build(), byId('ctr.eks.two-azs')))
    expect(found.map((f) => f.what.key).sort()).toEqual([
      'ctr.eks.two-azs.unknown',
      'ctr.eks.two-azs.vpc',
    ])
  })

  it('refuses to place a cluster in a Region and accepts a VPC', () => {
    const s = scene()
    eks(s, {}, s.region)
    expect(blocks(run(s.b.build(), byId('ctr.eks.in-vpc')))).toHaveLength(1)
    const ok = scene()
    eks(ok)
    expect(run(ok.b.build(), byId('ctr.eks.in-vpc'))).toEqual([])
  })

  it('warns when the VPC has DNS hostnames or DNS resolution off, and not when both are on', () => {
    const off = scene({ vpcConfig: { enableDnsHostnames: false } })
    eks(off)
    const found = run(off.b.build(), byId('ctr.eks.vpc-dns'))
    expect(warns(found)).toHaveLength(1)
    expect(blocks(found)).toHaveLength(0)
    expect(explain(found[0]?.what as never)).toContain('DNS hostnames')

    const both = scene({ vpcConfig: { enableDnsHostnames: false, enableDnsSupport: false } })
    eks(both)
    expect(explain(run(both.b.build(), byId('ctr.eks.vpc-dns'))[0]?.what as never)).toContain(
      'and DNS resolution',
    )

    const on = scene()
    eks(on)
    expect(run(on.b.build(), byId('ctr.eks.vpc-dns'))).toEqual([])
  })

  it('refuses a cluster subnet with fewer than 6 free addresses and warns under 16', () => {
    // A /28 has 11 usable addresses; six instances leave 5.
    const tight = scene({ cidrA: '10.0.1.0/28' })
    eks(tight)
    for (let i = 0; i < 6; i++) tight.b.node('ec2', { parent: tight.privA })
    expect(blocks(run(tight.b.build(), byId('ctr.eks.subnet-addresses')))).toHaveLength(1)

    const small = scene({ cidrA: '10.0.1.0/28' })
    eks(small)
    const found = run(small.b.build(), byId('ctr.eks.subnet-addresses'))
    expect(blocks(found)).toHaveLength(0)
    expect(warns(found)).toHaveLength(1)

    const roomy = scene()
    eks(roomy)
    expect(run(roomy.b.build(), byId('ctr.eks.subnet-addresses'))).toEqual([])
  })

  it('warns about a cluster with no node group and no Fargate profile', () => {
    const s = scene()
    const cluster = eks(s)
    expect(warns(run(s.b.build(), byId('ctr.eks.compute')))).toHaveLength(1)
    nodeGroup(s, cluster)
    expect(run(s.b.build(), byId('ctr.eks.compute'))).toEqual([])
  })

  it('lets the palette drop a cluster on a two-AZ VPC and refuses it on a one-AZ VPC', () => {
    const ok = scene().b.build()
    expect(proposePlacement(ok, { type: 'eks-cluster', parentId: 'vpc' }).allowed).toBe(true)
    const one = scene({ oneAz: true, noPublic: true }).b.build()
    const verdict = proposePlacement(one, { type: 'eks-cluster', parentId: 'vpc' })
    expect(verdict.allowed).toBe(false)
    expect(verdict.blocking.map((f) => f.ruleId)).toContain('ctr.eks.two-azs')
  })
})

describe('REQ-007.2 node groups and Fargate profiles live in the subnets of the cluster VPC', () => {
  it('accepts a node group inside a cluster and refuses one placed in the VPC', () => {
    const s = scene()
    const cluster = eks(s)
    nodeGroup(s, cluster)
    expect(run(s.b.build(), byId('ctr.eks.nodegroup.in-cluster'))).toEqual([])
    const bad = scene()
    eks(bad)
    nodeGroup(bad, bad.vpc)
    expect(blocks(run(bad.b.build(), byId('ctr.eks.nodegroup.in-cluster')))).toHaveLength(1)
  })

  it('refuses a node group that lists a subnet of another VPC', () => {
    const s = scene()
    const cluster = eks(s)
    const other = s.b.node('vpc', { id: 'vpc2', parent: s.region, config: { cidr: '10.1.0.0/16' } })
    const az = s.b.node('az', { id: 'az2', parent: other, config: { zone: 'a' } })
    const foreign = s.b.node('subnet', {
      id: 'foreign',
      parent: az,
      config: { cidr: '10.1.1.0/24' },
    })
    nodeGroup(s, cluster, { subnetIds: [s.privA, foreign] })
    const found = blocks(run(s.b.build(), byId('ctr.eks.nodegroup.subnets')))
    expect(found).toHaveLength(1)
    expect(found[0]?.what.key).toBe('ctr.eks.nodegroup.subnets.vpc')
  })

  it('chooses the private subnets of the VPC when a node group lists none', () => {
    const s = scene()
    const cluster = eks(s)
    nodeGroup(s, cluster, { subnetIds: [] })
    const design = s.b.build()
    expect(
      run(design, [byId('ctr.eks.nodegroup.subnets'), byId('ctr.eks.nodegroup.public-subnet')]),
    ).toEqual([])
  })

  it('warns about a node group in a public subnet, and again when the subnet gives no public address', () => {
    const s = scene()
    const cluster = eks(s)
    nodeGroup(s, cluster, { subnetIds: [s.pubA, s.pubB] })
    const found = run(s.b.build(), byId('ctr.eks.nodegroup.public-subnet'))
    expect(blocks(found)).toHaveLength(0)
    expect(found.map((f) => f.what.key).sort()).toEqual([
      'ctr.eks.nodegroup.public-ip.what',
      'ctr.eks.nodegroup.public-ip.what',
      'ctr.eks.nodegroup.public-subnet.what',
    ])

    const auto = scene({ publicConfig: { autoAssignPublicIp: true } })
    const c2 = eks(auto)
    nodeGroup(auto, c2, { subnetIds: [auto.pubA, auto.pubB] })
    expect(
      run(auto.b.build(), byId('ctr.eks.nodegroup.public-subnet')).map((f) => f.what.key),
    ).toEqual(['ctr.eks.nodegroup.public-subnet.what'])
  })

  it('warns about an instance type the playground has no data for', () => {
    const s = scene()
    const cluster = eks(s)
    nodeGroup(s, cluster, { instanceType: 'x99.mega' })
    expect(warns(run(s.b.build(), byId('ctr.eks.nodegroup.instance-type')))).toHaveLength(1)
    const ok = scene()
    nodeGroup(ok, eks(ok))
    expect(run(ok.b.build(), byId('ctr.eks.nodegroup.instance-type'))).toEqual([])
  })

  it('refuses a Fargate profile in a public subnet and accepts private ones', () => {
    const s = scene()
    const cluster = eks(s)
    s.b.node('fargate-profile', { parent: cluster, config: { subnetIds: [s.privA, s.pubB] } })
    const bad = blocks(run(s.b.build(), byId('ctr.eks.fargate.private-only')))
    expect(bad).toHaveLength(1)
    expect(explain(bad[0]?.what as never)).toContain('public-b')

    const ok = scene()
    ok.b.node('fargate-profile', { parent: eks(ok), config: { subnetIds: [ok.privA, ok.privB] } })
    expect(
      run(ok.b.build(), [byId('ctr.eks.fargate.private-only'), byId('ctr.eks.fargate.subnets')]),
    ).toEqual([])
  })

  it('picks only private subnets when a Fargate profile lists none, and warns when there is none', () => {
    const s = scene()
    s.b.node('fargate-profile', { parent: eks(s), config: { subnetIds: [] } })
    expect(
      run(s.b.build(), [byId('ctr.eks.fargate.private-only'), byId('ctr.eks.fargate.subnets')]),
    ).toEqual([])

    const publicOnly = scene({ noPrivate: true })
    const cluster = publicOnly.b.node('eks-cluster', {
      parent: publicOnly.vpc,
      config: { subnetIds: [] },
    })
    publicOnly.b.node('fargate-profile', { parent: cluster, config: { subnetIds: [] } })
    const found = run(publicOnly.b.build(), byId('ctr.eks.fargate.subnets'))
    expect(warns(found)).toHaveLength(1)
    expect(blocks(found)).toHaveLength(0)
  })

  it('lets the palette drop a node group and a Fargate profile on a cluster', () => {
    const s = scene()
    eks(s)
    const design = s.b.build()
    expect(proposePlacement(design, { type: 'eks-node-group', parentId: 'eks' }).allowed).toBe(true)
    expect(proposePlacement(design, { type: 'fargate-profile', parentId: 'eks' }).allowed).toBe(
      true,
    )
    expect(proposePlacement(design, { type: 'eks-node-group', parentId: 'vpc' }).allowed).toBe(
      false,
    )
  })
})

describe('REQ-007.3 pod addresses as a design-level warning', () => {
  function withPods(
    s: Scene,
    replicas: number,
    opts: {
      nodes?: number
      type?: string
      hpaMax?: number
      groupConfig?: Record<string, unknown>
    } = {},
  ) {
    const cluster = eks(s)
    nodeGroup(s, cluster, {
      instanceType: opts.type ?? 'm5.large',
      desiredSize: opts.nodes ?? 2,
      minSize: 0,
      maxSize: Math.max(opts.nodes ?? 2, 4),
      ...(opts.groupConfig ?? {}),
    })
    s.b.extension('workloads', {
      deployments: [
        {
          id: 'web',
          clusterId: cluster,
          replicas,
          ...(opts.hpaMax ? { hpa: { maxReplicas: opts.hpaMax } } : {}),
          labels: { app: 'web' },
        },
      ],
    })
    return cluster
  }

  it('is silent when the pods fit', () => {
    const s = scene()
    withPods(s, 10)
    expect(run(s.b.build(), byId('ctr.eks.pods'))).toEqual([])
  })

  it('warns that pods stay Pending when two m5.large nodes (27 pods each) cannot hold 60', () => {
    const s = scene()
    withPods(s, 60)
    const found = run(s.b.build(), byId('ctr.eks.pods'))
    expect(blocks(found)).toHaveLength(0)
    expect(found).toHaveLength(1)
    expect(explain(found[0]?.what as never)).toContain('6 of 60 pod(s)')
    expect(explain(found[0]?.what as never)).toContain('hold 54 pods')
  })

  it('warns when the node subnets run out of addresses before the nodes run out of pod slots', () => {
    // Two /28 subnets (11 usable addresses each) hold 9 pods per m5.large node.
    const s = scene({ cidrA: '10.0.1.0/28', cidrB: '10.0.2.0/28' })
    withPods(s, 25)
    const found = run(s.b.build(), byId('ctr.eks.pods'))
    expect(found).toHaveLength(1)
    expect(found[0]?.what.key).toBe('ctr.eks.pods.subnet-ips')
    expect(explain(found[0]?.what as never)).toContain('7 pod(s)')
  })

  it('warns when a node cannot start because its subnet has no address left', () => {
    const s = scene({ cidrA: '10.0.1.0/28' })
    for (let i = 0; i < 11; i++) s.b.node('ec2', { parent: s.privA })
    withPods(s, 4)
    const keys = run(s.b.build(), byId('ctr.eks.pods')).map((f) => f.what.key)
    expect(keys).toContain('ctr.eks.pods.node-ip')
  })

  it('looks at the peak too: an HPA that can reach 200 pods overflows nodes that hold 54', () => {
    const s = scene()
    withPods(s, 5, { hpaMax: 200, groupConfig: { maxSize: 2 } })
    const found = run(s.b.build(), byId('ctr.eks.pods'))
    expect(found.map((f) => f.what.key)).toEqual(['ctr.eks.pods.node-cap'])
    expect(explain(found[0]?.what as never)).toContain('At peak')
  })

  it('says so when pods need nodes and the cluster has none', () => {
    const s = scene()
    const cluster = eks(s)
    s.b.extension('workloads', { deployments: [{ id: 'web', clusterId: cluster, replicas: 3 }] })
    expect(run(s.b.build(), byId('ctr.eks.pods')).map((f) => f.what.key)).toEqual([
      'ctr.eks.pods.no-nodes',
    ])
  })

  it('sends pods that match a Fargate profile to Fargate, so nodes are not needed', () => {
    const s = scene()
    const cluster = eks(s)
    s.b.node('fargate-profile', {
      parent: cluster,
      config: { subnetIds: [s.privA, s.privB], namespace: 'default' },
    })
    s.b.extension('workloads', { deployments: [{ id: 'web', clusterId: cluster, replicas: 5 }] })
    expect(run(s.b.build(), byId('ctr.eks.pods'))).toEqual([])
  })

  it('warns when Fargate subnets run out of addresses', () => {
    const s = scene({ cidrA: '10.0.1.0/28', cidrB: '10.0.2.0/28' })
    const cluster = eks(s)
    s.b.node('fargate-profile', { parent: cluster, config: { subnetIds: [s.privA, s.privB] } })
    s.b.extension('workloads', { deployments: [{ id: 'web', clusterId: cluster, replicas: 30 }] })
    const found = run(s.b.build(), byId('ctr.eks.pods'))
    expect(found.map((f) => f.what.key)).toEqual(['ctr.eks.pods.fargate-ips'])
    expect(explain(found[0]?.what as never)).toContain('8 pod(s)')
  })

  it('keeps finding keys free of what the learner types, so editing replicas is not a new violation', () => {
    const a = scene()
    withPods(a, 60)
    const b = scene()
    withPods(b, 90)
    const keys = (s: Scene) => run(s.b.build(), byId('ctr.eks.pods')).map((f) => f.key)
    expect(keys(a)).toEqual(keys(b))
  })
})

describe('REQ-007.5 ECS accepts the EC2 and Fargate launch types and needs awsvpc for Fargate', () => {
  function ecs(
    s: Scene,
    serviceConfig: Record<string, unknown> = {},
    clusterConfig: Record<string, unknown> = {},
  ) {
    const cluster = s.b.node('ecs-cluster', {
      id: 'ecs',
      parent: s.vpc,
      config: clusterConfig as never,
    })
    const svc = s.b.node('ecs-service', {
      id: 'svc',
      parent: cluster,
      name: 'web',
      config: { subnetIds: [s.privA, s.privB], ...serviceConfig } as never,
    })
    return { cluster, svc }
  }

  it('accepts a Fargate service in awsvpc mode', () => {
    const s = scene()
    ecs(s)
    expect(run(s.b.build(), byId('ctr.ecs.fargate-awsvpc'))).toEqual([])
  })

  it('refuses a Fargate service in bridge mode (and host and none)', () => {
    for (const mode of ['bridge', 'host', 'none']) {
      const s = scene()
      ecs(s, { networkMode: mode })
      const found = blocks(run(s.b.build(), byId('ctr.ecs.fargate-awsvpc')))
      expect(found, mode).toHaveLength(1)
      expect(explain(found[0]?.what as never)).toContain(mode)
    }
  })

  it('accepts bridge mode on the EC2 launch type', () => {
    const s = scene()
    ecs(s, { launchType: 'EC2', networkMode: 'bridge' }, { launchType: 'BOTH' })
    expect(run(s.b.build(), [byId('ctr.ecs.fargate-awsvpc'), byId('ctr.ecs.capacity')])).toEqual([])
  })

  it('refuses the switch to bridge mode on a Fargate service when the learner edits it', () => {
    const s = scene()
    ecs(s)
    const design = s.b.build()
    expect(proposeConfig(design, 'svc', { networkMode: 'bridge' }).allowed).toBe(false)
    expect(proposeConfig(design, 'svc', { launchType: 'EC2', networkMode: 'bridge' }).allowed).toBe(
      true,
    )
  })

  it('refuses a CPU and memory pair Fargate does not offer', () => {
    const s = scene()
    ecs(s, { cpu: 256, memoryMiB: 4096 })
    const found = blocks(run(s.b.build(), byId('ctr.ecs.fargate-size')))
    expect(found).toHaveLength(1)
    expect(explain(found[0]?.why as never)).toContain('256 CPU units take 512 to 2048 MiB')
    const ok = scene()
    ecs(ok, { cpu: 1024, memoryMiB: 4096 })
    expect(run(ok.b.build(), byId('ctr.ecs.fargate-size'))).toEqual([])
    const ec2 = scene()
    ecs(
      ec2,
      { launchType: 'EC2', networkMode: 'bridge', cpu: 100, memoryMiB: 300 },
      { launchType: 'BOTH' },
    )
    expect(run(ec2.b.build(), byId('ctr.ecs.fargate-size'))).toEqual([])
  })

  it('warns when the EC2 launch type has no EC2 capacity, and when a Fargate service sits in an EC2-only cluster', () => {
    const s = scene()
    ecs(s, { launchType: 'EC2', networkMode: 'bridge' })
    expect(warns(run(s.b.build(), byId('ctr.ecs.capacity')))).toHaveLength(1)
    const only = scene()
    ecs(only, {}, { launchType: 'EC2' })
    expect(run(only.b.build(), byId('ctr.ecs.capacity')).map((f) => f.what.key)).toEqual([
      'ctr.ecs.capacity.fargate',
    ])
    const both = scene()
    ecs(both, {}, { launchType: 'BOTH' })
    expect(run(both.b.build(), byId('ctr.ecs.capacity'))).toEqual([])
  })

  it('refuses awsvpc subnets of another VPC and ignores subnets in bridge mode', () => {
    const s = scene()
    const other = s.b.node('vpc', { id: 'vpc2', parent: s.region, config: { cidr: '10.1.0.0/16' } })
    const az = s.b.node('az', { id: 'az2', parent: other, config: { zone: 'a' } })
    const foreign = s.b.node('subnet', {
      id: 'foreign',
      parent: az,
      config: { cidr: '10.1.1.0/24' },
    })
    ecs(s, { subnetIds: [s.privA, foreign] })
    expect(blocks(run(s.b.build(), byId('ctr.ecs.subnets')))).toHaveLength(1)

    const bridge = scene()
    ecs(
      bridge,
      { launchType: 'EC2', networkMode: 'bridge', subnetIds: ['nope'] },
      { launchType: 'BOTH' },
    )
    expect(run(bridge.b.build(), byId('ctr.ecs.subnets'))).toEqual([])
  })

  it('refuses an ECS service outside a cluster and a cluster outside a VPC', () => {
    const s = scene()
    s.b.node('ecs-service', { parent: s.vpc })
    s.b.node('ecs-cluster', { parent: s.region })
    const found = blocks(
      run(s.b.build(), [byId('ctr.ecs.in-vpc'), byId('ctr.ecs.service.in-cluster')]),
    )
    expect(found.map((f) => f.ruleId).sort()).toEqual([
      'ctr.ecs.in-vpc',
      'ctr.ecs.service.in-cluster',
    ])
  })

  it('warns about a Fargate service in public subnets with no public IP, and about a public IP in a private subnet', () => {
    const pub = scene()
    ecs(pub, { subnetIds: [pub.pubA, pub.pubB] })
    expect(run(pub.b.build(), byId('ctr.ecs.public-ip')).map((f) => f.what.key)).toEqual([
      'ctr.ecs.public-ip.missing',
    ])
    const fixed = scene()
    ecs(fixed, { subnetIds: [fixed.pubA, fixed.pubB], assignPublicIp: true })
    expect(run(fixed.b.build(), byId('ctr.ecs.public-ip'))).toEqual([])
    const useless = scene()
    ecs(useless, { assignPublicIp: true })
    expect(run(useless.b.build(), byId('ctr.ecs.public-ip')).map((f) => f.what.key)).toEqual([
      'ctr.ecs.public-ip.useless',
    ])
  })

  it('warns when awsvpc tasks need more addresses than the subnet has', () => {
    const s = scene({ cidrA: '10.0.1.0/28', cidrB: '10.0.2.0/28' })
    ecs(s, { desiredCount: 30, scalingMetric: 'none' })
    const found = run(s.b.build(), byId('ctr.ecs.subnet-addresses'))
    expect(found.length).toBeGreaterThan(0)
    expect(blocks(found)).toHaveLength(0)
    const ok = scene()
    ecs(ok, { desiredCount: 30, scalingMetric: 'none' })
    expect(run(ok.b.build(), byId('ctr.ecs.subnet-addresses'))).toEqual([])
  })

  it('warns about a container instance type the playground has no data for', () => {
    const s = scene()
    ecs(s, {}, { launchType: 'EC2', ec2InstanceType: 'x99.mega' })
    expect(warns(run(s.b.build(), byId('ctr.ecs.instance-type')))).toHaveLength(1)
  })
})

describe('rules about what may be drawn', () => {
  it('refuses a line between two container components and between one and a boundary', () => {
    const s = scene()
    const cluster = eks(s)
    const ng = nodeGroup(s, cluster)
    s.b.edge(cluster, ng)
    s.b.edge(cluster, s.vpc)
    const found = blocks(run(s.b.build(), byId('ctr.conn.pair')))
    expect(found).toHaveLength(2)
  })

  it('leaves a line to a security group to the network module', () => {
    const s = scene()
    const cluster = eks(s)
    const sg = s.b.node('security-group', { parent: s.vpc })
    s.b.edge(cluster, sg, { type: 'security-group' })
    expect(run(s.b.build(), byId('ctr.conn.pair'))).toEqual([])
  })

  it('warns when a load balancer and its container targets are in different VPCs', () => {
    const s = scene()
    const other = s.b.node('vpc', { id: 'vpc2', parent: s.region, config: { cidr: '10.1.0.0/16' } })
    const alb = s.b.node('alb', { parent: other })
    const cluster = eks(s)
    s.b.edge(alb, cluster)
    expect(warns(run(s.b.build(), byId('ctr.conn.same-vpc')))).toHaveLength(1)
  })

  it('every registered rule runs on a full design without throwing', () => {
    const s = scene()
    const cluster = eks(s)
    nodeGroup(s, cluster)
    expect(fired(s.b.build())).toBeInstanceOf(Array)
  })
})
