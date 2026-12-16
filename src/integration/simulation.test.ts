/**
 * The PRD-004 golden scenarios and the entry-point and path rules on REAL designs: built with
 * `designBuilder` from the real components, run through the real bootstrap (components, rules, the
 * network module's `canReach`) and the real simulation models of the services and clients modules.
 */
import '@/core/bootstrap'
import { beforeAll, describe, expect, it } from 'vitest'
import { type DesignBuilder, designBuilder } from '@/core/design/builder'
import type { Design } from '@/core/design/schema'
import type { JsonObject } from '@/core/json'
import { evaluateDesign } from '@/core/rules/engine'
import {
  analyze,
  checkRunnable,
  runSimulation,
  SimulationRefused,
  withLoadProfile,
} from '@/core/sim'
import { discoverSimModels } from '@/core/sim/discover'
import { EDGE_TYPE } from '@/modules/network/model'

beforeAll(discoverSimModels)

const opts = { noise: 'none' as const, seed: 1 }

interface Net {
  region: string
  vpc: string
  igw: string
  pubA: string
  pubB: string
  privA: string
  privB: string
}

function allowAll443(b: DesignBuilder, vpc: string, name: string, port = 443, from?: string) {
  return b.node('security-group', {
    parent: vpc,
    name,
    config: {
      inbound: [
        from
          ? { protocol: 'tcp', fromPort: port, toPort: port, securityGroupId: from }
          : { protocol: 'tcp', fromPort: port, toPort: port, cidr: '0.0.0.0/0' },
      ],
    },
  })
}

