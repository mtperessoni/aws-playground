import { beforeEach, describe, expect, it } from 'vitest'
import clientsComponents from '../../../modules/clients/components'
import clientsSim from '../../../modules/clients/sim'
import type { Design } from '../../design/schema'
import { registerNetworkFacts } from '../../reachability'
import { analyze, compareResults } from '../analyze'
import { createSimClient } from '../client'
import { runSimulation, SimulationRefused } from '../engine'
import { getSimModel } from '../index'
import { PlaybackController } from '../playback'
import {
  getLoadProfile,
  LoadProfileSchema,
  parseLoadProfile,
  rateAt,
  withLoadProfile,
} from '../profile'
import { checkRunnable } from '../runnable'
import {
  FAKE_MODELS,
  makeDesign,
  privateNetwork,
  publicNetwork,
  resetNetwork,
  singleEc2,
} from './fakes'

const opts = { models: FAKE_MODELS, noise: 'none' as const, seed: 1 }

beforeEach(publicNetwork)

describe('REQ-004.1 REQ-004.21 load profile', () => {
  it('REQ-004.1 accepts 1 to 10,000,000 req/s and refuses outside the range', () => {
    expect(LoadProfileSchema.safeParse({ targetRps: 1 }).success).toBe(true)
    expect(LoadProfileSchema.safeParse({ targetRps: 10_000_000 }).success).toBe(true)
    expect(LoadProfileSchema.safeParse({ targetRps: 0 }).success).toBe(false)
    expect(LoadProfileSchema.safeParse({ targetRps: 10_000_001 }).success).toBe(false)
    expect(LoadProfileSchema.safeParse({ targetRps: 1.5 }).success).toBe(false)
  })

  it('REQ-004.1 shapes: constant, ramp and spike give the documented rates', () => {
    const constant = parseLoadProfile({ shape: 'constant', targetRps: 500 })
    expect(rateAt(constant, 0)).toBe(500)
    expect(rateAt(constant, 300)).toBe(500)
    const ramp = parseLoadProfile({ shape: 'ramp', targetRps: 1000, rampS: 60 })
    expect(rateAt(ramp, 0)).toBe(0)
    expect(rateAt(ramp, 30)).toBe(500)
    expect(rateAt(ramp, 60)).toBe(1000)
    expect(rateAt(ramp, 600)).toBe(1000)
    const spike = parseLoadProfile({
      shape: 'spike',
      targetRps: 1000,
      spike: { baseFraction: 0.1, startS: 10, lengthS: 20 },
    })
    expect(rateAt(spike, 5)).toBe(100)
    expect(rateAt(spike, 10)).toBe(1000)
    expect(rateAt(spike, 29.9)).toBe(1000)
    expect(rateAt(spike, 30)).toBe(100)
  })

  it('REQ-004.1 the duration bounds the run length', () => {
    const r = runSimulation(singleEc2({}, { targetRps: 10, durationS: 25 }), undefined, opts)
    expect(r.ticks).toBe(25)
    expect(r.time[24]).toBe(25)
    expect(LoadProfileSchema.safeParse({ durationS: 0 }).success).toBe(false)
  })

  it('REQ-004.21 the per-request work is part of the profile and stored with the design', () => {
    const work = {
      readRatio: 0.3,
      payloadKB: 8,
      cpuMs: 35,
      dbQueries: 4,
      dbQueryMs: 7,
      cacheHitRatio: 0.6,
    }
    const stored = withLoadProfile(singleEc2(), {
      targetRps: 250,
      shape: 'ramp',
      durationS: 90,
      work,
    })
    const profile = getLoadProfile(stored)
    expect(profile?.work).toEqual(work)
    expect(profile?.targetRps).toBe(250)
    expect(profile?.shape).toBe('ramp')
    expect(stored.extensions.simulation).toBeDefined()
    // a saved file keeps it through a JSON round trip
    expect(getLoadProfile(JSON.parse(JSON.stringify(stored)) as Design)).toEqual(profile)
    expect(LoadProfileSchema.safeParse({ work: { readRatio: 1.5 } }).success).toBe(false)
    expect(LoadProfileSchema.safeParse({ work: { cacheHitRatio: -0.1 } }).success).toBe(false)
  })

  it('REQ-004.21 the work changes the result: more CPU per request cuts the capacity', () => {
    const run = (cpuMs: number) =>
      runSimulation(
        singleEc2({}, { targetRps: 1000, durationS: 5, work: { cpuMs } }),
        undefined,
        opts,
      ).nodes.web?.capacity[2]
    expect(run(10)).toBeCloseTo(200, 6)
    expect(run(40)).toBeCloseTo(50, 6)
  })

  it('REQ-004.21 a stored profile is used when none is passed to the run', () => {
    const r = runSimulation(singleEc2({}, { targetRps: 40, durationS: 8 }), undefined, opts)
    expect(r.profile.targetRps).toBe(40)
    expect(r.ticks).toBe(8)
  })
})

