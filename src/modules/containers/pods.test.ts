import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { getInstanceType, INSTANCE_TYPES } from '@/modules/services/instanceTypes'
import {
  appPodCapacity,
  distribute,
  enisNeeded,
  ipsConsumedByNode,
  matchesSelector,
  maxPodsPerNode,
  type PodNode,
  parseLabels,
  placeFargatePods,
  placePods,
  podIpSlots,
  wildcardMatch,
} from './pods'

const spec = (type: string) => {
  const s = getInstanceType(type)
  if (!s) throw new Error(`no ${type}`)
  return s
}

describe('REQ-007.3 pod cap per instance type', () => {
  it('an m5.large holds 29 pods: 3 ENIs x (10 - 1) + 2', () => {
    expect(maxPodsPerNode(spec('m5.large'))).toBe(29)
    expect(podIpSlots(spec('m5.large'))).toBe(27)
    expect(appPodCapacity(spec('m5.large'))).toBe(27)
  })

  it('matches the table of the EKS guide for more instance types', () => {
    // ENIs x (IPv4 per ENI - 1) + 2, with the ENI limits of the EC2 instance types guide.
    expect(maxPodsPerNode(spec('t3.micro'))).toBe(4)
    expect(maxPodsPerNode(spec('t3.small'))).toBe(11)
    expect(maxPodsPerNode(spec('t3.medium'))).toBe(17)
    expect(maxPodsPerNode(spec('m5.xlarge'))).toBe(58)
    expect(maxPodsPerNode(spec('c5.4xlarge'))).toBe(234)
  })

  it('a managed node group caps at 110 below 30 vCPUs', () => {
    const big = spec('m5.4xlarge')
    expect(maxPodsPerNode(big)).toBe(234)
    expect(maxPodsPerNode(big, { managed: true })).toBe(110)
    expect(maxPodsPerNode(spec('m5.large'), { managed: true })).toBe(29)
  })

  it('caps at 250 from 30 vCPUs', () => {
    const huge = { vcpu: 48, maxEnis: 15, ipv4PerEni: 50 }
    expect(maxPodsPerNode(huge)).toBe(15 * 49 + 2)
    expect(maxPodsPerNode(huge, { managed: true })).toBe(250)
  })

  it('every instance type of the table has a positive cap that the formula explains', () => {
    for (const t of INSTANCE_TYPES) {
      expect(maxPodsPerNode(t)).toBe(t.maxEnis * (t.ipv4PerEni - 1) + 2)
      expect(maxPodsPerNode(t, { managed: true })).toBeLessThanOrEqual(maxPodsPerNode(t))
      expect(appPodCapacity(t, { managed: true })).toBeGreaterThan(0)
    }
  })
})

describe('REQ-007.3 addresses taken by a node', () => {
  it('counts the primary address of every ENI plus one per pod', () => {
    const m5 = spec('m5.large')
    expect(ipsConsumedByNode(m5, 0)).toBe(1)
    expect(ipsConsumedByNode(m5, 9)).toBe(10)
    // The tenth pod needs a second ENI, which brings its own primary address.
    expect(ipsConsumedByNode(m5, 10)).toBe(12)
    expect(enisNeeded(m5, 27)).toBe(3)
  })

  it('a warm ENI keeps a whole interface worth of addresses', () => {
    expect(ipsConsumedByNode(spec('m5.large'), 0, { warmEnis: 1 })).toBe(1 + 10)
  })
})

