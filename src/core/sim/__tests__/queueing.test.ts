import { beforeEach, describe, expect, it } from 'vitest'
import { mulberry32, runSimulation } from '../engine'
import { alwaysEntry, instanceParams, type ServerPoolParams, serverPoolModel } from '../kinds'
import { erlangC, mmcK, mmcStats, responseQuantile } from '../math/queue'
import type { LoadProfileInput } from '../profile'
import { FAKE_MODELS, makeDesign, publicNetwork } from './fakes'

beforeEach(publicNetwork)

/** Erlang C from the textbook sum, independent of the recursion the engine uses. */
function erlangCDirect(c: number, a: number): number {
  let sum = 0
  let term = 1
  for (let k = 0; k < c; k++) {
    sum += term
    term = (term * a) / (k + 1)
  }
  const top = term * (c / (c - a))
  return top / (sum + top)
}

/** Event-driven M/M/c queue with FIFO service: ground truth for the formulas. */
function simulateMMc(c: number, lambda: number, mu: number, customers: number, seed: number) {
  const rng = mulberry32(seed)
  const exp = (rate: number) => -Math.log(1 - rng()) / rate
  const free = new Array<number>(c).fill(0)
  let t = 0
  let waitSum = 0
  const warm = Math.floor(customers * 0.05)
  let counted = 0
  for (let n = 0; n < customers; n++) {
    t += exp(lambda)
    let k = 0
    for (let j = 1; j < c; j++) if ((free[j] as number) < (free[k] as number)) k = j
    const start = Math.max(t, free[k] as number)
    free[k] = start + exp(mu)
    if (n >= warm) {
      waitSum += start - t
      counted++
    }
  }
  return waitSum / counted
}

/** A pool with exactly `vcpu` vCPUs on one instance, no latency outside the queue. */
function poolModel(vcpu: number) {
  return serverPoolModel({
    type: 'ec2',
    params: (ctx): ServerPoolParams => ({
      ...instanceParams({ ...ctx.config, baseLatencyMs: 0 }),
      vcpu,
      burst: undefined,
    }),
    internetEntry: alwaysEntry,
  })
}

function runPool(vcpu: number, rps: number, cpuMs: number) {
  const profile: LoadProfileInput = { targetRps: rps, durationS: 60, work: { cpuMs } }
  const design = makeDesign(
    [
      ['clients', 'clients'],
      ['web', 'ec2', { publicIp: true }],
    ],
    [['clients', 'web']],
    profile,
  )
  const models = [...FAKE_MODELS.filter((m) => m.type !== 'ec2'), poolModel(vcpu)]
  return runSimulation(design, undefined, { models, noise: 'none', seed: 1 }).nodes.web
}

describe('queueing formulas', () => {
  it('Erlang C matches the textbook sum', () => {
    for (const [c, a] of [
      [1, 0.5],
      [2, 1.4],
      [4, 3.2],
      [8, 7.2],
      [16, 14.4],
    ] as const) {
      expect(erlangC(c, a)).toBeCloseTo(erlangCDirect(c, a), 10)
    }
  })

  it('M/M/1 closed forms hold: Wq = rho / (mu - lambda), L = rho / (1 - rho)', () => {
    const s = mmcStats(1, 9, 10)
    expect(s?.wq).toBeCloseTo(0.9 / (10 - 9), 10)
    expect(s?.l).toBeCloseTo(0.9 / 0.1, 10)
  })

  it("Little's law holds inside the formulas: L = lambda W and Lq = lambda Wq", () => {
    const s = mmcStats(6, 50, 10)
    expect(s?.l).toBeCloseTo(50 * (s?.w ?? 0), 10)
    expect(s?.lq).toBeCloseTo(50 * (s?.wq ?? 0), 10)
  })

  it('the Erlang formulas agree with an event-driven simulation within 5 %', () => {
    for (const [c, rho] of [
      [1, 0.7],
      [4, 0.8],
    ] as const) {
      const mu = 10
      const lambda = rho * c * mu
      const sim = simulateMMc(c, lambda, mu, 600_000, 7)
      const analytic = mmcStats(c, lambda, mu)?.wq ?? 0
      expect(Math.abs(sim - analytic) / analytic).toBeLessThan(0.05)
    }
  })

  it('response time quantiles are ordered and p50 of an unloaded queue is the service median', () => {
    const q = (p: number) => responseQuantile(10, 0.3, 4, p)
    expect(q(0.5)).toBeLessThan(q(0.95))
    expect(q(0.95)).toBeLessThan(q(0.99))
    expect(responseQuantile(10, 0, 1, 0.5)).toBeCloseTo(Math.log(2) / 10, 6)
  })

  it('M/M/c/K refuses the surplus once K connections are in use', () => {
    const light = mmcK(2, 60, 5, 10)
    expect(light.pBlock).toBeLessThan(1e-9)
    const heavy = mmcK(2, 60, 1000, 10)
    expect(heavy.throughput).toBeCloseTo(20, 0)
    expect(heavy.l).toBeGreaterThan(59)
    expect(heavy.l).toBeLessThanOrEqual(60)
  })
})

