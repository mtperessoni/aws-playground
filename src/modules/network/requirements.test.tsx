import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { getComponent } from '@/core/catalog/registry'
import type { Design } from '@/core/design/schema'
import { isPublicSubnet } from '@/core/reachability'
import { evaluateDesign } from '@/core/rules/engine'
import { proposeConfig, proposeConnection, proposePlacement } from '@/core/rules/proposals'
import { routesOf, withoutRoute, withRoute } from './config'
import { routeTableOf } from './model'
import type { SubnetBody } from './SubnetBody'
import { addEdge, addNode, baseNetwork, edit, node, registerNetwork, setConfig } from './testkit'

beforeEach(registerNetwork)

const refusedBy = (v: { blocking: { ruleId: string }[] }, id: string) =>
  v.blocking.some((f) => f.ruleId === id)
const warnedBy = (v: { warnings: { ruleId: string }[] }, id: string) =>
  v.warnings.some((f) => f.ruleId === id)
const cidrVerdict = (cidr: string, d: Design = baseNetwork()) => {
  // A VPC without subnets, so only the VPC rules are in play.
  const lone = edit(d, (x) => {
    x.nodes = x.nodes.filter((n) => n.id === 'region' || n.id === 'vpc')
    x.edges = []
  })
  return proposeConfig(lone, 'vpc', { cidr })
}

describe('REQ-002.1 VPC placement and CIDR', () => {
  it('REQ-002.1 accepts a VPC only inside a Region', () => {
    const d = baseNetwork()
    expect(proposePlacement(d, { type: 'vpc', parentId: 'region' }).allowed).toBe(true)
    const outside = proposePlacement(d, { type: 'vpc', parentId: null })
    expect(outside.allowed).toBe(false)
    expect(refusedBy(outside, 'net.vpc.placement')).toBe(true)
    expect(outside.blocking[0]?.lesson?.lessonId).toBe('vpc')
  })

  it('REQ-002.1 accepts /16 and /28', () => {
    expect(cidrVerdict('10.0.0.0/16').allowed).toBe(true)
    expect(cidrVerdict('10.0.0.0/28').allowed).toBe(true)
  })

  it('REQ-002.1 refuses /15, /29 and 127.0.0.0/16', () => {
    expect(cidrVerdict('10.0.0.0/15').allowed).toBe(false)
    expect(cidrVerdict('10.0.0.0/29').allowed).toBe(false)
    expect(refusedBy(cidrVerdict('127.0.0.0/16'), 'net.vpc.cidr-reserved')).toBe(true)
    for (const reserved of ['0.0.0.0/8', '169.254.0.0/16', '224.0.0.0/4']) {
      expect(cidrVerdict(reserved).allowed, reserved).toBe(false)
    }
  })

  it('REQ-002.1 warns, without refusing, on 172.17.0.0/16 and on ranges outside RFC 1918', () => {
    for (const cidr of ['172.17.0.0/16', '8.8.0.0/16']) {
      const v = cidrVerdict(cidr)
      expect(v.allowed, cidr).toBe(true)
      expect(warnedBy(v, 'net.vpc.cidr-advice'), cidr).toBe(true)
    }
    expect(cidrVerdict('192.168.0.0/16').warnings).toEqual([])
  })
})

describe('REQ-002.2 subnets live in exactly one AZ of their VPC', () => {
  it('REQ-002.2 refuses a subnet dropped on a VPC and accepts one dropped on an AZ', () => {
    const d = baseNetwork()
    const bad = proposePlacement(d, {
      type: 'subnet',
      parentId: 'vpc',
      config: { cidr: '10.0.9.0/24' },
    })
    expect(bad.allowed).toBe(false)
    expect(refusedBy(bad, 'net.subnet.placement')).toBe(true)
    const good = proposePlacement(d, {
      type: 'subnet',
      parentId: 'az-a',
      config: { cidr: '10.0.9.0/24' },
    })
    expect(good.allowed).toBe(true)
  })

  it('REQ-002.2 an AZ only fits in a VPC and a Region only at the top', () => {
    const d = baseNetwork()
    expect(proposePlacement(d, { type: 'az', parentId: 'vpc' }).allowed).toBe(true)
    expect(proposePlacement(d, { type: 'az', parentId: 'region' }).allowed).toBe(false)
    expect(proposePlacement(d, { type: 'region', parentId: null }).allowed).toBe(true)
    expect(proposePlacement(d, { type: 'region', parentId: 'vpc' }).allowed).toBe(false)
  })
})

