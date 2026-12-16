import { beforeEach, describe, expect, it } from 'vitest'
import { designBuilder } from '@/core/design/builder'
import type { Design } from '@/core/design/schema'
import { evaluateDesign } from '@/core/rules/engine'
import { canReach, isPublicSubnet } from './reachability'
import { applySuggestion, suggestWiring } from './suggest'
import { addEdge, addNode, baseNetwork, edit, node, registerNetwork } from './testkit'

beforeEach(registerNetwork)

/** A VPC with a subnet in each of two AZs and an instance in each, and no wiring at all. */
function unwired(): Design {
  const b = designBuilder('Unwired')
  const region = b.node('region', { id: 'region' })
  const vpc = b.node('vpc', { id: 'vpc', parent: region })
  const azA = b.node('az', { id: 'az-a', parent: vpc, config: { zone: 'a' } })
  const azB = b.node('az', { id: 'az-b', parent: vpc, config: { zone: 'b' } })
  const sa = b.node('subnet', { id: 'sub-a', parent: azA, config: { cidr: '10.0.1.0/24' } })
  const sb = b.node('subnet', { id: 'sub-b', parent: azB, config: { cidr: '10.0.2.0/24' } })
  b.node('ec2', { id: 'vm-a', parent: sa })
  b.node('ec2', { id: 'vm-b', parent: sb })
  b.node('clients', { id: 'clients' })
  return b.build()
}

const blocks = (d: Design) => evaluateDesign(d).filter((f) => f.severity === 'block')