describe('REQ-004.2 entry point check', () => {
  const vpc = (publicIp: boolean, subnet: 'pub' | 'priv') =>
    makeDesign(
      [
        ['region', 'region'],
        ['vpc', 'vpc', {}, 'region'],
        ['pub', 'subnet', {}, 'vpc'],
        ['priv', 'subnet', {}, 'vpc'],
        ['clients', 'clients'],
        ['web', 'ec2', { publicIp }, subnet],
      ],
      [['clients', 'web']],
    )

  it('REQ-004.2 a VPC with only private subnets is refused with the reason', () => {
    privateNetwork()
    const check = checkRunnable(vpc(true, 'priv'), { models: FAKE_MODELS })
    expect(check.ok).toBe(false)
    const problem = check.problems.find((p) => p.code === 'no-entry-point')
    expect(problem?.what.fallback).toContain('No entry point is reachable from the internet')
    expect(problem?.what.fallback).toContain('private subnet')
    expect(problem?.nodeIds).toEqual(['web'])
    expect(() => runSimulation(vpc(true, 'priv'), { targetRps: 10 }, opts)).toThrow(
      SimulationRefused,
    )
  })

  it('REQ-004.2 an instance without a public IP is refused and the missing IP is named', () => {
    const check = checkRunnable(vpc(false, 'pub'), { models: FAKE_MODELS })
    expect(check.ok).toBe(false)
    expect(check.problems[0]?.what.fallback).toContain('no public IP')
  })

  it('REQ-004.2 a public IP in a public subnet runs', () => {
    expect(checkRunnable(vpc(true, 'pub'), { models: FAKE_MODELS }).ok).toBe(true)
  })

  it('REQ-004.2 an internal load balancer is refused, an internet-facing one runs', () => {
    const lb = (scheme: string) =>
      makeDesign(
        [
          ['clients', 'clients'],
          ['lb', 'alb', { scheme }],
        ],
        [['clients', 'lb']],
      )
    const internal = checkRunnable(lb('internal'), { models: FAKE_MODELS })
    expect(internal.ok).toBe(false)
    expect(internal.problems[0]?.what.fallback).toContain('internal load balancer')
    expect(checkRunnable(lb('internet-facing'), { models: FAKE_MODELS }).ok).toBe(true)
  })

  it('REQ-004.2 Route 53, CloudFront and API Gateway are entry points', () => {
    for (const type of ['route53', 'cloudfront', 'api-gateway']) {
      const d = makeDesign(
        [
          ['clients', 'clients'],
          ['x', type],
        ],
        [['clients', 'x']],
      )
      expect(checkRunnable(d, { models: FAKE_MODELS }).ok, type).toBe(true)
    }
  })

  it('REQ-004.2 no Clients component, or Clients connected to nothing, is refused and says so', () => {
    const none = checkRunnable(makeDesign([['web', 'ec2', { publicIp: true }]], []), {
      models: FAKE_MODELS,
    })
    expect(none.problems[0]?.code).toBe('no-clients')
    const dangling = checkRunnable(makeDesign([['clients', 'clients']], []), {
      models: FAKE_MODELS,
    })
    expect(dangling.problems[0]?.code).toBe('no-traffic-path')
  })

  it('REQ-004.2 an invalid stored profile is refused', () => {
    const d = singleEc2()
    const bad: Design = { ...d, extensions: { simulation: { profile: { targetRps: 0 } } } }
    expect(
      checkRunnable(bad, { models: FAKE_MODELS }).problems.some(
        (p) => p.code === 'invalid-profile',
      ),
    ).toBe(true)
  })
})

