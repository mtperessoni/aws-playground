import { beforeEach, describe, expect, it } from 'vitest'
import type { Design } from '@/core/design/schema'
import { explain } from '@/core/i18n'
import type { JsonValue } from '@/core/json'
import { canReach } from './reachability'
import {
  addEdge,
  addNode,
  baseNetwork,
  edit,
  node,
  registerNetwork,
  removeNode,
  setConfig,
} from './testkit'

beforeEach(registerNetwork)

const text = (r: ReturnType<typeof canReach>) =>
  r.blockedAt?.note ? explain(r.blockedAt.note) : ''

describe('REQ-002.10 the trace names the blocking hop', () => {
  it('REQ-002.10 a private instance without a NAT gateway: "route table: no route to a NAT or internet gateway"', () => {
    const d = edit(baseNetwork(), (x) =>
      setConfig(x, 'rt-private', { routes: [{ destination: 'local', target: 'local' }] }),
    )
    const r = canReach(d, 'web', 'internet')
    expect(r.reachable).toBe(false)
    expect(r.blockedAt?.nodeId).toBe('rt-private')
    expect(r.blockedAt?.via?.kind).toBe('route')
    expect(text(r)).toContain('route table: no route to a NAT or internet gateway')
    expect(r.hops.at(-1)).toBe(r.blockedAt)
  })

  it('REQ-002.10 the same instance reaches the internet through the NAT gateway, hop by hop', () => {
    const r = canReach(baseNetwork(), 'web', 'internet')
    expect(r.reachable).toBe(true)
    expect(r.blockedAt).toBeUndefined()
    expect(r.hops.every((h) => h.ok)).toBe(true)
    const path = r.hops.map((h) => h.nodeId)
    expect(path).toEqual(expect.arrayContaining(['web', 'rt-private', 'nat-a', 'rt-public', 'igw']))
    expect(path.indexOf('rt-private')).toBeLessThan(path.indexOf('nat-a'))
    expect(path.indexOf('nat-a')).toBeLessThan(path.indexOf('igw'))
  })

  it('REQ-002.10 a NAT gateway in a subnet without an internet route blocks at the NAT subnet route table', () => {
    const d = edit(baseNetwork(), (x) =>
      setConfig(x, 'rt-public', { routes: [{ destination: 'local', target: 'local' }] }),
    )
    const r = canReach(d, 'web', 'internet')
    expect(r.reachable).toBe(false)
    expect(r.blockedAt?.nodeId).toBe('rt-public')
    expect(text(r)).toContain('NAT gateway')
  })

  it('REQ-002.10 a dangling route (blackhole) blocks and says so', () => {
    const d = edit(baseNetwork(), (x) => removeNode(x, 'nat-a'))
    const r = canReach(d, 'web', 'internet')
    expect(r.reachable).toBe(false)
    expect(text(r)).toContain('blackhole')
  })

  it('REQ-002.10 names the node when the question itself is wrong', () => {
    expect(canReach(baseNetwork(), 'web', 'nope').blockedAt?.nodeId).toBe('nope')
    const r = canReach(baseNetwork(), 'rt-private', 'internet')
    expect(r.reachable).toBe(false)
    expect(text(r)).toContain('does not send or receive traffic')
  })

  it('REQ-002.10 a regional NAT gateway serves the whole VPC and needs an internet gateway', () => {
    const regional = edit(baseNetwork(), (x) => {
      removeNode(x, 'nat-a')
      addNode(x, 'nat-r', 'nat-gateway', 'vpc', { mode: 'regional', elasticIp: false })
      setConfig(x, 'rt-private', {
        routes: [
          { destination: 'local', target: 'local' },
          { destination: '0.0.0.0/0', target: 'nat-r' },
        ],
      })
    })
    expect(canReach(regional, 'web', 'internet').reachable).toBe(true)
    const noIgw = edit(regional, (x) => removeNode(x, 'igw'))
    const r = canReach(noIgw, 'web', 'internet')
    expect(r.reachable).toBe(false)
    expect(text(r)).toContain('internet gateway')
  })
})