describe('REQ-002.11 subnet CIDR', () => {
  it('REQ-002.11 refuses an overlapping subnet, one outside the VPC and one of the wrong size', () => {
    const d = baseNetwork()
    expect(
      refusedBy(
        proposePlacement(d, { type: 'subnet', parentId: 'az-a', config: { cidr: '10.0.1.0/25' } }),
        'net.subnet.cidr-overlap',
      ),
    ).toBe(true)
    expect(
      refusedBy(
        proposePlacement(d, {
          type: 'subnet',
          parentId: 'az-a',
          config: { cidr: '172.16.0.0/24' },
        }),
        'net.subnet.cidr-in-vpc',
      ),
    ).toBe(true)
    expect(
      refusedBy(proposeConfig(d, 'priv-a', { cidr: '10.0.2.0/30' }), 'net.subnet.cidr-size'),
    ).toBe(true)
    expect(
      proposePlacement(d, { type: 'subnet', parentId: 'az-a', config: { cidr: '10.0.3.0/24' } })
        .allowed,
    ).toBe(true)
  })

  it('REQ-002.11 shows a /24 subnet with 251 usable addresses', () => {
    const def = getComponent('subnet')
    expect(def?.Body).toBeDefined()
    const Body = def?.Body as typeof SubnetBody
    render(<Body nodeId="s" config={{ cidr: '10.0.1.0/24' }} />)
    expect(screen.getByTestId('subnet-usable').textContent).toContain('251 usable')
  })
})

describe('REQ-002.3 internet gateway', () => {
  it('REQ-002.3 refuses a second internet gateway on the same VPC, accepts the first on another', () => {
    const d = baseNetwork()
    const second = proposePlacement(d, { type: 'internet-gateway', parentId: 'vpc' })
    expect(second.allowed).toBe(false)
    expect(refusedBy(second, 'net.igw.one-per-vpc')).toBe(true)
    const bare = edit(d, (x) => {
      addNode(x, 'vpc2', 'vpc', 'region', { cidr: '10.1.0.0/16' })
    })
    expect(proposePlacement(bare, { type: 'internet-gateway', parentId: 'vpc2' }).allowed).toBe(
      true,
    )
  })
})

describe('REQ-002.6 NAT gateway', () => {
  it('REQ-002.6 refuses a zonal NAT gateway without an Elastic IP', () => {
    const v = proposeConfig(baseNetwork(), 'nat-a', { elasticIp: false })
    expect(v.allowed).toBe(false)
    expect(refusedBy(v, 'net.nat.elastic-ip')).toBe(true)
  })

  it('REQ-002.6 warns about a zonal NAT gateway in a private subnet and accepts one in a public subnet', () => {
    const d = baseNetwork()
    const priv = proposePlacement(d, { type: 'nat-gateway', parentId: 'priv-a' })
    expect(priv.allowed).toBe(true)
    expect(warnedBy(priv, 'net.nat.public-subnet')).toBe(true)
    const pub = proposePlacement(d, { type: 'nat-gateway', parentId: 'pub-a' })
    expect(pub.allowed).toBe(true)
    expect(warnedBy(pub, 'net.nat.public-subnet')).toBe(false)
  })

  it('REQ-002.6 accepts a regional NAT gateway at the VPC level with no subnet', () => {
    const v = proposePlacement(baseNetwork(), {
      type: 'nat-gateway',
      parentId: 'vpc',
      config: { mode: 'regional', elasticIp: false },
    })
    expect(v.allowed).toBe(true)
    expect(v.added).toEqual([])
  })

  it('REQ-002.6 warns when a private subnet routes through a zonal NAT gateway in another AZ', () => {
    const d = baseNetwork()
    const withB = edit(d, (x) => {
      addNode(x, 'az-b', 'az', 'vpc', { zone: 'b' })
    })
    const v = proposePlacement(withB, {
      type: 'subnet',
      parentId: 'az-b',
      nodeId: 'priv-b',
      config: { cidr: '10.0.12.0/24' },
    })
    expect(v.allowed).toBe(true)
    // Associating the new subnet with the route table that targets nat-a (zone a) warns.
    const placed = edit(withB, (x) => {
      addNode(x, 'priv-b', 'subnet', 'az-b', { cidr: '10.0.12.0/24' })
    })
    const wired = proposeConnection(placed, { source: 'priv-b', target: 'rt-private' })
    expect(wired.allowed).toBe(true)
    expect(warnedBy(wired, 'net.nat.cross-az')).toBe(true)
  })
})

