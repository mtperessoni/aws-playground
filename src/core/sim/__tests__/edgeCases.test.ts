import { beforeEach, describe, expect, it } from 'vitest'
import { runSimulation } from '../engine'
import { FAKE_MODELS, makeDesign, publicNetwork } from './fakes'

beforeEach(publicNetwork)

const opts = { models: FAKE_MODELS, noise: 'none' as const, seed: 1 }
const big = { instanceType: 'c5.4xlarge' }

describe('graph shapes', () => {
  it('two Clients nodes share the profile evenly and add up to the offered load', () => {
    const design = makeDesign(
      [
        ['c1', 'clients'],
        ['c2', 'clients'],
        ['gw', 'api-gateway'],
      ],
      [
        ['c1', 'gw'],
        ['c2', 'gw'],
      ],
      { targetRps: 1000, durationS: 5 },
    )
    const r = runSimulation(design, undefined, opts)
    expect(r.nodes.c1?.arrival[2]).toBeCloseTo(500, 9)
    expect(r.nodes.c2?.arrival[2]).toBeCloseTo(500, 9)
    expect(r.nodes.gw?.arrival[2]).toBeCloseTo(1000, 9)
    expect(r.totals.offered[2]).toBeCloseTo(1000, 9)
    expect(r.totals.served[2]).toBeCloseTo(1000, 9)
  })

  it('a diamond (two paths into one database) sums the flows and counts each failure once', () => {
    const design = makeDesign(
      [
        ['clients', 'clients'],
        ['lb', 'alb', { scheme: 'internet-facing' }],
        ['a', 'ec2', big],
        ['b', 'ec2', big],
        ['db', 'rds', { instanceClass: 'db.m5.4xlarge' }],
      ],
      [
        ['clients', 'lb'],
        ['lb', 'a'],
        ['lb', 'b'],
        ['a', 'db'],
        ['b', 'db'],
      ],
      { targetRps: 400, durationS: 5, work: { cpuMs: 5, dbQueries: 1, dbQueryMs: 2 } },
    )
    const r = runSimulation(design, undefined, opts)
    expect(r.nodes.db?.arrival[2]).toBeCloseTo(400, 6)
    expect(r.totals.served[2]).toBeCloseTo(400, 6)
    for (const c of ['http5xx', 'throttle', 'timeout', 'blocked'] as const) {
      expect(r.totals.errors[c][2]).toBe(0)
    }
    // the end-to-end fractions never leave 0..1
    for (let i = 0; i < r.ticks; i++) {
      expect(r.totals.served[i]).toBeLessThanOrEqual((r.totals.offered[i] ?? 0) + 1e-9)
    }
  })

  it('an edge that closes a loop is ignored with a warning', () => {
    const design = makeDesign(
      [
        ['clients', 'clients'],
        ['gw', 'api-gateway'],
        ['fn', 'lambda'],
      ],
      [
        ['clients', 'gw'],
        ['gw', 'fn'],
        ['fn', 'gw'],
      ],
      { targetRps: 100, durationS: 3 },
    )
    const r = runSimulation(design, undefined, opts)
    expect(r.warnings.some((w) => w.key === 'sim.warn.cycle')).toBe(true)
    expect(r.order).toEqual(['clients', 'gw', 'fn'])
  })

  it('a component with no model passes traffic through and says so', () => {
    const design = makeDesign(
      [
        ['clients', 'clients'],
        ['gw', 'api-gateway'],
        ['x', 'mystery-service'],
      ],
      [
        ['clients', 'gw'],
        ['gw', 'x'],
      ],
      { targetRps: 100, durationS: 3 },
    )
    const r = runSimulation(design, undefined, opts)
    expect(r.warnings.some((w) => w.key === 'sim.warn.unmodelled')).toBe(true)
    expect(r.nodes.x?.arrival[1]).toBeCloseTo(100, 9)
    expect(r.totals.served[1]).toBeCloseTo(100, 9)
  })
})

describe('tick length', () => {
  it('auto scaling and health checks keep their wall-clock timing at 500 ms ticks', () => {
    const design = makeDesign(
      [
        ['clients', 'clients'],
        ['lb', 'alb', { scheme: 'internet-facing' }],
        [
          'asg',
          'auto-scaling-group',
          { instanceType: 'm5.large', minSize: 1, maxSize: 10, targetCpu: 50 },
        ],
      ],
      [
        ['clients', 'lb'],
        ['lb', 'asg'],
      ],
      { targetRps: 150, durationS: 300, work: { cpuMs: 20 } },
    )
    const r = runSimulation(design, undefined, { ...opts, tickMs: 500 })
    expect(r.ticks).toBe(600)
    expect(r.events.find((e) => e.kind === 'scale-out')?.t).toBe(180)
    const serving = r.nodes.asg?.instances?.serving ?? []
    const firstTwo = serving.findIndex((n) => n >= 2)
    // ready at 260 s: the first tick that starts at or after it is index 520 (time 260.5)
    expect(r.time[firstTwo]).toBeCloseTo(260.5, 9)
  })
})

describe('numbers stay finite', () => {
  it('no NaN or Infinity appears in any series, including zero-capacity and zero-traffic nodes', () => {
    const design = makeDesign(
      [
        ['clients', 'clients'],
        ['lb', 'alb', { scheme: 'internet-facing' }],
        [
          'asg',
          'auto-scaling-group',
          { instanceType: 't3.micro', minSize: 0, maxSize: 0, desiredCapacity: 0 },
        ],
        ['db', 'rds'],
      ],
      [
        ['clients', 'lb'],
        ['lb', 'asg'],
        ['asg', 'db'],
      ],
      { shape: 'spike', targetRps: 5000, durationS: 30 },
    )
    const r = runSimulation(design, undefined, { models: FAKE_MODELS, seed: 3 })
    const bad: string[] = []
    const scan = (label: string, arr: number[]) => {
      if (arr.some((v) => !Number.isFinite(v))) bad.push(label)
    }
    for (const n of Object.values(r.nodes)) {
      scan(`${n.id}.arrival`, n.arrival)
      scan(`${n.id}.served`, n.served)
      scan(`${n.id}.queue`, n.queue)
      scan(`${n.id}.latency`, n.latencyP99)
      scan(`${n.id}.util`, n.utilisation)
      scan(`${n.id}.load`, n.load)
      for (const [k, v] of Object.entries(n.errors)) scan(`${n.id}.err.${k}`, v)
    }
    for (const [k, v] of Object.entries(r.totals.errors)) scan(`totals.${k}`, v)
    scan('totals.latency', r.totals.latencyP99)
    expect(bad).toEqual([])
    // with no instance in service every request fails with a 5xx at the group
    expect(r.nodes.asg?.errors.http5xx[5]).toBeGreaterThan(0)
    expect(r.totals.served[5]).toBe(0)
  })
})
