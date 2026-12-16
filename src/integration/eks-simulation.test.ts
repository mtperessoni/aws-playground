/**
 * REQ-007.6 to .10, REQ-008.7 and REQ-009.4/.5 on a REAL design: an EKS cluster built with
 * `designBuilder` from the real components (network, services, containers, workloads, observability),
 * run through the real bootstrap and the simulation models of every module.
 */
import '@/core/bootstrap'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Design } from '@/core/design/schema'
import type { JsonObject } from '@/core/json'
import { evaluateDesign } from '@/core/rules/engine'
import {
  analyze,
  checkRunnable,
  PlaybackController,
  runSimulation,
  type SimulationResult,
  withFaults,
  withLoadProfile,
} from '@/core/sim'
import { discoverSimModels } from '@/core/sim/discover'
import { scene } from '@/modules/containers/testing'
import { EDGE_TYPE } from '@/modules/network/model'
import { addObject } from '@/modules/workloads'

beforeAll(discoverSimModels)

const opts = { noise: 'none' as const, seed: 1 }

interface Built {
  design: Design
  cluster: string
  group: string
}

interface BuildOptions {
  instanceType?: string
  desired?: number
  max?: number
  autoscaler?: 'none' | 'cluster-autoscaler' | 'karpenter'
  replicas?: number
  hpa?: { min: number; max: number; target: number } | false
  cpuRequestMillis?: number
  cpuLimitMillis?: number
  readiness?: boolean
  startupSeconds?: number
  agents?: { type: string; host: 'group' | 'cluster'; config?: JsonObject }[]
  nat?: boolean
  profile?: object
}

/** clients -> ALB -> EKS cluster (one node group, one Deployment behind a Service and an Ingress). */
function eks(o: BuildOptions = {}): Built {
  const sc = scene()
  const b = sc.b
  const sg = b.node('security-group', {
    parent: sc.vpc,
    name: 'open',
    config: { inbound: [{ protocol: 'all', fromPort: 0, toPort: 65535, cidr: '0.0.0.0/0' }] },
  })
  const cluster = b.node('eks-cluster', {
    id: 'eks',
    parent: sc.vpc,
    name: 'prod-eks',
    config: { nodeAutoscaler: o.autoscaler ?? 'cluster-autoscaler' },
  })
  const group = b.node('eks-node-group', {
    id: 'ng',
    parent: cluster,
    name: 'workers',
    config: {
      instanceType: o.instanceType ?? 'm5.large',
      minSize: 1,
      desiredSize: o.desired ?? 3,
      maxSize: o.max ?? 6,
      subnetIds: [sc.privA, sc.privB],
    },
  })
  const alb = b.node('alb', {
    parent: sc.vpc,
    name: 'web-alb',
    config: { scheme: 'internet-facing', subnetIds: [sc.pubA, sc.pubB] },
  })
  b.edge(alb, sg, { type: EDGE_TYPE.securityGroup })
  b.edge(cluster, sg, { type: EDGE_TYPE.securityGroup })
  const clients = b.node('clients', { name: 'users' })
  b.edge(clients, alb)
  b.edge(alb, cluster)
  if (o.nat) {
    const nat = b.node('nat-gateway', {
      id: 'nat',
      parent: sc.pubA,
      name: 'nat-a',
      config: { mode: 'zonal', elasticIp: true },
    })
    const rt = b.node('route-table', {
      parent: sc.vpc,
      name: 'private-routes',
      config: {
        main: false,
        routes: [
          { destination: 'local', target: 'local' },
          { destination: '0.0.0.0/0', target: nat },
        ],
      },
    })
    b.edge(sc.privA, rt, { type: EDGE_TYPE.association })
    b.edge(sc.privB, rt, { type: EDGE_TYPE.association })
  }
  for (const [i, a] of (o.agents ?? []).entries()) {
    const agent = b.node(a.type, {
      id: `agent${i}`,
      parent: sc.privA,
      name: `agent-${i}`,
      config: a.config,
    })
    b.edge(agent, a.host === 'group' ? group : cluster)
    const backend = b.node('backend', {
      id: `backend${i}`,
      name: 'Datadog',
      config: { vendor: 'datadog' },
    })
    b.edge(agent, backend)
  }
  let design: Design = b.build()
  const add = <K extends Parameters<typeof addObject>[2]>(kind: K, input: never) => {
    const r = addObject(design, cluster, kind, input)
    if (!r.ok) throw new Error(r.issues.map((x) => x.detail).join('; '))
    design = r.design
  }
  add('deployment', {
    id: 'dep-web',
    name: 'web',
    image: 'nginx:1.27',
    replicas: o.replicas ?? 3,
    labels: { app: 'web' },
    resources: {
      requests: { cpuMillis: o.cpuRequestMillis ?? 250, memoryMiB: 256 },
      limits: { cpuMillis: o.cpuLimitMillis ?? o.cpuRequestMillis ?? 250 },
    },
    ports: [{ containerPort: 8080, protocol: 'TCP' }],
    ...(o.readiness
      ? {
          readinessProbe: {
            kind: 'http',
            path: '/ready',
            port: 8080,
            initialDelaySeconds: 0,
            periodSeconds: 5,
            timeoutSeconds: 1,
            successThreshold: 1,
            failureThreshold: 3,
          },
        }
      : {}),
    behavior: { startupSeconds: o.startupSeconds ?? 0, healthy: true },
  } as never)
  add('service', {
    id: 'svc-web',
    name: 'web',
    type: 'ClusterIP',
    selector: { app: 'web' },
    ports: [{ port: 80, targetPort: 8080, protocol: 'TCP' }],
  } as never)
  add('ingress', {
    id: 'ing-web',
    name: 'web',
    scheme: 'internet-facing',
    rules: [{ paths: [{ path: '/', pathType: 'Prefix', serviceName: 'web', servicePort: 80 }] }],
  } as never)
  if (o.hpa !== false) {
    const h = o.hpa ?? { min: 3, max: 40, target: 50 }
    add('hpa', {
      id: 'hpa-web',
      name: 'web',
      targetDeployment: 'web',
      minReplicas: h.min,
      maxReplicas: h.max,
      cpuTargetPercent: h.target,
    } as never)
  }
  design = withLoadProfile(design, {
    shape: 'constant',
    targetRps: 100,
    durationS: 600,
    work: { cpuMs: 20, dbQueries: 0, readRatio: 1 },
    ...(o.profile ?? {}),
  })
  return { design, cluster, group }
}

