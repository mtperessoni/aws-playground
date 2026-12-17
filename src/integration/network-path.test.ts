/**
 * REQ-003.21 on REAL designs: a traffic connection the network stops is flagged before any run,
 * and the hint names the same hop and reason the simulation reports for it.
 */
import '@/core/bootstrap'
import { beforeAll, describe, expect, it } from 'vitest'
import { type DesignBuilder, designBuilder } from '@/core/design/builder'
import type { Design } from '@/core/design/schema'
import { evaluateDesign } from '@/core/rules/engine'
import type { Finding } from '@/core/rules/types'
import { runSimulation, withLoadProfile } from '@/core/sim'
import { discoverSimModels } from '@/core/sim/discover'
import { EDGE_TYPE } from '@/modules/network/model'

beforeAll(discoverSimModels)

const RULE = 'svc.conn.network-path'

interface Options {
  /** Draw a security group on the ALB that lets port 443 in from anywhere. */
  albSg?: boolean
  scheme?: 'internal' | 'internet-facing'
  /** The ALB's subnets are public (a route table sends 0.0.0.0/0 to the internet gateway). */
  publicSubnets?: boolean
  /** The web instance's group lets the ALB's group in on port 443. */
  webAllowsAlb?: boolean
  /** The port the ALB's group lets in (443 by default, the listener's). */
  albSgPort?: number
  /** A port drawn on the Route 53 -> ALB edge. */
  edgePort?: number
  /** What sends the requests to the ALB (Route 53 by default). */
  front?: 'route53' | 'private-zone' | 'clients' | 'api-gateway'
  /** Also draw web-1 -> ALB, an edge that closes a loop. */
  loop?: boolean
}

/**
 * The learner's design: Clients -> Route 53 -> ALB -> one instance, in a VPC with two subnets over
 * two AZs and an internet gateway.
 */
function design(o: Options = {}): { design: Design; ids: Record<string, string> } {
  const b: DesignBuilder = designBuilder('Route 53 to ALB')
  const region = b.node('region', { name: 'us-east-1' })
  const vpc = b.node('vpc', { parent: region, name: 'app-vpc', config: { cidr: '10.0.0.0/16' } })
  const igw = b.node('internet-gateway', { parent: vpc, name: 'igw' })
  const azA = b.node('az', { parent: vpc, name: 'us-east-1a', config: { zone: 'a' } })
  const azB = b.node('az', { parent: vpc, name: 'us-east-1b', config: { zone: 'b' } })
  const subA = b.node('subnet', { parent: azA, name: 'subnet-a', config: { cidr: '10.0.1.0/24' } })
  const subB = b.node('subnet', { parent: azB, name: 'subnet-b', config: { cidr: '10.0.2.0/24' } })
  if (o.publicSubnets ?? true) {
    const routes = b.node('route-table', {
      parent: vpc,
      name: 'public-routes',
      config: {
        main: false,
        routes: [
          { destination: 'local', target: 'local' },
          { destination: '0.0.0.0/0', target: igw },
        ],
      },
    })
    b.edge(subA, routes, { type: EDGE_TYPE.association })
    b.edge(subB, routes, { type: EDGE_TYPE.association })
  }
  const alb = b.node('alb', {
    parent: vpc,
    name: 'web-alb',
    config: { scheme: o.scheme ?? 'internet-facing', subnetIds: [subA, subB] },
  })
  const web = b.node('ec2', {
    parent: subA,
    name: 'web-1',
    config: { instanceType: 't3.micro' },
  })
  let albSg: string | undefined
  if (o.albSg) {
    albSg = b.node('security-group', {
      parent: vpc,
      name: 'alb-sg',
      config: {
        inbound: [
          {
            protocol: 'tcp',
            fromPort: o.albSgPort ?? 443,
            toPort: o.albSgPort ?? 443,
            cidr: '0.0.0.0/0',
          },
        ],
      },
    })
    b.edge(alb, albSg, { type: EDGE_TYPE.securityGroup })
  }
  if (o.webAllowsAlb && albSg) {
    const webSg = b.node('security-group', {
      parent: vpc,
      name: 'web-sg',
      config: {
        inbound: [{ protocol: 'tcp', fromPort: 443, toPort: 443, securityGroupId: albSg }],
      },
    })
    b.edge(web, webSg, { type: EDGE_TYPE.securityGroup })
  }
  const clients = b.node('clients', { name: 'Clients' })
  const front = o.front ?? 'route53'
  let toZone = ''
  let toAlb: string
  if (front === 'clients') {
    toAlb = b.edge(clients, alb)
  } else {
    const zone =
      front === 'api-gateway'
        ? b.node('api-gateway', { parent: region, name: 'api', config: { vpcLink: true } })
        : b.node('route53', {
            name: 'Route 53',
            ...(front === 'private-zone' ? { config: { zoneType: 'private' } } : {}),
          })
    toZone = b.edge(clients, zone)
    toAlb = b.edge(zone, alb, o.edgePort ? { config: { port: o.edgePort } } : {})
  }
  const toWeb = b.edge(alb, web)
  const back = o.loop ? b.edge(web, alb) : ''
  return {
    design: withLoadProfile(b.build(), { targetRps: 100, durationS: 10 }),
    ids: { alb, web, toZone, toAlb, toWeb, back },
  }
}

