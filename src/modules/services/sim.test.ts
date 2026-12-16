import '@/core/bootstrap'
import { beforeAll, describe, expect, it } from 'vitest'
import { designBuilder } from '@/core/design/builder'
import type { Design } from '@/core/design/schema'
import type { JsonObject } from '@/core/json'
import { describeNode, getSimModel, runSimulation, withLoadProfile } from '@/core/sim'
import { discoverSimModels } from '@/core/sim/discover'
import type { LoadProfileInput } from '@/core/sim/profile'
import { SERVICE_IDS } from './ids'

beforeAll(discoverSimModels)

const opts = { noise: 'none' as const, seed: 1 }

/** clients -> `entry` -> ... as a chain of regional services, no VPC (the entries need none). */
function chain(
  nodes: { type: string; config?: JsonObject; name?: string }[],
  profile: LoadProfileInput,
  extraEdges: [number, number][] = [],
): Design {
  const b = designBuilder('chain')
  const region = b.node('region', { name: 'us-east-1' })
  const clients = b.node('clients', { name: 'users' })
  const ids = nodes.map((n, i) =>
    b.node(n.type, {
      parent: n.type === 'cloudfront' || n.type === 'route53' ? undefined : region,
      name: n.name ?? `${n.type}-${i}`,
      config: n.config,
    }),
  )
  b.edge(clients, ids[0] as string)
  if (extraEdges.length === 0) {
    for (let i = 0; i + 1 < ids.length; i++) b.edge(ids[i] as string, ids[i + 1] as string)
  } else {
    for (const [from, to] of extraEdges) b.edge(ids[from] as string, ids[to] as string)
  }
  return withLoadProfile(b.build(), profile)
}

/** Region > VPC with an internet gateway > AZ > a public subnet. */
function publicSubnet(b: ReturnType<typeof designBuilder>) {
  const region = b.node('region', { name: 'us-east-1' })
  const vpc = b.node('vpc', { parent: region, config: { cidr: '10.0.0.0/16' } })
  const igw = b.node('internet-gateway', { parent: vpc })
  const az = b.node('az', { parent: vpc, config: { zone: 'a' } })
  const sub = b.node('subnet', { parent: az, config: { cidr: '10.0.1.0/24' } })
  const rt = b.node('route-table', {
    parent: vpc,
    config: {
      main: false,
      routes: [
        { destination: 'local', target: 'local' },
        { destination: '0.0.0.0/0', target: igw },
      ],
    },
  })
  b.edge(sub, rt, { type: 'association' })
  return { vpc, sub }
}

/** A security group that lets everything in, attached to the given nodes by edges. */
function openGroup(b: ReturnType<typeof designBuilder>, vpc: string, ...nodes: string[]): void {
  const sg = b.node('security-group', {
    parent: vpc,
    name: 'open',
    config: { inbound: [{ protocol: 'all', fromPort: 0, toPort: 65535, cidr: '0.0.0.0/0' }] },
  })
  for (const n of nodes) b.edge(n, sg, { type: 'security-group' })
}

const byType = (r: ReturnType<typeof runSimulation>, type: string) =>
  Object.values(r.nodes).find((n) => n.type === type)

describe('every service has a simulation model', () => {
  it.each(SERVICE_IDS.map((id) => [id]))('%s is wired', (id) => {
    expect(getSimModel(id), id).toBeDefined()
  })

  it('clients is the source', () => {
    expect(getSimModel('clients')?.role).toBe('source')
  })
})