const web = (r: SimulationResult, id: string) => r.nodes[id]
const metric = (r: SimulationResult, id: string, name: string) => web(r, id)?.metrics[name] ?? []

describe('the EKS design is valid and runs', () => {
  it('has no blocking finding and passes the entry check', () => {
    const { design } = eks()
    expect(evaluateDesign(design).filter((f) => f.severity === 'block')).toEqual([])
    expect(checkRunnable(design).ok).toBe(true)
  })

  it('REQ-008.7 traffic reaches the pods of the Service behind the Ingress and none is blocked', () => {
    const { design, cluster } = eks({ hpa: false, profile: { targetRps: 30 } })
    const r = runSimulation(design, undefined, opts)
    expect(r.blockedHops).toEqual([])
    expect(web(r, cluster)?.arrival[5]).toBeCloseTo(30, 6)
    // 3 pods of 250 m at 20 ms of CPU per request: 12.5 req/s each, 37.5 in all
    expect(web(r, cluster)?.served[5]).toBeCloseTo(30, 3)
    expect(web(r, cluster)?.capacity[5]).toBeCloseTo(37.5, 6)
    expect(metric(r, cluster, 'podsServing')[5]).toBe(3)
  })
})

describe('REQ-007.6 scheduling by requests', () => {
  it('REQ-007.6 three full nodes: the fourth pod stays Pending, the cluster is not at fault', () => {
    // m5.large: 2 vCPU, about 1.93 vCPU allocatable: one 1,000 m pod per node
    const { design, cluster } = eks({
      desired: 3,
      max: 3,
      replicas: 4,
      cpuRequestMillis: 1000,
      hpa: false,
    })
    const r = runSimulation(design, undefined, opts)
    expect(metric(r, cluster, 'podsDesired')[10]).toBe(4)
    expect(metric(r, cluster, 'podsRunning')[10]).toBe(3)
    expect(metric(r, cluster, 'podsPending')[10]).toBe(1)
    expect(web(r, cluster)?.instances?.pending[10]).toBe(1)
    expect(r.events.some((e) => e.kind === 'pod-pending')).toBe(true)
  })

  it('REQ-007.6 nodes with room schedule every pod, spread one per node first', () => {
    const { design, cluster } = eks({
      desired: 3,
      max: 3,
      replicas: 3,
      cpuRequestMillis: 500,
      hpa: false,
    })
    const r = runSimulation(design, undefined, opts)
    expect(metric(r, cluster, 'podsPending')[10]).toBe(0)
    expect(metric(r, cluster, 'podsRunning')[10]).toBe(3)
    // LeastAllocated spreads: 3 x 500 m over 3 nodes is 500 m allocated of each 1,930 m
    expect(metric(r, cluster, 'cpuAllocated')[10]).toBeCloseTo(1500 / (3 * 1930), 2)
  })
})

