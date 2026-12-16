/**
 * REQ-007.9 (ECS service auto scaling with cooldown), REQ-009.5 on EC2 and Lambda hosts, and the
 * performance budget of the cluster model, on REAL designs through the real bootstrap.
 */
import '@/core/bootstrap'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Design } from '@/core/design/schema'
import type { JsonObject } from '@/core/json'
import { evaluateDesign } from '@/core/rules/engine'
import { checkRunnable, runSimulation, type SimulationResult, withLoadProfile } from '@/core/sim'
import { discoverSimModels } from '@/core/sim/discover'
import { scene } from '@/modules/containers/testing'
import { EDGE_TYPE } from '@/modules/network/model'

beforeAll(discoverSimModels)

const opts = { noise: 'none' as const, seed: 1 }

function ecs(service: JsonObject = {}, profile: object = {}): { design: Design; svc: string } {
  const sc = scene()
  const b = sc.b
  const sg = b.node('security-group', {
    parent: sc.vpc,
    name: 'open',
    config: { inbound: [{ protocol: 'all', fromPort: 0, toPort: 65535, cidr: '0.0.0.0/0' }] },
  })
  const cluster = b.node('ecs-cluster', {
    parent: sc.vpc,
    name: 'prod-ecs',
    config: { subnetIds: [sc.privA, sc.privB], launchType: 'FARGATE' },
  })
  const svc = b.node('ecs-service', {
    id: 'svc',
    parent: cluster,
    name: 'api',
    config: {
      launchType: 'FARGATE',
      desiredCount: 2,
      cpu: 256,
      memoryMiB: 512,
      subnetIds: [sc.privA, sc.privB],
      scalingMetric: 'cpu',
      targetValue: 60,
      minCount: 1,
      maxCount: 10,
      scaleOutCooldownSeconds: 60,
      scaleInCooldownSeconds: 300,
      ...service,
    },
  })
  const alb = b.node('alb', {
    parent: sc.vpc,
    name: 'api-alb',
    config: { scheme: 'internet-facing', subnetIds: [sc.pubA, sc.pubB] },
  })
  b.edge(alb, sg, { type: EDGE_TYPE.securityGroup })
  b.edge(svc, sg, { type: EDGE_TYPE.securityGroup })
  const clients = b.node('clients', { name: 'users' })
  b.edge(clients, alb)
  b.edge(alb, svc)
  const design = withLoadProfile(b.build(), {
    shape: 'constant',
    targetRps: 100,
    durationS: 900,
    work: { cpuMs: 20, dbQueries: 0, readRatio: 1 },
    ...profile,
  })
  return { design, svc }
}

const m = (r: SimulationResult, id: string, name: string) => r.nodes[id]?.metrics[name] ?? []