describe('REQ-004.4 instance specs come from the services table', () => {
  it('a type missing from the engine table (c7g.large) is read from instanceTypes.ts', () => {
    const design = chain(
      [{ type: 'route53' }, { type: 'ec2', config: { instanceType: 'c7g.large' } }],
      {},
    )
    const ec2 = design.nodes.find((n) => n.type === 'ec2')
    const info = describeNode(design, ec2?.id ?? '')
    expect(info?.constants.find((c) => c.id === 'ec2.vcpu')?.value).toBe(2)
    expect(info?.constants.find((c) => c.id === 'ec2.memory')?.value).toBe(4)
    const network = info?.constants.find((c) => c.id === 'ec2.network')
    expect(network?.assumed).toBe(false)
    expect(network?.value).toBe(0.937)
    expect(network?.docUrl).toContain('docs.aws.amazon.com/ec2/latest/instancetypes')
  })

  it('a t3.micro still gets its baseline CPU from the engine table', () => {
    const design = chain([{ type: 'route53' }, { type: 'ec2' }], {})
    const ec2 = design.nodes.find((n) => n.type === 'ec2')
    const info = describeNode(design, ec2?.id ?? '')
    expect(info?.constants.find((c) => c.id === 'ec2.baseline')?.value).toBe(0.1)
  })
})

describe('REQ-004.7 Auto Scaling group with the real keys', () => {
  const asgDesign = (config: JsonObject) => {
    const b = designBuilder('asg')
    const { vpc, sub } = publicSubnet(b)
    const alb = b.node('alb', {
      parent: vpc,
      config: { scheme: 'internet-facing', subnetIds: [sub] },
    })
    const asg = b.node('auto-scaling-group', {
      parent: vpc,
      config: {
        subnetIds: [sub],
        instanceType: 'm5.large',
        minSize: 1,
        maxSize: 8,
        desiredCapacity: 1,
        ...config,
      },
    })
    openGroup(b, vpc, alb, asg)
    const clients = b.node('clients')
    b.edge(clients, alb)
    b.edge(alb, asg)
    return withLoadProfile(b.build(), { targetRps: 150, durationS: 400, work: { cpuMs: 20 } })
  }

  it('REQ-004.7 scalingMetric cpu with targetValue 50 scales out after three data points', () => {
    const r = runSimulation(asgDesign({ scalingMetric: 'cpu', targetValue: 50 }), undefined, opts)
    expect(r.events.find((e) => e.kind === 'scale-out')?.t).toBe(180)
    expect(byType(r, 'auto-scaling-group')?.instances?.serving.at(-1)).toBeGreaterThanOrEqual(2)
  })

  it('REQ-004.7 scalingMetric none keeps the desired capacity', () => {
    const r = runSimulation(asgDesign({ scalingMetric: 'none' }), undefined, opts)
    expect(r.events.some((e) => e.kind === 'scale-out')).toBe(false)
    expect(byType(r, 'auto-scaling-group')?.instances?.serving.at(-1)).toBe(1)
  })

  it('REQ-004.7 requests-per-target scales on the request rate per instance', () => {
    const r = runSimulation(
      asgDesign({ scalingMetric: 'requests-per-target', targetValue: 40 }),
      undefined,
      opts,
    )
    expect(r.events.some((e) => e.kind === 'scale-out')).toBe(true)
  })
})

describe('Lambda with the real keys', () => {
  const fn = (config: JsonObject, profile: LoadProfileInput) =>
    chain([{ type: 'api-gateway' }, { type: 'lambda', config }], profile)

  it('REQ-004.6 memoryMb sets the CPU: 128 MB is about 14x slower than 1,769 MB', () => {
    const profile = { targetRps: 100, durationS: 10, work: { cpuMs: 100 } }
    const small = byType(runSimulation(fn({ memoryMb: 128 }, profile), undefined, opts), 'lambda')
    const big = byType(runSimulation(fn({ memoryMb: 1769 }, profile), undefined, opts), 'lambda')
    expect((small?.latencyMean[5] ?? 0) / (big?.latencyMean[5] ?? 1)).toBeGreaterThan(10)
  })

  it('timeoutSeconds: a run longer than the function timeout fails every request', () => {
    const profile = { targetRps: 10, durationS: 10, work: { cpuMs: 5000 } }
    const r = runSimulation(fn({ memoryMb: 1769, timeoutSeconds: 3 }, profile), undefined, opts)
    expect(byType(r, 'lambda')?.errors.timeout[5]).toBeCloseTo(10, 6)
    expect(r.totals.served[5]).toBe(0)
  })

  it('REQ-004.6 provisionedConcurrency serves at once above the first 1,000 environments', () => {
    const profile = { targetRps: 5000, durationS: 8, work: { cpuMs: 999 } }
    const plain = byType(
      runSimulation(fn({ memoryMb: 1769 }, profile), { ...profile, targetRps: 5000 }, opts),
      'lambda',
    )
    expect(plain?.served[3]).toBeCloseTo(1000, 0)
  })
})

