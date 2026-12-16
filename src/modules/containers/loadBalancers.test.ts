import '@/core/bootstrap'
import { describe, expect, it } from 'vitest'
import { explain } from '@/core/i18n'
import type { Rule } from '@/core/rules/types'
import { inTreeLoadBalancerServices, loadBalancersFor, plannedDesign } from './loadBalancers'
import rules from './rules'
import { run, type Scene, scene, warns } from './testing'

const byId = (id: string): Rule => {
  const rule = rules.find((r) => r.id === id)
  if (!rule) throw new Error(`no rule ${id}`)
  return rule
}

function cluster(s: Scene, config: Record<string, unknown> = {}): string {
  return s.b.node('eks-cluster', {
    id: 'eks',
    parent: s.vpc,
    config: { subnetIds: [s.privA, s.privB], ...config } as never,
  })
}

/** A cluster with a node group and workloads given as the `workloads` extension. */
function withWorkloads(s: Scene, workloads: Record<string, unknown>, clusterConfig = {}) {
  const c = cluster(s, clusterConfig)
  s.b.node('eks-node-group', { parent: c, config: { subnetIds: [s.privA, s.privB] } })
  s.b.extension('workloads', workloads as never)
  return c
}

const web = { id: 'web', clusterId: 'eks', replicas: 2, labels: { app: 'web' } }
const webSvc = { id: 'web-svc', clusterId: 'eks', type: 'ClusterIP', selector: { app: 'web' } }