describe('REQ-004.3 path enforcement', () => {
  it('REQ-004.3 a blocked hop fails every request with that hop named (security group)', () => {
    registerNetworkFacts({
      isPublicSubnet: () => true,
      canReach: (_design, from, to) => {
        const hop = {
          nodeId: to,
          ok: false,
          via: { kind: 'security-group' as const, id: 'sg-web' },
        }
        return from === 'clients' && to === 'web'
          ? { reachable: false, hops: [{ nodeId: from, ok: true }, hop], blockedAt: hop }
          : { reachable: true, hops: [] }
      },
    })
    const r = runSimulation(singleEc2({}, { targetRps: 100, durationS: 10 }), undefined, opts)
    expect(r.blockedHops).toHaveLength(1)
    expect(r.blockedHops[0]?.hopNodeId).toBe('web')
    expect(r.blockedHops[0]?.via?.kind).toBe('security-group')
    expect(r.blockedHops[0]?.reason.fallback).toContain('security group')
    for (let i = 0; i < r.ticks; i++) {
      expect(r.totals.served[i]).toBe(0)
      expect(r.totals.errors.blocked[i]).toBeCloseTo(r.totals.offered[i] ?? 0, 9)
      expect(r.edges.e0_clients_web?.blocked[i]).toBeCloseTo(100, 9)
      expect(r.nodes.web?.arrival[i]).toBe(0)
    }
    const f = analyze(r).firstFailure
    expect(f?.cause).toBe('blocked')
    expect(f?.nodeId).toBe('web')
    expect(f?.summary).toContain('security group')
  })

  it('REQ-004.3 a request only travels along allowed paths: nothing reaches a blocked branch', () => {
    registerNetworkFacts({
      isPublicSubnet: () => true,
      canReach: (_d, from, to) =>
        from === 'lb' && to === 'b'
          ? {
              reachable: false,
              hops: [],
              blockedAt: { nodeId: 'b', ok: false, via: { kind: 'route', id: 'rtb-1' } },
            }
          : { reachable: true, hops: [] },
    })
    const design = makeDesign(
      [
        ['clients', 'clients'],
        ['lb', 'alb', { scheme: 'internet-facing' }],
        ['a', 'ec2', { instanceType: 'c5.4xlarge' }],
        ['b', 'ec2', { instanceType: 'c5.4xlarge' }],
      ],
      [
        ['clients', 'lb'],
        ['lb', 'a'],
        ['lb', 'b'],
      ],
      { targetRps: 100, durationS: 5, work: { cpuMs: 10 } },
    )
    const r = runSimulation(design, undefined, opts)
    expect(r.nodes.b?.arrival[2]).toBe(0)
    expect(r.nodes.a?.arrival[2]).toBeCloseTo(50, 9)
    // half the requests hit the blocked hop and fail as errors; the other half succeed
    expect(r.totals.errors.blocked[2]).toBeCloseTo(50, 6)
    expect(r.totals.served[2]).toBeCloseTo(50, 6)
    resetNetwork()
  })
})

describe('REQ-004.16 determinism', () => {
  const design = () =>
    makeDesign(
      [
        ['clients', 'clients'],
        ['lb', 'alb', { scheme: 'internet-facing' }],
        [
          'asg',
          'auto-scaling-group',
          { instanceType: 't3.small', minSize: 2, maxSize: 6, targetCpu: 50 },
        ],
        ['db', 'rds'],
      ],
      [
        ['clients', 'lb'],
        ['lb', 'asg'],
        ['asg', 'db'],
      ],
      { shape: 'spike', targetRps: 900, durationS: 400, work: { cpuMs: 15, dbQueries: 2 } },
    )

  it('REQ-004.16 the same design, profile and seed give deep-equal results', () => {
    const a = runSimulation(design(), undefined, { models: FAKE_MODELS, seed: 42 })
    const b = runSimulation(design(), undefined, { models: FAKE_MODELS, seed: 42 })
    expect(a).toEqual(b)
    expect(JSON.stringify(a)).toBe(JSON.stringify(b))
  })

  it('REQ-004.16 a different seed changes the arrival noise, not the model', () => {
    const a = runSimulation(design(), undefined, { models: FAKE_MODELS, seed: 1 })
    const b = runSimulation(design(), undefined, { models: FAKE_MODELS, seed: 2 })
    expect(a.totals.offered).not.toEqual(b.totals.offered)
    const quiet1 = runSimulation(design(), undefined, {
      models: FAKE_MODELS,
      seed: 1,
      noise: 'none',
    })
    const quiet2 = runSimulation(design(), undefined, {
      models: FAKE_MODELS,
      seed: 2,
      noise: 'none',
    })
    expect(quiet1).toEqual({ ...quiet2, seed: 1 })
  })

  it('REQ-004.16 the tick length changes the sampling, not the capacity picture', () => {
    const coarse = runSimulation(
      singleEc2({}, { targetRps: 1000, durationS: 20, work: { cpuMs: 20 } }),
      undefined,
      opts,
    )
    const fine = runSimulation(
      singleEc2({}, { targetRps: 1000, durationS: 20, work: { cpuMs: 20 } }),
      undefined,
      {
        ...opts,
        tickMs: 250,
      },
    )
    expect(fine.ticks).toBe(80)
    expect(fine.nodes.web?.served[40]).toBeCloseTo(coarse.nodes.web?.served[10] ?? 0, 6)
  })
})