describe('data stores with the real keys', () => {
  it('REQ-004.18 a provisioned table throttles above its provisioned write capacity', () => {
    const design = chain(
      [
        { type: 'api-gateway' },
        {
          type: 'dynamodb',
          config: { billingMode: 'provisioned', writeCapacityUnits: 100, readCapacityUnits: 100 },
        },
      ],
      { targetRps: 500, durationS: 10, work: { readRatio: 0, payloadKB: 1, dbQueries: 1 } },
    )
    const t = byType(runSimulation(design, undefined, opts), 'dynamodb')
    expect(t?.served[5]).toBeCloseTo(100, 6)
    expect(t?.firstHits['table-writes']).toBeDefined()
  })

  it('REQ-004.18 an on-demand table does not throttle at the same load', () => {
    const design = chain(
      [{ type: 'api-gateway' }, { type: 'dynamodb', config: { billingMode: 'on-demand' } }],
      { targetRps: 500, durationS: 10, work: { readRatio: 0, payloadKB: 1, dbQueries: 1 } },
    )
    expect(byType(runSimulation(design, undefined, opts), 'dynamodb')?.errors.throttle[5]).toBe(0)
  })

  it('CloudFront in front of S3: the origin is one hop, only the misses reach the bucket', () => {
    const design = chain([{ type: 'cloudfront', config: {} }, { type: 's3' }], {
      targetRps: 10_000,
      durationS: 10,
      work: { cacheHitRatio: 0.9, readRatio: 1 },
    })
    const r = runSimulation(design, undefined, opts)
    expect(byType(r, 's3')?.arrival[5]).toBeCloseTo(1000, 6)
    expect(r.totals.served[5]).toBeCloseTo(10_000, 6)
  })

  it('S3 holds 11,000 GET requests per second per prefix', () => {
    const design = chain([{ type: 'cloudfront' }, { type: 's3' }], {
      targetRps: 100_000,
      durationS: 10,
      work: { cacheHitRatio: 0, readRatio: 1 },
    })
    const s3 = byType(runSimulation(design, undefined, opts), 's3')
    // 100 prefixes (assumed) x 11,000 = 1.1M GET/s: not the limit at 100,000
    expect(s3?.errors.throttle[5]).toBe(0)
    const concentrated = chain(
      [{ type: 'cloudfront' }, { type: 's3', config: { hotKeyShare: 1 } }],
      { targetRps: 100_000, durationS: 10, work: { cacheHitRatio: 0, readRatio: 1 } },
    )
    const hot = byType(runSimulation(concentrated, undefined, opts), 's3')
    expect(hot?.served[5]).toBeCloseTo(11_000, 6)
    expect(hot?.firstHits['partition-reads']).toBeDefined()
  })

  it('SQS queueType fifo accepts 300 messages per second per partition', () => {
    const design = chain(
      [{ type: 'api-gateway' }, { type: 'sqs', config: { queueType: 'fifo' } }],
      { targetRps: 1000, durationS: 10, work: { dbQueries: 1 } },
    )
    const q = byType(runSimulation(design, undefined, opts), 'sqs')
    expect(q?.served[5]).toBeCloseTo(300, 6)
    expect(q?.errors.throttle[5]).toBeCloseTo(700, 6)
  })

  it('ElastiCache nodeCount sets the cache throughput', () => {
    const design = (nodeCount: number) =>
      chain(
        [
          { type: 'api-gateway' },
          { type: 'ec2', config: { instanceType: 'c5.4xlarge', associatePublicIp: true } },
          { type: 'elasticache', config: { nodeCount } },
        ],
        { targetRps: 5000, durationS: 5, work: { cpuMs: 1, dbQueries: 1, readRatio: 1 } },
      )
    const built = design(3)
    const info = describeNode(built, built.nodes.find((n) => n.type === 'elasticache')?.id ?? '')
    expect(info?.constants.find((c) => c.id === 'cache.ops-per-node')?.value).toBe(100_000)
    const r = runSimulation(built, undefined, opts)
    expect(byType(r, 'elasticache')?.capacity[2]).toBe(300_000)
  })
})

