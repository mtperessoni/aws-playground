import { beforeEach, describe, expect, it } from 'vitest'
import { analyze } from '../analyze'
import { runSimulation } from '../engine'
import { FAKE_MODELS, makeDesign, publicNetwork } from './fakes'

beforeEach(publicNetwork)

const opts = { models: FAKE_MODELS, noise: 'none' as const, seed: 1 }

/** clients -> API Gateway -> Lambda (30 ms of CPU; at 1,769 MB one full vCPU, so 31 ms per request). */
function apiLambda(memoryMb = 1769) {
  return makeDesign(
    [
      ['users', 'clients'],
      ['api', 'api-gateway'],
      ['handler', 'lambda', { memoryMb }],
      ['orders', 'dynamodb'],
    ],
    [
      ['users', 'api'],
      ['api', 'handler'],
      ['handler', 'orders'],
    ],
    {
      shape: 'ramp',
      targetRps: 100_000,
      rampS: 60,
      durationS: 60,
      work: { cpuMs: 30, dbQueries: 1, readRatio: 0.5 },
    },
  )
}

/** clients -> API Gateway -> queue -> worker Lambda, with a dead-letter queue on the queue. */
function asyncWorker() {
  return makeDesign(
    [
      ['users', 'clients'],
      ['api', 'api-gateway'],
      ['jobs', 'sqs'],
      ['dlq', 'sqs'],
      ['worker', 'lambda', { memoryMb: 512 }],
      ['results', 'dynamodb'],
    ],
    [
      ['users', 'api'],
      ['api', 'jobs'],
      ['jobs', 'worker'],
      ['worker', 'results'],
      ['jobs', 'dlq'],
    ],
    {
      shape: 'spike',
      targetRps: 5000,
      rampS: 30,
      durationS: 60,
      work: { cpuMs: 500, dbQueries: 1, readRatio: 0 },
    },
  )
}

describe('first failure: where a request is first refused', () => {
  it('REQ-004.13 at the same tick the component nearest the clients is reported, not a saturated one behind a looser limit', () => {
    const r = runSimulation(apiLambda(), undefined, opts)
    const api = r.nodes.api
    const handler = r.nodes.handler
    // Both have the same ceiling (10,000 req/s). In the first overloaded second the gateway is
    // saturated while its token bucket still admits the burst, and Lambda rejects that burst.
    const tick = r.time.findIndex((_, i) => (handler?.errors.throttle[i] ?? 0) > 0)
    expect(api?.state[tick]).toBe('saturated')
    expect(api?.errors.throttle[tick]).toBe(0)
    const f = analyze(r).firstFailure
    expect(f?.nodeId).toBe('api')
    expect(f?.tick).toBe(tick)
    expect(f?.cause).toBe('throttle')
    expect(f?.limitId).toBe('throttle-quota')
    expect(f?.metric.limitValue).toBe(10_000)
  })

  it('REQ-004.13 a Lambda whose own limit is lower than the gateway quota is reported first: 512 MB holds 9,555 req/s', () => {
    // 30 ms of CPU at 512 MB takes about 104.6 ms: 1,000 concurrent executions serve 9,555 req/s,
    // below the 10,000 req/s account quota of API Gateway, so on a slow ramp Lambda is full first.
    const r = runSimulation(apiLambda(512), undefined, opts)
    const f = analyze(r).firstFailure
    expect(f?.nodeId).toBe('handler')
    expect(f?.limitId).toBe('lambda-concurrency')
    expect(r.nodes.handler?.capacity[3]).toBeCloseTo(9555, -1)
  })

  it('REQ-004.13 a downstream node that fails on its own, before anything upstream, is still reported', () => {
    // a 1 req/s database behind a gateway that passes everything
    const r = runSimulation(
      makeDesign(
        [
          ['users', 'clients'],
          ['api', 'api-gateway'],
          ['fn', 'lambda', { memoryMb: 1769, reservedConcurrency: 2 }],
        ],
        [
          ['users', 'api'],
          ['api', 'fn'],
        ],
        { shape: 'constant', targetRps: 500, durationS: 10, work: { cpuMs: 100 } },
      ),
      undefined,
      opts,
    )
    expect(analyze(r).firstFailure?.nodeId).toBe('fn')
  })
})

describe('queues and their consumers', () => {
  it('REQ-004.8 a queue pointing at a queue is a dead-letter link: it carries no normal traffic', () => {
    const r = runSimulation(asyncWorker(), undefined, opts)
    expect(r.nodes.dlq?.arrival.every((v) => v === 0)).toBe(true)
    expect(r.edges.e4_jobs_dlq?.rate.every((v) => v === 0)).toBe(true)
  })

  it('REQ-004.6 a spike on a queue grows its backlog while the worker runs at its concurrency limit, and nothing fails', () => {
    const r = runSimulation(asyncWorker(), undefined, opts)
    const worker = r.nodes.worker
    const jobs = r.nodes.jobs
    // 512 MB: 500 ms of CPU takes about 1.7 s; 1,000 concurrent executions drain about 580 per second
    expect(worker?.capacity[15]).toBeGreaterThan(550)
    expect(worker?.capacity[15]).toBeLessThan(600)
    expect(worker?.arrival[15]).toBeCloseTo(worker?.capacity[15] ?? 0, 3)
    expect(worker?.errors.throttle.every((v) => v === 0)).toBe(true)
    expect(Math.max(...(jobs?.queue ?? []))).toBeGreaterThan(100_000)
    expect(jobs?.queue[20]).toBeGreaterThan(jobs?.queue[12] ?? 0)
    // the worker is behind a queue: busy at its limit is the design working
    expect(worker?.buffered).toBe(true)
    expect(worker?.state[15]).toBe('saturated')
    expect(analyze(r).firstFailure).toBeNull()
    expect(r.totals.errors.throttle.every((v) => v === 0)).toBe(true)
  })

  it('REQ-004.13 a consumer behind a queue that really fails (errors) is still reported', () => {
    const d = asyncWorker()
    // a function timeout shorter than the run time makes every job fail
    const broken = {
      ...d,
      nodes: d.nodes.map((n) =>
        n.id === 'worker' ? { ...n, config: { ...n.config, timeoutSeconds: 1 } } : n,
      ),
    }
    expect(analyze(runSimulation(broken, undefined, opts)).firstFailure?.nodeId).toBe('worker')
  })
})
