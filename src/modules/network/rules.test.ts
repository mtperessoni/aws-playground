import { beforeEach, describe, expect, it } from 'vitest'
import type { Design } from '@/core/design/schema'
import { evaluateDesign } from '@/core/rules/engine'
import type { Severity } from '@/core/rules/types'
import rules from './rules'
import {
  addEdge,
  addNode,
  baseNetwork,
  edit,
  registerNetwork,
  removeNode,
  setConfig,
} from './testkit'

beforeEach(registerNetwork)

interface Case {
  id: string
  req: string
  severity: Severity
  /** A change that must trigger the rule. */
  bad: (d: Design) => void
  /** A change the rule must accept (defaults to the unchanged base network). */
  ok?: (d: Design) => void
}

const peeredVpc2 = (d: Design, cidr = '10.1.0.0/16') => {
  addNode(d, 'vpc2', 'vpc', 'region', { cidr }, 'vpc-2')
}

const cases: Case[] = [
  {
    id: 'net.region.placement',
    req: 'REQ-002.2',
    severity: 'block',
    bad: (d) => void addNode(d, 'r2', 'region', 'vpc'),
  },
  {
    id: 'net.az.placement',
    req: 'REQ-002.2',
    severity: 'block',
    bad: (d) => void addNode(d, 'az-x', 'az', 'region', { zone: 'b' }),
  },
  {
    id: 'net.vpc.placement',
    req: 'REQ-002.1',
    severity: 'block',
    bad: (d) => void addNode(d, 'v2', 'vpc', null, { cidr: '10.9.0.0/16' }),
  },
  {
    id: 'net.vpc.cidr-size',
    req: 'REQ-002.1',
    severity: 'block',
    bad: (d) => setConfig(d, 'vpc', { cidr: '10.0.0.0/15' }),
    ok: (d) => setConfig(d, 'vpc', { cidr: '10.0.0.0/28' }),
  },
  {
    id: 'net.vpc.cidr-reserved',
    req: 'REQ-002.1',
    severity: 'block',
    bad: (d) => setConfig(d, 'vpc', { cidr: '127.0.0.0/16' }),
    ok: (d) => setConfig(d, 'vpc', { cidr: '100.64.0.0/16' }),
  },
  {
    id: 'net.vpc.cidr-advice',
    req: 'REQ-002.1',
    severity: 'warn',
    bad: (d) => setConfig(d, 'vpc', { cidr: '172.17.0.0/16' }),
    ok: (d) => setConfig(d, 'vpc', { cidr: '192.168.0.0/20' }),
  },
  {
    id: 'net.subnet.placement',
    req: 'REQ-002.2',
    severity: 'block',
    bad: (d) => void addNode(d, 's-x', 'subnet', 'vpc', { cidr: '10.0.50.0/24' }),
  },
  {
    id: 'net.subnet.cidr-size',
    req: 'REQ-002.11',
    severity: 'block',
    bad: (d) => setConfig(d, 'priv-a', { cidr: '10.0.2.0/29' }),
    ok: (d) => setConfig(d, 'priv-a', { cidr: '10.0.2.0/28' }),
  },
  {
    id: 'net.subnet.cidr-in-vpc',
    req: 'REQ-002.11',
    severity: 'block',
    bad: (d) => setConfig(d, 'priv-a', { cidr: '192.168.1.0/24' }),
  },
  {
    id: 'net.subnet.cidr-overlap',
    req: 'REQ-002.11',
    severity: 'block',
    bad: (d) => void addNode(d, 's-ov', 'subnet', 'az-a', { cidr: '10.0.1.128/25' }),
    ok: (d) => void addNode(d, 's-adjacent', 'subnet', 'az-a', { cidr: '10.0.3.0/24' }),
  },
  {
    id: 'net.igw.placement',
    req: 'REQ-002.3',
    severity: 'block',
    bad: (d) => void addNode(d, 'igw-x', 'internet-gateway', 'region'),
  },
  {
    id: 'net.igw.one-per-vpc',
    req: 'REQ-002.3',
    severity: 'block',
    bad: (d) => void addNode(d, 'igw-2', 'internet-gateway', 'vpc'),
  },
  {
    id: 'net.nat.placement',
    req: 'REQ-002.6',
    severity: 'block',
    bad: (d) => void addNode(d, 'nat-x', 'nat-gateway', 'az-a'),
  },
  {
    id: 'net.nat.mode-placement',
    req: 'REQ-002.6',
    severity: 'warn',
    bad: (d) => void addNode(d, 'nat-z', 'nat-gateway', 'vpc', { mode: 'zonal', elasticIp: true }),
    ok: (d) => void addNode(d, 'nat-r', 'nat-gateway', 'vpc', { mode: 'regional' }),
  },
  {
    id: 'net.nat.elastic-ip',
    req: 'REQ-002.6',
    severity: 'block',
    bad: (d) => setConfig(d, 'nat-a', { elasticIp: false }),
    ok: (d) =>
      void addNode(d, 'nat-r', 'nat-gateway', 'vpc', { mode: 'regional', elasticIp: false }),
  },
  {
    id: 'net.nat.public-subnet',
    req: 'REQ-002.6',
    severity: 'warn',
    bad: (d) =>
      void addNode(d, 'nat-p', 'nat-gateway', 'priv-a', { mode: 'zonal', elasticIp: true }),
  },
  {
    id: 'net.nat.internet-gateway',
    req: 'REQ-002.6',
    severity: 'warn',
    bad: (d) => removeNode(d, 'igw'),
  },
  {
    id: 'net.nat.cross-az',
    req: 'REQ-002.6',
    severity: 'warn',
    bad: (d) => {
      addNode(d, 'az-b', 'az', 'vpc', { zone: 'b' })
      addNode(d, 'priv-b', 'subnet', 'az-b', { cidr: '10.0.12.0/24' })
      addEdge(d, 'e-priv-b', 'priv-b', 'rt-private')
    },
    ok: (d) => {
      addNode(d, 'az-b', 'az', 'vpc', { zone: 'b' })
      addNode(d, 'priv-b', 'subnet', 'az-b', { cidr: '10.0.12.0/24' })
      addNode(d, 'nat-b', 'nat-gateway', 'priv-b', { mode: 'regional' })
    },
  },
  {
    id: 'net.endpoint.placement',
    req: 'REQ-002.8',
    severity: 'block',
    bad: (d) => void addNode(d, 'ep', 'vpc-endpoint', 'az-a', { type: 'gateway', service: 's3' }),
  },
  {
    id: 'net.endpoint.type-placement',
    req: 'REQ-002.8',
    severity: 'warn',
    bad: (d) => void addNode(d, 'ep', 'vpc-endpoint', 'priv-a', { type: 'gateway', service: 's3' }),
  },
  {
    id: 'net.endpoint.gateway-service',
    req: 'REQ-002.8',
    severity: 'block',
    bad: (d) => void addNode(d, 'ep', 'vpc-endpoint', 'vpc', { type: 'gateway', service: 'sqs' }),
    ok: (d) => {
      addNode(d, 'ep', 'vpc-endpoint', 'vpc', { type: 'gateway', service: 'dynamodb' })
      addEdge(d, 'e-ep', 'ep', 'rt-private')
    },
  },
  {
    id: 'net.endpoint.route-tables',
    req: 'REQ-002.8',
    severity: 'warn',
    bad: (d) => void addNode(d, 'ep', 'vpc-endpoint', 'vpc', { type: 'gateway', service: 's3' }),
    ok: (d) => {
      addNode(d, 'ep', 'vpc-endpoint', 'vpc', { type: 'gateway', service: 's3' })
      addEdge(d, 'e-ep', 'ep', 'rt-private')
    },
  },
  {
    id: 'net.endpoint.one-route-per-service',
    req: 'REQ-002.8',
    severity: 'block',
    bad: (d) => {
      addNode(d, 'ep1', 'vpc-endpoint', 'vpc', { type: 'gateway', service: 's3' })
      addNode(d, 'ep2', 'vpc-endpoint', 'vpc', { type: 'gateway', service: 's3' })
      addEdge(d, 'e1', 'ep1', 'rt-private')
      addEdge(d, 'e2', 'ep2', 'rt-private')
    },
    ok: (d) => {
      addNode(d, 'ep1', 'vpc-endpoint', 'vpc', { type: 'gateway', service: 's3' })
      addNode(d, 'ep2', 'vpc-endpoint', 'vpc', { type: 'gateway', service: 'dynamodb' })
      addEdge(d, 'e1', 'ep1', 'rt-private')
      addEdge(d, 'e2', 'ep2', 'rt-private')
    },
  },
  {
    id: 'net.endpoint.security-group',
    req: 'REQ-002.8',
    severity: 'warn',
    bad: (d) =>
      void addNode(d, 'ep', 'vpc-endpoint', 'priv-a', { type: 'interface', service: 'sqs' }),
    ok: (d) => {
      addNode(d, 'ep', 'vpc-endpoint', 'priv-a', { type: 'interface', service: 'sqs' })
      addEdge(d, 'e-ep-sg', 'ep', 'sg-app', 'security-group')
    },
  },
  {
    id: 'net.endpoint.private-dns',
    req: 'REQ-002.8',
    severity: 'warn',
    bad: (d) => {
      addNode(d, 'ep', 'vpc-endpoint', 'priv-a', {
        type: 'interface',
        service: 'sqs',
        privateDns: true,
      })
      setConfig(d, 'vpc', { enableDnsHostnames: false })
    },
    ok: (d) => {
      addNode(d, 'ep', 'vpc-endpoint', 'priv-a', {
        type: 'interface',
        service: 'sqs',
        privateDns: false,
      })
      setConfig(d, 'vpc', { enableDnsHostnames: false })
    },
  },
  {
    id: 'net.peering.placement',
    req: 'REQ-002.9',
    severity: 'block',
    bad: (d) => void addNode(d, 'pcx', 'vpc-peering', 'vpc'),
  },
  {
    id: 'net.peering.vpcs',
    req: 'REQ-002.9',
    severity: 'block',
    bad: (d) => {
      peeredVpc2(d)
      addNode(d, 'vpc3', 'vpc', 'region', { cidr: '10.2.0.0/16' })
      addNode(d, 'pcx', 'vpc-peering', 'region')
      for (const v of ['vpc', 'vpc2', 'vpc3']) addEdge(d, `e-${v}`, 'pcx', v, 'peering')
    },
    ok: (d) => {
      peeredVpc2(d)
      addNode(d, 'pcx', 'vpc-peering', 'region')
      for (const v of ['vpc', 'vpc2']) addEdge(d, `e-${v}`, 'pcx', v, 'peering')
    },
  },
  {
    id: 'net.peering.vpcs',
    req: 'REQ-002.9',
    severity: 'warn',
    bad: (d) => {
      addNode(d, 'pcx', 'vpc-peering', 'region')
      addEdge(d, 'e-vpc', 'pcx', 'vpc', 'peering')
    },
  },
  {
    id: 'net.peering.cidr-overlap',
    req: 'REQ-002.9',
    severity: 'block',
    bad: (d) => {
      peeredVpc2(d, '10.0.0.0/20')
      addNode(d, 'pcx', 'vpc-peering', 'region')
      for (const v of ['vpc', 'vpc2']) addEdge(d, `e-${v}`, 'pcx', v, 'peering')
    },
    ok: (d) => {
      peeredVpc2(d, '10.1.0.0/16')
      addNode(d, 'pcx', 'vpc-peering', 'region')
      for (const v of ['vpc', 'vpc2']) addEdge(d, `e-${v}`, 'pcx', v, 'peering')
    },
  },
  {
    id: 'net.peering.duplicate',
    req: 'REQ-002.9',
    severity: 'block',
    bad: (d) => {
      peeredVpc2(d)
      for (const p of ['pcx1', 'pcx2']) {
        addNode(d, p, 'vpc-peering', 'region')
        for (const v of ['vpc', 'vpc2']) addEdge(d, `${p}-${v}`, p, v, 'peering')
      }
    },
  },
  {
    id: 'net.route-table.placement',
    req: 'REQ-002.4',
    severity: 'block',
    bad: (d) => void addNode(d, 'rt-x', 'route-table', 'az-a'),
  },
  {
    id: 'net.route-table.one-main',
    req: 'REQ-002.4',
    severity: 'block',
    bad: (d) => {
      setConfig(d, 'rt-public', { main: true })
      setConfig(d, 'rt-private', { main: true })
    },
    ok: (d) => setConfig(d, 'rt-public', { main: true }),
  },
  {
    id: 'net.route-table.local-route',
    req: 'REQ-002.4',
    severity: 'block',
    bad: (d) =>
      setConfig(d, 'rt-private', { routes: [{ destination: '0.0.0.0/0', target: 'nat-a' }] }),
  },
  {
    id: 'net.route.destination',
    req: 'REQ-002.4',
    severity: 'block',
    bad: (d) =>
      setConfig(d, 'rt-private', {
        routes: [
          { destination: 'local', target: 'local' },
          { destination: 'everywhere', target: 'nat-a' },
        ],
      }),
    ok: (d) =>
      setConfig(d, 'rt-private', {
        routes: [
          { destination: 'local', target: 'local' },
          { destination: '192.0.2.0/24', target: 'nat-a' },
        ],
      }),
  },
  {
    id: 'net.route.target',
    req: 'REQ-002.4',
    severity: 'block',
    bad: (d) =>
      setConfig(d, 'rt-private', {
        routes: [
          { destination: 'local', target: 'local' },
          { destination: '0.0.0.0/0', target: 'web' },
        ],
      }),
  },
  {
    id: 'net.route.target',
    req: 'REQ-002.4',
    severity: 'block',
    bad: (d) => {
      peeredVpc2(d)
      addNode(d, 'igw-2', 'internet-gateway', 'vpc2')
      setConfig(d, 'rt-private', {
        routes: [
          { destination: 'local', target: 'local' },
          { destination: '0.0.0.0/0', target: 'igw-2' },
        ],
      })
    },
  },
  {
    id: 'net.route.blackhole',
    req: 'REQ-002.4',
    severity: 'warn',
    bad: (d) =>
      setConfig(d, 'rt-private', {
        routes: [
          { destination: 'local', target: 'local' },
          { destination: '0.0.0.0/0', target: 'deleted-nat' },
        ],
      }),
  },
  {
    id: 'net.association.subnet-route-table',
    req: 'REQ-002.4',
    severity: 'block',
    bad: (d) => void addEdge(d, 'e-two', 'priv-a', 'rt-public'),
  },
  {
    id: 'net.association.subnet-route-table',
    req: 'REQ-002.4',
    severity: 'block',
    bad: (d) => {
      peeredVpc2(d)
      addNode(d, 'rt-v2', 'route-table', 'vpc2')
      addEdge(d, 'e-x', 'priv-a', 'rt-v2')
      d.edges = d.edges.filter((e) => e.id !== 'e-priv')
    },
  },
  {
    id: 'net.association.endpoint-route-table',
    req: 'REQ-002.8',
    severity: 'block',
    bad: (d) => {
      addNode(d, 'ep', 'vpc-endpoint', 'priv-a', { type: 'interface', service: 'sqs' })
      addEdge(d, 'e-ep', 'ep', 'rt-private')
    },
  },
  {
    id: 'net.sg.placement',
    req: 'REQ-002.7',
    severity: 'block',
    bad: (d) => void addNode(d, 'sg-x', 'security-group', 'region'),
  },
  {
    id: 'net.sg.rule',
    req: 'REQ-002.7',
    severity: 'block',
    bad: (d) =>
      setConfig(d, 'sg-app', {
        inbound: [{ protocol: 'tcp', fromPort: 500, toPort: 80, cidr: '10.0.0.0/16' }],
      }),
    ok: (d) =>
      setConfig(d, 'sg-app', {
        inbound: [
          { protocol: 'udp', fromPort: 53, toPort: 53, cidr: '10.0.0.0/16' },
          { protocol: 'icmp', fromPort: 0, toPort: 0, securityGroupId: 'sg-alb' },
        ],
      }),
  },
  {
    id: 'net.sg.attachment',
    req: 'REQ-002.7',
    severity: 'block',
    bad: (d) => void addEdge(d, 'e-sub-sg', 'priv-a', 'sg-app', 'security-group'),
  },
  {
    id: 'net.sg.same-vpc',
    req: 'REQ-002.7',
    severity: 'warn',
    bad: (d) => {
      peeredVpc2(d)
      addNode(d, 'sg-2', 'security-group', 'vpc2')
      addEdge(d, 'e-web-sg2', 'web', 'sg-2', 'security-group')
    },
  },
  {
    id: 'net.sg.reference',
    req: 'REQ-002.7',
    severity: 'warn',
    bad: (d) =>
      setConfig(d, 'sg-app', {
        inbound: [{ protocol: 'tcp', fromPort: 443, toPort: 443, securityGroupId: 'sg-ghost' }],
      }),
  },
  {
    id: 'net.sg.open-admin',
    req: 'REQ-002.7',
    severity: 'warn',
    bad: (d) =>
      setConfig(d, 'sg-app', {
        inbound: [{ protocol: 'tcp', fromPort: 22, toPort: 22, cidr: '0.0.0.0/0' }],
      }),
    ok: (d) =>
      setConfig(d, 'sg-app', {
        inbound: [{ protocol: 'tcp', fromPort: 22, toPort: 22, cidr: '203.0.113.0/24' }],
      }),
  },
]

