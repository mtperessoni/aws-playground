import { beforeEach, describe, expect, it } from 'vitest'
import { getComponent } from '@/core/catalog/registry'
import type { JsonObject } from '@/core/json'
import { evaluateChange, evaluateDesign } from '@/core/rules/engine'
import { proposeConfig, proposePlacement } from '@/core/rules/proposals'
import { sgRulesOf, withoutRoute, withoutSgRule, withRoute, withSgRule } from './config'
import { suggestedConfig } from './placement'
import { canReach } from './reachability'
import { applySuggestion, suggestWiring } from './suggest'
import { addEdge, addNode, baseNetwork, edit, node, registerNetwork, setConfig } from './testkit'

beforeEach(registerNetwork)

const JUNK: JsonObject[] = [
  {},
  { cidr: 5, routes: 'x', inbound: [1, null, 'a', {}, [], { protocol: 'tcp' }], outbound: {} },
  { cidr: '', mode: 7, type: null, service: [], zone: {}, main: 'yes', elasticIp: 'no' },
  {
    routes: [null, 3, { destination: 1, target: 2 }, { destination: 'x' }],
    securityGroupIds: [1, {}, 'ghost'],
  },
  { subnetIds: 'nope', privateDns: 'maybe', enableDnsSupport: 1 },
]

describe('malformed config never crashes the rules or the trace', () => {
  it.each(JUNK.map((j, i) => [i, j] as const))('junk config #%i', (_i, junk) => {
    const d = edit(baseNetwork(), (x) => {
      for (const n of x.nodes) n.config = { ...n.config, ...junk }
      addNode(x, 'ep', 'vpc-endpoint', 'priv-a', junk)
      addNode(x, 'pcx', 'vpc-peering', 'region', junk)
    })
    expect(() => evaluateDesign(d)).not.toThrow()
    for (const from of ['web', 'alb', 'clients', 's3']) {
      for (const to of ['web', 'alb', 'internet', 's3', 'ep', 'ghost']) {
        expect(() => canReach(d, from, to), `${from} -> ${to}`).not.toThrow()
      }
    }
    expect(() => suggestWiring(d, 'vpc', { goal: 'public' })).not.toThrow()
  })
})

describe('finding keys stay stable while the learner edits an invalid value', () => {
  it('typing a CIDR through invalid states is never refused for creating "new" findings', () => {
    const d = baseNetwork()
    let current = edit(d, (x) => setConfig(x, 'vpc', { cidr: '10.0.0.0/' }))
    // The first step may add a finding (the valid design became invalid)...
    expect(evaluateChange(d, current).allowed).toBe(false)
    // ...but every later keystroke on the same invalid value must be allowed.
    for (const text of ['10.0.0.0/1', '10.0.0.0/12', '10.0.0.0/129', '10.0.0.0/15']) {
      const next = edit(current, (x) => setConfig(x, 'vpc', { cidr: text }))
      expect(evaluateChange(current, next).allowed, text).toBe(true)
      current = next
    }
    const fixed = edit(current, (x) => setConfig(x, 'vpc', { cidr: '10.0.0.0/16' }))
    expect(evaluateChange(current, fixed).resolved.length).toBeGreaterThan(0)
  })

  it('editing a broken security group rule or route destination is not refused again', () => {
    const bad = edit(baseNetwork(), (x) => {
      setConfig(x, 'sg-app', {
        inbound: [{ protocol: 'tcp', fromPort: 9, toPort: 1, cidr: '10.0.0.0/16' }],
      })
      setConfig(x, 'rt-private', {
        routes: [
          { destination: 'local', target: 'local' },
          { destination: 'oops', target: 'nat-a' },
        ],
      })
    })
    const typed = edit(bad, (x) => {
      setConfig(x, 'sg-app', {
        inbound: [{ protocol: 'tcp', fromPort: 99, toPort: 1, cidr: '10.0.0.0/16' }],
      })
      setConfig(x, 'rt-private', {
        routes: [
          { destination: 'local', target: 'local' },
          { destination: 'oops2', target: 'nat-a' },
        ],
      })
    })
    expect(evaluateChange(bad, typed).allowed).toBe(true)
  })
})

