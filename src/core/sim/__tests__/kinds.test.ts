import { beforeEach, describe, expect, it } from 'vitest'
import type { JsonObject } from '../../json'
import { analyze } from '../analyze'
import { constantProblems, rdsMaxConnections } from '../constants'
import { describeNode } from '../describe'
import { runSimulation } from '../engine'
import {
  alwaysEntry,
  instanceParams,
  LoadBalancer,
  loadBalancerParams,
  serverPoolModel,
} from '../kinds'
import { FAKE_MODELS, last, makeDesign, publicNetwork, singleEc2 } from './fakes'

beforeEach(publicNetwork)

const opts = { models: FAKE_MODELS, noise: 'none' as const, seed: 1 }

describe('REQ-004.4 capacity from the configured type', () => {
  it('REQ-004.4 a t3.micro has 2 vCPU and 1 GiB, with the instance-types URL as the source', () => {
    const info = describeNode(singleEc2(), 'web', { models: FAKE_MODELS })
    const vcpu = info?.constants.find((c) => c.id === 'ec2.vcpu')
    const mem = info?.constants.find((c) => c.id === 'ec2.memory')
    expect(vcpu?.value).toBe(2)
    expect(mem?.value).toBe(1)
    expect(vcpu?.docUrl).toBe('https://docs.aws.amazon.com/ec2/latest/instancetypes/gp.html')
    expect(mem?.docUrl).toBe('https://docs.aws.amazon.com/ec2/latest/instancetypes/gp.html')
    expect(info?.constants.every((c) => constantProblems(c).length === 0)).toBe(true)
  })

  it('REQ-004.4 a larger type serves more: m5.xlarge has 4 vCPU and twice the capacity', () => {
    const run = (type: string) =>
      runSimulation(
        singleEc2({ instanceType: type }, { targetRps: 1000, durationS: 10, work: { cpuMs: 20 } }),
        undefined,
        opts,
      ).nodes.web
    expect(run('t3.micro')?.capacity[5]).toBeCloseTo(100, 6)
    expect(run('m5.xlarge')?.capacity[5]).toBeCloseTo(200, 6)
  })
})

describe('REQ-004.20 T3 CPU credits', () => {
  const profile = { targetRps: 1000, durationS: 600, work: { cpuMs: 20 } }

  it('REQ-004.20 unlimited mode stays at 100 % CPU and charges surplus credits', () => {
    const r = runSimulation(singleEc2({ cpuMode: 'unlimited' }, profile), undefined, opts)
    const web = r.nodes.web
    for (let i = 0; i < r.ticks; i++) expect(web?.utilisation[i]).toBeCloseTo(1, 6)
    expect(web?.served[0]).toBeCloseTo(100, 6)
    expect(web?.served[599]).toBeCloseTo(100, 6)
    expect(last(web?.metrics.cpuSurplusCredits ?? [])).toBeGreaterThan(0)
  })

  it('REQ-004.20 unlimited is the default mode for T3', () => {
    const info = describeNode(singleEc2(), 'web', { models: FAKE_MODELS })
    expect(info?.constants.find((c) => c.id === 'ec2.credit-mode')?.value).toBe('unlimited')
  })

  it('REQ-004.20 standard mode falls to the baseline (10 % per vCPU) after credits deplete', () => {
    const r = runSimulation(
      singleEc2({ cpuMode: 'standard', initialCredits: 3 }, profile),
      undefined,
      opts,
    )
    const web = r.nodes.web
    // 2 vCPU burning 100 % earn 0.1 x 2 per minute and spend 2: net -1.8 credits/min => 100 s
    expect(web?.served[10]).toBeCloseTo(100, 6)
    const firstThrottled = (web?.metrics.cpuThrottled ?? []).indexOf(1)
    expect(firstThrottled).toBeGreaterThan(90)
    expect(firstThrottled).toBeLessThan(110)
    expect(web?.served[300]).toBeCloseTo(10, 6) // 2 vCPU x 50 req/s x 10 %
    expect(web?.capacity[300]).toBeCloseTo(10, 6)
    const events = r.events.filter((e) => e.kind === 'credits-depleted')
    expect(events).toHaveLength(1)
  })
})

