import { assume, cite } from '../constants'
import { type FluidQueueState, fluidQueueStep } from '../math/fluidQueue'
import type {
  ConstantUse,
  Fault,
  Latency,
  LimitInfo,
  ModelInstance,
  SimEventDraft,
  StepInput,
  StepOutput,
} from '../types'
import { ex, limit } from './common'

/**
 * Workloads on scheduled capacity: Kubernetes pods on nodes (or Fargate), ECS tasks on container
 * instances (or Fargate). One `ScheduledCluster` is one canvas node (an EKS cluster, an ECS
 * service): it schedules pods by their CPU and memory requests, starts them (image, readiness),
 * scales them (HorizontalPodAutoscaler, ECS target tracking), adds nodes when pods are Pending
 * (Cluster Autoscaler, Karpenter) and survives a failed node (REQ-007.6 to .10, REQ-008.7).
 * The module's `sim.ts` reads the design and the workloads into the specs below.
 */

export const CLUSTER_DOCS = {
  hpa: 'https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/',
  clusterAutoscaler: 'https://docs.aws.amazon.com/eks/latest/best-practices/cas.html',
  karpenterSettings: 'https://karpenter.sh/docs/reference/settings/',
  controllerManager:
    'https://kubernetes.io/docs/reference/command-line-tools-reference/kube-controller-manager/',
  taints: 'https://kubernetes.io/docs/concepts/scheduling-eviction/taint-and-toleration/',
  scheduler: 'https://kubernetes.io/docs/concepts/scheduling-eviction/kube-scheduler/',
  ecsAutoScaling:
    'https://docs.aws.amazon.com/AmazonECS/latest/developerguide/service-auto-scaling.html',
  aasTargetTracking:
    'https://docs.aws.amazon.com/autoscaling/application/userguide/application-auto-scaling-target-tracking.html',
  albHealthChecks:
    'https://docs.aws.amazon.com/elasticloadbalancing/latest/application/target-group-health-checks.html',
} as const

/** Pods and tasks the simulation keeps at most (a larger count stays Pending). */
export const MAX_PODS = 20_000

export interface PoolSpec {
  id: string
  label: string
  /** CPU a node offers to pods, in millicores, after system reservations and node-level agents. */
  cpuMillis: number
  memoryMiB: number
  /** Pods a node can hold. */
  podCapacity: number
  /** Subnets nodes are spread over, with the free addresses tracked in `ClusterParams.subnetFree`. */
  subnets: string[]
  /** Subnet addresses a node holding `pods` pods takes (VPC CNI: one per ENI plus one per pod). */
  ipsFor(pods: number): number
  min: number
  desired: number
  max: number
}

export interface HpaScaler {
  kind: 'hpa'
  /** Target average CPU use as a share of the request, 0..1. */
  target: number
  min: number
  max: number
  syncS: number
  stabilizationS: number
  tolerance: number
}

export interface TrackingScaler {
  kind: 'target-tracking'
  metric: 'cpu' | 'memory'
  /** Target as a share of the reservation, 0..1. */
  target: number
  min: number
  max: number
  periodS: number
  outPeriods: number
  inPeriods: number
  cooldownOutS: number
  cooldownInS: number
}

export interface WorkloadSpec {
  id: string
  name: string
  replicas: number
  cpuRequestMillis: number
  memoryRequestMiB: number
  cpuLimitMillis?: number
  /** A sidecar agent: share of the pod's CPU and memory it takes (PRD-009). */
  podCpuOverhead: number
  podMemoryOverheadMiB: number
  /** Seconds from scheduling to the container running (image pull, start). */
  startS: number
  /** Seconds after the container started until the pod is Ready (`Infinity`: never). */
  readyAfterStartS: number
  /** Seconds after the container started until the app answers (`Infinity`: never). */
  servesAfterStartS: number
  /** Extra seconds before a new task receives traffic (load balancer health checks). */
  registrationDelayS: number
  placement: { kind: 'nodes' } | { kind: 'fargate'; profileId: string; subnets: string[] }
  scaler?: HpaScaler | TrackingScaler
  /** `pod` or `task`, for the words of the events. */
  unit: 'pod' | 'task'
}

/** A way into the cluster (a Service behind an Ingress or load balancer) and the workloads behind it. */
export interface RouteSpec {
  id: string
  weight: number
  workloadIds: string[]
}

export interface AutoscalerSpec {
  kind: 'none' | 'cluster-autoscaler' | 'karpenter'
  scanS: number
  /** Seconds from the decision to a node that is Ready (EC2 launch, boot, kubelet joins). */
  launchS: number
}

export interface ClusterParams {
  label: string
  pools: PoolSpec[]
  workloads: WorkloadSpec[]
  routes: RouteSpec[]
  autoscaler: AutoscalerSpec
  /** Free addresses per subnet before the cluster starts. */
  subnetFree: Record<string, number>
  faults: Fault[]
  nodeMonitorGraceS: number
  evictionS: number
  replaceDetectS: number
  constants: ConstantUse[]
  /** Host kinds this cluster reports (`node` for a cluster, `instance` and `pod` for ECS). */
  nodeKind: 'node' | 'instance'
}