describe('dropping a component with its settings never dead-ends the learner', () => {
  const homes: [string, string | null][] = [
    ['region', null],
    ['az', 'vpc'],
    ['vpc', 'region'],
    ['subnet', 'az-a'],
    ['route-table', 'vpc'],
    ['internet-gateway', 'region-vpc2'],
    ['nat-gateway', 'pub-a'],
    ['security-group', 'vpc'],
    ['vpc-endpoint', 'vpc'],
    ['vpc-peering', 'region'],
  ]

  it.each(homes)('%s dropped on %s is allowed with the suggested config', (type, parent) => {
    const d = edit(baseNetwork(), (x) => {
      addNode(x, 'vpc2', 'vpc', 'region', { cidr: '10.5.0.0/16' })
    })
    const parentId = parent === 'region-vpc2' ? 'vpc2' : parent
    const config = {
      ...(getComponent(type)?.defaultConfig ?? {}),
      ...suggestedConfig(d, type, parentId),
    }
    const verdict = proposePlacement(d, { type, parentId, config })
    expect(
      verdict.blocking.map((f) => f.ruleId),
      type,
    ).toEqual([])
    expect(verdict.allowed).toBe(true)
  })

  it('a second and a third default subnet get their own non-overlapping CIDRs', () => {
    let d = baseNetwork()
    const cidrs: string[] = []
    for (let i = 0; i < 3; i++) {
      const config = {
        ...(getComponent('subnet')?.defaultConfig ?? {}),
        ...suggestedConfig(d, 'subnet', 'az-a'),
      }
      expect(proposePlacement(d, { type: 'subnet', parentId: 'az-a', config }).allowed).toBe(true)
      cidrs.push(config.cidr as string)
      d = edit(d, (x) => void addNode(x, `new-${i}`, 'subnet', 'az-a', config))
    }
    expect(new Set(cidrs).size).toBe(3)
    expect(cidrs).not.toContain('10.0.1.0/24')
    expect(cidrs).not.toContain('10.0.2.0/24')
  })

  it('the next VPC and AZ take a free range and a free zone', () => {
    const d = baseNetwork()
    expect(suggestedConfig(d, 'vpc', 'region')).toEqual({ cidr: '10.1.0.0/16' })
    expect(suggestedConfig(d, 'az', 'vpc')).toEqual({ zone: 'b' })
    expect(suggestedConfig(d, 'subnet', null)).toEqual({})
    expect(suggestedConfig(d, 'ec2', 'priv-a')).toEqual({})
  })

  it('the default endpoint and NAT drop into their other home with a warning, not a refusal', () => {
    const d = baseNetwork()
    expect(proposePlacement(d, { type: 'nat-gateway', parentId: 'vpc' }).allowed).toBe(true)
    expect(proposePlacement(d, { type: 'vpc-endpoint', parentId: 'priv-a' }).allowed).toBe(true)
  })
})

describe('settings helpers keep what they do not understand', () => {
  it('REQ-002.7 withSgRule appends and withoutSgRule removes by stored position, malformed entries stay', () => {
    const d = edit(baseNetwork(), (x) =>
      setConfig(x, 'sg-app', {
        inbound: [
          { protocol: 'tcp', fromPort: 9, toPort: 1, cidr: '10.0.0.0/16' },
          { protocol: 'tcp', fromPort: 443, toPort: 443, cidr: '10.0.0.0/16' },
        ],
      }),
    )
    const sg = node(d, 'sg-app')
    expect(sgRulesOf(sg, 'inbound')).toHaveLength(1) // the malformed one is not read as "all ports"
    const added = withSgRule(sg, 'inbound', {
      protocol: 'udp',
      fromPort: 53,
      toPort: 53,
      cidr: '10.0.0.0/16',
    })
    expect((added.inbound as unknown[]).length).toBe(3)
    const removed = withoutSgRule(sg, 'inbound', 1)
    expect(removed.inbound as unknown[]).toEqual([
      { protocol: 'tcp', fromPort: 9, toPort: 1, cidr: '10.0.0.0/16' },
    ])
    // A malformed rule still refuses the edit that would leave it, so the learner is told.
    expect(proposeConfig(d, 'sg-app', added).allowed).toBe(true)
  })

  it('REQ-002.4 withRoute replaces a route to the same destination and keeps the others', () => {
    const d = baseNetwork()
    const patch = withRoute(node(d, 'rt-private'), { destination: '0.0.0.0/0', target: 'igw' })
    expect(patch.routes).toEqual([
      { destination: 'local', target: 'local' },
      { destination: '0.0.0.0/0', target: 'igw' },
    ])
    expect(withoutRoute(node(d, 'rt-private'), '0.0.0.0/0').routes).toEqual([
      { destination: 'local', target: 'local' },
    ])
  })
})

