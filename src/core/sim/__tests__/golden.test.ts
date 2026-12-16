import { beforeEach, describe, expect, it } from 'vitest'
import { analyze } from '../analyze'
import { runSimulation } from '../engine'
import { FAKE_MODELS, last, makeDesign, publicNetwork, singleEc2 } from './fakes'

beforeEach(publicNetwork)

const opts = { models: FAKE_MODELS, noise: 'none' as const, seed: 1 }

/** The PRD's single-EC2 scenario: 1M req/s ramping over 60 s, 20 ms of CPU per request. */
function single1M() {
  return singleEc2(
    {},
    { shape: 'ramp', targetRps: 1_000_000, rampS: 60, durationS: 120, work: { cpuMs: 20 } },
  )
}

/** ALB + ASG + RDS under the same load; the app tier is sized to outrun the database. */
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

function apiGatewayLambda() {
  return makeDesign(
    [
      ['clients', 'clients'],
      ['gw', 'api-gateway'],
      ['fn', 'lambda', { memoryMB: 1769 }],
    ],
    [
      ['clients', 'gw'],
      ['gw', 'fn'],
    ],
    { shape: 'constant', targetRps: 1_000_000, durationS: 60, work: { cpuMs: 20 } },
  )
}

describe('golden: single t3.micro at 1M req/s', () => {
  it('REQ-004.5 saturates CPU, the queue grows and requests time out at the client timeout', () => {
    const r = runSimulation(single1M(), undefined, opts)
    const web = r.nodes.web
    expect(web).toBeDefined()
    // t3.micro: 2 vCPU x (1000 / 20 ms) = 100 req/s of capacity.
    for (let i = 1; i < r.ticks; i++) {
      expect(web?.served[i] ?? 0).toBeLessThanOrEqual(100 + 1e-6)
      expect(web?.utilisation[i]).toBeGreaterThan(0.99)
    }
    expect(web?.queue[10]).toBeGreaterThan(1000)
    expect(Math.max(...(web?.errors.timeout ?? []))).toBeGreaterThan(500_000)
    // Served requests waited the whole client timeout (30 s, assumed).
    expect(web?.latencyMean[30]).toBeGreaterThan(29_000)
    const end = last(r.totals.served)
    expect(end).toBeLessThanOrEqual(100 + 1e-6)
  })

  it('REQ-004.13 reports the first failure: EC2 CPU at 100 %, queue grew, requests timed out', () => {
    const report = analyze(runSimulation(single1M(), undefined, opts))
    const f = report.firstFailure
    expect(f?.nodeId).toBe('web')
    expect(f?.atS).toBeLessThanOrEqual(2)
    expect(f?.cause).toBe('timeout')
    expect(f?.summary).toContain('CPU at 100 %')
    expect(f?.summary).toContain('queue grew')
    expect(f?.summary).toContain('timed out')
    expect(f?.lesson.lessonId).toBe('ec2')
    expect(f?.limitId).toBe('cpu-capacity')
    expect(report.verdict).toBe('failed')
  })

  it('REQ-004.5 CPU saturates as soon as arrivals pass the service rate', () => {
    const design = singleEc2(
      {},
      { shape: 'ramp', targetRps: 200, rampS: 60, durationS: 120, work: { cpuMs: 20 } },
    )
    const r = runSimulation(design, undefined, opts)
    const web = r.nodes.web
    // arrivals pass 100 req/s at t = 30 s; utilisation passes 95 % at t = 28.5 s
    const firstSaturated = (web?.state ?? []).indexOf('saturated')
    expect(r.time[firstSaturated]).toBeGreaterThanOrEqual(28)
    expect(r.time[firstSaturated]).toBeLessThanOrEqual(31)
    // nothing times out before the queue has filled
    const firstTimeout = (web?.errors.timeout ?? []).findIndex((v) => v > 1)
    expect(r.time[firstTimeout] ?? 0).toBeGreaterThan(30)
  })
})

describe('golden: ALB + ASG + RDS under the same load', () => {
  it('REQ-004.13 moves the first failure to the RDS connections', () => {
    const r = runSimulation(albAsgRds(), undefined, opts)
    const report = analyze(r)
    const f = report.firstFailure
    expect(f?.nodeId).toBe('db')
    expect(f?.limitId).toBe('max-connections')
    expect(f?.metric.label).toBe('connections')
    expect(f?.summary).toContain('connections')
    expect(f?.metric.limitValue).toBe(60)
    expect(f?.metric.docUrl).toContain('docs.aws.amazon.com/AmazonRDS')
    expect(f?.lesson.lessonId).toBe('rds')
    // the app tier is still healthy when the database first fails
    const tick = f?.tick ?? 0
    expect(r.nodes.asg?.state[tick]).toBe('healthy')
    expect(r.nodes.lb?.state[tick]).toBe('healthy')
    // the ASG is not the first failure, unlike the single instance
    const single = analyze(runSimulation(single1M(), undefined, opts)).firstFailure
    expect(single?.nodeId).toBe('web')
  })

  it('REQ-004.19 requests fail with refused connections, counted at the database', () => {
    const r = runSimulation(albAsgRds(), undefined, opts)
    expect(Math.max(...(r.nodes.db?.errors.http5xx ?? []))).toBeGreaterThan(0)
    expect(r.nodes.db?.firstHits['max-connections']).toBeDefined()
    expect(last(r.totals.errors.http5xx)).toBeGreaterThan(0)
  })
})

describe('golden: API Gateway + Lambda at 1M req/s', () => {
  it('REQ-004.6 REQ-004.17 serves at most 10,000 req/s and throttles the rest', () => {
    const r = runSimulation(apiGatewayLambda(), undefined, opts)
    for (const served of r.totals.served) expect(served).toBeLessThanOrEqual(10_000 + 1e-6)
    expect(last(r.totals.served)).toBeCloseTo(10_000, 6)
    expect(last(r.totals.errors.throttle)).toBeCloseTo(990_000, 3)
    // API Gateway admits its bucket (burst 5,000) on the first second, then the rate.
    expect(r.nodes.gw?.served[0]).toBeCloseTo(15_000, 6)
    expect(r.nodes.gw?.served[5]).toBeCloseTo(10_000, 6)
    expect(r.nodes.gw?.errors.throttle[5]).toBeCloseTo(990_000, 3)
    const f = analyze(r).firstFailure
    expect(f?.nodeId).toBe('gw')
    expect(f?.cause).toBe('throttle')
  })
})