/** The valid counterpart (close to the limit) of cases that declare no `ok` inline. */
const okById: Record<string, (d: Design) => void> = {
  'net.region.placement': (d) => void addNode(d, 'r2', 'region', null),
  'net.az.placement': (d) => void addNode(d, 'az-x', 'az', 'vpc', { zone: 'b' }),
  'net.vpc.placement': (d) => void addNode(d, 'v2', 'vpc', 'region', { cidr: '10.9.0.0/16' }),
  'net.subnet.placement': (d) => void addNode(d, 's-x', 'subnet', 'az-a', { cidr: '10.0.50.0/24' }),
  'net.subnet.cidr-in-vpc': (d) => setConfig(d, 'priv-a', { cidr: '10.0.255.0/24' }),
  'net.igw.placement': (d) => {
    addNode(d, 'vpc2', 'vpc', 'region', { cidr: '10.1.0.0/16' })
    addNode(d, 'igw-x', 'internet-gateway', 'vpc2')
  },
  'net.igw.one-per-vpc': (d) => {
    addNode(d, 'vpc2', 'vpc', 'region', { cidr: '10.1.0.0/16' })
    addNode(d, 'igw-2', 'internet-gateway', 'vpc2')
  },
  'net.nat.placement': (d) =>
    void addNode(d, 'nat-x', 'nat-gateway', 'pub-a', { mode: 'zonal', elasticIp: true }),
  'net.nat.public-subnet': (d) =>
    void addNode(d, 'nat-p', 'nat-gateway', 'pub-a', { mode: 'zonal', elasticIp: true }),
  'net.nat.internet-gateway': (d) => removeNode(d, 'nat-a'),
  'net.endpoint.placement': (d) => {
    addNode(d, 'ep', 'vpc-endpoint', 'vpc', { type: 'gateway', service: 's3' })
    addEdge(d, 'e-ep', 'ep', 'rt-private')
  },
  'net.endpoint.type-placement': (d) =>
    void addNode(d, 'ep', 'vpc-endpoint', 'priv-a', { type: 'interface', service: 'sqs' }),
  'net.peering.placement': (d) => void addNode(d, 'pcx', 'vpc-peering', 'region'),
  'net.peering.vpcs': (d) => {
    addNode(d, 'vpc2', 'vpc', 'region', { cidr: '10.1.0.0/16' })
    addNode(d, 'pcx', 'vpc-peering', 'region')
    for (const v of ['vpc', 'vpc2']) addEdge(d, `e-${v}`, 'pcx', v, 'peering')
  },
  'net.peering.duplicate': (d) => {
    addNode(d, 'vpc2', 'vpc', 'region', { cidr: '10.1.0.0/16' })
    addNode(d, 'pcx1', 'vpc-peering', 'region')
    for (const v of ['vpc', 'vpc2']) addEdge(d, `e-${v}`, 'pcx1', v, 'peering')
  },
  'net.route-table.placement': (d) => void addNode(d, 'rt-x', 'route-table', 'vpc'),
  'net.route-table.local-route': (d) =>
    setConfig(d, 'rt-private', { routes: [{ destination: 'local', target: 'local' }] }),
  'net.route.target': (d) =>
    setConfig(d, 'rt-private', {
      routes: [
        { destination: 'local', target: 'local' },
        { destination: '0.0.0.0/0', target: 'igw' },
      ],
    }),
  'net.route.blackhole': (d) =>
    setConfig(d, 'rt-private', {
      routes: [
        { destination: 'local', target: 'local' },
        { destination: '10.9.0.0/16', target: 'nat-a' },
      ],
    }),
  'net.association.subnet-route-table': (d) => {
    addNode(d, 'sx', 'subnet', 'az-a', { cidr: '10.0.9.0/24' })
    addEdge(d, 'e-sx', 'sx', 'rt-public')
  },
  'net.association.endpoint-route-table': (d) => {
    addNode(d, 'ep', 'vpc-endpoint', 'vpc', { type: 'gateway', service: 'dynamodb' })
    addEdge(d, 'e-ep', 'ep', 'rt-private')
  },
  'net.sg.placement': (d) => void addNode(d, 'sg-x', 'security-group', 'vpc'),
  'net.sg.attachment': (d) => {
    addNode(d, 'worker', 'ec2', 'priv-a')
    addEdge(d, 'e-worker-sg', 'worker', 'sg-app', 'security-group')
  },
  'net.sg.same-vpc': (d) => {
    addNode(d, 'sg-2', 'security-group', 'vpc')
    addEdge(d, 'e-web-sg2', 'web', 'sg-2', 'security-group')
  },
  'net.sg.reference': (d) =>
    setConfig(d, 'sg-app', {
      inbound: [
        { protocol: 'tcp', fromPort: 443, toPort: 443, securityGroupId: 'sg-alb' },
        { protocol: 'tcp', fromPort: 80, toPort: 80, securityGroupId: 'sg-app' },
      ],
    }),
}

