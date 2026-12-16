import '@/core/bootstrap'
import { describe, expect, it } from 'vitest'
import { designBuilder } from '@/core/design/builder'
import haWeb from '@/modules/templates/designs/ha-web'
import { defaultRoute, region, subnet, vpc, zone } from '@/modules/templates/network'
import { subnetPlacements } from './placement'

/** Region > VPC > two AZs, a public and a private subnet in each; ids are the subnet names. */
function network() {
  const b = designBuilder('net')
  const net = vpc(b, region(b), 'vpc')
  const a = zone(b, net, 'a')
  const z = zone(b, net, 'b')
  const pubA = subnet(b, a, 'pub-a', 'pub-a', '10.0.1.0/24', { publicIp: true })
  const pubB = subnet(b, z, 'pub-b', 'pub-b', '10.0.2.0/24', { publicIp: true })
  const privA = subnet(b, a, 'priv-a', 'priv-a', '10.0.11.0/24')
  const privB = subnet(b, z, 'priv-b', 'priv-b', '10.0.12.0/24')
  const igw = b.node('internet-gateway', { id: 'igw', parent: net })
  defaultRoute(b, net, 'rt', 'public-routes', igw, [pubA, pubB])
  return { b, net, pubA, pubB, privA, privB }
}

describe('subnetPlacements: where a component the drawing cannot place runs', () => {
  it('the HA web template names the subnets of the fleet, the load balancer, the cache and the standby', () => {
    const lines = subnetPlacements(haWeb.build())
    expect(Object.fromEntries(lines)).toEqual({
      'web-fleet': 'in private-a · private-b',
      alb: 'in public-a · public-b',
      cache: 'subnet group: private-a · private-b',
      db: 'standby in private-b',
    })
  })

  it('shows the automatic choice when no subnet is listed', () => {
    const { b, net } = network()
    b.node('auto-scaling-group', { id: 'asg', parent: net })
    b.node('alb', { id: 'lb', parent: net, config: { scheme: 'internet-facing' } })
    b.node('nlb', { id: 'inner', parent: net, config: { scheme: 'internal' } })
    const lines = subnetPlacements(b.build())
    expect(lines.get('asg')).toBe('in priv-a · priv-b · pub-a · pub-b')
    expect(lines.get('lb')).toBe('in pub-a · pub-b')
    expect(lines.get('inner')).toBe('in priv-a · priv-b · pub-a · pub-b')
  })

  it('a Lambda gets a line only when it is attached to the VPC', () => {
    const { b, net, privA, privB } = network()
    b.node('lambda', { id: 'in-vpc', parent: net, config: { subnetIds: [privA, privB] } })
    const reg = b.build().nodes.find((n) => n.type === 'region')?.id as string
    b.node('lambda', { id: 'regional', parent: reg })
    const lines = subnetPlacements(b.build())
    expect(lines.get('in-vpc')).toBe('in priv-a · priv-b')
    expect(lines.has('regional')).toBe(false)
  })

  it('an internet-facing NLB prefers the public subnets, and a listed subnet shows once', () => {
    const { b, net, privA } = network()
    b.node('nlb', { id: 'edge', parent: net, config: { scheme: 'internet-facing' } })
    b.node('auto-scaling-group', {
      id: 'twice',
      parent: net,
      config: { subnetIds: [privA, privA] },
    })
    const lines = subnetPlacements(b.build())
    expect(lines.get('edge')).toBe('in pub-a · pub-b')
    expect(lines.get('twice')).toBe('in priv-a')
  })

  it('a Multi-AZ database without a standby subnet, and a cache with a one-subnet group, need no line', () => {
    const { b, privA, privB } = network()
    b.node('rds', {
      id: 'db',
      parent: privA,
      config: { multiAz: true, subnetIds: [privA, privB], standbySubnetId: '' },
    })
    b.node('elasticache', {
      id: 'cache',
      parent: privA,
      config: { nodeCount: 2, subnetIds: [privA] },
    })
    expect(subnetPlacements(b.build()).size).toBe(0)
  })

  it('the HA web tour names the subnets its cards show, so renaming one cannot leave it wrong', () => {
    const design = haWeb.build()
    const tour = haWeb.tour.map((s) => s.why).join(' ')
    for (const line of subnetPlacements(design).values())
      for (const name of line.replace(/^(?:in |standby in |subnet group: )/, '').split(' · '))
        expect(tour, name).toContain(name)
  })

  it('a single-AZ database, a one-node cache and an EC2 instance need no line', () => {
    const { b, privA, privB } = network()
    b.node('rds', {
      id: 'db',
      parent: privA,
      config: { multiAz: false, subnetIds: [privA, privB], standbySubnetId: privB },
    })
    b.node('elasticache', {
      id: 'cache',
      parent: privA,
      config: { nodeCount: 1, subnetIds: [privA, privB] },
    })
    b.node('ec2', { id: 'web', parent: privA })
    expect(subnetPlacements(b.build()).size).toBe(0)
  })
})