export const CLUSTER_DEFAULTS = {
  hpaSyncS: 15,
  hpaStabilizationS: 300,
  hpaTolerance: 0.1,
  hpaScaleUpPods: 4,
  nodeMonitorGraceS: 40,
  evictionS: 300,
  scanS: 10,
  karpenterBatchS: 1,
  nodeLaunchS: 90,
  podStartS: 10,
  fargateStartS: 45,
  ecsEc2StartS: 15,
  replaceDetectS: 60,
} as const

interface SimNode {
  id: string
  pool: PoolSpec
  poolIndex: number
  subnet: string
  state: 'launching' | 'ready' | 'failed'
  readyAt: number
  cpuFree: number
  memFree: number
  pods: number
  ips: number
}

interface SimPod {
  wl: WlState
  node?: SimNode
  subnet?: string
  scheduled: boolean
  readyAt: number
  servesAt: number
  dead: boolean
  endpointRemovedAt: number
  evictAt: number
}

interface WlState {
  spec: WorkloadSpec
  pods: SimPod[]
  desired: number
  queue: FluidQueueState
  usageSeconds: number
  readySeconds: number
  recs: { t: number; n: number }[]
  nextSync: number
  window: number[]
  lastScaleAt: number
  lastOutAt: number
  pendingReason: 'resources' | 'node-cap' | 'subnet-ips' | undefined
}

type Pending = 'resources' | 'node-cap' | 'subnet-ips'

export class ScheduledCluster {
  readonly params: ClusterParams
  private nodes: SimNode[] = []
  private wls: WlState[] = []
  private subnetFree: Record<string, number>
  private nextNodeId = 0
  private dirty = true
  private nextScan: number
  private pendingSince: number | undefined
  private faultsLeft: Fault[]
  private replacements: { at: number; poolIndex: number }[] = []
  private everPending = false
  private nodesWithoutIp = 0
  private events: SimEventDraft[] = []

  constructor(params: ClusterParams) {
    this.params = params
    this.subnetFree = { ...params.subnetFree }
    this.nextScan = params.autoscaler.scanS
    this.faultsLeft = [...params.faults].sort((a, b) => a.atS - b.atS)
    params.pools.forEach((pool, poolIndex) => {
      for (let n = 0; n < pool.desired; n++) this.startNode(poolIndex, -Number.POSITIVE_INFINITY)
    })
    this.wls = params.workloads.map((spec) => ({
      spec,
      pods: [],
      desired: spec.replicas,
      queue: { backlog: 0 },
      usageSeconds: 0,
      readySeconds: 0,
      recs: [],
      nextSync:
        spec.scaler?.kind === 'hpa'
          ? spec.scaler.syncS
          : spec.scaler
            ? spec.scaler.periodS
            : Number.POSITIVE_INFINITY,
      window: [],
      lastScaleAt: Number.NEGATIVE_INFINITY,
      lastOutAt: Number.NEGATIVE_INFINITY,
      pendingReason: undefined,
    }))
    for (const wl of this.wls) {
      for (let n = 0; n < Math.min(wl.desired, MAX_PODS); n++) this.addPod(wl)
    }
    this.schedulePending(-Number.POSITIVE_INFINITY, true)
  }

  constants(): ConstantUse[] {
    return this.params.constants
  }

  limits(): Record<string, LimitInfo> {
    const w = this.params.workloads[0]?.unit ?? 'pod'
    return {
      'cpu-capacity': limit(
        'cluster-cpu',
        `${this.params.label} CPU`,
        'CPU',
        `The ${w}s are at the CPU they are allowed: their queue grows and requests time out.`,
        `A ${w} serves requests on the CPU it is given; more ${w}s (scaling) or nodes (capacity) are the fix, and both take time.`,
      ),
      'no-endpoints': limit(
        'no-endpoints',
        `${this.params.label} has no ready ${w}`,
        `ready ${w}s`,
        `No ${w} is Ready, so the Service has no endpoints and every request fails.`,
        `Only Ready ${w}s receive traffic. New ones are not Ready until they are scheduled, started and have passed their readiness probe.`,
      ),
      'pod-not-serving': limit(
        'pod-not-serving',
        `${this.params.label} ${w}s that cannot answer`,
        `serving ${w}s`,
        `Some ${w}s receive traffic but cannot answer it (a failed node not yet noticed, or an app that is not healthy), so those requests fail.`,
        'A node that dies is noticed after a grace period, and a pod without a readiness probe is Ready as soon as its container runs.',
      ),
    }
  }

  // ----- nodes -----

  private poolNodes(poolIndex: number, ...states: SimNode['state'][]): SimNode[] {
    return this.nodes.filter((n) => n.poolIndex === poolIndex && states.includes(n.state))
  }