const hit = (d: Design, id: string, severity: Severity) =>
  evaluateDesign(d).some((f) => f.ruleId === id && f.severity === severity)
const anyHit = (d: Design, id: string) => evaluateDesign(d).some((f) => f.ruleId === id)

describe('the base network is valid', () => {
  it('has no findings at all', () => {
    expect(evaluateDesign(baseNetwork())).toEqual([])
  })
})

describe.each(cases.map((c, i) => ({ ...c, n: i })))('$req $id ($severity) #$n', (c) => {
  it('allows the valid case', () => {
    const ok = c.ok ?? okById[c.id]
    expect(ok, `${c.id} needs an allowed case`).toBeDefined()
    const d = edit(baseNetwork(), ok as (d: Design) => void)
    expect(anyHit(d, c.id)).toBe(false)
    // The "valid" change really changed something (it is not just the base network).
    expect(JSON.stringify(d.nodes) + JSON.stringify(d.edges)).not.toBe(
      JSON.stringify(baseNetwork().nodes) + JSON.stringify(baseNetwork().edges),
    )
  })

  it(`${c.severity === 'block' ? 'refuses' : 'warns about'} the invalid case`, () => {
    const d = edit(baseNetwork(), c.bad)
    expect(hit(d, c.id, c.severity)).toBe(true)
    const finding = evaluateDesign(d).find((f) => f.ruleId === c.id && f.severity === c.severity)
    expect(finding?.what.fallback.length).toBeGreaterThan(10)
    expect(finding?.why?.fallback.length).toBeGreaterThan(10)
  })
})