describe('REQ-004.7 auto scaling group', () => {
  const profile = { targetRps: 150, durationS: 700, work: { cpuMs: 20 } }
  const design = (extra: Record<string, number | string> = {}, behindLb = true) =>
    makeDesign(
      behindLb
        ? [
            ['clients', 'clients'],
            ['lb', 'alb', { scheme: 'internet-facing' }],
            [
              'asg',
              'auto-scaling-group',
              { instanceType: 'm5.large', minSize: 1, maxSize: 10, targetCpu: 50, ...extra },
            ],
          ]
        : [
            ['clients', 'clients'],
            [
              'asg',
              'auto-scaling-group',
              { instanceType: 'm5.large', minSize: 1, maxSize: 10, targetCpu: 50, ...extra },
            ],
          ],
      behindLb
        ? [
            ['clients', 'lb'],
            ['lb', 'asg'],
          ]
        : [['clients', 'asg']],
      profile,
    )

  // The group is not an entry point by itself in the fakes; use a public instance model for the no-LB case.
  it('REQ-004.7 decides after the alarm evaluation delay; the new instance serves from launch + boot + first passed health check, never earlier', () => {
    const r = runSimulation(design(), undefined, opts)
    const scale = r.events.find((e) => e.nodeId === 'asg' && e.kind === 'scale-out')
    // three one-minute data points breach the target: decision at t = 180 s
    expect(scale?.t).toBe(180)
    // launch 20 s + boot 30 s + first health check 30 s (an interval after registration)
    const readyAt = 180 + 20 + 30 + 30
    const serving = r.nodes.asg?.instances?.serving ?? []
    expect(serving[readyAt - 1]).toBe(1)
    expect(serving[readyAt]).toBe(2)
    for (let i = 0; i < readyAt; i++) expect(serving[i]).toBe(1)
    expect(r.nodes.asg?.instances?.pending[200]).toBe(1)
    // the desired count already rose at the decision
    expect(r.nodes.asg?.instances?.desired[180]).toBe(2)
    expect(r.events.find((e) => e.kind === 'instance-in-service')?.t).toBe(readyAt + 1)
  })

  it('REQ-004.7 without a load balancer the instance serves after launch and boot only', () => {
    // clients -> ASG directly is accepted by the fakes through an alwaysEntry model
    const models = FAKE_MODELS.map((m) =>
      m.type === 'auto-scaling-group' ? { ...m, internetEntry: () => ({ ok: true }) } : m,
    )
    const r = runSimulation(design({}, false), undefined, { ...opts, models })
    const readyAt = 180 + 20 + 30
    const serving = r.nodes.asg?.instances?.serving ?? []
    expect(serving[readyAt - 1]).toBe(1)
    expect(serving[readyAt]).toBe(2)
  })

  it('REQ-004.7 the warm-up keeps new instances out of scaling metrics and blocks scale-in', () => {
    const r = runSimulation(design(), undefined, opts)
    const inst = r.nodes.asg?.instances
    // warm-up 300 s after the instance started serving at t = 260
    expect(inst?.warming[270]).toBe(1)
    expect(inst?.warming[259]).toBe(0)
    // no scale-in ever happens while the load stays above the target
    expect(r.events.some((e) => e.kind === 'scale-in')).toBe(false)
  })

  it('REQ-004.7 keeps adding capacity until the CPU target is met, then stops', () => {
    const r = runSimulation(design(), undefined, opts)
    const util = r.nodes.asg?.utilisation ?? []
    expect(util[10]).toBeGreaterThan(0.99)
    // 150 req/s at 100 req/s per instance: 3 instances give 50 %
    const serving = r.nodes.asg?.instances?.serving ?? []
    expect(last(serving)).toBeGreaterThanOrEqual(3)
    expect(last(serving)).toBeLessThanOrEqual(5)
    expect(last(util)).toBeLessThanOrEqual(0.55)
  })
})