describe('REQ-002.7 security groups decide, and are stateful', () => {
  it('REQ-002.7 443 from the ALB security group plus the default egress allows ALB to web', () => {
    const r = canReach(baseNetwork(), 'alb', 'web', { port: 443 })
    expect(r.reachable).toBe(true)
    expect(r.hops.map((h) => h.via?.kind)).toEqual(
      expect.arrayContaining(['security-group', 'route']),
    )
  })

  it('REQ-002.7 no inbound rule for the port blocks, naming the destination security group', () => {
    const r = canReach(baseNetwork(), 'alb', 'web', { port: 80 })
    expect(r.reachable).toBe(false)
    expect(r.blockedAt?.nodeId).toBe('sg-app')
    expect(text(r)).toContain('no inbound rule')
  })

  it('REQ-002.7 removing the source egress rules blocks at the source security group', () => {
    const d = edit(baseNetwork(), (x) => setConfig(x, 'sg-alb', { outbound: [] }))
    const r = canReach(d, 'alb', 'web', { port: 443 })
    expect(r.reachable).toBe(false)
    expect(r.blockedAt?.nodeId).toBe('sg-alb')
    expect(text(r)).toContain('no outbound rule')
  })

  it('REQ-002.7 a narrower egress rule allows only what it names', () => {
    const d = edit(baseNetwork(), (x) =>
      setConfig(x, 'sg-alb', {
        outbound: [{ protocol: 'tcp', fromPort: 443, toPort: 443, securityGroupId: 'sg-app' }],
      }),
    )
    expect(canReach(d, 'alb', 'web', { port: 443 }).reachable).toBe(true)
    expect(canReach(d, 'alb', 'web', { port: 22 }).reachable).toBe(false)
  })

  it('REQ-002.7 a CIDR rule matches by the subnet of the source', () => {
    const d = edit(baseNetwork(), (x) =>
      setConfig(x, 'sg-app', {
        inbound: [{ protocol: 'tcp', fromPort: 443, toPort: 443, cidr: '10.0.1.0/24' }],
      }),
    )
    expect(canReach(d, 'alb', 'web', { port: 443 }).reachable).toBe(true)
    const wrong = edit(baseNetwork(), (x) =>
      setConfig(x, 'sg-app', {
        inbound: [{ protocol: 'tcp', fromPort: 443, toPort: 443, cidr: '10.0.9.0/24' }],
      }),
    )
    expect(canReach(wrong, 'alb', 'web', { port: 443 }).reachable).toBe(false)
  })

  it('REQ-002.7 return traffic is not checked: only the request direction needs rules', () => {
    // web has no inbound rule for alb, yet web -> alb works when alb allows it in.
    const d = edit(baseNetwork(), (x) =>
      setConfig(x, 'sg-alb', {
        inbound: [{ protocol: 'tcp', fromPort: 8443, toPort: 8443, securityGroupId: 'sg-app' }],
      }),
    )
    expect(canReach(d, 'web', 'alb', { port: 8443 }).reachable).toBe(true)
    expect(canReach(d, 'alb', 'web', { port: 443 }).reachable).toBe(true)
  })

  it('REQ-002.7 the port comes from a traffic edge between the two nodes when none is given', () => {
    const d = edit(baseNetwork(), (x) => {
      x.edges.push({
        id: 'traffic',
        source: 'alb',
        target: 'web',
        type: 'traffic',
        config: { port: 8080 },
      })
    })
    expect(canReach(d, 'alb', 'web').reachable).toBe(false)
    expect(canReach(baseNetwork(), 'alb', 'web').reachable).toBe(true)
  })

  it('REQ-002.7 a node with no security group drawn uses the default group: all out, nothing in', () => {
    const d = edit(baseNetwork(), (x) => {
      addNode(x, 'tool', 'ec2', 'priv-a')
      addNode(x, 'tool2', 'ec2', 'priv-a')
    })
    expect(canReach(d, 'tool', 'internet').reachable).toBe(true)
    expect(canReach(d, 'alb', 'tool', { port: 443 }).reachable).toBe(false)
    expect(canReach(d, 'tool', 'tool2', { port: 443 }).reachable).toBe(true)
  })
})