describe('REQ-004.5 queueing model in the engine', () => {
  it('REQ-004.5 M/M/1 at rho = 0.9 matches the analytic wait within 5 %', () => {
    // 1 vCPU, 20 ms per request: mu = 50, lambda = 45.
    const node = runPool(1, 45, 20)
    const analytic = mmcStats(1, 45, 50)
    expect(analytic).toBeDefined()
    const k = 30
    const wMs = node?.latencyMean[k] ?? 0
    expect(Math.abs(wMs / 1000 - (analytic?.w ?? 0)) / (analytic?.w ?? 1)).toBeLessThan(0.05)
    const wqMs = wMs - 20
    expect(Math.abs(wqMs / 1000 - (analytic?.wq ?? 0)) / (analytic?.wq ?? 1)).toBeLessThan(0.05)
    expect(
      Math.abs((node?.queue[k] ?? 0) - (analytic?.lq ?? 0)) / (analytic?.lq ?? 1),
    ).toBeLessThan(0.05)
  })

  it('REQ-004.5 M/M/c agrees with Erlang C and Little for rho <= 0.9', () => {
    for (const [vcpu, rho] of [
      [2, 0.5],
      [4, 0.7],
      [8, 0.85],
      [16, 0.9],
    ] as const) {
      const mu = 50
      const lambda = rho * vcpu * mu
      const node = runPool(vcpu, lambda, 20)
      const a = mmcStats(vcpu, lambda, mu)
      const k = 20
      const w = (node?.latencyMean[k] ?? 0) / 1000
      expect(Math.abs(w - (a?.w ?? 0)) / (a?.w ?? 1)).toBeLessThan(0.05)
      const q = node?.queue[k] ?? 0
      expect(Math.abs(q - (a?.lq ?? 0)) / (a?.lq ?? 1)).toBeLessThan(0.05)
      // Little: queue length = arrival rate x mean wait in the queue.
      const wq = w - 1 / mu
      expect(Math.abs(q - lambda * wq) / q).toBeLessThan(0.05)
      expect(node?.utilisation[k]).toBeCloseTo(rho, 6)
    }
  })

  it('REQ-004.5 rho > 1 grows the queue until requests time out at the client timeout', () => {
    // 1 vCPU, 20 ms: capacity 50 req/s; 60 req/s offered for 120 s; client timeout 30 s.
    const node = runPool(1, 60, 20)
    const q = node?.queue ?? []
    expect(q[5]).toBeGreaterThan(q[1] ?? 0)
    expect(q[10]).toBeGreaterThan(q[5] ?? 0)
    const firstTimeout = (node?.errors.timeout ?? []).findIndex((v) => v > 0)
    // The backlog (10 req/s surplus) reaches capacity x 30 s = 1,500 requests at t = 150 s,
    // beyond this 60 s run: no timeouts yet, only growth.
    expect(firstTimeout).toBe(-1)
    const longer = makeDesign(
      [
        ['clients', 'clients'],
        ['web', 'ec2', { publicIp: true }],
      ],
      [['clients', 'web']],
      { targetRps: 200, durationS: 120, work: { cpuMs: 20 } },
    )
    const models = [...FAKE_MODELS.filter((m) => m.type !== 'ec2'), poolModel(1)]
    const web = runSimulation(longer, undefined, { models, noise: 'none' }).nodes.web
    const t0 = (web?.errors.timeout ?? []).findIndex((v) => v > 0)
    expect(t0).toBeGreaterThanOrEqual(0)
    // surplus 150 req/s fills 1,500 requests within the first ten ticks
    expect(t0).toBeLessThanOrEqual(11)
    // the requests that are served waited about the client timeout
    expect(web?.latencyMean[60]).toBeGreaterThan(29_000)
    expect(web?.latencyMean[60]).toBeLessThanOrEqual(30_000)
    expect(web?.served[60]).toBeCloseTo(50, 3)
  })
})