describe('REQ-004.8 load balancer', () => {
  const lbDesign = (weakConfig: Record<string, number | string | boolean> = {}) =>
    makeDesign(
      [
        ['clients', 'clients'],
        ['lb', 'alb', { scheme: 'internet-facing' }],
        ['big', 'ec2', { instanceType: 'c5.4xlarge' }],
        ['weak', 'ec2', { instanceType: 't3.micro', ...weakConfig }],
      ],
      [
        ['clients', 'lb'],
        ['lb', 'big'],
        ['lb', 'weak'],
      ],
      { targetRps: 300, durationS: 200, work: { cpuMs: 20 } },
    )

  it('REQ-004.8 drains an overloaded target after 2 failed checks and sends the rest to the healthy one', () => {
    const r = runSimulation(lbDesign(), undefined, opts)
    const toWeak = r.edges.e2_lb_weak
    const toBig = r.edges.e1_lb_big
    // an even split at first: 150 each; the weak one cannot keep up
    expect(toWeak?.rate[5]).toBeCloseTo(150, 6)
    expect(toBig?.rate[5]).toBeCloseTo(150, 6)
    const unhealthy = r.events.find((e) => e.kind === 'target-unhealthy')
    // checks at 30 s and 60 s: out of service at 60 s
    expect(unhealthy?.t).toBe(60)
    expect(toWeak?.rate[58]).toBeCloseTo(150, 6)
    expect(toWeak?.rate[59]).toBe(0)
    expect(toWeak?.rate[62]).toBe(0)
    expect(toBig?.rate[62]).toBeCloseTo(300, 6)
  })

  it('REQ-004.8 a single unhealthy target still receives traffic (fail open)', () => {
    const design = makeDesign(
      [
        ['clients', 'clients'],
        ['lb', 'alb', { scheme: 'internet-facing' }],
        ['weak', 'ec2', { instanceType: 't3.micro' }],
      ],
      [
        ['clients', 'lb'],
        ['lb', 'weak'],
      ],
      { targetRps: 300, durationS: 200, work: { cpuMs: 20 } },
    )
    const r = runSimulation(design, undefined, opts)
    expect(r.events.some((e) => e.kind === 'target-unhealthy')).toBe(true)
    expect(r.events.some((e) => e.kind === 'fail-open')).toBe(true)
    expect(r.edges.e1_lb_weak?.rate[150]).toBeCloseTo(300, 6)
    expect(r.nodes.weak?.arrival[150]).toBeCloseTo(300, 6)
  })

  it('REQ-004.8 spreads across enabled zones first when cross-zone balancing is off', () => {
    const lb = new LoadBalancer(loadBalancerParams({ crossZone: false }), ['a', 'b', 'c'])
    const shares = lb.distribute([
      { edgeId: 'ea', nodeId: 'a', az: 'az1', weight: 1 },
      { edgeId: 'eb', nodeId: 'b', az: 'az2', weight: 1 },
      { edgeId: 'ec', nodeId: 'c', az: 'az2', weight: 1 },
    ])
    expect(shares.ea).toBeCloseTo(0.5, 9)
    expect(shares.eb).toBeCloseTo(0.25, 9)
    expect(shares.ec).toBeCloseTo(0.25, 9)
    const cross = new LoadBalancer(loadBalancerParams({ crossZone: true }), ['a', 'b', 'c'])
    const even = cross.distribute([
      { edgeId: 'ea', nodeId: 'a', az: 'az1', weight: 1 },
      { edgeId: 'eb', nodeId: 'b', az: 'az2', weight: 1 },
      { edgeId: 'ec', nodeId: 'c', az: 'az2', weight: 1 },
    ])
    expect(even.ea).toBeCloseTo(1 / 3, 9)
  })

  it('REQ-004.5 a load balancer sets the entry timeout to its idle timeout (60 s)', () => {
    const design = makeDesign(
      [
        ['clients', 'clients'],
        ['lb', 'alb', { scheme: 'internet-facing' }],
        ['web', 'ec2', { instanceType: 't3.micro' }],
      ],
      [
        ['clients', 'lb'],
        ['lb', 'web'],
      ],
      { targetRps: 1000, durationS: 200, work: { cpuMs: 20 } },
    )
    const web = runSimulation(design, undefined, opts).nodes.web
    // overloaded and waiting as long as the idle timeout, not the 30 s client timeout
    expect(web?.latencyMean[150]).toBeGreaterThan(58_000)
    expect(web?.latencyMean[150]).toBeLessThanOrEqual(60_000)
  })

  it('REQ-004.5 API Gateway sets the entry timeout to its integration timeout (29 s)', () => {
    const design = makeDesign(
      [
        ['clients', 'clients'],
        ['gw', 'api-gateway'],
        ['web', 'ec2', { instanceType: 't3.micro' }],
      ],
      [
        ['clients', 'gw'],
        ['gw', 'web'],
      ],
      { targetRps: 1000, durationS: 100, work: { cpuMs: 20 } },
    )
    const web = runSimulation(design, undefined, opts).nodes.web
    expect(web?.latencyMean[80]).toBeGreaterThan(28_000)
    expect(web?.latencyMean[80]).toBeLessThanOrEqual(29_000)
  })
})