describe('REQ-007.7 HPA', () => {
  const spike = {
    shape: 'spike',
    targetRps: 250,
    spike: { baseFraction: 0.1, startS: 0, lengthS: 600 },
    durationS: 1200,
  }

  it('REQ-007.7 a CPU spike at t = 0 raises the replicas from the first 15 s sync, within the policy', () => {
    // 4 pods x 12.5 req/s = 50 req/s of capacity; 250 req/s offered, target 50 % of the request
    const { design, cluster } = eks({
      hpa: { min: 4, max: 40, target: 50 },
      replicas: 4,
      desired: 3,
      max: 8,
      profile: spike,
    })
    const r = runSimulation(design, undefined, opts)
    const desired = metric(r, cluster, 'podsDesired')
    expect(desired[13]).toBe(4) // t = 14 s: no sync yet
    expect(desired[14]).toBeGreaterThan(4) // t = 15 s: first sync
    // at most 4 pods or 100 % of the running pods per period
    expect(desired[14]).toBeLessThanOrEqual(4 + Math.max(4, 4))
    // later syncs keep adding every 15 s
    expect(desired[29]).toBeGreaterThan(desired[14] ?? 0)
    expect(r.events.filter((e) => e.kind === 'hpa-scale')[0]?.t).toBe(15)
  })

  it('REQ-007.7 scale-down waits for the 300 s stabilization window: pods fall from t >= 900 s', () => {
    const { design, cluster } = eks({
      hpa: { min: 4, max: 24, target: 50 },
      replicas: 4,
      desired: 3,
      max: 8,
      profile: {
        shape: 'spike',
        targetRps: 250,
        spike: { baseFraction: 0.01, startS: 0, lengthS: 600 },
        durationS: 1500,
      },
    })
    const r = runSimulation(design, undefined, opts)
    const desired = metric(r, cluster, 'podsDesired')
    const peak = Math.max(...desired.slice(0, 600))
    expect(peak).toBeGreaterThan(4)
    // the load drops at t = 600 s; the desired count holds until the window has passed
    expect(desired[700]).toBe(peak)
    expect(desired[890]).toBe(peak)
    const firstFall = desired.findIndex((v, i) => i > 600 && v < peak)
    expect(r.time[firstFall] ?? 0).toBeGreaterThanOrEqual(900)
    expect(r.time[firstFall] ?? 0).toBeLessThanOrEqual(930)
    expect(desired.at(-1)).toBe(4)
  })

  it('REQ-007.7 within the tolerance of the target the replicas do not change', () => {
    // 4 pods x 12.5 req/s: 25 req/s is exactly 50 %
    const { design, cluster } = eks({
      hpa: { min: 1, max: 10, target: 50 },
      replicas: 4,
      profile: { targetRps: 25, durationS: 120 },
    })
    const r = runSimulation(design, undefined, opts)
    expect(new Set(metric(r, cluster, 'podsDesired')).size).toBe(1)
  })
})