/** Region > VPC with an internet gateway, two public and two private subnets over two AZs. */
function network(b: DesignBuilder): Net {
  const region = b.node('region', { name: 'us-east-1' })
  const vpc = b.node('vpc', { parent: region, name: 'app-vpc', config: { cidr: '10.0.0.0/16' } })
  const igw = b.node('internet-gateway', { parent: vpc, name: 'igw' })
  const azA = b.node('az', { parent: vpc, name: 'us-east-1a', config: { zone: 'a' } })
  const azB = b.node('az', { parent: vpc, name: 'us-east-1b', config: { zone: 'b' } })
  const sub = (az: string, name: string, cidr: string) =>
    b.node('subnet', { parent: az, name, config: { cidr } })
  const pubA = sub(azA, 'public-a', '10.0.1.0/24')
  const pubB = sub(azB, 'public-b', '10.0.2.0/24')
  const privA = sub(azA, 'private-a', '10.0.11.0/24')
  const privB = sub(azB, 'private-b', '10.0.12.0/24')
  const publicRoutes = b.node('route-table', {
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
  b.edge(pubA, publicRoutes, { type: EDGE_TYPE.association })
  b.edge(pubB, publicRoutes, { type: EDGE_TYPE.association })
  return { region, vpc, igw, pubA, pubB, privA, privB }
}

function profile(over: object = {}) {
  return {
    shape: 'ramp' as const,
    targetRps: 1_000_000,
    rampS: 60,
    durationS: 120,
    work: { cpuMs: 20 },
    ...over,
  }
}

/** Golden 1: clients -> one t3.micro with a public IP in a public subnet. */
function singleEc2(opts2: { publicIp?: boolean; subnet?: 'pub' | 'priv' } = {}): Design {
  const b = designBuilder('Single EC2')
  const n = network(b)
  const sg = allowAll443(b, n.vpc, 'web-sg')
  const web = b.node('ec2', {
    parent: opts2.subnet === 'priv' ? n.privA : n.pubA,
    name: 'web',
    config: { instanceType: 't3.micro', associatePublicIp: opts2.publicIp ?? true },
  })
  b.edge(web, sg, { type: EDGE_TYPE.securityGroup })
  const clients = b.node('clients', { name: 'users' })
  b.edge(clients, web)
  return withLoadProfile(b.build(), profile())
}

/** Golden 2: clients -> ALB -> Auto Scaling group -> RDS. */
function albAsgRds(albIngressPort = 443): Design {
  const b = designBuilder('ALB, ASG and RDS')
  const n = network(b)
  const albSg = allowAll443(b, n.vpc, 'alb-sg', albIngressPort)
  const appSg = allowAll443(b, n.vpc, 'app-sg', 80, albSg)
  const dbSg = allowAll443(b, n.vpc, 'db-sg', 5432, appSg)
  const alb = b.node('alb', {
    parent: n.vpc,
    name: 'web-alb',
    config: { scheme: 'internet-facing', subnetIds: [n.pubA, n.pubB] },
  })
  const asg = b.node('auto-scaling-group', {
    parent: n.vpc,
    name: 'web-fleet',
    config: {
      subnetIds: [n.privA, n.privB],
      instanceType: 'c5.xlarge',
      minSize: 50,
      maxSize: 50,
      desiredCapacity: 50,
      scalingMetric: 'none',
    },
  })
  const db = b.node('rds', {
    parent: n.privA,
    name: 'orders-db',
    config: { engine: 'postgres', instanceClass: 'db.t3.micro', subnetIds: [n.privA, n.privB] },
  })
  b.edge(alb, albSg, { type: EDGE_TYPE.securityGroup })
  b.edge(asg, appSg, { type: EDGE_TYPE.securityGroup })
  b.edge(db, dbSg, { type: EDGE_TYPE.securityGroup })
  const clients = b.node('clients', { name: 'users' })
  b.edge(clients, alb)
  b.edge(alb, asg)
  b.edge(asg, db)
  return withLoadProfile(
    b.build(),
    profile({ work: { cpuMs: 2, dbQueries: 1, dbQueryMs: 5, readRatio: 0.8 } }),
  )
}

/** Golden 3: clients -> API Gateway -> Lambda. */
function apiGatewayLambda(): Design {
  const b = designBuilder('API Gateway and Lambda')
  const region = b.node('region', { name: 'us-east-1' })
  const api = b.node('api-gateway', { parent: region, name: 'public-api' })
  const fn = b.node('lambda', { parent: region, name: 'handler', config: { memoryMb: 1769 } })
  const clients = b.node('clients', { name: 'users' })
  b.edge(clients, api)
  b.edge(api, fn)
  return withLoadProfile(
    b.build(),
    profile({ shape: 'constant', durationS: 60, work: { cpuMs: 20 } }),
  )
}

function blocking(design: Design) {
  return evaluateDesign(design).filter((f) => f.severity === 'block')
}

describe('the designs are valid for the real rules', () => {
  it.each([
    ['single EC2', singleEc2],
    ['ALB + ASG + RDS', albAsgRds],
    ['API Gateway + Lambda', apiGatewayLambda],
  ] as const)('%s has no blocking finding', (_name, build) => {
    expect(blocking(build()).map((f) => `${f.ruleId}: ${f.what.fallback}`)).toEqual([])
  })
})

describe('golden scenarios on real components', () => {
  it('REQ-004.5 single t3.micro at 1M req/s saturates CPU and requests time out', () => {
    const design = singleEc2()
    expect(checkRunnable(design)).toEqual({ ok: true, problems: [] })
    const r = runSimulation(design, undefined, opts)
    const web = Object.values(r.nodes).find((n) => n.type === 'ec2')
    expect(web?.capacity[5]).toBeCloseTo(100, 6)
    for (let i = 1; i < r.ticks; i++) expect(web?.served[i] ?? 0).toBeLessThanOrEqual(100 + 1e-6)
    expect(Math.max(...(web?.errors.timeout ?? []))).toBeGreaterThan(500_000)
    const f = analyze(r).firstFailure
    expect(f?.nodeType).toBe('ec2')
    expect(f?.summary).toContain('CPU at 100 %')
    expect(f?.summary).toContain('queue grew')
    expect(f?.summary).toContain('timed out')
    // the t3.micro numbers come from the services instance table, with its doc page
    const hit = r.assumptions.find((a) => a.id === 'ec2.network')
    expect(hit?.assumed).toBe(false)
    expect(hit?.value).toBe(0.064)
  })

  it('REQ-004.13 ALB + ASG + RDS moves the first failure to the RDS connections', () => {
    const design = albAsgRds()
    expect(checkRunnable(design).ok).toBe(true)
    const r = runSimulation(design, undefined, opts)
    const f = analyze(r).firstFailure
    expect(f?.nodeType).toBe('rds')
    expect(f?.limitId).toBe('max-connections')
    expect(f?.metric.label).toBe('connections')
    expect(f?.metric.limitValue).toBe(80) // postgres, db.t3.micro
    const asg = Object.values(r.nodes).find((n) => n.type === 'auto-scaling-group')
    const alb = Object.values(r.nodes).find((n) => n.type === 'alb')
    expect(asg?.state[f?.tick ?? 0]).toBe('healthy')
    expect(alb?.state[f?.tick ?? 0]).toBe('healthy')
    // every hop is allowed by the real network rules
    expect(r.blockedHops).toEqual([])
  })

  it('REQ-004.6 REQ-004.17 API Gateway + Lambda serves at most 10,000 req/s and throttles the rest', () => {
    const r = runSimulation(apiGatewayLambda(), undefined, opts)
    for (const served of r.totals.served) expect(served).toBeLessThanOrEqual(10_000 + 1e-6)
    expect(r.totals.served[30]).toBeCloseTo(10_000, 6)
    expect(r.totals.errors.throttle[30]).toBeCloseTo(990_000, 3)
    const f = analyze(r).firstFailure
    expect(f?.nodeType).toBe('api-gateway')
    expect(f?.cause).toBe('throttle')
    expect(f?.metric.limitValue).toBe(10_000)
  })
})

describe('entry point and path rules on real designs', () => {
  it('REQ-004.2 an instance with a public IP in a private subnet is refused with the reason', () => {
    const design = singleEc2({ subnet: 'priv' })
    const check = checkRunnable(design)
    expect(check.ok).toBe(false)
    expect(check.problems[0]?.code).toBe('no-entry-point')
    expect(check.problems[0]?.what.fallback).toContain('private subnet')
    expect(() => runSimulation(design, undefined, opts)).toThrow(SimulationRefused)
  })

  it('REQ-004.2 an instance in a public subnet without a public IP is refused', () => {
    const check = checkRunnable(singleEc2({ publicIp: false }))
    expect(check.ok).toBe(false)
    expect(check.problems[0]?.what.fallback).toContain('no public IP')
  })

  it('REQ-004.2 an internal ALB is refused', () => {
    const design = albAsgRds()
    const internal: Design = {
      ...design,
      nodes: design.nodes.map((n) =>
        n.type === 'alb' ? { ...n, config: { ...n.config, scheme: 'internal' } as JsonObject } : n,
      ),
    }
    const check = checkRunnable(internal)
    expect(check.ok).toBe(false)
    expect(check.problems[0]?.what.fallback).toContain('internal load balancer')
  })

  it('REQ-004.3 a security group that does not allow port 443 fails every request, naming it', () => {
    // the ALB listens on 443 (default) but its group only lets port 80 in
    const design = albAsgRds(80)
    const r = runSimulation(design, undefined, opts)
    expect(r.blockedHops).toHaveLength(1)
    expect(r.blockedHops[0]?.via?.kind).toBe('security-group')
    expect(r.blockedHops[0]?.reason.fallback.toLowerCase()).toContain('security group')
    for (let i = 0; i < r.ticks; i++) {
      expect(r.totals.served[i]).toBe(0)
      expect(r.totals.errors.blocked[i]).toBeCloseTo(r.totals.offered[i] ?? 0, 6)
    }
    const f = analyze(r).firstFailure
    expect(f?.cause).toBe('blocked')
    expect(f?.summary.toLowerCase()).toContain('security group')
    expect(f?.nodeType).toBe('alb')
  })

  it('REQ-004.3 the same design with port 443 open passes the security group', () => {
    const r = runSimulation(albAsgRds(443), undefined, opts)
    expect(r.blockedHops).toEqual([])
  })
})