describe('REQ-004.6 Lambda', () => {
  const fn = (profile: object, config: JsonObject = {}) =>
    makeDesign(
      [
        ['clients', 'clients'],
        ['fn', 'lambda', { memoryMB: 1769, ...config }],
      ],
      [['clients', 'fn']],
      profile,
    )

  it('REQ-004.6 a 1M req/s Lambda run serves at most 10,000 req/s (10 per unit of concurrency)', () => {
    const r = runSimulation(
      fn({ targetRps: 1_000_000, durationS: 30, work: { cpuMs: 20 } }),
      undefined,
      opts,
    )
    expect(Math.max(...(r.nodes.fn?.served ?? []))).toBeLessThanOrEqual(10_000 + 1e-6)
    expect(r.nodes.fn?.firstHits['lambda-rps']).toBeDefined()
  })

  it('REQ-004.6 throttles at 1,000 concurrent executions when duration is long', () => {
    // 1 s per request: 1,000 concurrent executions serve 1,000 req/s
    const r = runSimulation(
      fn({ targetRps: 5000, durationS: 8, work: { cpuMs: 999 } }),
      undefined,
      opts,
    )
    expect(r.nodes.fn?.served[3]).toBeCloseTo(1000, 0)
    expect(
      r.nodes.fn?.firstHits['lambda-scaling'] ?? r.nodes.fn?.firstHits['lambda-concurrency'],
    ).toBeDefined()
    expect(r.nodes.fn?.quotas.concurrency?.limit[3]).toBe(1000)
  })

  it('REQ-004.6 adds 1,000 execution environments per 10 s per function', () => {
    const r = runSimulation(
      fn({ targetRps: 20_000, durationS: 40, work: { cpuMs: 999 } }, { accountConcurrency: 5000 }),
      undefined,
      opts,
    )
    const served = r.nodes.fn?.served ?? []
    // concurrency allowed: 1,000 for 0-10 s, 2,000 for 10-20 s, 3,000 for 20-30 s
    expect(served[5]).toBeCloseTo(1000, 0)
    expect(served[15]).toBeCloseTo(2000, 0)
    expect(served[25]).toBeCloseTo(3000, 0)
    expect(r.nodes.fn?.firstHits['lambda-scaling']).toBeDefined()
  })
})

