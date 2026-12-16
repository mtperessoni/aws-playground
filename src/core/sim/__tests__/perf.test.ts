import { beforeEach, describe, expect, it } from 'vitest'
import { runSimulation } from '../engine'
import { FAKE_MODELS, makeDesign, publicNetwork, singleEc2 } from './fakes'

beforeEach(publicNetwork)

/** The PRD's budget: 10 simulated minutes at 1M req/s in at most 10 s of wall time (`assumed` target). */
const BUDGET_MS = 10_000

describe('performance goal: 10 simulated minutes at 1M req/s', () => {
  it('REQ-004.perf single t3.micro at 1M req/s for 10 minutes finishes within 10 s', () => {
    const design = singleEc2(
      {},
      { shape: 'ramp', targetRps: 1_000_000, rampS: 60, durationS: 600, work: { cpuMs: 20 } },
    )
    const t0 = performance.now()
    const r = runSimulation(design, undefined, { models: FAKE_MODELS })
    const ms = performance.now() - t0
    expect(r.ticks).toBe(600)
    expect(ms).toBeLessThan(BUDGET_MS)
  })

  it('REQ-004.perf the full stack (CDN, ALB, ASG, cache, RDS, queue) at 1M req/s for 10 minutes finishes within 10 s', () => {
    const design = makeDesign(
      [
        ['clients', 'clients'],
        ['cdn', 'cloudfront', { hitRatio: 0.5 }],
        ['lb', 'alb', { scheme: 'internet-facing' }],
        [
          'asg',
          'auto-scaling-group',
          { instanceType: 'c5.4xlarge', minSize: 100, maxSize: 400, targetCpu: 60 },
        ],
        ['cache', 'elasticache', { nodes: 20, hitRatio: 0.9 }],
        ['db', 'rds', { instanceClass: 'db.m5.4xlarge', engine: 'postgres' }],
        ['q', 'sqs'],
        [
          'worker',
          'auto-scaling-group',
          { instanceType: 'c5.xlarge', minSize: 10, maxSize: 50, targetCpu: 60 },
        ],
      ],
      [
        ['clients', 'cdn'],
        ['cdn', 'lb'],
        ['lb', 'asg'],
        ['asg', 'cache'],
        ['asg', 'db'],
        ['asg', 'q'],
        ['q', 'worker'],
      ],
      {
        shape: 'spike',
        targetRps: 1_000_000,
        durationS: 600,
        work: { cpuMs: 5, dbQueries: 2, readRatio: 0.9 },
      },
    )
    const t0 = performance.now()
    const r = runSimulation(design, undefined, { models: FAKE_MODELS })
    const ms = performance.now() - t0
    expect(r.ticks).toBe(600)
    expect(Object.keys(r.nodes)).toHaveLength(8)
    expect(ms).toBeLessThan(BUDGET_MS)
  })

  it('REQ-004.perf the cost does not depend on the request rate', () => {
    const run = (rps: number) => {
      const t0 = performance.now()
      runSimulation(
        singleEc2({}, { targetRps: rps, durationS: 600, work: { cpuMs: 20 } }),
        undefined,
        { models: FAKE_MODELS },
      )
      return performance.now() - t0
    }
    run(10) // warm the JIT
    const low = run(10)
    const high = run(10_000_000)
    expect(high).toBeLessThan(BUDGET_MS)
    expect(high).toBeLessThan(low * 20 + 200)
  })
})
