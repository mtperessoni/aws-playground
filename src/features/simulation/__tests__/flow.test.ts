import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeDesign } from '@/core/sim/__tests__/fakes'
import type { Frame, NodeSeries, SimulationResult } from '../engine'
import {
  buildOverlay,
  DOT_BUDGET,
  MAX_PARTICLES,
  PARTICLE_BASE_S,
  particlesFor,
  troubleAt,
} from '../overlay'
import { useSimStore } from '../store'
import { load, runAndWait, setup, single1M, singleEc2, teardown } from './testkit'

beforeEach(() => {
  setup()
})
afterEach(teardown)

/** ALB + ASG + RDS: the app tier outruns the database (the golden scenario of the engine). */
function albAsgRds() {
  return makeDesign(
    [
      ['clients', 'clients'],
      ['lb', 'alb', { scheme: 'internet-facing' }],
      ['asg', 'auto-scaling-group', { instanceType: 'c5.xlarge', minSize: 50, maxSize: 50 }],
      ['db', 'rds', { instanceClass: 'db.t3.micro', engine: 'mysql' }],
    ],
    [
      ['clients', 'lb'],
      ['lb', 'asg'],
      ['asg', 'db'],
    ],
    {
      shape: 'ramp',
      targetRps: 1_000_000,
      rampS: 60,
      durationS: 120,
      work: { cpuMs: 2, dbQueries: 1, dbQueryMs: 5, readRatio: 0.8 },
    },
  )
}

async function overlayAtFirstFailure(offset = 0) {
  await runAndWait()
  const { result, report } = useSimStore.getState()
  if (!result || !report?.firstFailure) throw new Error('expected a failing run')
  return buildOverlay(result, report.firstFailure.tick + offset)
}

describe('REQ-004.11 request dots on the edges', () => {
  it('draws no dots without traffic, more dots for more traffic, capped', () => {
    expect(particlesFor(0, 0, 0, 0)).toBeUndefined()
    expect(particlesFor(1, 0, 0, 0)?.count).toBe(1)
    expect(particlesFor(150, 0, 0, 0)?.count).toBe(3)
    expect(particlesFor(1_000_000, 0, 0, 0)?.count).toBe(MAX_PARTICLES)
    expect(particlesFor(1e9, 0, 0, 0)?.count).toBe(MAX_PARTICLES)
  })

  it('slows the dots as the target fills up, up to twice the trip', () => {
    expect(particlesFor(100, 0.2, 0, 0)?.durS).toBe(PARTICLE_BASE_S)
    const busy = particlesFor(100, 0.8, 0, 0)?.durS ?? 0
    expect(busy).toBeGreaterThan(PARTICLE_BASE_S)
    expect(particlesFor(100, 0.99, 0, 0)?.durS).toBeCloseTo(PARTICLE_BASE_S * 2)
    expect(busy).toBeLessThan(PARTICLE_BASE_S * 2)
  })

  it('rounds the failing and blocked shares to quarters', () => {
    const p = particlesFor(100, 0, 0.3, 0.9)
    expect(p?.failShare).toBe(0.25)
    expect(p?.blockedShare).toBe(1)
  })

  it('a healthy run sends ok dots only and flags nothing', async () => {
    load(singleEc2({}, { targetRps: 20, durationS: 30, work: { cpuMs: 20 } }))
    await runAndWait()
    const result = useSimStore.getState().result
    if (!result) throw new Error('no result')
    const o = buildOverlay(result, 10)
    const edge = Object.values(o.edges)[0]
    expect(edge?.particles).toMatchObject({ failShare: 0, blockedShare: 0 })
    expect(edge?.particles?.count).toBeGreaterThan(1)
    for (const n of Object.values(o.nodes)) expect(n.role).toBeUndefined()
    expect(o.nodes.web?.heat).toBeUndefined()
  })
})