describe('REQ-004.17 API Gateway', () => {
  it('REQ-004.17 20,000 req/s: 10,000 served, the rest answered 429', () => {
    const design = makeDesign(
      [
        ['clients', 'clients'],
        ['gw', 'api-gateway'],
      ],
      [['clients', 'gw']],
      { targetRps: 20_000, durationS: 20, work: { cpuMs: 1 } },
    )
    const gw = runSimulation(design, undefined, opts).nodes.gw
    for (let i = 3; i < 20; i++) {
      expect(gw?.served[i]).toBeCloseTo(10_000, 6)
      expect(gw?.errors.throttle[i]).toBeCloseTo(10_000, 6)
    }
    expect(gw?.quotas.throttle?.limit[5]).toBe(10_000)
  })

  it('REQ-004.17 cites the account quota and the bucket in its constants', () => {
    const design = makeDesign([['gw', 'api-gateway']], [])
    const info = describeNode(design, 'gw', { models: FAKE_MODELS })
    const rps = info?.constants.find((c) => c.id === 'apigw.throttle-rps')
    expect(rps?.value).toBe(10_000)
    expect(rps?.docUrl).toContain('apigateway/latest/developerguide/limits.html')
    expect(info?.constants.find((c) => c.id === 'apigw.burst')?.value).toBe(5000)
  })
})

describe('REQ-004.18 DynamoDB partitions', () => {
  const table = (config: JsonObject, profile: object) =>
    makeDesign(
      [
        ['clients', 'clients'],
        ['t', 'dynamodb', config],
      ],
      [['clients', 't']],
      profile,
    )
  const entry = FAKE_MODELS.map((m) =>
    m.type === 'dynamodb' ? { ...m, internetEntry: () => ({ ok: true }) } : m,
  )

  it('REQ-004.18 hot-key write load above 1,000 write units throttles', () => {
    const r = runSimulation(
      table(
        { hotKeyShare: 1 },
        { targetRps: 1500, durationS: 10, work: { readRatio: 0, payloadKB: 1 } },
      ),
      undefined,
      { ...opts, models: entry },
    )
    const t = r.nodes.t
    expect(t?.served[5]).toBeCloseTo(1000, 6)
    expect(t?.errors.throttle[5]).toBeCloseTo(500, 6)
    expect(t?.firstHits['partition-writes']).toBeDefined()
  })

  it('REQ-004.18 reads above 3,000 read units on the hot partition throttle', () => {
    // 4 KB items, eventually consistent: 0.5 read unit each => 6,000 reads/s fill the partition
    const r = runSimulation(
      table(
        { hotKeyShare: 1 },
        { targetRps: 9000, durationS: 10, work: { readRatio: 1, payloadKB: 4 } },
      ),
      undefined,
      { ...opts, models: entry },
    )
    expect(r.nodes.t?.served[5]).toBeCloseTo(6000, 6)
    expect(r.nodes.t?.firstHits['partition-reads']).toBeDefined()
  })

  it('REQ-004.18 an even spread over many partitions does not throttle at the same load', () => {
    const r = runSimulation(
      table(
        { partitions: 100 },
        { targetRps: 1500, durationS: 10, work: { readRatio: 0, payloadKB: 1 } },
      ),
      undefined,
      { ...opts, models: entry },
    )
    expect(r.nodes.t?.errors.throttle[5]).toBe(0)
  })
})