describe('REQ-007.4 the AWS Load Balancer Controller creates the load balancers of Ingresses and Services', () => {
  it('an Ingress creates an internal ALB across the private subnets of two AZs by default', () => {
    const s = scene()
    withWorkloads(s, {
      deployments: [web],
      services: [webSvc],
      ingresses: [{ id: 'ing', clusterId: 'eks', serviceIds: ['web-svc'] }],
    })
    const lbs = loadBalancersFor(s.b.build())
    expect(lbs).toHaveLength(1)
    expect(lbs[0]).toMatchObject({
      kind: 'alb',
      scheme: 'internal',
      subnetsFrom: 'discovery',
      targetType: 'instance',
      fargateTargets: false,
      clusterId: 'eks',
    })
    expect([...(lbs[0]?.subnetIds ?? [])].sort()).toEqual([s.privA, s.privB].sort())
  })

  it('the scheme annotation internet-facing moves the ALB to the public subnets', () => {
    const s = scene()
    withWorkloads(s, {
      ingresses: [
        {
          id: 'ing',
          clusterId: 'eks',
          annotations: { 'alb.ingress.kubernetes.io/scheme': 'internet-facing' },
        },
      ],
    })
    const [lb] = loadBalancersFor(s.b.build())
    expect(lb?.scheme).toBe('internet-facing')
    expect([...(lb?.subnetIds ?? [])].sort()).toEqual([s.pubA, s.pubB].sort())
  })

  it('a named scheme field wins over the annotation, and a bad value falls back to internal', () => {
    const s = scene()
    withWorkloads(s, {
      ingresses: [
        {
          id: 'a',
          clusterId: 'eks',
          scheme: 'internet-facing',
          annotations: { 'alb.ingress.kubernetes.io/scheme': 'internal' },
        },
        {
          id: 'b',
          clusterId: 'eks',
          annotations: { 'alb.ingress.kubernetes.io/scheme': 'public' },
        },
      ],
    })
    const lbs = loadBalancersFor(s.b.build())
    expect(lbs.map((l) => l.scheme)).toEqual(['internet-facing', 'internal'])
  })

  it('a subnets annotation overrides the discovery', () => {
    const s = scene()
    withWorkloads(s, {
      ingresses: [
        {
          id: 'ing',
          clusterId: 'eks',
          annotations: { 'alb.ingress.kubernetes.io/subnets': `${s.privA}, ${s.privB}` },
          scheme: 'internet-facing',
        },
      ],
    })
    const [lb] = loadBalancersFor(s.b.build())
    expect(lb?.subnetsFrom).toBe('annotation')
    expect(lb?.subnetIds).toEqual([s.privA, s.privB])
  })

  it('Ingresses of one group share one ALB', () => {
    const s = scene()
    withWorkloads(s, {
      ingresses: [
        { id: 'a', clusterId: 'eks', groupName: 'shared' },
        {
          id: 'b',
          clusterId: 'eks',
          annotations: { 'alb.ingress.kubernetes.io/group.name': 'shared' },
        },
        { id: 'c', clusterId: 'eks' },
      ],
    })
    const lbs = loadBalancersFor(s.b.build())
    expect(lbs).toHaveLength(2)
    expect(lbs.find((l) => l.sources.length === 2)?.sources.map((x) => x.id)).toEqual(['a', 'b'])
  })

  it('an Ingress of another class creates nothing', () => {
    const s = scene()
    withWorkloads(s, { ingresses: [{ id: 'ing', clusterId: 'eks', className: 'nginx' }] })
    expect(loadBalancersFor(s.b.build())).toEqual([])
  })

  it('a Service of type LoadBalancer creates an internal NLB, with or without the class the controller sets', () => {
    const s = scene()
    withWorkloads(s, {
      deployments: [web],
      services: [
        { id: 'plain', clusterId: 'eks', type: 'LoadBalancer', selector: { app: 'web' } },
        {
          id: 'classed',
          clusterId: 'eks',
          type: 'LoadBalancer',
          loadBalancerClass: 'service.k8s.aws/nlb',
        },
        {
          id: 'other',
          clusterId: 'eks',
          type: 'LoadBalancer',
          loadBalancerClass: 'example.com/lb',
        },
        { id: 'inside', clusterId: 'eks', type: 'ClusterIP' },
      ],
    })
    const design = s.b.build()
    const lbs = loadBalancersFor(design)
    expect(lbs.map((l) => l.sources[0]?.id)).toEqual(['classed', 'plain'])
    expect(lbs[1]).toMatchObject({ kind: 'nlb', scheme: 'internal', targetType: 'instance' })
    expect(inTreeLoadBalancerServices(design)).toEqual([])
  })

  it('the target type annotation picks IP targets, and the legacy nlb-ip type means IP targets', () => {
    const s = scene()
    withWorkloads(s, {
      services: [
        {
          id: 'a',
          clusterId: 'eks',
          type: 'LoadBalancer',
          annotations: {
            'service.beta.kubernetes.io/aws-load-balancer-type': 'external',
            'service.beta.kubernetes.io/aws-load-balancer-nlb-target-type': 'ip',
          },
        },
        {
          id: 'b',
          clusterId: 'eks',
          type: 'LoadBalancer',
          annotations: { 'service.beta.kubernetes.io/aws-load-balancer-type': 'external' },
        },
        {
          id: 'c',
          clusterId: 'eks',
          type: 'LoadBalancer',
          annotations: { 'service.beta.kubernetes.io/aws-load-balancer-type': 'nlb-ip' },
        },
      ],
    })
    const design = s.b.build()
    expect(loadBalancersFor(design).map((l) => [l.sources[0]?.id, l.targetType])).toEqual([
      ['a', 'ip'],
      ['b', 'instance'],
      ['c', 'ip'],
    ])
    expect(inTreeLoadBalancerServices(design)).toEqual([])
  })

  it('without the controller a Service of type LoadBalancer stays with the in-tree provider (a Classic Load Balancer) and warns', () => {
    const s = scene()
    withWorkloads(
      s,
      {
        services: [
          { id: 'svc', clusterId: 'eks', type: 'LoadBalancer' },
          {
            id: 'nlb',
            clusterId: 'eks',
            type: 'LoadBalancer',
            annotations: { 'service.beta.kubernetes.io/aws-load-balancer-type': 'nlb' },
          },
          { id: 'inside', clusterId: 'eks', type: 'ClusterIP' },
        ],
      },
      { loadBalancerController: false },
    )
    const design = s.b.build()
    expect(loadBalancersFor(design)).toEqual([])
    expect(inTreeLoadBalancerServices(design).map((x) => x.id)).toEqual(['svc'])
    const found = run(design, byId('ctr.lb.in-tree-service'))
    expect(warns(found)).toHaveLength(1)
    expect(explain(found[0]?.why as never)).toContain('Classic Load Balancer')
    const on = scene()
    withWorkloads(on, { services: [{ id: 'svc', clusterId: 'eks', type: 'LoadBalancer' }] })
    expect(run(on.b.build(), byId('ctr.lb.in-tree-service'))).toEqual([])
  })

  it('no controller, no load balancer: the plan is empty and a warning says why', () => {
    const s = scene()
    withWorkloads(
      s,
      { ingresses: [{ id: 'ing', clusterId: 'eks' }] },
      { loadBalancerController: false },
    )
    const design = s.b.build()
    expect(loadBalancersFor(design)).toEqual([])
    expect(warns(run(design, byId('ctr.lb.controller')))).toHaveLength(1)
    const ok = scene()
    withWorkloads(ok, { ingresses: [{ id: 'ing', clusterId: 'eks' }] })
    expect(run(ok.b.build(), byId('ctr.lb.controller'))).toEqual([])
  })

  it('ignores objects that point to a cluster that does not exist or are malformed', () => {
    const s = scene()
    withWorkloads(s, {
      deployments: [{ id: 'x' }, 'junk', { id: 'ok', clusterId: 'eks' }],
      ingresses: [{ id: 'ing', clusterId: 'ghost' }, null],
      services: 'not a list',
    })
    expect(loadBalancersFor(s.b.build())).toEqual([])
  })

  it('discovery skips subnets with fewer than 8 free addresses and takes one subnet per AZ', () => {
    // privA is a /28 with 11 usable addresses; four instances leave 7.
    const s = scene({ cidrA: '10.0.1.0/28' })
    for (let i = 0; i < 4; i++) s.b.node('ec2', { parent: s.privA })
    withWorkloads(s, { ingresses: [{ id: 'ing', clusterId: 'eks' }] })
    const [lb] = loadBalancersFor(s.b.build())
    expect(lb?.subnetIds).toEqual([s.privB])
  })

  it('discovery finds nothing when the VPC has no subnet of the wanted kind, and a warning says so', () => {
    const s = scene({ noPublic: true })
    withWorkloads(s, { ingresses: [{ id: 'ing', clusterId: 'eks', scheme: 'internet-facing' }] })
    const design = s.b.build()
    expect(loadBalancersFor(design)[0]?.subnetIds).toEqual([])
    expect(warns(run(design, byId('ctr.lb.subnets')))).toHaveLength(1)
    // Nothing to judge for the services rules in that case.
    expect(plannedDesign(design).design.nodes.some((n) => n.type === 'alb')).toBe(false)
  })

  it('pods on Fargate need IP targets: instance targets warn, IP targets do not', () => {
    const fargate = {
      deployments: [web],
      services: [webSvc],
      ingresses: [{ id: 'ing', clusterId: 'eks', serviceIds: ['web-svc'] }],
    }
    const bad = scene()
    const c = cluster(bad)
    bad.b.node('fargate-profile', { parent: c, config: { subnetIds: [bad.privA, bad.privB] } })
    bad.b.extension('workloads', fargate as never)
    const design = bad.b.build()
    expect(loadBalancersFor(design)[0]).toMatchObject({
      fargateTargets: true,
      targetType: 'instance',
    })
    expect(warns(run(design, byId('ctr.lb.fargate-ip-targets')))).toHaveLength(1)

    const good = scene()
    const c2 = cluster(good)
    good.b.node('fargate-profile', { parent: c2, config: { subnetIds: [good.privA, good.privB] } })
    good.b.extension('workloads', {
      ...fargate,
      ingresses: [{ id: 'ing', clusterId: 'eks', serviceIds: ['web-svc'], targetType: 'ip' }],
    } as never)
    const ok = good.b.build()
    expect(loadBalancersFor(ok)[0]).toMatchObject({ fargateTargets: true, targetType: 'ip' })
    expect(run(ok, byId('ctr.lb.fargate-ip-targets'))).toEqual([])
  })

  it('judges the planned load balancer with the services rules: an ALB needs subnets in two AZs', () => {
    const s = scene({ oneAz: true, noPublic: true })
    withWorkloads(s, { ingresses: [{ id: 'ing', clusterId: 'eks', name: 'web' }] })
    const found = run(s.b.build(), byId('ctr.lb.services-rules'))
    expect(found).toHaveLength(1)
    expect(found[0]?.severity).toBe('warn')
    expect(found[0]?.nodeIds).toContain('eks')
    expect(explain(found[0]?.what as never)).toContain('needs at least two')
    expect(explain(found[0]?.what as never)).toContain(
      'ALB the controller would create for ingress "web"',
    )
  })

  it('judges an internet-facing ALB that the subnets annotation puts in private subnets', () => {
    const s = scene()
    withWorkloads(s, {
      ingresses: [
        { id: 'ing', clusterId: 'eks', scheme: 'internet-facing', subnets: [s.privA, s.privB] },
      ],
    })
    const keys = run(s.b.build(), byId('ctr.lb.services-rules')).map((f) => f.what.key)
    expect(keys).toEqual(['ctr.lb.services-rules.svc.alb.public-subnets'])
  })

  it('passes the services rules for the default internal ALB and for an internet-facing one in public subnets', () => {
    for (const scheme of ['internal', 'internet-facing']) {
      const s = scene()
      withWorkloads(s, { ingresses: [{ id: 'ing', clusterId: 'eks', scheme }] })
      expect(run(s.b.build(), byId('ctr.lb.services-rules')), scheme).toEqual([])
    }
  })

  it('keeps the finding keys of the services rules stable while the learner edits unrelated settings', () => {
    const a = scene({ oneAz: true, noPublic: true })
    withWorkloads(a, { ingresses: [{ id: 'ing', clusterId: 'eks', name: 'one' }] })
    const b = scene({ oneAz: true, noPublic: true })
    withWorkloads(b, { ingresses: [{ id: 'ing', clusterId: 'eks', name: 'two' }] })
    const keys = (x: Scene) => run(x.b.build(), byId('ctr.lb.services-rules')).map((f) => f.key)
    expect(keys(a)).toEqual(keys(b))
  })
})