describe('REQ-002.5 internet to the VPC needs a public subnet and a public address', () => {
  it('REQ-002.5 clients reach a load balancer in a public subnet through the internet gateway', () => {
    const r = canReach(baseNetwork(), 'clients', 'alb', { port: 443 })
    expect(r.reachable).toBe(true)
    expect(r.hops.map((h) => h.nodeId)).toEqual(
      expect.arrayContaining(['igw', 'rt-public', 'sg-alb']),
    )
  })

  it('REQ-002.5 a private subnet is not reachable from the internet, even with a NAT gateway', () => {
    const r = canReach(baseNetwork(), 'clients', 'web', { port: 443 })
    expect(r.reachable).toBe(false)
    expect(r.blockedAt?.nodeId).toBe('rt-private')
    expect(text(r)).toContain('private subnet')
  })

  it('REQ-002.5 the security group still has the last word on a public subnet', () => {
    const d = edit(baseNetwork(), (x) => setConfig(x, 'sg-alb', { inbound: [] }))
    const r = canReach(d, 'clients', 'alb', { port: 443 })
    expect(r.reachable).toBe(false)
    expect(r.blockedAt?.nodeId).toBe('sg-alb')
  })

  it('REQ-002.5 a VPC without an internet gateway is closed', () => {
    const d = edit(baseNetwork(), (x) => removeNode(x, 'igw'))
    const r = canReach(d, 'clients', 'alb', { port: 443 })
    expect(r.reachable).toBe(false)
    expect(text(r)).toContain('no internet gateway')
  })

  it('REQ-002.5 an instance in a public subnet needs a public IPv4 address or an Elastic IP', () => {
    const base = edit(baseNetwork(), (x) => {
      addNode(x, 'bastion', 'ec2', 'pub-a', {})
      addEdge(x, 'e-bastion-sg', 'bastion', 'sg-alb', 'security-group')
    })
    expect(canReach(base, 'bastion', 'internet').reachable).toBe(true) // the subnet auto-assigns a public address
    const noIp = edit(base, (x) => setConfig(x, 'pub-a', { autoAssignPublicIp: false }))
    const r = canReach(noIp, 'bastion', 'internet')
    expect(r.reachable).toBe(false)
    expect(text(r)).toContain('public address')
    const eip = edit(noIp, (x) => setConfig(x, 'bastion', { elasticIp: true }))
    expect(canReach(eip, 'bastion', 'internet').reachable).toBe(true)
    expect(
      canReach(
        edit(noIp, (x) => setConfig(x, 'bastion', { associatePublicIp: true })),
        'bastion',
        'internet',
      ).reachable,
    ).toBe(true)
  })
})