const hints = (d: Design): Finding[] => evaluateDesign(d).filter((f) => f.ruleId === RULE)
const onEdge = (d: Design, edgeId: string) => hints(d).filter((f) => f.edgeIds.includes(edgeId))

describe('REQ-003.21 a connection the network stops is flagged before a run', () => {
  it('an ALB with no security group: Route 53 -> ALB is flagged at the security group, as a warning', () => {
    const { design: d, ids } = design({ albSg: false })
    const [hint, ...rest] = onEdge(d, ids.toAlb as string)
    expect(rest).toEqual([])
    expect(hint?.severity).toBe('warn')
    expect(hint?.what.fallback).toContain('Blocked by the {{kind}} at {{hop}}')
    expect(hint?.what.params).toMatchObject({
      from: 'Route 53',
      to: 'web-alb',
      kind: 'security group',
    })
    expect(hint?.why?.fallback).toContain('no security group drawn')
  })

  it('the hint names the same hop and reason as the blocked hop of a run', () => {
    const { design: d, ids } = design({ albSg: false })
    const hint = onEdge(d, ids.toAlb as string)[0]
    const run = runSimulation(d, undefined, { noise: 'none', seed: 1 })
    const hop = run.blockedHops.find((h) => h.edgeId === ids.toAlb)
    expect(hop).toBeDefined()
    expect(hint?.why).toEqual(hop?.reason)
  })

  it('private subnets: Route 53 -> ALB is flagged at the route table', () => {
    const { design: d, ids } = design({ albSg: true, publicSubnets: false })
    const hint = onEdge(d, ids.toAlb as string)[0]
    expect(hint?.what.params).toMatchObject({ kind: 'route table' })
    expect(hint?.why?.fallback).toContain('private subnet')
  })

  it('an internal ALB behind a public Route 53 record is flagged as unreachable', () => {
    const { design: d, ids } = design({ albSg: true, scheme: 'internal' })
    const hint = onEdge(d, ids.toAlb as string)[0]
    expect(hint?.what.fallback).toContain('internal load balancer')
    expect(hint?.why?.fallback).toContain('internet-facing')
  })

  it('the next hop is judged too: a web instance whose group does not let the ALB in', () => {
    const { design: d, ids } = design({ albSg: true })
    expect(onEdge(d, ids.toAlb as string)).toEqual([])
    const hint = onEdge(d, ids.toWeb as string)[0]
    expect(hint?.what.params).toMatchObject({
      from: 'web-alb',
      to: 'web-1',
      kind: 'security group',
    })
  })

  it('a design whose requests get through has no hint', () => {
    const { design: d } = design({ albSg: true, webAllowsAlb: true })
    expect(hints(d)).toEqual([])
    expect(runSimulation(d, undefined, { noise: 'none', seed: 1 }).blockedHops).toEqual([])
  })

  it('the hint and the run give the same route table reason too', () => {
    const { design: d, ids } = design({ albSg: true, publicSubnets: false })
    const hint = onEdge(d, ids.toAlb as string)[0]
    const hop = runSimulation(d, undefined, { noise: 'none', seed: 1 }).blockedHops.find(
      (h) => h.edgeId === ids.toAlb,
    )
    expect(hint?.why).toEqual(hop?.reason)
  })

  it('asks for the listener port: a group open on another port is flagged', () => {
    const { design: d, ids } = design({ albSg: true, albSgPort: 80, webAllowsAlb: true })
    expect(onEdge(d, ids.toAlb as string)[0]?.why?.fallback).toContain('port 443')
  })

  it('a port drawn on the edge wins over the listener port', () => {
    const { design: d, ids } = design({ albSg: true, albSgPort: 80, edgePort: 80 })
    expect(onEdge(d, ids.toAlb as string)).toEqual([])
  })

  it('points "show me" at the hop that stops the requests', () => {
    const { design: d, ids } = design({ albSg: false })
    expect(onEdge(d, ids.toAlb as string)[0]?.focusNodeId).toBe(ids.alb)
  })
})

describe('REQ-003.21 what the hint leaves to other rules, or to nothing', () => {
  it('clients straight at an internal ALB: public-entry refuses it, no second hint', () => {
    const { design: d, ids } = design({ front: 'clients', scheme: 'internal' })
    const all = evaluateDesign(d).filter((f) => f.edgeIds.includes(ids.toAlb as string))
    expect(all.map((f) => f.ruleId)).toEqual(['svc.conn.public-entry'])
  })

  it('API Gateway through a VPC link: judged by the VPC link rule, not traced', () => {
    const { design: d, ids } = design({ front: 'api-gateway', scheme: 'internal' })
    expect(onEdge(d, ids.toAlb as string)).toEqual([])
  })

  it('behind a private hosted zone clients cannot resolve, nothing further is traced', () => {
    const { design: d, ids } = design({ front: 'private-zone', scheme: 'internal' })
    expect(onEdge(d, ids.toAlb as string)).toEqual([])
    const refused = evaluateDesign(d).filter((f) => f.edgeIds.includes(ids.toZone as string))
    expect(refused.map((f) => f.ruleId)).toEqual(['svc.conn.public-entry'])
  })

  it('an edge that closes a loop is ignored, as the run ignores it', () => {
    const { design: d, ids } = design({ albSg: false, loop: true })
    expect(onEdge(d, ids.back as string)).toEqual([])
    expect(onEdge(d, ids.toAlb as string)).toHaveLength(1)
  })
})