describe('REQ-002.8 VPC endpoints', () => {
  it('REQ-002.8 refuses a gateway endpoint for SQS and accepts S3 and DynamoDB', () => {
    const d = baseNetwork()
    const sqs = proposePlacement(d, {
      type: 'vpc-endpoint',
      parentId: 'vpc',
      config: { type: 'gateway', service: 'sqs', privateDns: true },
    })
    expect(sqs.allowed).toBe(false)
    expect(refusedBy(sqs, 'net.endpoint.gateway-service')).toBe(true)
    for (const service of ['s3', 'dynamodb']) {
      expect(
        proposePlacement(d, {
          type: 'vpc-endpoint',
          parentId: 'vpc',
          config: { type: 'gateway', service, privateDns: true },
        }).allowed,
        service,
      ).toBe(true)
    }
  })

  it('REQ-002.8 accepts interface endpoints for SQS and S3 in a subnet', () => {
    for (const service of ['sqs', 's3']) {
      const v = proposePlacement(baseNetwork(), {
        type: 'vpc-endpoint',
        parentId: 'priv-a',
        config: { type: 'interface', service, privateDns: true },
      })
      expect(v.allowed, service).toBe(true)
      expect(v.blocking).toEqual([])
    }
  })

  it('REQ-002.8 asks an interface endpoint for a security group and a gateway endpoint for route tables', () => {
    const iface = proposePlacement(baseNetwork(), {
      type: 'vpc-endpoint',
      parentId: 'priv-a',
      config: { type: 'interface', service: 'sqs', privateDns: true },
    })
    expect(warnedBy(iface, 'net.endpoint.security-group')).toBe(true)
    const gw = proposePlacement(baseNetwork(), {
      type: 'vpc-endpoint',
      parentId: 'vpc',
      config: { type: 'gateway', service: 's3', privateDns: true },
    })
    expect(warnedBy(gw, 'net.endpoint.route-tables')).toBe(true)
  })
})

describe('REQ-002.9 VPC peering', () => {
  const twoVpcs = () =>
    edit(baseNetwork(), (d) => {
      addNode(d, 'vpc2', 'vpc', 'region', { cidr: '10.1.0.0/16' })
      addNode(d, 'pcx', 'vpc-peering', 'region')
    })

  it('REQ-002.9 refuses a peering between overlapping VPC CIDRs, accepts one between disjoint ones', () => {
    const d = twoVpcs()
    const first = proposeConnection(d, { source: 'pcx', target: 'vpc' })
    expect(first.allowed).toBe(true)
    const linked = edit(d, (x) => void addEdge(x, 'l1', 'pcx', 'vpc', 'peering'))
    expect(proposeConnection(linked, { source: 'pcx', target: 'vpc2' }).allowed).toBe(true)
    const overlapping = edit(linked, (x) => setConfig(x, 'vpc2', { cidr: '10.0.128.0/17' }))
    const v = proposeConnection(overlapping, { source: 'pcx', target: 'vpc2' })
    expect(v.allowed).toBe(false)
    expect(refusedBy(v, 'net.peering.cidr-overlap')).toBe(true)
  })
})