describe('REQ-002.9 peering is never transitive', () => {
  /** Three VPCs A (10.0/16), B (10.1/16), C (10.2/16), each with a subnet, a route table and an instance. */
  function threeVpcs(): Design {
    const d = edit(baseNetwork(), (x) => {
      for (const [id, cidr] of [
        ['b', '10.1.0.0/16'],
        ['c', '10.2.0.0/16'],
      ] as const) {
        addNode(x, `vpc-${id}`, 'vpc', 'region', { cidr }, `vpc-${id}`)
        addNode(x, `az-${id}`, 'az', `vpc-${id}`, { zone: 'a' })
        addNode(x, `sub-${id}`, 'subnet', `az-${id}`, { cidr: cidr.replace('.0.0/16', '.1.0/24') })
        addNode(x, `rt-${id}`, 'route-table', `vpc-${id}`, {
          main: false,
          routes: [{ destination: 'local', target: 'local' }],
        })
        addNode(x, `sg-${id}`, 'security-group', `vpc-${id}`, {
          inbound: [{ protocol: 'all', fromPort: 0, toPort: 65535, cidr: '10.0.0.0/8' }],
          outbound: [{ protocol: 'all', fromPort: 0, toPort: 65535, cidr: '0.0.0.0/0' }],
        })
        addNode(x, `vm-${id}`, 'ec2', `sub-${id}`)
        addEdge(x, `a-${id}`, `sub-${id}`, `rt-${id}`)
        addEdge(x, `s-${id}`, `vm-${id}`, `sg-${id}`, 'security-group')
      }
      addEdge(x, 'e-web-sg-all', 'web', 'sg-b', 'security-group')
      setConfig(x, 'sg-app', {
        inbound: [{ protocol: 'all', fromPort: 0, toPort: 65535, cidr: '10.0.0.0/8' }],
      })
      for (const [p, v1, v2] of [
        ['pcx-ab', 'vpc', 'vpc-b'],
        ['pcx-bc', 'vpc-b', 'vpc-c'],
      ] as const) {
        addNode(x, p, 'vpc-peering', 'region')
        addEdge(x, `${p}-1`, p, v1, 'peering')
        addEdge(x, `${p}-2`, p, v2, 'peering')
      }
    })
    return d
  }
  const route = (d: Design, table: string, destination: string, target: string) =>
    setConfig(d, table, {
      routes: [...(node(d, table).config.routes as JsonValue[]), { destination, target }],
    })

  it('REQ-002.9 A and B are reachable once both sides have a route through the peering connection', () => {
    const d = edit(threeVpcs(), (x) => {
      route(x, 'rt-private', '10.1.0.0/16', 'pcx-ab')
      route(x, 'rt-b', '10.0.0.0/16', 'pcx-ab')
    })
    const r = canReach(d, 'web', 'vm-b')
    expect(r.reachable).toBe(true)
    expect(r.hops.some((h) => h.via?.kind === 'peering' && h.nodeId === 'pcx-ab')).toBe(true)
  })

  it('REQ-002.9 the destination VPC needs a route back, or replies are lost', () => {
    const d = edit(threeVpcs(), (x) => route(x, 'rt-private', '10.1.0.0/16', 'pcx-ab'))
    const r = canReach(d, 'web', 'vm-b')
    expect(r.reachable).toBe(false)
    expect(r.blockedAt?.nodeId).toBe('rt-b')
    expect(text(r)).toContain('route back')
  })

  it('REQ-002.9 A-B and B-C peered: A cannot reach C, with a route to the wrong peering', () => {
    const d = edit(threeVpcs(), (x) => {
      route(x, 'rt-private', '10.1.0.0/16', 'pcx-ab')
      route(x, 'rt-private', '10.2.0.0/16', 'pcx-ab')
      route(x, 'rt-b', '10.0.0.0/16', 'pcx-ab')
      route(x, 'rt-b', '10.2.0.0/16', 'pcx-bc')
      route(x, 'rt-c', '10.1.0.0/16', 'pcx-bc')
    })
    expect(canReach(d, 'vm-b', 'vm-c').reachable).toBe(true)
    const r = canReach(d, 'web', 'vm-c')
    expect(r.reachable).toBe(false)
    expect(r.blockedAt?.via?.kind).toBe('peering')
    expect(text(r)).toContain('not transitive')
  })

  it('REQ-002.9 A-B and B-C peered: A cannot reach C, with no route at all', () => {
    const d = edit(threeVpcs(), (x) => {
      setConfig(x, 'rt-private', {
        routes: [
          { destination: 'local', target: 'local' },
          { destination: '10.1.0.0/16', target: 'pcx-ab' },
        ],
      })
      route(x, 'rt-b', '10.0.0.0/16', 'pcx-ab')
    })
    const r = canReach(d, 'web', 'vm-c')
    expect(r.reachable).toBe(false)
    expect(r.blockedAt?.nodeId).toBe('rt-private')
    expect(text(r)).toContain('no route')
  })

  it('REQ-002.9 a NAT gateway or internet gateway of the peer VPC cannot be used through the peering', () => {
    const d = edit(threeVpcs(), (x) => {
      route(x, 'rt-private', '10.1.0.0/16', 'igw')
    })
    const r = canReach(d, 'web', 'vm-b')
    expect(r.reachable).toBe(false)
    expect(text(r)).toContain('not to a peering connection')
  })
})