describe('REQ-004.10 playback', () => {
  const result = () =>
    runSimulation(
      singleEc2({}, { targetRps: 300, durationS: 120, work: { cpuMs: 20 } }),
      undefined,
      opts,
    )

  it('REQ-004.10 pause at 30 s, step, and the clock advances by exactly one tick', () => {
    const p = new PlaybackController(result())
    p.play()
    p.advance(30_000)
    expect(p.clockS).toBe(30)
    p.pause()
    expect(p.state.playing).toBe(false)
    p.advance(5000) // paused: nothing moves
    expect(p.clockS).toBe(30)
    p.step()
    expect(p.clockS).toBe(31)
    expect(p.frame()?.clockS).toBe(31)
    p.step()
    expect(p.clockS).toBe(32)
  })

  it('REQ-004.10 speed runs from 1x to 60x and is clamped to that range', () => {
    const p = new PlaybackController(result())
    p.setSpeed(0)
    expect(p.state.speed).toBe(1)
    p.setSpeed(500)
    expect(p.state.speed).toBe(60)
    p.setSpeed(10)
    p.play()
    p.advance(1000)
    expect(p.clockS).toBe(10)
    p.setSpeed(60)
    p.advance(1000)
    expect(p.clockS).toBe(70)
  })

  it('REQ-004.10 resume continues from where it paused; the end stops playback', () => {
    const p = new PlaybackController(result())
    p.setSpeed(60)
    p.play()
    p.advance(1000)
    p.pause()
    p.resume()
    expect(p.state.playing).toBe(true)
    p.advance(5000)
    expect(p.state.finished).toBe(true)
    expect(p.state.playing).toBe(false)
    expect(p.clockS).toBe(120)
    p.seek(45)
    expect(p.clockS).toBe(45)
    const seen: number[] = []
    const off = p.subscribe((s) => seen.push(s.clockS))
    p.step()
    off()
    p.step()
    expect(seen).toEqual([46])
  })

  it('REQ-004.11 the frame colours a node by state and animates each edge with its throughput', () => {
    const p = new PlaybackController(result())
    p.seek(1)
    p.step(0)
    const overlay = p.overlay()
    // 150 req/s offered to a 100 req/s instance after 1 s
    expect(overlay.nodes.web?.status).toBe('fail')
    expect(overlay.nodes.web?.utilization).toBeGreaterThan(0.95)
    expect(overlay.edges.e0_clients_web?.rps).toBeCloseTo(300, 6)
    expect(overlay.edges.e0_clients_web?.animated).toBe(true)
    expect(overlay.nodes.clients?.status).toBe('ok')
  })
})

describe('REQ-004.14 comparing two designs', () => {
  const profile = { targetRps: 150, durationS: 120, work: { cpuMs: 20 } }
  const ha = () =>
    makeDesign(
      [
        ['clients', 'clients'],
        ['lb', 'alb', { scheme: 'internet-facing' }],
        ['a', 'ec2', { instanceType: 't3.micro' }],
        ['b', 'ec2', { instanceType: 't3.micro' }],
      ],
      [
        ['clients', 'lb'],
        ['lb', 'a'],
        ['lb', 'b'],
      ],
      profile,
    )

  it('REQ-004.14 runs both with the same profile and seed and reports both first failures', () => {
    const single = runSimulation(singleEc2({}, profile), undefined, { ...opts, seed: 9 })
    const balanced = runSimulation(ha(), undefined, { ...opts, seed: 9 })
    const cmp = compareResults(single, balanced)
    expect(cmp.sameConditions).toBe(true)
    expect(cmp.a.firstFailure?.nodeId).toBe('web')
    expect(cmp.b.firstFailure).toBeNull()
    expect(cmp.better).toBe('b')
    expect(cmp.delta.errorRate).toBeLessThan(0)
    expect(cmp.b.verdict).toBe('healthy')
  })

  it('REQ-004.14 flags runs that did not share conditions', () => {
    const a = runSimulation(singleEc2({}, profile), undefined, { ...opts, seed: 1 })
    const b = runSimulation(ha(), undefined, { ...opts, seed: 2 })
    expect(compareResults(a, b).sameConditions).toBe(false)
  })
})