  private startNode(poolIndex: number, readyAt: number): SimNode | undefined {
    const pool = this.params.pools[poolIndex]
    if (!pool || pool.subnets.length === 0) return undefined
    const base = pool.ipsFor(0)
    // The subnet with the fewest nodes of this pool that still has an address for it.
    let best: string | undefined
    let bestCount = Number.POSITIVE_INFINITY
    for (const s of pool.subnets) {
      if ((this.subnetFree[s] ?? 0) < base) continue
      const count = this.nodes.filter(
        (n) => n.poolIndex === poolIndex && n.subnet === s && n.state !== 'failed',
      ).length
      if (count < bestCount) {
        best = s
        bestCount = count
      }
    }
    if (best === undefined) {
      this.nodesWithoutIp += 1
      return undefined
    }
    this.subnetFree[best] = (this.subnetFree[best] ?? 0) - base
    const node: SimNode = {
      id: `${pool.id}#${this.nextNodeId++}`,
      pool,
      poolIndex,
      subnet: best,
      state: Number.isFinite(readyAt) && readyAt > 0 ? 'launching' : 'ready',
      readyAt,
      cpuFree: pool.cpuMillis,
      memFree: pool.memoryMiB,
      pods: 0,
      ips: base,
    }
    this.nodes.push(node)
    this.dirty = true
    return node
  }

  // ----- pods -----

  private addPod(wl: WlState): SimPod {
    const pod: SimPod = {
      wl,
      scheduled: false,
      readyAt: Number.POSITIVE_INFINITY,
      servesAt: Number.POSITIVE_INFINITY,
      dead: false,
      endpointRemovedAt: Number.POSITIVE_INFINITY,
      evictAt: Number.POSITIVE_INFINITY,
    }
    wl.pods.push(pod)
    this.dirty = true
    return pod
  }

  private podCpuReq(wl: WlState): number {
    return wl.spec.cpuRequestMillis
  }

  private podMemReq(wl: WlState): number {
    return wl.spec.memoryRequestMiB + wl.spec.podMemoryOverheadMiB
  }

  /** Marks a pod as placed and sets when it becomes Ready and when it answers. */
  private place(pod: SimPod, now: number, initial: boolean): void {
    const s = pod.wl.spec
    pod.scheduled = true
    const base = initial ? Number.NEGATIVE_INFINITY : now + s.startS
    const after = (x: number) => (Number.isFinite(x) ? base + x : Number.POSITIVE_INFINITY)
    pod.readyAt = after(s.readyAfterStartS + (initial ? 0 : s.registrationDelayS))
    pod.servesAt = after(s.servesAfterStartS + (initial ? 0 : s.registrationDelayS))
  }

  /** Tries to schedule every Pending pod, oldest first; the first failure of a workload stops it. */
  private schedulePending(now: number, initial = false): void {
    if (!this.dirty) return
    this.dirty = false
    for (const wl of this.wls) {
      wl.pendingReason = undefined
      for (const pod of wl.pods) {
        if (pod.scheduled) continue
        const reason = this.tryPlace(pod, now, initial)
        if (reason) {
          wl.pendingReason = reason
          break
        }
      }
    }
  }

  private tryPlace(pod: SimPod, now: number, initial: boolean): Pending | undefined {
    const wl = pod.wl
    if (wl.spec.placement.kind === 'fargate') {
      let best: string | undefined
      for (const s of wl.spec.placement.subnets) {
        if ((this.subnetFree[s] ?? 0) <= 0) continue
        if (best === undefined || (this.subnetFree[s] ?? 0) > (this.subnetFree[best] ?? 0)) best = s
      }
      if (best === undefined) return 'subnet-ips'
      this.subnetFree[best] = (this.subnetFree[best] ?? 0) - 1
      pod.subnet = best
      this.place(pod, now, initial)
      return undefined
    }
    const cpu = this.podCpuReq(wl)
    const mem = this.podMemReq(wl)
    let best: SimNode | undefined
    let bestScore = -1
    let reason: Pending = 'resources'
    for (const n of this.nodes) {
      if (n.state !== 'ready') continue
      if (n.pods >= n.pool.podCapacity) {
        reason = reason === 'resources' && best === undefined ? 'node-cap' : reason
        continue
      }
      if (n.cpuFree < cpu || n.memFree < mem) continue
      const delta = n.pool.ipsFor(n.pods + 1) - n.ips
      if (delta > (this.subnetFree[n.subnet] ?? 0)) {
        reason = 'subnet-ips'
        continue
      }
      // kube-scheduler's LeastAllocated: the node with the most free share after the pod.
      const score =
        ((n.cpuFree - cpu) / Math.max(1, n.pool.cpuMillis) +
          (n.memFree - mem) / Math.max(1, n.pool.memoryMiB)) /
        2
      if (score > bestScore) {
        best = n
        bestScore = score
      }
    }
    if (!best) return reason
    const delta = best.pool.ipsFor(best.pods + 1) - best.ips
    this.subnetFree[best.subnet] = (this.subnetFree[best.subnet] ?? 0) - delta
    best.ips += delta
    best.pods += 1
    best.cpuFree -= cpu
    best.memFree -= mem
    pod.node = best
    this.place(pod, now, initial)
    return undefined
  }