describe('suggestWiring (PRD-001 "suggest wiring")', () => {
  it('makes a subnet public: internet gateway, route table, association, public IPs and a security group', () => {
    const d = unwired()
    const s = suggestWiring(d, 'sub-a', { goal: 'public' })
    expect(s.nodes.map((n) => n.type).sort()).toEqual([
      'internet-gateway',
      'route-table',
      'security-group',
    ])
    expect(s.edges.map((e) => e.type).sort()).toEqual(['association', 'security-group'])
    expect(s.patches).toEqual([{ nodeId: 'sub-a', config: { autoAssignPublicIp: true } }])
    expect(s.summary.length).toBeGreaterThanOrEqual(4)
    expect(s.summary.every((e) => e.key.startsWith('net.suggest.') && e.fallback.length > 10)).toBe(
      true,
    )

    const after = applySuggestion(d, s)
    expect(blocks(after)).toEqual([])
    expect(isPublicSubnet(after, 'sub-a')).toBe(true)
    expect(isPublicSubnet(after, 'sub-b')).toBe(false)
    expect(canReach(after, 'vm-a', 'internet').reachable).toBe(true)
    expect(canReach(after, 'clients', 'vm-a', { port: 443 }).reachable).toBe(true)
    expect(node(after, 'sub-a').config.autoAssignPublicIp).toBe(true)
  })

  it('does not change the original design and keeps every existing node', () => {
    const d = unwired()
    const before = JSON.stringify(d)
    const after = applySuggestion(d, suggestWiring(d, 'vpc', { goal: 'public' }))
    expect(JSON.stringify(d)).toBe(before)
    for (const n of d.nodes) expect(after.nodes.some((x) => x.id === n.id)).toBe(true)
  })

  it('for a VPC, wires every subnet and shares one route table and one security group', () => {
    const s = suggestWiring(unwired(), 'vpc', { goal: 'public' })
    expect(s.nodes.filter((n) => n.type === 'route-table')).toHaveLength(1)
    expect(s.nodes.filter((n) => n.type === 'internet-gateway')).toHaveLength(1)
    expect(s.nodes.filter((n) => n.type === 'security-group')).toHaveLength(1)
    expect(s.edges.filter((e) => e.type === 'association')).toHaveLength(2)
    const after = applySuggestion(unwired(), s)
    expect(isPublicSubnet(after, 'sub-a') && isPublicSubnet(after, 'sub-b')).toBe(true)
  })

  it('gives private subnets outbound internet through one regional NAT gateway', () => {
    const wired = applySuggestion(unwired(), suggestWiring(unwired(), 'sub-a', { goal: 'public' }))
    const s = suggestWiring(wired, 'sub-b', { goal: 'private-egress' })
    expect(s.nodes.map((n) => n.type).sort()).toEqual([
      'nat-gateway',
      'route-table',
      'security-group',
    ])
    const nat = s.nodes.find((n) => n.type === 'nat-gateway')
    expect(nat?.config).toMatchObject({ mode: 'regional' })
    expect(nat?.parentId).toBe('vpc')
    const after = applySuggestion(wired, s)
    expect(blocks(after)).toEqual([])
    expect(canReach(after, 'vm-b', 'internet').reachable).toBe(true)
    expect(canReach(after, 'clients', 'vm-b', { port: 443 }).reachable).toBe(false)
    expect(isPublicSubnet(after, 'sub-b')).toBe(false)
    expect(evaluateDesign(after).filter((f) => f.severity === 'warn')).toEqual([])
  })

  it('reuses an existing NAT gateway of the same zone and an existing route table with the same routes', () => {
    const d = edit(baseNetwork(), (x) => {
      x.nodes.push({
        id: 'priv-2',
        type: 'subnet',
        parentId: 'az-a',
        position: { x: 0, y: 0 },
        name: 'priv-2',
        config: { cidr: '10.0.5.0/24' },
      })
    })
    const s = suggestWiring(d, 'priv-2', { goal: 'private-egress' })
    expect(s.nodes.map((n) => n.type)).toEqual([])
    expect(s.edges).toHaveLength(1)
    expect(s.edges[0]).toMatchObject({ source: 'priv-2', target: 'rt-private' })
    expect(isPublicSubnet(applySuggestion(d, s), 'priv-2')).toBe(false)
  })

  it('is idempotent: applying a suggestion leaves nothing more to suggest', () => {
    for (const goal of ['public', 'private-egress', 'isolated'] as const) {
      const once = applySuggestion(unwired(), suggestWiring(unwired(), 'vpc', { goal }))
      const again = suggestWiring(once, 'vpc', { goal })
      expect(again.nodes, goal).toEqual([])
      expect(again.edges, goal).toEqual([])
      expect(again.patches, goal).toEqual([])
      expect(again.summary[0]?.key, goal).toBe('net.suggest.nothing')
    }
  })

  it('isolated closes a public subnet: a local-only route table and no public IPs', () => {
    const d = edit(baseNetwork(), (x) => {
      addNode(x, 'pub-2', 'subnet', 'az-a', { cidr: '10.0.6.0/24', autoAssignPublicIp: true })
      addEdge(x, 'e-pub-2', 'pub-2', 'rt-public')
    })
    expect(isPublicSubnet(d, 'pub-2')).toBe(true)
    const s = suggestWiring(d, 'pub-2', { goal: 'isolated' })
    expect(s.removeEdgeIds).toEqual(['e-pub-2'])
    const after = applySuggestion(d, s)
    expect(isPublicSubnet(after, 'pub-2')).toBe(false)
    expect(node(after, 'pub-2').config.autoAssignPublicIp).toBe(false)
    expect(isPublicSubnet(after, 'pub-a')).toBe(true)
    expect(blocks(after)).toEqual([])
  })

  it('never rewires the subnet that hosts a NAT gateway away from the internet gateway', () => {
    const s = suggestWiring(baseNetwork(), 'pub-a', { goal: 'isolated' })
    expect(s.nodes).toEqual([])
    expect(s.removeEdgeIds).toEqual([])
    expect(s.summary.some((e) => e.key === 'net.suggest.keeps-nat-subnet')).toBe(true)
  })

  it('answers with an empty suggestion for something that is not in a VPC', () => {
    const s = suggestWiring(unwired(), 'clients')
    expect(s.nodes).toEqual([])
    expect(s.edges).toEqual([])
    expect(suggestWiring(unwired(), 'nope').patches).toEqual([])
  })
})