describe('REQ-004.13 analysis details', () => {
  it('REQ-004.13 a healthy run reports no failure', () => {
    const r = runSimulation(
      singleEc2({}, { targetRps: 30, durationS: 30, work: { cpuMs: 20 } }),
      undefined,
      opts,
    )
    const report = analyze(r)
    expect(report.firstFailure).toBeNull()
    expect(report.verdict).toBe('healthy')
    expect(report.totals.errorRate).toBe(0)
  })

  it('REQ-004.13 the report names the metric, the limit and its source', () => {
    const design = makeDesign(
      [
        ['clients', 'clients'],
        ['gw', 'api-gateway'],
      ],
      [['clients', 'gw']],
      { targetRps: 50_000, durationS: 10 },
    )
    const f = analyze(runSimulation(design, undefined, opts)).firstFailure
    expect(f?.metric.label).toBe('request rate')
    expect(f?.metric.limitValue).toBe(10_000)
    expect(f?.metric.docUrl).toContain('apigateway')
    expect(f?.metric.assumed).toBe(false)
    expect(f?.lesson).toEqual({ lessonId: 'api-gateway', section: 'limits-and-quotas' })
    expect(f?.why?.fallback.length).toBeGreaterThan(10)
  })
})

describe('worker client and discovery', () => {
  it('createSimClient falls back to in-thread execution under Vitest and matches runSimulation', async () => {
    const client = createSimClient()
    expect(client.mode).toBe('in-thread')
    const design = singleEc2({}, { targetRps: 120, durationS: 20 })
    const viaClient = await client.run(design, undefined, opts)
    expect(viaClient).toEqual(runSimulation(design, undefined, opts))
    client.dispose()
  })

  it('the client rejects a refused run with its problems', async () => {
    privateNetwork()
    const client = createSimClient()
    const bad = singleEc2({ publicIp: false })
    await expect(client.run(bad, undefined, opts)).rejects.toBeInstanceOf(SimulationRefused)
    const check = await client.check(bad)
    expect(check.ok).toBe(false)
  })

  it('discovers src/modules/*/sim.ts and the clients component', () => {
    expect(getSimModel('clients')?.role).toBe('source')
    expect(clientsSim.map((m) => m.type)).toEqual(['clients'])
    expect(clientsComponents.map((c) => c.id)).toEqual(['clients'])
    expect(clientsComponents[0]?.configSchema.safeParse({ clientTimeoutS: 30 }).success).toBe(true)
  })

  it('the clients model carries the client timeout (30 s default, set by the learner)', () => {
    const r = runSimulation(
      singleEc2({}, { targetRps: 1000, durationS: 120, work: { cpuMs: 20 } }),
      undefined,
      opts,
    )
    expect(r.nodes.web?.latencyMean[60]).toBeLessThanOrEqual(30_000)
    const design = singleEc2({}, { targetRps: 1000, durationS: 120, work: { cpuMs: 20 } })
    const edited: Design = {
      ...design,
      nodes: design.nodes.map((n) =>
        n.id === 'clients' ? { ...n, config: { clientTimeoutS: 10 } } : n,
      ),
    }
    const r2 = runSimulation(edited, undefined, opts)
    expect(r2.nodes.web?.latencyMean[60]).toBeLessThanOrEqual(10_000)
    expect(r2.nodes.web?.latencyMean[60]).toBeGreaterThan(9000)
  })
})

describe('REQ-004.12 chart series', () => {
  it('REQ-004.12 the result carries req/s in and served, p50/p95/p99, errors by cause and utilisation per node', () => {
    const r = runSimulation(
      singleEc2({}, { targetRps: 300, durationS: 60, work: { cpuMs: 20 } }),
      undefined,
      opts,
    )
    const web = r.nodes.web
    expect(r.time).toHaveLength(r.ticks)
    expect(r.totals.offered).toHaveLength(r.ticks)
    expect(r.totals.served).toHaveLength(r.ticks)
    for (const key of ['latencyP50', 'latencyP95', 'latencyP99'] as const) {
      expect(r.totals[key]).toHaveLength(r.ticks)
    }
    for (const cause of ['http5xx', 'throttle', 'timeout', 'blocked'] as const) {
      expect(r.totals.errors[cause]).toHaveLength(r.ticks)
      expect(web?.errors[cause]).toHaveLength(r.ticks)
    }
    expect(web?.utilisation).toHaveLength(r.ticks)
    expect(web?.latencyP50[10]).toBeLessThanOrEqual(web?.latencyP95[10] ?? 0)
    expect(web?.latencyP95[10]).toBeLessThanOrEqual(web?.latencyP99[10] ?? 0)
    expect(r.totals.latencyP50[10]).toBeLessThanOrEqual(r.totals.latencyP99[10] ?? 0)
  })
})