  private removePod(pod: SimPod): void {
    const wl = pod.wl
    const at = wl.pods.indexOf(pod)
    if (at >= 0) wl.pods.splice(at, 1)
    if (pod.subnet) this.subnetFree[pod.subnet] = (this.subnetFree[pod.subnet] ?? 0) + 1
    const n = pod.node
    if (n && n.state !== 'failed') {
      const delta = n.ips - n.pool.ipsFor(Math.max(0, n.pods - 1))
      this.subnetFree[n.subnet] = (this.subnetFree[n.subnet] ?? 0) + delta
      n.ips -= delta
      n.pods -= 1
      n.cpuFree += this.podCpuReq(wl)
      n.memFree += this.podMemReq(wl)
    }
    this.dirty = true
  }

  private setDesired(wl: WlState, n: number): void {
    const target = Math.max(0, Math.min(MAX_PODS, Math.floor(n)))
    wl.desired = target
    const live = wl.pods.filter((p) => !p.dead)
    if (live.length < target) {
      for (let k = live.length; k < target; k++) this.addPod(wl)
    } else if (live.length > target) {
      // Remove the pods that matter least: not yet scheduled, then not yet Ready, then the newest.
      const order = [...live].sort((a, b) => {
        const rank = (p: SimPod) =>
          !p.scheduled ? 0 : p.readyAt === Number.POSITIVE_INFINITY ? 1 : 2
        return rank(a) - rank(b) || b.readyAt - a.readyAt
      })
      for (const p of order.slice(0, live.length - target)) this.removePod(p)
    }
  }

  // ----- per tick -----

  step(i: StepInput): StepOutput {
    const t = i.t
    const te = t + i.dt
    this.events = []

    this.advance(t, te)
    this.schedulePending(t)
    this.autoscale(t)
    this.schedulePending(t)

    const out = this.serve(i)
    this.usage = out.cpuUse
    this.lastDt = i.dt
    this.syncScalers(te)
    this.schedulePending(te)
    return this.report(out, te)
  }

  private advance(t: number, te: number): void {
    for (const n of this.nodes) {
      if (n.state === 'launching' && n.readyAt <= t) {
        n.state = 'ready'
        this.dirty = true
        this.events.push({
          kind: 'node-ready',
          message: ex(
            'sim.event.node-ready',
            'A new node is Ready and pods can be scheduled on it.',
          ),
        })
      }
    }
    // Node replacements ordered earlier (the Auto Scaling group keeps its desired size).
    for (const r of this.replacements.filter((x) => x.at <= t)) {
      const launch = this.params.autoscaler.launchS
      this.startNode(r.poolIndex, r.at + launch)
    }
    this.replacements = this.replacements.filter((x) => x.at > t)

    while (this.faultsLeft[0] && (this.faultsLeft[0] as Fault).atS < te) {
      const fault = this.faultsLeft.shift() as Fault
      this.failNodes(fault)
    }

    // Pods of a dead node leave the endpoints after the grace period and are evicted later.
    for (const wl of this.wls) {
      const gone = wl.pods.filter((p) => p.dead && p.evictAt <= t)
      if (gone.length === 0) continue
      for (const p of gone) {
        this.removePod(p)
        this.addPod(wl)
      }
      this.events.push({
        kind: 'pods-evicted',
        message: ex(
          'sim.event.pods-evicted',
          '{{n}} {{unit}}(s) of the failed node were evicted and are being rescheduled.',
          { n: gone.length, unit: wl.spec.unit },
        ),
      })
    }
  }

  private failNodes(fault: Fault): void {
    const { pools } = this.params
    // A node group id fails nodes of that group; any other target (the cluster) fails any node.
    const named = pools.findIndex((p) => p.id === fault.targetId)
    const poolIndexes = named >= 0 ? [named] : pools.map((_, i) => i)
    let left = fault.count ?? 1
    for (const pi of poolIndexes) {
      for (const n of this.poolNodes(pi, 'ready')) {
        if (left <= 0) break
        left -= 1
        this.failNode(n, fault.atS)
      }
    }
  }

  private failNode(n: SimNode, at: number): void {
    n.state = 'failed'
    this.subnetFree[n.subnet] = (this.subnetFree[n.subnet] ?? 0) + n.ips
    const p = this.params
    for (const wl of this.wls) {
      for (const pod of wl.pods) {
        if (pod.node !== n) continue
        pod.dead = true
        pod.endpointRemovedAt = at + p.nodeMonitorGraceS
        pod.evictAt = at + p.nodeMonitorGraceS + p.evictionS
      }
    }
    this.replacements.push({ at: at + p.replaceDetectS, poolIndex: n.poolIndex })
    this.dirty = true
    this.events.push({
      kind: 'node-failed',
      message: ex(
        'sim.event.node-failed',
        'A node failed: its pods stop answering, leave the endpoints after {{grace}} s and are evicted {{evict}} s later.',
        { grace: p.nodeMonitorGraceS, evict: p.evictionS },
      ),
    })
  }