describe('REQ-007.9 ECS service auto scaling', () => {
  it('the design is valid and runs', () => {
    const { design } = ecs()
    expect(evaluateDesign(design).filter((f) => f.severity === 'block')).toEqual([])
    expect(checkRunnable(design).ok).toBe(true)
  })

  it('REQ-007.9 a breached CPU target adds tasks only after three one-minute data points, then after the cooldown', () => {
    const { design, svc } = ecs({ scaleOutCooldownSeconds: 180 })
    const r = runSimulation(design, undefined, opts)
    const desired = m(r, svc, 'podsDesired')
    expect(desired[100]).toBe(2)
    // 2 tasks of 0.25 vCPU at 20 ms: 25 req/s for 100 req/s offered: far above 60 %
    const first = desired.findIndex((v) => v > 2)
    expect(r.time[first]).toBe(180)
    const second = desired.findIndex((v, i) => i > first && v > (desired[first] ?? 0))
    // the next data point that can act is 180 s after the first scale-out
    expect(r.time[second]).toBeGreaterThanOrEqual(360)
    const events = r.events.filter((e) => e.kind === 'task-scale')
    expect(events[0]?.t).toBe(180)
    expect(events[1]?.t).toBe(360)
  })

  it('REQ-007.9 a shorter cooldown scales out again sooner', () => {
    const fast = runSimulation(ecs({ scaleOutCooldownSeconds: 0 }).design, undefined, opts)
    const slow = runSimulation(ecs({ scaleOutCooldownSeconds: 300 }).design, undefined, opts)
    const secondAt = (r: SimulationResult) => r.events.filter((e) => e.kind === 'task-scale')[1]?.t
    expect(secondAt(fast)).toBe(240)
    expect(secondAt(slow)).toBeGreaterThanOrEqual(480)
  })

  it('REQ-007.9 new tasks serve only after the task starts and the load balancer health checks pass', () => {
    const { design, svc } = ecs()
    const r = runSimulation(design, undefined, opts)
    const serving = m(r, svc, 'podsServing')
    const desired = m(r, svc, 'podsDesired')
    const decided = r.time[desired.findIndex((v) => v > 2)] ?? 0
    const firstMore = serving.findIndex((v) => v > 2)
    // Fargate start (45 s, assumed) + 5 health checks of 30 s (ALB defaults)
    expect((r.time[firstMore] ?? 0) - decided).toBeGreaterThanOrEqual(45 + 150 - 1)
    expect((r.time[firstMore] ?? 0) - decided).toBeLessThanOrEqual(45 + 150 + 2)
  })

  it('REQ-007.9 scale-in waits for 15 quiet minutes and its own cooldown', () => {
    const { design, svc } = ecs(
      { desiredCount: 6, scaleInCooldownSeconds: 300 },
      {
        shape: 'spike',
        targetRps: 100,
        spike: { baseFraction: 0.01, startS: 0, lengthS: 1 },
        durationS: 1800,
      },
    )
    const r = runSimulation(design, undefined, opts)
    const desired = m(r, svc, 'podsDesired')
    const firstDown = desired.findIndex((v) => v < 6)
    expect(firstDown).toBeGreaterThan(0)
    expect(r.time[firstDown] ?? 0).toBeGreaterThanOrEqual(900)
    expect(desired.at(-1)).toBeLessThan(6)
  })

  it('REQ-007.9 without scaling the task count stays at the desired count', () => {
    const { design, svc } = ecs({ scalingMetric: 'none' })
    const r = runSimulation(design, undefined, opts)
    expect(new Set(m(r, svc, 'podsDesired')).size).toBe(1)
  })

  it('REQ-007.9 tasks are bounded by the maximum count', () => {
    const { design, svc } = ecs({ maxCount: 3, scaleOutCooldownSeconds: 0 })
    const r = runSimulation(design, undefined, opts)
    expect(Math.max(...m(r, svc, 'podsDesired'))).toBe(3)
  })

  it('REQ-009.5 a sidecar agent on the service takes CPU from every task', () => {
    const { design, svc } = ecs({ scalingMetric: 'none' }, { targetRps: 10, durationS: 60 })
    const withAgent: Design = {
      ...design,
      nodes: [
        ...design.nodes,
        {
          id: 'agent',
          type: 'agent-datadog',
          parentId: null,
          position: { x: 0, y: 0 },
          name: 'datadog',
          config: { mode: 'sidecar' },
        },
      ],
      edges: [
        ...design.edges,
        {
          id: 'e-agent',
          source: 'agent',
          target: svc,
          type: 'traffic',
          name: undefined,
          config: {},
        },
      ],
    }
    const plain = runSimulation(design, undefined, opts).nodes[svc]
    const loaded = runSimulation(withAgent, undefined, opts).nodes[svc]
    // 2 tasks x 12.5 req/s; the sidecar takes 2 % of each task
    expect(plain?.capacity[5]).toBeCloseTo(25, 6)
    expect(loaded?.capacity[5]).toBeCloseTo(25 * 0.98, 6)
  })
})