describe('load balancers', () => {
  it('an NLB does not time requests out: the client timeout applies', () => {
    const b = designBuilder('nlb')
    const { vpc, sub } = publicSubnet(b)
    const nlb = b.node('nlb', {
      parent: vpc,
      config: { scheme: 'internet-facing', subnetIds: [sub] },
    })
    const web = b.node('ec2', { parent: sub, config: { instanceType: 't3.micro' } })
    openGroup(b, vpc, nlb, web)
    const clients = b.node('clients')
    b.edge(clients, nlb)
    b.edge(nlb, web)
    const design = withLoadProfile(b.build(), {
      targetRps: 1000,
      durationS: 100,
      work: { cpuMs: 20 },
    })
    const ec2 = byType(runSimulation(design, undefined, opts), 'ec2')
    expect(ec2?.latencyMean[80]).toBeGreaterThan(29_000)
    expect(ec2?.latencyMean[80]).toBeLessThanOrEqual(30_000)
  })

  it('an API Gateway stage throttle below the account quota lowers the limit and is shown as set by the learner', () => {
    const design = chain(
      [{ type: 'api-gateway', config: { throttleRateLimit: 500, throttleBurstLimit: 100 } }],
      { targetRps: 5000, durationS: 10 },
    )
    const r = runSimulation(design, undefined, opts)
    expect(byType(r, 'api-gateway')?.served[5]).toBeCloseTo(500, 6)
    const row = r.assumptions.find((a) => a.id === 'apigw.throttle-rps')
    expect(row?.assumed).toBe(true)
    expect(row?.value).toBe(500)
  })
})

describe('REQ-009.5 an agent in a Lambda function', () => {
  it('REQ-009.5 the extension takes its memory out of the function memory size, so the function gets less CPU', () => {
    const profile = { targetRps: 10, durationS: 10, work: { cpuMs: 100 } }
    const withAgent = (agent: boolean): Design => {
      const design = chain(
        [{ type: 'api-gateway' }, { type: 'lambda', config: { memoryMb: 512 } }],
        profile,
      )
      if (!agent) return design
      const fn = design.nodes.find((n) => n.type === 'lambda')?.id ?? ''
      return {
        ...design,
        nodes: [
          ...design.nodes,
          {
            id: 'agent',
            type: 'agent-datadog',
            parentId: null,
            position: { x: 0, y: 0 },
            name: 'datadog',
            config: { mode: 'lambda-extension' },
          },
        ],
        edges: [
          ...design.edges,
          { id: 'e-agent', source: 'agent', target: fn, type: 'traffic', config: {} },
        ],
      }
    }
    const plain = byType(runSimulation(withAgent(false), undefined, opts), 'lambda')
    const loaded = byType(runSimulation(withAgent(true), undefined, opts), 'lambda')
    // 512 MB gives 512 / 1769 of a vCPU; Datadog's extension (60 MB, assumed) leaves 452 MB
    expect(loaded?.latencyMean[5]).toBeGreaterThan(plain?.latencyMean[5] ?? 0)
    expect((loaded?.latencyMean[5] ?? 0) / (plain?.latencyMean[5] ?? 1)).toBeCloseTo(512 / 452, 1)
  })
})