describe('REQ-007.8 node autoscaling', () => {
  const heavy = { shape: 'ramp', targetRps: 250, rampS: 20, durationS: 600 }
  const hpa = { min: 4, max: 40, target: 50 }

  it('REQ-007.8 pods that no node can hold go Pending; Cluster Autoscaler adds a node that serves only after launch time', () => {
    // 3 nodes hold 21 pods of 250 m; the HPA wants up to 40
    const { design, cluster } = eks({
      hpa,
      replicas: 4,
      desired: 3,
      max: 8,
      profile: heavy,
    })
    const r = runSimulation(design, undefined, opts)
    const pending = metric(r, cluster, 'podsPending')
    const firstPending = pending.findIndex((v) => v > 0)
    expect(firstPending).toBeGreaterThanOrEqual(0)
    const launching = metric(r, cluster, 'nodesLaunching')
    const firstLaunch = launching.findIndex((v) => v > 0)
    // the Cluster Autoscaler scans every 10 s
    expect(r.time[firstLaunch] ?? 0).toBeGreaterThanOrEqual(r.time[firstPending] ?? 0)
    expect(r.time[firstLaunch] ?? 0).toBeLessThanOrEqual((r.time[firstPending] ?? 0) + 11)
    const nodes = metric(r, cluster, 'nodesReady')
    expect(nodes[firstLaunch]).toBe(3)
    // the node is Ready only after the launch time (90 s, assumed)
    const firstReady = nodes.findIndex((v) => v > 3)
    expect((r.time[firstReady] ?? 0) - (r.time[firstLaunch] ?? 0)).toBeGreaterThanOrEqual(89)
    expect((r.time[firstReady] ?? 0) - (r.time[firstLaunch] ?? 0)).toBeLessThanOrEqual(92)
    // the pods become schedulable only then
    expect(pending[firstReady - 1]).toBeGreaterThan(0)
    expect(pending[firstReady + 1]).toBeLessThan(pending[firstReady - 1] ?? 0)
    // new nodes serve more: capacity after is above the capacity before
    const cap = web(r, cluster)?.capacity ?? []
    expect(cap[firstReady + 30]).toBeGreaterThan(cap[firstPending] ?? 0)
  })

  it('REQ-007.8 Karpenter reacts in about a second, not on a 10 s scan', () => {
    const { design, cluster } = eks({
      autoscaler: 'karpenter',
      hpa,
      replicas: 4,
      desired: 3,
      max: 8,
      profile: heavy,
    })
    const r = runSimulation(design, undefined, opts)
    const pending = metric(r, cluster, 'podsPending')
    const launching = metric(r, cluster, 'nodesLaunching')
    const firstPending = pending.findIndex((v) => v > 0)
    const firstLaunch = launching.findIndex((v) => v > 0)
    expect(firstLaunch - firstPending).toBeLessThanOrEqual(2)
  })

  it('REQ-007.8 without a node autoscaler the pods stay Pending', () => {
    const { design, cluster } = eks({
      autoscaler: 'none',
      hpa,
      replicas: 4,
      desired: 3,
      max: 8,
      profile: heavy,
    })
    const r = runSimulation(design, undefined, opts)
    expect(metric(r, cluster, 'nodesLaunching').every((v) => v === 0)).toBe(true)
    expect(metric(r, cluster, 'podsPending').at(-1)).toBeGreaterThan(0)
  })

  it('golden PRD-007: a CPU spike -> HPA within 15 s syncs, Pending pods when nodes are full, nodes serve after launch', () => {
    const { design, cluster } = eks({
      hpa,
      replicas: 4,
      desired: 3,
      max: 8,
      profile: {
        shape: 'spike',
        targetRps: 250,
        spike: { baseFraction: 0.1, startS: 60, lengthS: 400 },
        durationS: 700,
      },
    })
    const r = runSimulation(design, undefined, opts)
    const desired = metric(r, cluster, 'podsDesired')
    const pending = metric(r, cluster, 'podsPending')
    const ready = metric(r, cluster, 'nodesReady')
    const scaleUp = r.events.find((e) => e.kind === 'hpa-scale')
    expect(scaleUp?.t).toBe(75) // first 15 s sync after the spike at 60 s
    expect(desired[80]).toBeGreaterThan(3)
    expect(Math.max(...pending)).toBeGreaterThan(0)
    expect(ready.at(-1)).toBeGreaterThan(3)
    // the first failure is the cluster running out of CPU while pods wait, not an unrelated node
    expect(analyze(r).firstFailure?.nodeType).toBe('eks-cluster')
  })
})