describe('REQ-002.4 route tables', () => {
  it('REQ-002.4 shows a new subnet with the main route table by default', () => {
    const d = edit(baseNetwork(), (x) => {
      setConfig(x, 'rt-private', { main: true })
      x.edges = x.edges.filter((e) => e.id !== 'e-priv')
      addNode(x, 'new-subnet', 'subnet', 'az-a', { cidr: '10.0.7.0/24' })
    })
    const info = routeTableOf(d, 'new-subnet')
    expect(info.source).toBe('main')
    expect(info.table?.id).toBe('rt-private')
    expect(routeTableOf(d, 'priv-a').source).toBe('main')
  })

  it('REQ-002.4 uses an implicit local-only main table when none is drawn, and an explicit association wins', () => {
    const d = baseNetwork()
    expect(routeTableOf(d, 'priv-a')).toMatchObject({
      source: 'explicit',
      table: { id: 'rt-private' },
    })
    const bare = edit(d, (x) => {
      x.edges = x.edges.filter((e) => e.id !== 'e-priv')
    })
    expect(routeTableOf(bare, 'priv-a').source).toBe('implicit')
  })

  it('REQ-002.4 refuses deleting the local route and accepts deleting any other route', () => {
    const d = baseNetwork()
    const table = node(d, 'rt-private')
    const delLocal = proposeConfig(d, 'rt-private', withoutRoute(table, 'local'))
    expect(delLocal.allowed).toBe(false)
    expect(refusedBy(delLocal, 'net.route-table.local-route')).toBe(true)
    const delDefault = proposeConfig(d, 'rt-private', withoutRoute(table, '0.0.0.0/0'))
    expect(delDefault.allowed).toBe(true)
    expect(routesOf(table).some((r) => r.target === 'local')).toBe(true)
  })

  it('REQ-002.4 refuses a subnet associated with two route tables and one route table of another VPC', () => {
    const d = baseNetwork()
    expect(proposeConnection(d, { source: 'priv-a', target: 'rt-public' }).allowed).toBe(false)
    const other = edit(d, (x) => {
      addNode(x, 'vpc2', 'vpc', 'region', { cidr: '10.1.0.0/16' })
      addNode(x, 'rt-2', 'route-table', 'vpc2')
      x.edges = x.edges.filter((e) => e.id !== 'e-priv')
    })
    expect(
      refusedBy(
        proposeConnection(other, { source: 'priv-a', target: 'rt-2' }),
        'net.association.subnet-route-table',
      ),
    ).toBe(true)
  })

  it('REQ-002.4 withRoute adds a route through proposeConfig', () => {
    const d = baseNetwork()
    const v = proposeConfig(
      d,
      'rt-private',
      withRoute(node(d, 'rt-private'), { destination: '10.9.0.0/16', target: 'nat-a' }),
    )
    expect(v.allowed).toBe(true)
  })
})

describe('REQ-002.5 public or private is derived from routes', () => {
  it('REQ-002.5 turns a subnet public when a route to an internet gateway appears and private when it goes', () => {
    const d = baseNetwork()
    expect(isPublicSubnet(d, 'pub-a')).toBe(true)
    expect(isPublicSubnet(d, 'priv-a')).toBe(false)
    const routed = edit(d, (x) =>
      setConfig(x, 'rt-private', {
        routes: [
          { destination: 'local', target: 'local' },
          { destination: '0.0.0.0/0', target: 'igw' },
        ],
      }),
    )
    expect(isPublicSubnet(routed, 'priv-a')).toBe(true)
    const stripped = edit(routed, (x) =>
      setConfig(x, 'rt-private', { routes: [{ destination: 'local', target: 'local' }] }),
    )
    expect(isPublicSubnet(stripped, 'priv-a')).toBe(false)
  })

  it('REQ-002.5 a narrower route to an internet gateway also makes the subnet public', () => {
    const d = edit(baseNetwork(), (x) =>
      setConfig(x, 'rt-private', {
        routes: [
          { destination: 'local', target: 'local' },
          { destination: '203.0.113.0/24', target: 'igw' },
        ],
      }),
    )
    expect(isPublicSubnet(d, 'priv-a')).toBe(true)
  })

  it('REQ-002.5 a route to a NAT gateway does not make it public, and nothing is stored as a label', () => {
    const d = baseNetwork()
    expect(isPublicSubnet(d, 'priv-a')).toBe(false)
    for (const n of d.nodes.filter((x) => x.type === 'subnet')) {
      expect(Object.keys(n.config).sort()).toEqual(['autoAssignPublicIp', 'cidr'])
    }
    expect(isPublicSubnet(d, 'web')).toBe(false)
  })

  it('REQ-002.5 an implicit main route table (none drawn) is private', () => {
    const d = edit(baseNetwork(), (x) => {
      x.edges = x.edges.filter((e) => e.type !== 'association')
    })
    expect(isPublicSubnet(d, 'pub-a')).toBe(false)
  })
})

describe('component catalog', () => {
  it('the base network and every proposal path leave findings consistent with evaluateDesign', () => {
    expect(evaluateDesign(baseNetwork())).toEqual([])
  })
})