describe('REQ-004.11 REQ-004.13 the bottleneck on the canvas', () => {
  it('names the single EC2 as the bottleneck and the clients as affected by it', async () => {
    load(single1M())
    const o = await overlayAtFirstFailure(10)
    expect(o.nodes.web).toMatchObject({
      role: 'bottleneck',
      flag: 'Bottleneck: CPU',
      heat: 'critical',
    })
    expect(o.nodes.clients).toMatchObject({ role: 'affected', flag: 'Affected by web' })
    const edge = o.edges.e0_clients_web
    expect(edge?.particles?.count).toBe(MAX_PARTICLES)
    expect(edge?.particles?.failShare).toBeGreaterThan(0)
    expect(edge?.particles?.durS).toBeCloseTo(PARTICLE_BASE_S * 2)
  })

  it('puts the bottleneck on the database, not the instances, when the connections run out', async () => {
    load(albAsgRds())
    const o = await overlayAtFirstFailure(5)
    expect(o.nodes.db).toMatchObject({ role: 'bottleneck', flag: 'Bottleneck: connections' })
    for (const id of ['asg', 'lb', 'clients']) {
      expect(o.nodes[id]).toMatchObject({ role: 'affected', flag: 'Affected by db' })
    }
    // The dots fail where the requests fail: into the database, not into the instances.
    expect(o.edges.e2_asg_db?.particles?.failShare).toBeGreaterThan(0)
    expect(o.edges.e1_lb_asg?.particles?.failShare).toBe(0)
    expect(o.edges.e0_clients_lb?.particles?.failShare).toBe(0)
  })

  it('stops the dots of a blocked hop halfway', async () => {
    load(single1M())
    await runAndWait()
    const result = useSimStore.getState().result
    if (!result) throw new Error('no result')
    const edge = result.edges.e0_clients_web
    if (!edge) throw new Error('no edge')
    // Block the hop in a copy of the result: every request sent along the edge is stopped.
    const blocked = {
      ...result,
      edges: { ...result.edges, e0_clients_web: { ...edge, blocked: [...edge.rate] } },
    }
    const o = buildOverlay(blocked, 5)
    expect(o.edges.e0_clients_web?.particles?.blockedShare).toBe(1)
    expect(o.edges.e0_clients_web?.particles?.failShare).toBe(0)
  })

  it('REQ-003.21 says on a blocked edge which rule stopped it, why, and where', async () => {
    load(single1M())
    await runAndWait()
    const result = useSimStore.getState().result
    if (!result) throw new Error('no result')
    const edge = result.edges.e0_clients_web
    if (!edge) throw new Error('no edge')
    const blocked = {
      ...result,
      edges: { ...result.edges, e0_clients_web: { ...edge, blocked: [...edge.rate] } },
      blockedHops: [
        {
          edgeId: 'e0_clients_web',
          source: 'clients',
          target: 'web',
          hopNodeId: 'web',
          via: { kind: 'security-group', id: 'web' },
          reason: { key: 'r', fallback: 'No inbound rule lets port 443 in.' },
        },
      ],
    }
    expect(buildOverlay(blocked, 5).edges.e0_clients_web?.issue).toEqual({
      text: 'Blocked by the security group',
      detail: 'No inbound rule lets port 443 in.',
      focusNodeId: 'web',
    })
    // No requests stopped at that tick, no issue: the edge says only what the run shows.
    expect(buildOverlay(result, 5).edges.e0_clients_web?.issue).toBeUndefined()
  })
})

describe('REQ-004.11 the bottleneck walk stops where the trouble cannot travel', () => {
  // A tiny hand-made tick: producer -> queue -> worker, the worker failing half its requests.
  function node(id: string, role: NodeSeries['role'], buffered = false): NodeSeries {
    return {
      id,
      name: id,
      type: id,
      role,
      metricLabel: 'CPU',
      firstHits: {},
      limits: {},
      buffered,
    } as unknown as NodeSeries
  }
  function frameNode(arrival: number, http5xx: number): Frame['nodes'][string] {
    return {
      arrival,
      served: arrival - http5xx,
      errors: { timeout: 0, throttle: 0, http5xx, blocked: 0 },
      queue: 0,
      latencyMean: 0,
      latencyP50: 0,
      latencyP95: 0,
      latencyP99: 0,
      utilisation: 0.5,
      state: 'healthy',
    }
  }

  it('does not flag what sends into a queue as affected by the consumer behind it', () => {
    const result = {
      order: ['producer', 'q', 'worker'],
      nodes: {
        producer: node('producer', 'compute'),
        q: node('q', 'queue'),
        worker: node('worker', 'compute', true),
      },
      edges: {
        a: { id: 'a', source: 'producer', target: 'q', rate: [], blocked: [] },
        b: { id: 'b', source: 'q', target: 'worker', rate: [], blocked: [] },
      },
    } as unknown as SimulationResult
    const frame = {
      position: 1,
      clockS: 1,
      nodes: { producer: frameNode(100, 0), q: frameNode(100, 0), worker: frameNode(100, 50) },
      edges: { a: { rate: 100, blocked: 0 }, b: { rate: 100, blocked: 0 } },
      totals: {} as Frame['totals'],
    } as Frame
    const trouble = troubleAt(result, frame)
    expect([...trouble.bottlenecks.keys()]).toEqual(['worker'])
    expect(trouble.affected.size).toBe(0)
  })
})

describe('REQ-004.11 dots on a big design', () => {
  it('gives each edge fewer dots once the canvas would hold more than the budget', () => {
    expect(particlesFor(1_000_000, 0, 0, 0, 2)?.count).toBe(2)
    expect(DOT_BUDGET / MAX_PARTICLES).toBeGreaterThanOrEqual(20)
  })
})