describe('REQ-004.19 RDS max_connections', () => {
  const dbDesign = (profile: object, config: JsonObject = {}) =>
    makeDesign(
      [
        ['clients', 'clients'],
        ['db', 'rds', { instanceClass: 'db.t3.micro', engine: 'mysql', ...config }],
      ],
      [['clients', 'db']],
      profile,
    )
  const entry = FAKE_MODELS.map((m) =>
    m.type === 'rds' ? { ...m, internetEntry: () => ({ ok: true }) } : m,
  )

  it('REQ-004.19 db.t3.micro MySQL accepts about 60 connections (the documented figure)', () => {
    expect(rdsMaxConnections('mysql', 1)).toBe(60)
    expect(rdsMaxConnections('mysql', 8)).toBeGreaterThan(600)
    expect(rdsMaxConnections('mysql', 8)).toBeLessThan(683)
    expect(rdsMaxConnections('postgres', 1)).toBe(80)
  })

  it('REQ-004.19 refuses connections above its formula value', () => {
    // each query holds a connection 100 ms; 2 vCPUs serve 20 queries/s; 200 queries/s offered
    const r = runSimulation(
      dbDesign({ targetRps: 200, durationS: 20, work: { dbQueryMs: 100 } }, {}),
      { targetRps: 200, durationS: 20, work: { dbQueryMs: 100 } },
      { ...opts, models: entry },
    )
    const db = r.nodes.db
    expect(db?.quotas.connections?.limit[10]).toBe(60)
    expect(db?.quotas.connections?.used[10]).toBeLessThanOrEqual(60)
    expect(db?.quotas.connections?.used[10]).toBeGreaterThan(55)
    expect(db?.errors.http5xx[10]).toBeGreaterThan(150)
    expect(db?.served[10]).toBeLessThan(25)
    expect(db?.firstHits['max-connections']).toBeDefined()
  })

  it('REQ-004.19 refuses nothing below the limit', () => {
    const r = runSimulation(
      dbDesign({ targetRps: 10, durationS: 20, work: { dbQueryMs: 100 } }),
      undefined,
      {
        ...opts,
        models: entry,
      },
    )
    expect(Math.max(...(r.nodes.db?.errors.http5xx ?? []))).toBe(0)
    expect(r.nodes.db?.served[10]).toBeCloseTo(10, 6)
  })

  it('REQ-004.19 the limit and its formula appear with the doc URL', () => {
    const info = describeNode(dbDesign({}), 'db', { models: entry })
    const c = info?.constants.find((x) => x.id === 'rds.max-connections')
    expect(c?.value).toBe(60)
    expect(c?.docUrl).toContain('CHAP_Limits')
  })
})

describe('cache, CDN and queue kinds', () => {
  it('a cache hit ratio cuts the reads that reach the database', () => {
    const design = makeDesign(
      [
        ['clients', 'clients'],
        ['app', 'ec2', { instanceType: 'c5.4xlarge', publicIp: true }],
        ['cache', 'elasticache', { hitRatio: 0.8 }],
        ['db', 'rds'],
      ],
      [
        ['clients', 'app'],
        ['app', 'cache'],
        ['app', 'db'],
      ],
      { targetRps: 100, durationS: 10, work: { cpuMs: 5, dbQueries: 1, readRatio: 1 } },
    )
    const models = FAKE_MODELS.map((m) =>
      m.type === 'ec2' ? { ...m, internetEntry: () => ({ ok: true }) } : m,
    )
    const r = runSimulation(design, undefined, { ...opts, models })
    expect(r.nodes.cache?.arrival[5]).toBeCloseTo(100, 6)
    expect(r.nodes.db?.arrival[5]).toBeCloseTo(20, 6)
  })

  it('writes bypass the cache: only reads are looked up and only reads are cached', () => {
    const design = makeDesign(
      [
        ['clients', 'clients'],
        ['app', 'ec2', { instanceType: 'c5.4xlarge' }],
        ['cache', 'elasticache', { hitRatio: 0.5 }],
        ['db', 'rds'],
      ],
      [
        ['clients', 'app'],
        ['app', 'cache'],
        ['app', 'db'],
      ],
      { targetRps: 100, durationS: 10, work: { cpuMs: 5, dbQueries: 2, readRatio: 0.5 } },
    )
    const models = FAKE_MODELS.map((m) =>
      m.type === 'ec2' ? { ...m, internetEntry: () => ({ ok: true }) } : m,
    )
    const r = runSimulation(design, undefined, { ...opts, models })
    // 2 queries per request: 1 read lookup, and db sees writes (1.0) + missed reads (0.5)
    expect(r.nodes.cache?.arrival[5]).toBeCloseTo(100, 6)
    expect(r.nodes.db?.arrival[5]).toBeCloseTo(150, 6)
  })

  it('a CDN forwards only the misses to the origin', () => {
    const design = makeDesign(
      [
        ['clients', 'clients'],
        ['cdn', 'cloudfront', { hitRatio: 0.9 }],
        ['origin', 'ec2', { instanceType: 'c5.4xlarge' }],
      ],
      [
        ['clients', 'cdn'],
        ['cdn', 'origin'],
      ],
      { targetRps: 1000, durationS: 10, work: { cpuMs: 5 } },
    )
    const r = runSimulation(design, undefined, opts)
    expect(r.nodes.origin?.arrival[5]).toBeCloseTo(100, 6)
    expect(r.totals.served[5]).toBeCloseTo(1000, 6)
  })

  it('a queue decouples producers from a slow consumer: the backlog grows, no request fails', () => {
    const design = makeDesign(
      [
        ['clients', 'clients'],
        ['app', 'ec2', { instanceType: 'c5.4xlarge' }],
        ['q', 'sqs'],
        ['worker', 'ec2', { instanceType: 't3.micro' }],
      ],
      [
        ['clients', 'app'],
        ['app', 'q'],
        ['q', 'worker'],
      ],
      { targetRps: 500, durationS: 60, work: { cpuMs: 20, dbQueries: 0, readRatio: 1 } },
    )
    const models = FAKE_MODELS.map((m) =>
      m.type === 'ec2' ? { ...m, internetEntry: () => ({ ok: true }) } : m,
    )
    const r = runSimulation(design, undefined, { ...opts, models })
    // t3.micro worker handles 2 vCPU / 20 ms = 100 msg/s of the 500 sent
    expect(r.nodes.q?.metrics.depth?.[50]).toBeGreaterThan(15_000)
    expect(r.nodes.worker?.served[50]).toBeLessThanOrEqual(100 + 1e-6)
    expect(r.totals.served[50]).toBeCloseTo(500, 3)
    expect(
      Math.max(...r.totals.errors.http5xx, ...r.totals.errors.timeout, ...r.totals.errors.throttle),
    ).toBe(0)
  })
})