describe('REQ-007.10 node failure', () => {
  const steady = { targetRps: 40, durationS: 800 }

  it('REQ-007.10 pods on a failed node stop answering, leave the endpoints after the grace period and are rescheduled on the remaining room', () => {
    const { design, cluster, group } = eks({
      hpa: false,
      desired: 3,
      max: 3,
      replicas: 3,
      cpuRequestMillis: 500,
      profile: steady,
    })
    const failed = withFaults(design, [{ kind: 'node-failure', targetId: group, atS: 100 }])
    const r = runSimulation(failed, undefined, opts)
    const nodes = metric(r, cluster, 'nodesReady')
    expect(nodes[50]).toBe(3)
    expect(nodes[105]).toBe(2) // lost capacity is visible in the series
    expect(metric(r, cluster, 'nodesFailed')[105]).toBe(1)
    // until the endpoints are updated requests to the dead pod fail (about 1/3 of them)
    expect(web(r, cluster)?.errors.http5xx[110]).toBeGreaterThan(10)
    expect(web(r, cluster)?.errors.http5xx[150]).toBe(0)
    // the Ready pods dropped by one at the failure and the capacity fell with them
    const cap = web(r, cluster)?.capacity ?? []
    expect(cap[50]).toBeGreaterThan(cap[200] ?? 0)
    // after the eviction (40 s + 300 s) the replacement pod fits on a remaining node
    expect(metric(r, cluster, 'podsRunning')[200]).toBe(2)
    expect(metric(r, cluster, 'podsRunning')[460]).toBe(3)
    expect(r.events.some((e) => e.kind === 'node-failed')).toBe(true)
    expect(r.events.some((e) => e.kind === 'pods-evicted')).toBe(true)
  })

  it('REQ-007.10 with no room left the evicted pod stays Pending until the replacement node is Ready', () => {
    const { design, cluster, group } = eks({
      hpa: false,
      desired: 3,
      max: 3,
      replicas: 3,
      cpuRequestMillis: 1000,
      profile: steady,
    })
    const failed = withFaults(design, [{ kind: 'node-failure', targetId: group, atS: 100 }])
    const r = runSimulation(failed, undefined, opts)
    const pending = metric(r, cluster, 'podsPending')
    // evicted at 100 + 40 + 300 = 440 s; the replacement instance is ready at 100 + 60 + 90 = 250 s
    expect(nodes(r, cluster)[300]).toBe(3)
    expect(pending[441]).toBe(0)
    expect(metric(r, cluster, 'podsRunning')[460]).toBe(3)
  })

  it('REQ-007.10 with the replacement disabled by a second failure the pod waits Pending and the series shows it', () => {
    const { design, cluster, group } = eks({
      hpa: false,
      autoscaler: 'none',
      desired: 3,
      max: 3,
      replicas: 3,
      cpuRequestMillis: 1000,
      profile: steady,
    })
    const failed = withFaults(design, [
      { kind: 'node-failure', targetId: group, atS: 100, count: 2 },
    ])
    const r = runSimulation(failed, undefined, opts)
    expect(metric(r, cluster, 'nodesFailed')[110]).toBe(2)
    expect(analyze(r).firstFailure).not.toBeNull()
  })
})

function nodes(r: SimulationResult, cluster: string): number[] {
  return metric(r, cluster, 'nodesReady')
}

describe('REQ-008.7 readiness', () => {
  it('REQ-008.7 a new pod receives no traffic before its readiness probe passes', () => {
    const { design, cluster } = eks({
      readiness: true,
      startupSeconds: 40,
      hpa: { min: 3, max: 8, target: 50 },
      desired: 6,
      max: 6,
      profile: { targetRps: 120, durationS: 200 },
    })
    const r = runSimulation(design, undefined, opts)
    const serving = metric(r, cluster, 'podsServing')
    const running = metric(r, cluster, 'podsRunning')
    const desired = metric(r, cluster, 'podsDesired')
    const firstScale = desired.findIndex((v) => v > 3)
    expect(firstScale).toBeGreaterThanOrEqual(0)
    // the pod is scheduled at once (running) but serves only after start (10 s) + app startup (40 s)
    const scheduledAt = running.findIndex((v, i) => i >= firstScale && v > 3)
    expect(scheduledAt).toBeGreaterThanOrEqual(0)
    const servingAt = serving.findIndex((v, i) => i >= firstScale && v > 3)
    expect(servingAt - scheduledAt).toBeGreaterThanOrEqual(49)
    expect(servingAt - scheduledAt).toBeLessThanOrEqual(56)
    // no request failed because of a pod that was not ready
    expect(web(r, cluster)?.errors.http5xx.every((v) => v === 0)).toBe(true)
  })

  it('REQ-008.7 without a readiness probe a pod is Ready as soon as it runs and fails requests while the app starts', () => {
    const { design, cluster } = eks({
      readiness: false,
      startupSeconds: 40,
      hpa: { min: 3, max: 8, target: 50 },
      desired: 6,
      max: 6,
      profile: { targetRps: 120, durationS: 200 },
    })
    const r = runSimulation(design, undefined, opts)
    expect(Math.max(...(web(r, cluster)?.errors.http5xx ?? []))).toBeGreaterThan(0)
    expect(web(r, cluster)?.firstHits['pod-not-serving']).toBeDefined()
  })
})