describe('every rule is covered and documented', () => {
  it('has an allowed and a refused/warned case for every rule', () => {
    const covered = new Set(cases.map((c) => c.id))
    expect(rules.filter((r) => !covered.has(r.id)).map((r) => r.id)).toEqual([])
    expect([...covered].filter((id) => !rules.some((r) => r.id === id))).toEqual([])
  })

  it('every rule cites a docs.aws.amazon.com page, a REQ id and a lesson', () => {
    for (const r of rules) {
      expect(r.docUrl, r.id).toMatch(/^https:\/\/docs\.aws\.amazon\.com\//)
      expect(r.assumed, r.id).toBeFalsy()
      expect(r.req, r.id).toMatch(/^REQ-002\.\d+$/)
      expect(r.lesson?.lessonId, r.id).toBeTruthy()
      expect(r.id, r.id).toMatch(/^net\.[a-z-]+\.[a-z-]+$/)
    }
  })

  it('rule ids are unique and the case severity matches the rule default or an override', () => {
    expect(new Set(rules.map((r) => r.id)).size).toBe(rules.length)
    for (const c of cases) {
      const rule = rules.find((r) => r.id === c.id)
      expect(rule?.req, c.id).toBe(c.req)
      // Only `net.peering.vpcs` overrides its default severity (unfinished peering: warn).
      if (c.id !== 'net.peering.vpcs') expect(rule?.severity, c.id).toBe(c.severity)
    }
  })

  it('every finding of a refused case names its node in the design', () => {
    for (const c of cases) {
      const d = edit(baseNetwork(), c.bad)
      const ids = new Set(d.nodes.map((n) => n.id))
      for (const f of evaluateDesign(d).filter((x) => x.ruleId === c.id)) {
        expect(f.nodeIds.length, c.id).toBeGreaterThan(0)
        for (const id of f.nodeIds) expect(ids.has(id), `${c.id} -> ${id}`).toBe(true)
      }
    }
  })
})
