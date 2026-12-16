import { beforeEach, describe, expect, it } from 'vitest'
import { analyze } from '../analyze'
import { runSimulation } from '../engine'
import { meanRate, parseLoadProfile } from '../profile'
import { FAKE_MODELS, makeDesign, publicNetwork, singleEc2 } from './fakes'

beforeEach(publicNetwork)

const opts = { models: FAKE_MODELS, noise: 'none' as const, seed: 1 }

describe('regressions found in review', () => {
  it('a spare Clients node sends nothing and its share is not counted as served', () => {
    const design = makeDesign(
      [
        ['c1', 'clients'],
        ['c2', 'clients'],
        ['dns', 'route53'],
        ['web', 'ec2', { instanceType: 't3.micro' }],
      ],
      [
        ['c1', 'dns'],
        ['dns', 'web'],
      ],
      { targetRps: 1000, durationS: 5, work: { cpuMs: 20 } },
    )
    const r = runSimulation(design, undefined, opts)
    expect(r.nodes.c2?.arrival[2]).toBe(0)
    expect(r.nodes.web?.arrival[2]).toBeCloseTo(1000, 9)
    expect(r.totals.offered[2]).toBeCloseTo(1000, 9)
    expect(r.totals.served[2]).toBeLessThanOrEqual(100 + 1e-9)
  })

  it('requests still waiting in a backlog are not reported as served at the clients', () => {
    const r = runSimulation(
      singleEc2({}, { targetRps: 200, durationS: 120, work: { cpuMs: 20 } }),
      undefined,
      opts,
    )
    // capacity 100 req/s: end to end can never serve more than the node completes
    for (let i = 0; i < r.ticks; i++) {
      expect(r.totals.served[i]).toBeLessThanOrEqual((r.nodes.web?.served[i] ?? 0) + 1e-9)
    }
  })

  it('writes that reach DynamoDB behind a cache are counted as writes, not as 10 % of the traffic', () => {
    const models = FAKE_MODELS.map((m) =>
      m.type === 'ec2' ? { ...m, internetEntry: () => ({ ok: true }) } : m,
    )
    const design = makeDesign(
      [
        ['clients', 'clients'],
        ['app', 'ec2', { instanceType: 'c5.4xlarge' }],
        ['cache', 'elasticache', { hitRatio: 0.9 }],
        ['t', 'dynamodb', { hotKeyShare: 1 }],
      ],
      [
        ['clients', 'app'],
        ['app', 'cache'],
        ['app', 't'],
      ],
      {
        targetRps: 15_000,
        durationS: 5,
        work: { cpuMs: 0.5, dbQueries: 1, readRatio: 0.9, payloadKB: 1 },
      },
    )
    const r = runSimulation(design, undefined, { ...opts, models })
    // 1,500 writes per second reach the hot partition: above its 1,000 write units
    expect(r.nodes.t?.firstHits['partition-writes']).toBeDefined()
    expect(r.nodes.t?.quotas.partitionWriteUnits?.used[2]).toBeCloseTo(1000, 6)
  })

  it('Lambda starts scaling when demand arrives, not when the run starts', () => {
    const design = makeDesign(
      [
        ['clients', 'clients'],
        ['fn', 'lambda', { memoryMB: 1769, accountConcurrency: 100_000 }],
      ],
      [['clients', 'fn']],
      {
        shape: 'spike',
        targetRps: 50_000,
        spike: { baseFraction: 0, startS: 300, lengthS: 60 },
        durationS: 400,
        work: { cpuMs: 999 },
      },
    )
    const served = runSimulation(design, undefined, opts).nodes.fn?.served ?? []
    // 1,000 environments at the start of the spike, +1,000 per 10 s after it
    expect(served[301]).toBeCloseTo(1000, 0)
    expect(served[315]).toBeCloseTo(2000, 0)
  })

  it('a spike shorter than the tick is not lost: the tick carries its mean rate', () => {
    const p = parseLoadProfile({
      shape: 'spike',
      targetRps: 1000,
      spike: { baseFraction: 0, startS: 10, lengthS: 1 },
    })
    expect(meanRate(p, 0, 10)).toBe(0)
    expect(meanRate(p, 10, 20)).toBeCloseTo(100, 9)
    const r = runSimulation(
      singleEc2(
        {},
        {
          shape: 'spike',
          targetRps: 1000,
          spike: { baseFraction: 0, startS: 10, lengthS: 1 },
          durationS: 20,
        },
      ),
      undefined,
      { ...opts, tickMs: 10_000 },
    )
    expect(r.totals.offered[1]).toBeCloseTo(100, 9)
    const ramp = parseLoadProfile({ shape: 'ramp', targetRps: 600, rampS: 60 })
    expect(meanRate(ramp, 0, 120)).toBeCloseTo((600 * 30 + 600 * 60) / 120, 9)
  })

  it('a queue in front of a consumer with no limit of its own delivers everything', () => {
    const design = makeDesign(
      [
        ['clients', 'clients'],
        ['gw', 'api-gateway'],
        ['q', 'sqs'],
        ['sink', 'route53'],
      ],
      [
        ['clients', 'gw'],
        ['gw', 'q'],
        ['q', 'sink'],
      ],
      { targetRps: 100, durationS: 10, work: { dbQueries: 0 } },
    )
    const r = runSimulation(design, undefined, opts)
    expect(r.nodes.sink?.arrival[5]).toBeCloseTo(100, 6)
  })

  it('no NaN or Infinity with a zero reserved concurrency', () => {
    const design = makeDesign(
      [
        ['clients', 'clients'],
        ['fn', 'lambda', { reservedConcurrency: 0 }],
      ],
      [['clients', 'fn']],
      { targetRps: 100, durationS: 5 },
    )
    const fn = runSimulation(design, undefined, opts).nodes.fn
    expect(fn?.utilisation.every(Number.isFinite)).toBe(true)
    expect(fn?.load.every(Number.isFinite)).toBe(true)
    expect(fn?.served[2]).toBe(0)
  })

  it('a value the learner changed is shown as assumed, the AWS default as cited', () => {
    const lb = (idle?: number) =>
      runSimulation(
        makeDesign(
          [
            ['clients', 'clients'],
            [
              'lb',
              'alb',
              { scheme: 'internet-facing', ...(idle ? { idleTimeoutSeconds: idle } : {}) },
            ],
            ['web', 'ec2', { instanceType: 'c5.large' }],
          ],
          [
            ['clients', 'lb'],
            ['lb', 'web'],
          ],
          { targetRps: 10, durationS: 3 },
        ),
        undefined,
        opts,
      ).assumptions.find((a) => a.id === 'lb.idle-timeout')
    expect(lb()?.assumed).toBe(false)
    expect(lb(120)?.assumed).toBe(true)
    expect(lb(120)?.docUrl).toContain('docs.aws.amazon.com')
    expect(lb(120)?.value).toBe(120)
  })

  it('an auto scaling group with no instance fails every request and the report names it', () => {
    const design = makeDesign(
      [
        ['clients', 'clients'],
        ['lb', 'alb', { scheme: 'internet-facing' }],
        ['asg', 'auto-scaling-group', { minSize: 0, maxSize: 0, desiredCapacity: 0 }],
      ],
      [
        ['clients', 'lb'],
        ['lb', 'asg'],
      ],
      { targetRps: 50, durationS: 10 },
    )
    const f = analyze(runSimulation(design, undefined, opts)).firstFailure
    expect(f?.nodeId).toBe('asg')
    expect(f?.limitId).toBe('no-instances')
  })
})