  /** Cluster Autoscaler (scans every 10 s) and Karpenter (batches pods for about a second). */
  private autoscale(t: number): void {
    const { autoscaler, pools } = this.params
    if (autoscaler.kind === 'none' || pools.length === 0) return
    const stuck = this.wls.filter(
      (w) =>
        w.spec.placement.kind === 'nodes' &&
        w.pods.some((p) => !p.scheduled) &&
        w.pendingReason !== 'subnet-ips',
    )
    const pendingNow = stuck.length > 0
    if (!pendingNow) {
      this.pendingSince = undefined
      return
    }
    this.pendingSince ??= t
    const due =
      autoscaler.kind === 'karpenter'
        ? t - this.pendingSince >= CLUSTER_DEFAULTS.karpenterBatchS
        : t >= this.nextScan
    if (autoscaler.kind === 'cluster-autoscaler' && t >= this.nextScan) {
      this.nextScan = t + autoscaler.scanS
    }
    if (!due) return

    // Pods that the capacity already on its way will not hold.
    type Slot = { cpu: number; mem: number; slots: number }
    const incoming: Slot[] = this.nodes
      .filter((n) => n.state === 'launching')
      .map((n) => ({ cpu: n.pool.cpuMillis, mem: n.pool.memoryMiB, slots: n.pool.podCapacity }))
    const wanting: { cpu: number; mem: number }[] = []
    for (const w of stuck) {
      for (const p of w.pods) {
        if (!p.scheduled) wanting.push({ cpu: this.podCpuReq(w), mem: this.podMemReq(w) })
      }
    }
    const fits = (slot: Slot, pod: { cpu: number; mem: number }) =>
      slot.cpu >= pod.cpu && slot.mem >= pod.mem && slot.slots > 0
    const rest = wanting.filter((pod) => {
      const slot = incoming.find((s) => fits(s, pod))
      if (!slot) return true
      slot.cpu -= pod.cpu
      slot.mem -= pod.mem
      slot.slots -= 1
      return false
    })
    const total = (pi: number) => this.poolNodes(pi, 'ready', 'launching').length
    const limitTotal = autoscaler.kind === 'karpenter' ? pools.reduce((s, p) => s + p.max, 0) : 0
    let created = 0
    for (let pi = 0; pi < pools.length && rest.length > 0; pi++) {
      const pool = pools[pi] as PoolSpec
      while (rest.length > 0) {
        const room =
          autoscaler.kind === 'karpenter'
            ? limitTotal - pools.reduce((s, _p, k) => s + total(k), 0)
            : pool.max - total(pi)
        if (room <= 0) break
        const first = rest[0] as { cpu: number; mem: number }
        if (first.cpu > pool.cpuMillis || first.mem > pool.memoryMiB) break
        const slot: Slot = { cpu: pool.cpuMillis, mem: pool.memoryMiB, slots: pool.podCapacity }
        let packed = 0
        for (let k = rest.length - 1; k >= 0; k--) {
          const pod = rest[k] as { cpu: number; mem: number }
          if (fits(slot, pod)) {
            slot.cpu -= pod.cpu
            slot.mem -= pod.mem
            slot.slots -= 1
            rest.splice(k, 1)
            packed += 1
          }
        }
        if (packed === 0) break
        if (this.startNode(pi, t + autoscaler.launchS)) created += 1
        else break
      }
    }
    if (created > 0) {
      this.events.push({
        kind: 'node-launching',
        message: ex(
          'sim.event.node-launching',
          '{{kind}} is adding {{n}} node(s) for Pending pods; they serve only after they are Ready.',
          {
            kind: autoscaler.kind === 'karpenter' ? 'Karpenter' : 'Cluster Autoscaler',
            n: created,
          },
        ),
      })
      this.pendingSince = undefined
    }
  }

  // ----- traffic -----

  private tally(wl: WlState, t: number) {
    let pending = 0
    let starting = 0
    let receivers = 0
    let serving = 0
    let running = 0
    for (const p of wl.pods) {
      if (!p.scheduled) {
        pending += 1
        continue
      }
      if (!p.dead) running += 1
      if (t < p.readyAt) {
        starting += 1
        continue
      }
      if (t >= p.endpointRemovedAt) continue
      receivers += 1
      if (!p.dead && t >= p.servesAt) serving += 1
    }
    return { pending, starting, receivers, serving, running }
  }

  private lastTally = new Map<WlState, ReturnType<ScheduledCluster['tally']>>()