describe('REQ-007.3 pods go Pending when the node or the subnet is out of addresses', () => {
  const node = (id: string, subnetId: string, type = 'm5.large'): PodNode => ({
    id,
    subnetId,
    spec: spec(type),
    managed: true,
  })

  it('a /28 subnet (11 usable addresses) exhausts: one m5.large takes 9 pods, the rest stay Pending', () => {
    const r = placePods(20, [node('n1', 'a')], { a: 11 })
    // 1 address for the node + 9 pods on its first ENI = 10; the 10th pod needs a second ENI (2 more).
    expect(r.totalPlaced).toBe(9)
    expect(r.pending).toBe(11)
    expect(r.pendingByReason['subnet-ips']).toBe(11)
    expect(r.pendingByReason['node-cap']).toBe(0)
  })

  it('a roomy subnet fills the node pod cap, then pods stay Pending for the cap', () => {
    const r = placePods(40, [node('n1', 'a')], { a: 250 })
    expect(r.totalPlaced).toBe(27)
    expect(r.pendingByReason['node-cap']).toBe(13)
    expect(r.pendingByReason['subnet-ips']).toBe(0)
  })

  it('spreads pods over the nodes, fewest first', () => {
    const r = placePods(7, [node('n1', 'a'), node('n2', 'b')], { a: 250, b: 250 })
    expect(r.placed).toEqual({ n1: 4, n2: 3 })
  })

  it('a node whose subnet has no address does not start', () => {
    const r = placePods(3, [node('n1', 'a'), node('n2', 'b')], { a: 0, b: 250 })
    expect(r.nodesWithoutIp).toEqual(['n1'])
    expect(r.placed).toEqual({ n2: 3 })
  })

  it('no node at all leaves every pod Pending', () => {
    const r = placePods(5, [], {})
    expect(r.pending).toBe(5)
    expect(r.totalPlaced).toBe(0)
  })

  it('Fargate gives each pod an address of the profile subnets and stops when they are full', () => {
    const r = placeFargatePods(10, ['a', 'b'], { a: 3, b: 4 })
    expect(r.totalPlaced).toBe(7)
    expect(r.pending).toBe(3)
    expect(r.placed).toEqual({ a: 3, b: 4 })
  })

  it('property: pods are conserved, no node exceeds its cap and no subnet is overdrawn', () => {
    const types = ['t3.micro', 'm5.large', 'm5.xlarge', 'c5.4xlarge']
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 400 }),
        fc.array(
          fc.record({
            type: fc.constantFrom(...types),
            subnet: fc.constantFrom('a', 'b', 'c'),
          }),
          { minLength: 0, maxLength: 8 },
        ),
        fc.record({
          a: fc.integer({ min: 0, max: 300 }),
          b: fc.integer({ min: 0, max: 300 }),
          c: fc.integer({ min: 0, max: 300 }),
        }),
        (count, defs, free) => {
          const nodes = defs.map((d, i) => node(`n${i}`, d.subnet, d.type))
          const r = placePods(count, nodes, free)
          expect(r.totalPlaced + r.pending).toBe(count)
          for (const n of nodes) {
            const placed = r.placed[n.id]
            if (placed !== undefined)
              expect(placed).toBeLessThanOrEqual(appPodCapacity(n.spec, { managed: true }))
          }
          for (const [s, used] of Object.entries(r.subnetIpsUsed))
            expect(used).toBeLessThanOrEqual(free[s as 'a' | 'b' | 'c'])
        },
      ),
    )
  })

  it('property: more addresses never place fewer pods', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 200 }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        (count, free, extra) => {
          const nodes = [node('n1', 'a'), node('n2', 'a')]
          const small = placePods(count, nodes, { a: free })
          const large = placePods(count, nodes, { a: free + extra })
          expect(large.totalPlaced).toBeGreaterThanOrEqual(small.totalPlaced)
        },
      ),
    )
  })

  it('property: distribute splits a total into near equal parts that add up', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 5000 }),
        fc.integer({ min: 1, max: 30 }),
        (total, k) => {
          const parts = distribute(total, k)
          expect(parts).toHaveLength(k)
          expect(parts.reduce((a, b) => a + b, 0)).toBe(total)
          expect(Math.max(...parts) - Math.min(...parts)).toBeLessThanOrEqual(1)
        },
      ),
    )
  })
})

describe('REQ-007.2 Fargate profile selectors', () => {
  it('matches wildcards: * is any run, ? is exactly one character', () => {
    expect(wildcardMatch('prod*', 'prod')).toBe(true)
    expect(wildcardMatch('prod*', 'prod-metrics')).toBe(true)
    expect(wildcardMatch('value?', 'valuea')).toBe(true)
    expect(wildcardMatch('value?', 'value')).toBe(false)
    expect(wildcardMatch('value?', 'value-a')).toBe(false)
    expect(wildcardMatch('*dev', 'team-dev')).toBe(true)
    expect(wildcardMatch('frontend*?', 'frontend-x')).toBe(true)
    expect(wildcardMatch('default', 'default')).toBe(true)
    expect(wildcardMatch('default', 'defaults')).toBe(false)
  })

  it('property: a pattern without wildcards matches only itself', () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^[a-z0-9-]{0,12}$/),
        fc.stringMatching(/^[a-z0-9-]{0,12}$/),
        (a, b) => {
          expect(wildcardMatch(a, a)).toBe(true)
          expect(wildcardMatch(a, b)).toBe(a === b)
        },
      ),
    )
  })

  it('a pod matches when the namespace matches and it has every label of the selector', () => {
    const sel = { namespace: 'prod-*', labels: parseLabels('app=web, tier=front') }
    expect(
      matchesSelector(sel, { namespace: 'prod-a', labels: { app: 'web', tier: 'front', x: 'y' } }),
    ).toBe(true)
    expect(matchesSelector(sel, { namespace: 'prod-a', labels: { app: 'web' } })).toBe(false)
    expect(matchesSelector(sel, { namespace: 'dev', labels: { app: 'web', tier: 'front' } })).toBe(
      false,
    )
    expect(
      matchesSelector({ namespace: 'default', labels: {} }, { namespace: 'default', labels: {} }),
    ).toBe(true)
  })

  it('parses label text and ignores entries without a value separator', () => {
    expect(parseLabels('a=b, c = d ,junk,=x')).toEqual({ a: 'b', c: 'd' })
    expect(parseLabels('')).toEqual({})
  })
})