describe('REQ-002.8 reaching AWS services', () => {
  const noNat = () =>
    edit(baseNetwork(), (x) =>
      setConfig(x, 'rt-private', { routes: [{ destination: 'local', target: 'local' }] }),
    )

  it('REQ-002.8 a private subnet without NAT or endpoint cannot reach S3', () => {
    const r = canReach(noNat(), 'web', 's3')
    expect(r.reachable).toBe(false)
    expect(r.blockedAt?.nodeId).toBe('rt-private')
  })

  it('REQ-002.8 a gateway endpoint associated with the route table gives private access to S3', () => {
    const d = edit(noNat(), (x) => {
      addNode(x, 'ep-s3', 'vpc-endpoint', 'vpc', { type: 'gateway', service: 's3' })
      addEdge(x, 'e-ep', 'ep-s3', 'rt-private')
    })
    const r = canReach(d, 'web', 's3')
    expect(r.reachable).toBe(true)
    expect(r.hops.some((h) => h.via?.kind === 'endpoint' && h.nodeId === 'ep-s3')).toBe(true)
    // The same endpoint does not help with other services or the internet.
    expect(canReach(d, 'web', 'internet').reachable).toBe(false)
  })

  it('REQ-002.8 an endpoint not associated with the subnet route table does not help', () => {
    const d = edit(noNat(), (x) =>
      addNode(x, 'ep-s3', 'vpc-endpoint', 'vpc', { type: 'gateway', service: 's3' }),
    )
    expect(canReach(d, 'web', 's3').reachable).toBe(false)
  })

  it('REQ-002.8 an interface endpoint works when its security group allows HTTPS from the caller', () => {
    const open = edit(noNat(), (x) => {
      addNode(x, 'ep-sqs', 'vpc-endpoint', 'priv-a', { type: 'interface', service: 'sqs' })
      addNode(x, 'sqs', 'sqs', 'region')
      addNode(x, 'sg-ep', 'security-group', 'vpc', {
        inbound: [{ protocol: 'tcp', fromPort: 443, toPort: 443, securityGroupId: 'sg-app' }],
      })
      addEdge(x, 'e-ep-sg', 'ep-sqs', 'sg-ep', 'security-group')
    })
    const r = canReach(open, 'web', 'sqs')
    expect(r.reachable).toBe(true)
    expect(r.hops.some((h) => h.via?.kind === 'endpoint' && h.nodeId === 'ep-sqs')).toBe(true)
    const closed = edit(open, (x) => setConfig(x, 'sg-ep', { inbound: [] }))
    const blocked = canReach(closed, 'web', 'sqs')
    expect(blocked.reachable).toBe(false)
    expect(blocked.blockedAt?.nodeId).toBe('sg-ep')
  })

  it('REQ-002.8 with a NAT gateway the public service address is reachable too', () => {
    expect(canReach(baseNetwork(), 'web', 's3').reachable).toBe(true)
  })
})

describe('REQ-002.4 routing inside a VPC', () => {
  it('REQ-002.4 two subnets of one VPC reach each other through the local route', () => {
    const r = canReach(baseNetwork(), 'alb', 'web', { port: 443 })
    expect(r.reachable).toBe(true)
    expect(r.hops.some((h) => h.via?.kind === 'route' && h.nodeId === 'rt-public')).toBe(true)
  })

  it('REQ-002.4 a subnet with no route table drawn still reaches its own VPC (implicit main table)', () => {
    const d = edit(baseNetwork(), (x) => {
      x.edges = x.edges.filter((e) => e.type !== 'association')
    })
    expect(canReach(d, 'alb', 'web', { port: 443 }).reachable).toBe(true)
    expect(canReach(d, 'web', 'internet').reachable).toBe(false)
  })

  it('REQ-002.4 a load balancer drawn at the VPC level is traced through the public subnets of that VPC', () => {
    const d = edit(baseNetwork(), (x) => {
      addNode(x, 'front', 'alb', 'vpc')
      addEdge(x, 'e-front-sg', 'front', 'sg-alb', 'security-group')
    })
    expect(canReach(d, 'clients', 'front', { port: 443 }).reachable).toBe(true)
    const listed = edit(d, (x) => setConfig(x, 'front', { subnetIds: ['priv-a'] }))
    expect(canReach(listed, 'clients', 'front', { port: 443 }).reachable).toBe(false)
  })
})