  private serve(i: StepInput): StepOutput & { cpuUse: Map<WlState, number> } {
    const t = i.t
    const tallies = new Map(this.wls.map((w) => [w, this.tally(w, t)]))
    this.lastTally = tallies
    const routes = this.params.routes
    const weightSum = routes.reduce((s, r) => s + r.weight, 0) || 1
    const arrival = new Map<WlState, number>()
    let noEndpoints = 0
    for (const r of routes) {
      const share = (i.arrival * r.weight) / weightSum
      const members = r.workloadIds
        .map((id) => this.wls.find((w) => w.spec.id === id))
        .filter((w): w is WlState => w !== undefined)
      const total = members.reduce((s, w) => s + (tallies.get(w)?.receivers ?? 0), 0)
      if (total === 0) {
        noEndpoints += share
        continue
      }
      for (const w of members) {
        const share2 = (share * (tallies.get(w)?.receivers ?? 0)) / total
        arrival.set(w, (arrival.get(w) ?? 0) + share2)
      }
    }

    let served = 0
    let timeouts = 0
    let notServing = 0
    let queue = 0
    let capacity = 0
    let utilisation = 0
    let latSum = 0
    const lat: Latency = { mean: 0, p50: 0, p95: 0, p99: 0 }
    const cpuUse = new Map<WlState, number>()
    const cpuS = Math.max(i.work.cpuMs, 0.01) / 1000
    for (const w of this.wls) {
      const tl = tallies.get(w)
      const lambda = arrival.get(w) ?? 0
      if (!tl) continue
      const toDead = tl.receivers > 0 ? (lambda * (tl.receivers - tl.serving)) / tl.receivers : 0
      notServing += toDead
      const lambdaServing = lambda - toDead
      const vcpu =
        ((w.spec.cpuLimitMillis ?? w.spec.cpuRequestMillis) / 1000) * (1 - w.spec.podCpuOverhead)
      const perPod = Math.max(1, Math.ceil(vcpu))
      const mu = vcpu / perPod / cpuS
      const fq = fluidQueueStep(w.queue, {
        c: tl.serving * perPod,
        mu,
        lambda: lambdaServing,
        dt: i.dt,
        budgetS: i.budgetMs / 1000,
        extraS: 0.001,
      })
      served += fq.served
      timeouts += fq.timeouts
      queue += fq.queue
      capacity += fq.capacity
      utilisation = Math.max(utilisation, fq.utilisation)
      if (fq.served > 0) {
        latSum += fq.served
        lat.mean += fq.latency.mean * fq.served
        lat.p50 += fq.latency.p50 * fq.served
        lat.p95 += fq.latency.p95 * fq.served
        lat.p99 += fq.latency.p99 * fq.served
      }
      const processed = fq.utilisation * fq.capacity
      cpuUse.set(w, processed * cpuS)
    }
    if (latSum > 0) {
      lat.mean /= latSum
      lat.p50 /= latSum
      lat.p95 /= latSum
      lat.p99 /= latSum
    }
    const errors: StepOutput['errors'] = []
    if (timeouts > 1e-9) errors.push({ cause: 'timeout', rate: timeouts, limit: 'cpu-capacity' })
    if (notServing > 1e-9)
      errors.push({ cause: 'http5xx', rate: notServing, limit: 'pod-not-serving' })
    if (noEndpoints > 1e-9)
      errors.push({ cause: 'http5xx', rate: noEndpoints, limit: 'no-endpoints' })
    return {
      served,
      errors,
      queue,
      latency: lat,
      utilisation,
      load: capacity > 0 ? i.arrival / capacity : i.arrival > 0 ? 1000 : 0,
      capacity,
      cpuUse,
    }
  }

  // ----- HPA and target tracking -----

  private syncScalers(te: number): void {
    for (const w of this.wls) {
      const tl = this.lastTally.get(w)
      const use = this.usage.get(w) ?? 0
      // Accumulate metrics between syncs: CPU use and the Ready pods it was spread over.
      if (tl) {
        w.usageSeconds += use * this.lastDt
        w.readySeconds += tl.serving * this.lastDt
      }
      const s = w.spec.scaler
      if (!s || te < w.nextSync - 1e-9) continue
      if (s.kind === 'hpa') {
        w.nextSync += s.syncS
        this.hpa(w, s, te)
      } else {
        w.nextSync += s.periodS
        this.tracking(w, s, te)
      }
      w.usageSeconds = 0
      w.readySeconds = 0
    }
  }

  private usage = new Map<WlState, number>()
  private lastDt = 1