describe('more reachability facts', () => {
  const publicHost = () =>
    edit(baseNetwork(), (x) => {
      addNode(x, 'bastion', 'ec2', 'pub-a', {})
      addEdge(x, 'e-b-sg', 'bastion', 'sg-alb', 'security-group')
    })

  it('REQ-002.5 an Elastic IP counts even when the launch setting says no public address', () => {
    const d = edit(publicHost(), (x) => {
      setConfig(x, 'pub-a', { autoAssignPublicIp: false })
      setConfig(x, 'bastion', { associatePublicIp: false, elasticIp: true })
    })
    expect(canReach(d, 'bastion', 'internet').reachable).toBe(true)
    const none = edit(d, (x) => setConfig(x, 'bastion', { elasticIp: false }))
    expect(canReach(none, 'bastion', 'internet').reachable).toBe(false)
  })

  it('REQ-002.5 inbound internet traffic needs the internet gateway to be the best route, not just any route', () => {
    const d = edit(baseNetwork(), (x) =>
      setConfig(x, 'rt-public', {
        routes: [
          { destination: 'local', target: 'local' },
          { destination: '0.0.0.0/0', target: 'nat-a' },
          { destination: '203.0.113.0/24', target: 'igw' },
        ],
      }),
    )
    expect(canReach(d, 'clients', 'alb', { port: 443 }).reachable).toBe(false)
  })

  it('REQ-002.8 an interface endpoint without private DNS does not capture the service name', () => {
    const d = edit(baseNetwork(), (x) => {
      addNode(x, 'sqs', 'sqs', 'region')
      addNode(x, 'ep-sqs', 'vpc-endpoint', 'priv-a', {
        type: 'interface',
        service: 'sqs',
        privateDns: false,
      })
      addNode(x, 'sg-ep', 'security-group', 'vpc', { inbound: [], outbound: [] })
      addEdge(x, 'e-ep-sg', 'ep-sqs', 'sg-ep', 'security-group')
      setConfig(x, 'rt-private', { routes: [{ destination: 'local', target: 'local' }] })
    })
    expect(canReach(d, 'web', 'sqs').reachable).toBe(false)
  })

  it('REQ-002.8 the egress rule is checked against the endpoint address, not the public service address', () => {
    const d = edit(baseNetwork(), (x) => {
      addNode(x, 'sqs', 'sqs', 'region')
      addNode(x, 'ep-sqs', 'vpc-endpoint', 'priv-a', { type: 'interface', service: 'sqs' })
      addNode(x, 'sg-ep', 'security-group', 'vpc', {
        inbound: [{ protocol: 'tcp', fromPort: 443, toPort: 443, securityGroupId: 'sg-app' }],
        outbound: [],
      })
      addEdge(x, 'e-ep-sg', 'ep-sqs', 'sg-ep', 'security-group')
      setConfig(x, 'rt-private', { routes: [{ destination: 'local', target: 'local' }] })
      setConfig(x, 'sg-app', {
        outbound: [{ protocol: 'tcp', fromPort: 443, toPort: 443, cidr: '10.0.0.0/16' }],
      })
    })
    expect(canReach(d, 'web', 'sqs').reachable).toBe(true)
  })

  it('REQ-002.8 a stored route cannot pose as a gateway endpoint route', () => {
    const d = edit(baseNetwork(), (x) =>
      setConfig(x, 'rt-private', {
        routes: [
          { destination: 'local', target: 'local' },
          { destination: 'pl:s3', target: 'nat-a' },
        ],
      }),
    )
    const r = canReach(
      edit(d, (x) => {
        // No default route: only the fake prefix list route could carry the traffic.
        setConfig(x, 'rt-private', {
          routes: [
            { destination: 'local', target: 'local' },
            { destination: 'pl:s3', target: 'nat-a' },
          ],
        })
      }),
      'web',
      's3',
    )
    expect(r.reachable).toBe(false)
    expect(r.hops.some((h) => h.via?.kind === 'endpoint')).toBe(false)
    expect(evaluateDesign(d).some((f) => f.ruleId === 'net.route.destination')).toBe(true)
  })
})

describe('suggestWiring on a design that already works', () => {
  it('private-egress on the whole VPC keeps the subnet that hosts the NAT gateway wired to the internet gateway', () => {
    const d = baseNetwork()
    const s = suggestWiring(d, 'vpc', { goal: 'private-egress' })
    expect(s.nodes).toEqual([])
    expect(s.edges).toEqual([])
    expect(s.removeEdgeIds).toEqual([])
    const after = applySuggestion(d, s)
    expect(canReach(after, 'web', 'internet').reachable).toBe(true)
  })

  it('a gateway endpoint in a subnet gets no security group edge, an interface endpoint does', () => {
    const d = edit(baseNetwork(), (x) => {
      addNode(x, 'ep-gw', 'vpc-endpoint', 'priv-a', { type: 'gateway', service: 's3' })
      addNode(x, 'ep-if', 'vpc-endpoint', 'priv-a', { type: 'interface', service: 'sqs' })
    })
    const s = suggestWiring(d, 'priv-a', { goal: 'isolated' })
    const attached = s.edges.filter((e) => e.type === 'security-group').map((e) => e.source)
    expect(attached).toContain('ep-if')
    expect(attached).not.toContain('ep-gw')
    expect(evaluateDesign(applySuggestion(d, s)).filter((f) => f.severity === 'block')).toEqual([])
  })

  it('a workload added to a new subnet gets internet access through the existing NAT gateway', () => {
    const d = edit(baseNetwork(), (x) => {
      addNode(x, 'priv-2', 'subnet', 'az-a', { cidr: '10.0.5.0/24' })
      addNode(x, 'worker', 'ec2', 'priv-2')
    })
    const after = applySuggestion(d, suggestWiring(d, 'priv-2', { goal: 'private-egress' }))
    expect(canReach(after, 'worker', 'internet').reachable).toBe(true)
  })
})