describe('REQ-007.4 REQ-008 the real workload editor data drives the load balancers', () => {
  it('reads the per-cluster shape that the workload editor writes', async () => {
    const { addObject } = await import('@/modules/workloads')
    const s = scene()
    const c = cluster(s)
    s.b.node('eks-node-group', { parent: c, config: { subnetIds: [s.privA, s.privB] } })
    let design = s.b.build()
    const step = (r: ReturnType<typeof addObject>) => {
      if (!r.ok) throw new Error(r.issues.map((i) => i.detail).join('; '))
      design = r.design
    }
    step(
      addObject(design, 'eks', 'deployment', {
        name: 'web',
        image: 'nginx:1.27',
        replicas: 2,
        labels: { app: 'web' },
      }),
    )
    step(
      addObject(design, 'eks', 'service', {
        name: 'web',
        selector: { app: 'web' },
        ports: [{ port: 80, targetPort: 80 }],
      }),
    )
    step(
      addObject(design, 'eks', 'ingress', {
        name: 'web',
        scheme: 'internet-facing',
        rules: [{ paths: [{ path: '/', serviceName: 'web', servicePort: 80 }] }],
      }),
    )
    step(
      addObject(design, 'eks', 'hpa', {
        name: 'web',
        targetDeployment: 'web',
        minReplicas: 2,
        maxReplicas: 8,
      }),
    )
    const [lb] = loadBalancersFor(design)
    expect(lb).toMatchObject({ kind: 'alb', scheme: 'internet-facing', clusterId: 'eks' })
    expect([...(lb?.subnetIds ?? [])].sort()).toEqual([s.pubA, s.pubB].sort())
    const { analyzeContainers } = await import('./analysis')
    const deployments = analyzeContainers(design).clusters[0]?.deployments
    expect(deployments?.[0]).toMatchObject({ name: 'web', maxReplicas: 8 })
  })
})