  private hpa(w: WlState, s: HpaScaler, te: number): void {
    if (w.readySeconds <= 0) return
    const req = w.spec.cpuRequestMillis / 1000
    const util = w.usageSeconds / (w.readySeconds * req)
    const current = w.desired
    const ratio = util / s.target
    const readyNow = this.lastTally.get(w)?.serving ?? 0
    const unready = Math.max(0, current - readyNow)
    const usageNow = (w.usageSeconds / w.readySeconds) * readyNow
    let rec = current
    if (Math.abs(ratio - 1) > s.tolerance) {
      rec =
        ratio > 1
          ? Math.ceil(usageNow / (req * s.target) - 1e-9)
          : Math.ceil(usageNow / (req * s.target) - 1e-9) + unready
    }
    rec = Math.max(s.min, Math.min(s.max, rec))
    w.recs.push({ t: te, n: rec })
    w.recs = w.recs.filter((r) => te - r.t < s.stabilizationS + 1e-9)
    const downRec = Math.max(...w.recs.map((r) => r.n))
    let next = current
    if (next < rec) next = rec
    if (next > downRec) next = downRec
    // Scale-up policies: at most 4 pods or 100 % of the running pods per period, whichever is more.
    next = Math.min(next, current + Math.max(CLUSTER_DEFAULTS.hpaScaleUpPods, current))
    next = Math.max(s.min, Math.min(s.max, next))
    if (next !== current) {
      this.setDesired(w, next)
      this.events.push({
        kind: 'hpa-scale',
        message: ex(
          'sim.event.hpa-scale',
          'The autoscaler changed {{name}} from {{from}} to {{to}} {{unit}}s (CPU at {{pct}} % of its request).',
          {
            name: w.spec.name,
            from: current,
            to: next,
            unit: w.spec.unit,
            pct: Math.round(util * 100),
          },
        ),
      })
    }
  }

  private tracking(w: WlState, s: TrackingScaler, te: number): void {
    const req = w.spec.cpuRequestMillis / 1000
    const util =
      s.metric === 'cpu'
        ? w.readySeconds > 0
          ? w.usageSeconds / (w.readySeconds * req)
          : undefined
        : ECS_MEMORY_USE
    if (util === undefined) return
    w.window.push(util)
    const keep = Math.max(s.outPeriods, s.inPeriods)
    if (w.window.length > keep) w.window.shift()
    const last = (n: number) => (w.window.length >= n ? w.window.slice(-n) : undefined)
    const current = w.desired
    const needed = Math.max(s.min, Math.min(s.max, Math.ceil((current * util) / s.target - 1e-9)))
    if (last(s.outPeriods)?.every((v) => v > s.target) && needed > current) {
      if (te - w.lastOutAt >= s.cooldownOutS - 1e-9) {
        this.setDesired(w, needed)
        w.lastOutAt = te
        w.lastScaleAt = te
        this.events.push(this.taskEvent(w, current, needed))
      }
    } else if (
      last(s.inPeriods)?.every((v) => v < s.target) &&
      needed < current &&
      te - w.lastScaleAt >= s.cooldownInS - 1e-9
    ) {
      this.setDesired(w, needed)
      w.lastScaleAt = te
      this.events.push(this.taskEvent(w, current, needed))
    }
  }

  private taskEvent(w: WlState, from: number, to: number): SimEventDraft {
    return {
      kind: 'task-scale',
      message: ex(
        'sim.event.task-scale',
        'Service auto scaling changed {{name}} from {{from}} to {{to}} tasks.',
        { name: w.spec.name, from, to },
      ),
    }
  }

  // ----- report -----

  private report(out: StepOutput & { cpuUse: Map<WlState, number> }, te: number): StepOutput {
    let desired = 0
    let serving = 0
    let pending = 0
    let starting = 0
    let received = 0
    let running = 0
    const metrics: Record<string, number> = {}
    for (const w of this.wls) {
      const tl = this.tally(w, te)
      desired += w.desired
      serving += tl.serving
      pending += tl.pending
      starting += tl.starting
      received += tl.receivers
      running += tl.running
      metrics[`replicas:${w.spec.name}`] = w.desired
      metrics[`ready:${w.spec.name}`] = tl.serving
    }
    const ready = this.nodes.filter((n) => n.state === 'ready')
    const hostCounts: Record<string, number> = {
      [this.params.nodeKind]: ready.length,
      pod: running,
    }
    for (const p of this.params.pools) {
      hostCounts[`node:${p.id}`] = ready.filter((n) => n.pool.id === p.id).length
    }
    const podsPending = pending
    if (podsPending > 0 && !this.everPending) {
      this.everPending = true
      this.events.push({
        kind: 'pod-pending',
        message: ex(
          'sim.event.pod-pending',
          '{{n}} pod(s) are Pending: no node has room (CPU, memory, pod slots or addresses).',
          { n: podsPending },
        ),
      })
    }
    if (podsPending === 0) this.everPending = false
    const cpuAllocated = ready.reduce((s, n) => s + (n.pool.cpuMillis - n.cpuFree), 0)
    const cpuTotal = ready.reduce((s, n) => s + n.pool.cpuMillis, 0)
    Object.assign(metrics, {
      podsDesired: desired,
      podsRunning: running,
      podsReady: received,
      podsServing: serving,
      podsStarting: starting,
      podsPending,
      nodesReady: ready.length,
      nodesLaunching: this.nodes.filter((n) => n.state === 'launching').length,
      nodesFailed: this.nodes.filter((n) => n.state === 'failed').length,
      nodesWithoutIp: this.nodesWithoutIp,
      cpuAllocated: cpuTotal > 0 ? cpuAllocated / cpuTotal : 0,
    })
    const { cpuUse: _cpuUse, ...rest } = out
    return {
      ...rest,
      instances: { desired, serving, pending: pending + starting, warming: 0 },
      metrics,
      hostCounts,
      events: this.events,
    }
  }
}