describe('REQ-004.15 assumptions', () => {
  it('REQ-004.15 every constant a run used carries a doc URL or the assumed label', () => {
    const design = makeDesign(
      [
        ['clients', 'clients'],
        ['lb', 'alb', { scheme: 'internet-facing' }],
        [
          'asg',
          'auto-scaling-group',
          { instanceType: 't3.micro', minSize: 2, maxSize: 4, targetCpu: 60 },
        ],
        ['cache', 'elasticache'],
        ['db', 'rds'],
      ],
      [
        ['clients', 'lb'],
        ['lb', 'asg'],
        ['asg', 'cache'],
        ['asg', 'db'],
      ],
      { targetRps: 50, durationS: 30 },
    )
    const report = analyze(runSimulation(design, undefined, opts))
    expect(report.assumptions.length).toBeGreaterThan(20)
    for (const a of report.assumptions) {
      expect(constantProblems(a), a.id).toEqual([])
      expect(a.assumed || a.docUrl?.startsWith('https://')).toBeTruthy()
    }
    const ids = report.assumptions.map((a) => a.id)
    expect(ids).toEqual(
      expect.arrayContaining([
        'asg.vcpu',
        'lb.idle-timeout',
        'rds.max-connections',
        'clients.timeout',
      ]),
    )
    // the learner sees which ones are ours
    expect(report.assumptions.find((a) => a.id === 'lb.capacity')?.assumed).toBe(true)
    expect(report.assumptions.find((a) => a.id === 'lb.idle-timeout')?.assumed).toBe(false)
  })
})

describe('extension points (TRD-004 section 7)', () => {
  it('host CPU overhead from a co-located agent (PRD-009) cuts the capacity left for requests', () => {
    const withAgent = serverPoolModel({
      type: 'ec2',
      params: (ctx) => instanceParams(ctx.config, { cpuOverheadFraction: 0.2 }),
      internetEntry: alwaysEntry,
    })
    const models = [...FAKE_MODELS.filter((m) => m.type !== 'ec2'), withAgent]
    const profile = { targetRps: 1000, durationS: 5, work: { cpuMs: 20 } }
    const base = runSimulation(singleEc2({}, profile), undefined, opts).nodes.web
    const loaded = runSimulation(singleEc2({}, profile), undefined, { ...opts, models }).nodes.web
    expect(base?.capacity[2]).toBeCloseTo(100, 6)
    expect(loaded?.capacity[2]).toBeCloseTo(80, 6)
  })
})