describe('REQ-009.5 agent overhead and telemetry bytes', () => {
  const base = { hpa: false as const, desired: 3, max: 3, replicas: 3, nat: true }

  it('REQ-009.5 a DaemonSet agent takes CPU and memory from every node: fewer pods fit', () => {
    const plain = runSimulation(eks({ ...base, cpuRequestMillis: 900 }).design, undefined, opts)
    const withAgent = runSimulation(
      eks({ ...base, cpuRequestMillis: 900, agents: [{ type: 'agent-datadog', host: 'group' }] })
        .design,
      undefined,
      opts,
    )
    const id = Object.keys(plain.nodes).find((k) => plain.nodes[k]?.type === 'eks-cluster') ?? ''
    expect(metric(plain, id, 'cpuAllocated')[5]).toBeLessThan(
      metric(withAgent, id, 'cpuAllocated')[5] ?? 0,
    )
    const agentRow = withAgent.assumptions.find(
      (a) => a.id.endsWith('.cpu') && a.id.startsWith('agent.'),
    )
    expect(agentRow?.assumed).toBe(true)
    expect(agentRow?.value).toBeCloseTo(0.02, 9)
  })

  it('REQ-009.5 the telemetry the agent ships is added to the NAT gateway processed data', () => {
    const none = runSimulation(eks({ ...base }).design, undefined, opts)
    const one = runSimulation(
      eks({ ...base, agents: [{ type: 'agent-datadog', host: 'group' }] }).design,
      undefined,
      opts,
    )
    expect(none.nodes.nat).toBeUndefined()
    const nat = one.nodes.nat
    expect(nat?.type).toBe('nat-gateway')
    // one agent per node (3 nodes): 3 x (logs 500 + metrics 120 + traces 300) KB/min
    const perS = nat?.metrics.processedKbPerS?.[10] ?? 0
    expect(perS * 60).toBeCloseTo(3 * 920, 3)
    expect(nat?.metrics.processedKbTotal?.at(-1)).toBeCloseTo((3 * 920 * 600) / 60, 1)
    // the NAT gateway is beside the request path, so it is never the first failure
    expect(one.order).not.toContain('nat')
  })

  it('REQ-009.4 the telemetry edges are data the overlay can paint: source, target, label, animated', () => {
    const r = runSimulation(
      eks({ ...base, agents: [{ type: 'agent-datadog', host: 'group' }] }).design,
      undefined,
      opts,
    )
    expect(r.telemetry).toHaveLength(1)
    const flow = r.telemetry[0]
    expect(flow?.source).toBe('ng')
    expect(flow?.target).toBe('backend0')
    expect(flow?.destination).toBe('Datadog')
    expect(flow?.ships).toBe(true)
    const p = new PlaybackController(r)
    p.seek(10)
    const edge = p.overlay().virtualEdges[0]
    expect(edge).toMatchObject({
      source: 'ng',
      target: 'backend0',
      kind: 'telemetry',
      animated: true,
    })
    expect(edge?.label).toContain('Datadog')
    expect(p.overlay().nodes.nat?.badge).toContain('/min')
  })

  it('REQ-009.4 an agent whose host has no way out is drawn as stopped and ships nothing', () => {
    const built = eks({ ...base, nat: false, agents: [{ type: 'agent-datadog', host: 'group' }] })
    const r = runSimulation(built.design, undefined, opts)
    expect(r.telemetry[0]?.ships).toBe(false)
    expect(r.telemetry[0]?.kbPerS.every((v) => v === 0)).toBe(true)
    const p = new PlaybackController(r)
    p.seek(5)
    const edge = p.overlay().virtualEdges[0]
    expect(edge?.animated).toBe(false)
    expect(edge?.label).toContain('no path out')
  })
})