/** ECS memory use of a task is not simulated; target tracking on memory sees this share (`assumed`). */
export const ECS_MEMORY_USE = 0.4

export function clusterConstants(p: {
  hasHpa: boolean
  hasTracking: boolean
  autoscaler: AutoscalerSpec
  startS: number
  fargateStartS?: number
}): ConstantUse[] {
  const c: ConstantUse[] = [
    assume(
      'cluster.pod-start',
      'Time from scheduling to the container running',
      p.startS,
      'Image pull and container start depend on the image and the node; AWS publishes no figure.',
      { unit: 's' },
    ),
    cite(
      'cluster.node-monitor-grace',
      'Node monitor grace period',
      CLUSTER_DEFAULTS.nodeMonitorGraceS,
      CLUSTER_DOCS.controllerManager,
      {
        unit: 's',
        note: 'After this the node is NotReady and its pods leave the Service endpoints.',
      },
    ),
    cite(
      'cluster.eviction',
      'Pod eviction toleration for a NotReady node',
      CLUSTER_DEFAULTS.evictionS,
      CLUSTER_DOCS.taints,
      {
        unit: 's',
        note: 'The default toleration for the not-ready taint; the pods are then evicted and rescheduled.',
      },
    ),
    assume(
      'cluster.replace-detect',
      'Time until a failed instance is replaced',
      CLUSTER_DEFAULTS.replaceDetectS,
      'EC2 status checks and the Auto Scaling group reaction time are not published as one figure.',
      { unit: 's' },
    ),
    assume(
      'cluster.scheduler',
      'Scheduling by requests, spread by least allocated',
      'LeastAllocated',
      'The default kube-scheduler scoring; ties go to the first node.',
      { docUrl: CLUSTER_DOCS.scheduler },
    ),
  ]
  if (p.hasHpa) {
    c.push(
      cite('hpa.sync', 'HPA sync period', CLUSTER_DEFAULTS.hpaSyncS, CLUSTER_DOCS.hpa, {
        unit: 's',
      }),
      cite(
        'hpa.stabilization',
        'HPA scale-down stabilization window',
        CLUSTER_DEFAULTS.hpaStabilizationS,
        CLUSTER_DOCS.hpa,
        { unit: 's' },
      ),
      cite('hpa.tolerance', 'HPA tolerance', CLUSTER_DEFAULTS.hpaTolerance, CLUSTER_DOCS.hpa),
      cite('hpa.scale-up', 'HPA scale-up policy', '4 pods or 100 % per 15 s', CLUSTER_DOCS.hpa),
    )
  }
  if (p.autoscaler.kind === 'cluster-autoscaler') {
    c.push(
      cite(
        'ca.scan-interval',
        'Cluster Autoscaler scan interval',
        p.autoscaler.scanS,
        CLUSTER_DOCS.clusterAutoscaler,
        { unit: 's' },
      ),
    )
  }
  if (p.autoscaler.kind === 'karpenter') {
    c.push(
      cite(
        'karpenter.batch-idle',
        'Karpenter batch idle duration',
        CLUSTER_DEFAULTS.karpenterBatchS,
        CLUSTER_DOCS.karpenterSettings,
        { unit: 's' },
      ),
    )
  }
  if (p.autoscaler.kind !== 'none') {
    c.push(
      assume(
        'cluster.node-launch',
        'Time for a new node to be Ready',
        p.autoscaler.launchS,
        'EC2 launch, boot and the kubelet joining the cluster; AWS publishes no figure (the best-practices guide uses 2 minutes as an example).',
        {
          unit: 's',
          docUrl: CLUSTER_DOCS.clusterAutoscaler,
        },
      ),
    )
  }
  if (p.hasTracking) {
    c.push(
      assume(
        'ecs.alarm-periods',
        'Data points the alarm needs to scale out / in',
        '3 / 15',
        'Target tracking manages its own alarms; the counts are those of EC2 Auto Scaling, not re-verified for ECS.',
        {
          docUrl: CLUSTER_DOCS.aasTargetTracking,
        },
      ),
      assume(
        'ecs.memory-use',
        'Memory use of a task (not simulated)',
        ECS_MEMORY_USE,
        'The simulation models CPU, not memory use; a memory target sees this constant.',
      ),
    )
  }
  return c
}

/** Wraps a cluster as a model instance; `hasScaling` etc. come from the module's reading of the design. */
export function clusterInstance(cluster: ScheduledCluster): ModelInstance {
  return {
    metricLabel: 'CPU',
    constants: () => cluster.constants(),
    limits: () => cluster.limits(),
    step: (i) => cluster.step(i),
  }
}