describe('REQ-009.5 on EC2 and Lambda hosts', () => {
  function ec2Design(agent: boolean): { design: Design; web: string } {
    const sc = scene()
    const b = sc.b
    const sg = b.node('security-group', {
      parent: sc.vpc,
      name: 'open',
      config: { inbound: [{ protocol: 'all', fromPort: 0, toPort: 65535, cidr: '0.0.0.0/0' }] },
    })
    const web = b.node('ec2', {
      id: 'web',
      parent: sc.pubA,
      name: 'web',
      config: { instanceType: 'm5.large', associatePublicIp: true },
    })
    b.edge(web, sg, { type: EDGE_TYPE.securityGroup })
    if (agent) {
      const a = b.node('agent-datadog', { id: 'agent', parent: sc.pubA, name: 'datadog' })
      b.edge(a, web)
    }
    const clients = b.node('clients', { name: 'users' })
    b.edge(clients, web)
    return {
      design: withLoadProfile(b.build(), {
        targetRps: 50,
        durationS: 30,
        work: { cpuMs: 20, dbQueries: 0 },
      }),
      web,
    }
  }

  it('REQ-009.5 a host agent lowers the CPU left for requests by its assumed share', () => {
    const plain = runSimulation(ec2Design(false).design, undefined, opts).nodes.web
    const agent = runSimulation(ec2Design(true).design, undefined, opts).nodes.web
    expect(plain?.capacity[5]).toBeCloseTo(100, 6)
    // Datadog host agent: 2 % of the CPU (assumed)
    expect(agent?.capacity[5]).toBeCloseTo(98, 6)
    expect(agent?.utilisation[5]).toBeGreaterThan(plain?.utilisation[5] ?? 1)
  })

  it('REQ-009.5 the agent figures are listed as assumptions with their value', () => {
    const r = runSimulation(ec2Design(true).design, undefined, opts)
    const rows = r.assumptions.filter((a) => a.id.startsWith('agent.'))
    expect(rows.length).toBeGreaterThanOrEqual(3)
    expect(rows.every((a) => a.assumed)).toBe(true)
  })
})

describe('performance of the cluster model', () => {
  it('10 simulated minutes of an EKS cluster with a spike to 1M req/s finish within 10 s', async () => {
    // the cluster kind is exercised directly: 1M req/s needs thousands of pods and hundreds of nodes
    const { ScheduledCluster, CLUSTER_DEFAULTS } = await import('@/core/sim/kinds/cluster')
    const cluster = new ScheduledCluster({
      label: 'perf',
      pools: [
        {
          id: 'pool',
          label: 'pool',
          cpuMillis: 15_000,
          memoryMiB: 60_000,
          podCapacity: 200,
          subnets: ['a', 'b'],
          ipsFor: (p) => 2 + p,
          min: 10,
          desired: 50,
          max: 400,
        },
      ],
      workloads: [
        {
          id: 'w',
          name: 'web',
          replicas: 200,
          cpuRequestMillis: 500,
          memoryRequestMiB: 256,
          podCpuOverhead: 0,
          podMemoryOverheadMiB: 0,
          startS: 10,
          readyAfterStartS: 0,
          servesAfterStartS: 0,
          registrationDelayS: 0,
          placement: { kind: 'nodes' },
          scaler: {
            kind: 'hpa',
            target: 0.6,
            min: 200,
            max: 12_000,
            syncS: 15,
            stabilizationS: 300,
            tolerance: 0.1,
          },
          unit: 'pod',
        },
      ],
      routes: [{ id: 'r', weight: 1, workloadIds: ['w'] }],
      autoscaler: { kind: 'karpenter', scanS: 10, launchS: CLUSTER_DEFAULTS.nodeLaunchS },
      subnetFree: { a: 1_000_000, b: 1_000_000 },
      faults: [],
      nodeMonitorGraceS: 40,
      evictionS: 300,
      replaceDetectS: 60,
      constants: [],
      nodeKind: 'node',
    })
    const t0 = performance.now()
    let served = 0
    let pods = 0
    for (let k = 0; k < 600; k++) {
      const rate = k < 60 ? 1000 : 1_000_000
      const out = cluster.step({
        t: k,
        dt: 1,
        arrival: rate,
        budgetMs: 30_000,
        work: {
          readRatio: 1,
          payloadKB: 2,
          cpuMs: 20,
          dbQueries: 0,
          dbQueryMs: 5,
          cacheHitRatio: 0,
        },
        readRatio: 1,
        rng: () => 0.5,
        probe: () => undefined,
      })
      served = out.served
      pods = out.instances?.desired ?? 0
    }
    expect(performance.now() - t0).toBeLessThan(10_000)
    expect(served).toBeGreaterThan(0)
    // the HPA really did take the cluster to thousands of pods and Karpenter to hundreds of nodes
    expect(pods).toBeGreaterThan(2000)
  })
})
