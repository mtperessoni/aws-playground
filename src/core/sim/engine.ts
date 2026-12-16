import { indexDesign } from '../design/design'
import type { Design, DesignEdge, DesignNode } from '../design/schema'
import { canReach } from '../reachability'
import type { Explanation } from '../rules/types'
import { assume } from './constants'
import { buildContext, modelLookup, TRAFFIC_EDGE } from './context'
import { telemetryOf } from './extensions'
import { getFaults } from './faults'
import { ex } from './kinds/common'
import { passThroughModel } from './kinds/passThrough'
import {
  getLoadProfile,
  type LoadProfile,
  type LoadProfileInput,
  meanRate,
  parseLoadProfile,
} from './profile'
import { checkRunnable } from './runnable'
import {
  type Assumption,
  type BlockedHop,
  CALL_ROLES,
  type ConstantUse,
  type EdgeSeries,
  ERROR_CAUSES,
  type ErrorRates,
  type Fault,
  type Latency,
  type ModelInstance,
  NO_LATENCY,
  type NodeProbe,
  type NodeRole,
  type NodeSeries,
  type NodeState,
  type RunCheck,
  type SimEvent,
  type SimModel,
  type SimulationOptions,
  type SimulationResult,
  type StepOutput,
  type TargetView,
  type TelemetryFlowSeries,
  type TelemetryFlowSpec,
  type TotalsSeries,
  zeroErrors,
} from './types'

/** Thresholds of the node state colours (REQ-004.11). */
export const WARM_ABOVE = 0.7
export const SATURATED_ABOVE = 0.95
/** Client timeout when no entry point declares one (REQ-004.5). */
export const DEFAULT_CLIENT_TIMEOUT_MS = 30_000

/** Thrown by `runSimulation` when `checkRunnable` finds a problem (REQ-004.2). */
export class SimulationRefused extends Error {
  readonly check: RunCheck
  constructor(check: RunCheck) {
    super(check.problems.map((p) => p.what.fallback).join(' '))
    this.name = 'SimulationRefused'
    this.check = check
  }
}

/** Thrown when the `signal` of a run is aborted. */
export class SimulationCancelled extends Error {
  constructor() {
    super('The simulation was cancelled.')
    this.name = 'SimulationCancelled'
  }
}

/** FNV-1a: a stable 32-bit hash of a node id. */
function hashString(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** Mulberry32: a small seeded generator, enough for arrival noise. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface Outcome {
  ok: number
  e: ErrorRates
  lat: Latency
}

const IDENTITY: Outcome = { ok: 1, e: zeroErrors(), lat: NO_LATENCY }

interface EdgeRuntime {
  edge: DesignEdge
  source: NodeRuntime
  target: NodeRuntime
  blocked: boolean
  series: EdgeSeries
}

interface NodeRuntime {
  id: string
  node: DesignNode
  role: NodeRole | undefined
  isSource: boolean
  /** Port traffic arrives on, for the security-group check of the edges into this node. */
  listenPort: number | undefined
  /** The node's own seeded stream, so a model that draws never shifts the arrival noise. */
  rng: () => number
  instance: ModelInstance
  incoming: EdgeRuntime[]
  outgoing: EdgeRuntime[]
  timeoutMs: number
  series: NodeSeries
  az: string
}

interface FlowRuntime {
  spec: TelemetryFlowSpec
  /** The traffic node the host lives in (the host itself, or its nearest ancestor in the run). */
  host: NodeRuntime | undefined
  series: TelemetryFlowSeries
}

interface FanEdge {
  edge: EdgeRuntime
  share: number
}
interface FanGroup {
  calls: number
  /** Share of the calls in this group that are reads. */
  readShare: number
  edges: FanEdge[]
}

function sumErrors(out: StepOutput): number {
  let s = 0
  for (const e of out.errors) s += e.rate
  return s
}

function classify(out: StepOutput, arrival: number): NodeState {
  if (arrival > 0 && out.served <= 1e-9 * arrival) return 'down'
  if (out.utilisation > SATURATED_ABOVE) return 'saturated'
  if (out.utilisation > WARM_ABOVE) return 'warm'
  return 'healthy'
}

const KIND_LABEL: Record<string, string> = {
  'security-group': 'security group',
  route: 'route table',
  endpoint: 'VPC endpoint',
  peering: 'VPC peering',
  gateway: 'gateway',
  edge: 'connection',
}

/** The English fallback of an explanation with its `{{params}}` filled in. */
function fillParams(e: Explanation): string {
  const params = e.params
  if (!params) return e.fallback
  return e.fallback.replace(/\{\{(\w+)\}\}/g, (m, name: string) =>
    name in params ? String(params[name]) : m,
  )
}

function blockedReason(
  design: Design,
  edge: DesignEdge,
  res: ReturnType<typeof canReach>,
): BlockedHop {
  const index = indexDesign(design)
  const hopId = res.blockedAt?.nodeId ?? edge.target
  const hop = index.node(hopId)
  const via = res.blockedAt?.via
  const kind = via ? (KIND_LABEL[via.kind] ?? via.kind) : 'network rules'
  const reason: Explanation =
    res.blockedAt?.note ??
    ex('sim.blocked.default', 'Traffic is blocked at {{hop}} by the {{kind}}.', {
      hop: hop?.name || hopId,
      kind,
    })
  return {
    edgeId: edge.id,
    source: edge.source,
    target: edge.target,
    hopNodeId: hopId,
    via,
    reason: {
      ...reason,
      // The note's `{{params}}` are filled in, and the learner always sees which kind of rule
      // stopped the traffic, even when the note is terse.
      fallback: ((text) =>
        !via || text.toLowerCase().includes(kind) ? text : `${text} (${kind})`)(fillParams(reason)),
    },
  }
}

// ----- outcome algebra (TRD-004 section 4.3) -----

function seq(a: Outcome, b: Outcome): Outcome {
  const e = zeroErrors()
  for (const c of ERROR_CAUSES) e[c] = a.e[c] + a.ok * b.e[c]
  const mean = a.lat.mean + b.lat.mean
  const tail = (x: number, y: number) => tailSum(a.lat.mean, x, b.lat.mean, y, 1)
  return {
    ok: a.ok * b.ok,
    e,
    lat: {
      mean,
      p50: tail(a.lat.p50, b.lat.p50),
      p95: tail(a.lat.p95, b.lat.p95),
      p99: tail(a.lat.p99, b.lat.p99),
    },
  }
}

/**
 * Percentile of two stages in series, weighting the second by `w` (the share of requests that reach
 * it): the means add and the tails above the means combine as independent variations
 * (root of the sum of squares), a standard approximation that does not over-count the tail.
 */
function tailSum(meanA: number, pA: number, meanB: number, pB: number, w: number): number {
  return (
    meanA + w * meanB + Math.sqrt(Math.max(0, pA - meanA) ** 2 + w * Math.max(0, pB - meanB) ** 2)
  )
}

/** The outcome of making the same call `n` times in a row (n may be fractional). */
function repeat(o: Outcome, n: number): Outcome {
  if (n === 1) return o
  const ok = o.ok ** n
  const failing = 1 - o.ok
  const factor = failing < 1e-12 ? n : (1 - ok) / failing
  const e = zeroErrors()
  for (const c of ERROR_CAUSES) e[c] = o.e[c] * factor
  const spread = Math.sqrt(n)
  const scale = (x: number) => o.lat.mean * n + (x - o.lat.mean) * spread
  return {
    ok,
    e,
    lat: {
      mean: o.lat.mean * n,
      p50: scale(o.lat.p50),
      p95: scale(o.lat.p95),
      p99: scale(o.lat.p99),
    },
  }
}

function mix(parts: { share: number; o: Outcome }[]): Outcome {
  const total = parts.reduce((s, p) => s + p.share, 0)
  if (total <= 0) {
    const e = zeroErrors()
    e.http5xx = 1
    return { ok: 0, e, lat: NO_LATENCY }
  }
  const e = zeroErrors()
  let ok = 0
  const lat = { mean: 0, p50: 0, p95: 0, p99: 0 }
  for (const { share, o } of parts) {
    const w = share / total
    ok += w * o.ok
    for (const c of ERROR_CAUSES) e[c] += w * o.e[c]
    lat.mean += w * o.lat.mean
    lat.p50 += w * o.lat.p50
    lat.p95 += w * o.lat.p95
    lat.p99 += w * o.lat.p99
  }
  return { ok, e, lat }
}

function blockedOutcome(): Outcome {
  const e = zeroErrors()
  e.blocked = 1
  return { ok: 0, e, lat: NO_LATENCY }
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x))
}

function newNodeSeries(rt: {
  id: string
  node: DesignNode
  role: NodeRole | undefined
  instance: ModelInstance
}): NodeSeries {
  return {
    id: rt.id,
    type: rt.node.type,
    name: rt.node.name || rt.id,
    role: rt.role,
    metricLabel: rt.instance.metricLabel,
    arrival: [],
    served: [],
    errors: { http5xx: [], throttle: [], timeout: [], blocked: [] },
    queue: [],
    latencyMean: [],
    latencyP50: [],
    latencyP95: [],
    latencyP99: [],
    utilisation: [],
    load: [],
    capacity: [],
    quotas: {},
    metrics: {},
    state: [],
    firstHits: {},
    buffered: false,
    limits: rt.instance.limits(),
  }
}

/** Fill a series that appears late (a quota, a metric) with zeros for the ticks it missed. */
function pad(arr: number[], tick: number): number[] {
  while (arr.length < tick) arr.push(0)
  return arr
}

export class Simulator {
  readonly profile: LoadProfile
  readonly dt: number
  readonly ticks: number
  readonly seed: number
  private readonly noise: 'poisson' | 'none'
  private readonly rng: () => number
  /** Read share of the flow reaching each node this tick (writes bypass a cache). */
  private readFlow = new Map<string, number>()
  private readonly order: NodeRuntime[] = []
  private readonly sources: NodeRuntime[] = []
  private readonly edges: EdgeRuntime[] = []
  private readonly blockedHops: BlockedHop[] = []
  private readonly events: SimEvent[] = []
  private readonly warnings: Explanation[] = []
  private readonly assumptions: Assumption[] = []
  private readonly time: number[] = []
  private readonly probes = new Map<string, NodeProbe>()
  private readonly totals: TotalsSeries = {
    offered: [],
    served: [],
    errors: { http5xx: [], throttle: [], timeout: [], blocked: [] },
    latencyMean: [],
    latencyP50: [],
    latencyP95: [],
    latencyP99: [],
  }
  private tick = 0
  private readonly design: Design
  private readonly options: SimulationOptions
  private readonly faults: Fault[]
  private flows: FlowRuntime[] = []

  constructor(
    design: Design,
    profileInput: LoadProfileInput | LoadProfile | undefined,
    options: SimulationOptions = {},
  ) {
    this.design = design
    this.options = options
    this.faults = options.faults ?? getFaults(design)
    this.profile = parseLoadProfile(profileInput ?? getLoadProfile(design) ?? {})
    const tickMs = Math.min(10_000, Math.max(100, options.tickMs ?? 1000))
    this.dt = tickMs / 1000
    this.ticks = Math.ceil(this.profile.durationS / this.dt)
    this.seed = options.seed ?? 1
    this.noise = options.noise ?? 'poisson'
    this.rng = mulberry32(this.seed)

    const check = checkRunnable(design, { models: options.models, profile: this.profile })
    if (!check.ok) throw new SimulationRefused(check)
    this.build(design, modelLookup(options.models))
  }

  // ----- plan -----

  private build(design: Design, lookup: ReturnType<typeof modelLookup>): void {
    const index = indexDesign(design)
    const nodeIds = new Set(design.nodes.map((n) => n.id))
    const traffic = design.edges.filter(
      (e) => e.type === TRAFFIC_EDGE && nodeIds.has(e.source) && nodeIds.has(e.target),
    )
    const outgoing = new Map<string, DesignEdge[]>()
    for (const e of traffic) outgoing.set(e.source, [...(outgoing.get(e.source) ?? []), e])

    const sourceNodes = design.nodes.filter((n) => lookup(n.type)?.role === 'source')
    const visiting = new Map<string, 1 | 2>()
    const post: string[] = []
    const dropped = new Set<string>()
    const visit = (id: string): void => {
      visiting.set(id, 1)
      for (const e of outgoing.get(id) ?? []) {
        const s = visiting.get(e.target)
        if (s === 1) {
          dropped.add(e.id)
          continue
        }
        if (s === undefined) visit(e.target)
      }
      visiting.set(id, 2)
      post.push(id)
    }
    for (const s of sourceNodes) if (!visiting.has(s.id)) visit(s.id)
    const orderIds = post.reverse()

    for (const id of dropped) {
      this.warnings.push(
        ex('sim.warn.cycle', 'Connection {{id}} closes a loop; the simulation ignores it.', { id }),
      )
    }

    const runtimes = new Map<string, NodeRuntime>()
    const sourceIds = new Set(sourceNodes.map((n) => n.id))
    for (const id of orderIds) {
      const node = index.node(id) as DesignNode
      let model: SimModel | undefined = lookup(node.type)
      if (!model) {
        this.warnings.push(
          ex(
            'sim.warn.unmodelled',
            '{{name}} ({{type}}) has no simulation model yet; it passes traffic through unchanged.',
            { name: node.name || node.id, type: node.type },
          ),
        )
        model = passThroughModel({ type: node.type })
      }
      const ctx = buildContext(design, node, this.profile, this.dt, lookup, this.faults)
      const instance = model.create(ctx)
      const rt: NodeRuntime = {
        id,
        node,
        role: model.role,
        isSource: sourceIds.has(id),
        listenPort: model.listenPort?.(ctx),
        rng: mulberry32((this.seed * 0x9e3779b1) ^ hashString(id)),
        instance,
        incoming: [],
        outgoing: [],
        timeoutMs: 0,
        series: newNodeSeries({ id, node, role: model.role, instance }),
        az: ctx.azOf(id),
      }
      runtimes.set(id, rt)
      this.order.push(rt)
    }

    for (const e of traffic) {
      if (dropped.has(e.id)) continue
      const source = runtimes.get(e.source)
      const target = runtimes.get(e.target)
      if (!source || !target) continue
      // The network module reads the port from the edge; give it the listener's when none is drawn.
      const port = typeof e.config.port === 'number' ? undefined : target.listenPort
      const asked =
        port === undefined
          ? design
          : {
              ...design,
              edges: design.edges.map((x) =>
                x === e ? { ...x, config: { ...x.config, port } } : x,
              ),
            }
      const reach = canReach(asked, e.source, e.target)
      const er: EdgeRuntime = {
        edge: e,
        source,
        target,
        blocked: !reach.reachable,
        series: { id: e.id, source: e.source, target: e.target, rate: [], blocked: [] },
      }
      if (er.blocked) this.blockedHops.push(blockedReason(design, e, reach))
      source.outgoing.push(er)
      target.incoming.push(er)
      this.edges.push(er)
    }

    // A spare Clients node with no connection sends nothing; the rest share the profile.
    for (const rt of this.order) if (rt.isSource && rt.outgoing.length > 0) this.sources.push(rt)

    for (const rt of this.order) {
      rt.series.buffered =
        rt.incoming.length > 0 && rt.incoming.every((e) => e.source.instance.async === true)
    }

    // Entry-point timeout: the nearest entry that declares one, else the client's (REQ-004.5).
    for (const rt of this.order) {
      const own = rt.instance.timeoutMs
      if (own !== undefined) rt.timeoutMs = own
      else if (rt.incoming.length === 0) rt.timeoutMs = DEFAULT_CLIENT_TIMEOUT_MS
      else rt.timeoutMs = Math.min(...rt.incoming.map((e) => e.source.timeoutMs))
    }

    this.buildFlows(design, runtimes)
    this.collectAssumptions()
  }

  private buildFlows(design: Design, runtimes: Map<string, NodeRuntime>): void {
    const index = indexDesign(design)
    for (const spec of telemetryOf(design)) {
      let host: NodeRuntime | undefined = runtimes.get(spec.hostId)
      for (const a of host ? [] : index.ancestors(spec.hostId)) {
        host = runtimes.get(a.id)
        if (host) break
      }
      this.flows.push({
        spec,
        host,
        series: {
          id: spec.id,
          agentId: spec.agentId,
          hostId: spec.hostId,
          source: spec.hostId,
          target: spec.backendId ?? `external:${spec.destination.toLowerCase()}`,
          destination: spec.destination,
          mode: spec.mode,
          signals: spec.signals,
          ships: spec.ships,
          reason: spec.reason,
          natGatewayId: spec.natGatewayId,
          kbPerS: [],
        },
      })
    }
  }

  private collectAssumptions(): void {
    const byKey = new Map<string, Assumption>()
    const add = (c: ConstantUse, nodeId: string, nodeType: string) => {
      const key = `${nodeType}|${c.id}|${String(c.value)}`
      const hit = byKey.get(key)
      if (hit) {
        if (!hit.nodeIds.includes(nodeId)) hit.nodeIds.push(nodeId)
      } else {
        byKey.set(key, { ...c, nodeIds: [nodeId], nodeType })
      }
    }
    for (const rt of this.order) {
      for (const c of rt.instance.constants()) add(c, rt.id, rt.node.type)
    }
    const engine = [
      assume(
        'sim.state.warm',
        'Node turns "warm" above',
        WARM_ABOVE,
        'Thresholds from PRD-004 REQ-004.11.',
        { unit: 'utilisation' },
      ),
      assume(
        'sim.state.saturated',
        'Node turns "saturated" above',
        SATURATED_ABOVE,
        'Thresholds from PRD-004 REQ-004.11.',
        { unit: 'utilisation' },
      ),
      assume(
        'sim.client-timeout',
        'Client timeout when no entry point declares one',
        DEFAULT_CLIENT_TIMEOUT_MS / 1000,
        'REQ-004.5: the client gives up after 30 s when neither a load balancer nor API Gateway sets a timeout.',
        { unit: 's' },
      ),
      assume(
        'sim.arrivals',
        'Arrival noise',
        this.noise === 'poisson' ? 'Poisson (seeded)' : 'none',
        'Arrivals are jittered like independent users; the seed makes a run repeatable.',
      ),
    ]
    for (const c of engine) add(c, '', 'engine')
    for (const f of this.flows)
      for (const c of f.spec.constants) add(c, f.spec.agentId, 'telemetry')
    this.assumptions.push(...byKey.values())
  }

  // ----- run -----

  /** True while there are ticks left to run. */
  get running(): boolean {
    return this.tick < this.ticks
  }

  get currentTick(): number {
    return this.tick
  }

  run(): SimulationResult {
    const every = Math.max(1, Math.floor(this.ticks / 50))
    while (this.running) {
      this.step()
      if (this.tick % every === 0) this.checkpoint()
    }
    this.options.onProgress?.(this.tick, this.ticks)
    return this.result()
  }

  /**
   * Same as `run`, but gives the event loop a turn every few ticks so progress callbacks, timers
   * and an abort signal are served while it runs (the in-thread client uses this).
   */
  async runAsync(): Promise<SimulationResult> {
    const every = Math.max(1, Math.floor(this.ticks / 50))
    while (this.running) {
      this.step()
      if (this.tick % every === 0) {
        this.checkpoint()
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
      }
    }
    this.options.onProgress?.(this.tick, this.ticks)
    return this.result()
  }

  private checkpoint(): void {
    if (this.options.signal?.aborted) throw new SimulationCancelled()
    this.options.onProgress?.(this.tick, this.ticks)
  }

  /** Advance one tick. */
  step(): void {
    if (!this.running) return
    const k = this.tick
    const t = k * this.dt
    const dt = this.dt
    const offeredMean = meanRate(this.profile, t, t + dt)
    const z = this.gaussian()
    const offered =
      this.noise === 'poisson' && offeredMean > 0
        ? Math.max(0, offeredMean * dt + Math.sqrt(offeredMean * dt) * z) / dt
        : offeredMean
    const perSource = this.sources.length > 0 ? offered / this.sources.length : 0

    this.readFlow = new Map()
    const flowIn = new Map<string, number>()
    const latIn = new Map<string, number>()
    const fans = new Map<string, FanGroup[]>()
    const outs = new Map<string, StepOutput>()
    const probeFn = (id: string) => this.probes.get(id)
    const nextProbes = new Map<string, NodeProbe>()

    for (const rt of this.order) {
      const arrival = rt.isSource
        ? rt.outgoing.length > 0
          ? perSource
          : 0
        : (flowIn.get(rt.id) ?? 0)
      const inFlow = flowIn.get(rt.id) ?? 0
      const readRatio =
        !rt.isSource && inFlow > 0
          ? clamp01((this.readFlow.get(rt.id) ?? 0) / inFlow)
          : this.profile.work.readRatio
      const upstreamLat = arrival > 0 ? (latIn.get(rt.id) ?? 0) / arrival : 0
      const out = rt.instance.step({
        t,
        dt,
        arrival,
        budgetMs: Math.max(1, rt.timeoutMs - upstreamLat),
        work: this.profile.work,
        readRatio,
        rng: rt.rng,
        probe: probeFn,
      })
      outs.set(rt.id, out)
      const errs = sumErrors(out)
      nextProbes.set(rt.id, {
        arrival,
        served: out.served,
        errorRate: arrival > 0 ? clamp01(errs / arrival) : 0,
        latencyMean: out.latency.mean,
        utilisation: out.utilisation,
        capacity: out.capacity,
        serving: out.instances?.serving ?? 1,
      })
      this.record(rt, arrival, out, t)

      const forward = out.forward ?? out.served
      const groups = this.fanOut(
        rt,
        forward,
        probeFn,
        flowIn,
        latIn,
        upstreamLat + out.latency.mean,
      )
      fans.set(rt.id, groups)
    }
    for (const [id, p] of nextProbes) this.probes.set(id, p)
    this.stepFlows(outs)

    // Backward pass: what a request that enters each node ends up as.
    const outcome = new Map<string, Outcome>()
    for (let i = this.order.length - 1; i >= 0; i--) {
      const rt = this.order[i] as NodeRuntime
      const out = outs.get(rt.id) as StepOutput
      // Requests still waiting in a backlog are neither served nor failed yet: they stay out of
      // both shares, so the clients are not told they succeeded.
      const arrived = nextProbes.get(rt.id)?.arrival ?? 0
      const resolved = Math.max(arrived, out.served + sumErrors(out))
      const okFrac = resolved > 0 ? out.served / resolved : 1
      const e = zeroErrors()
      if (resolved > 0) for (const er of out.errors) e[er.cause] += er.rate / resolved
      const phi = rt.instance.async
        ? 0
        : out.served > 0
          ? clamp01((out.forward ?? out.served) / out.served)
          : 0
      let down: Outcome = IDENTITY
      for (const group of fans.get(rt.id) ?? []) {
        if (group.calls <= 0) continue
        const g = mix(
          group.edges.map((fe) => ({
            share: fe.share,
            o: fe.edge.blocked ? blockedOutcome() : (outcome.get(fe.edge.target.id) ?? IDENTITY),
          })),
        )
        down = seq(down, repeat(g, group.calls))
      }
      const own = out.latency
      const o: Outcome = { ok: 0, e: zeroErrors(), lat: NO_LATENCY }
      o.ok = okFrac * (1 - phi + phi * down.ok)
      for (const c of ERROR_CAUSES) o.e[c] = e[c] + okFrac * phi * down.e[c]
      const dl = down.lat
      o.lat = {
        mean: own.mean + phi * dl.mean,
        p50: tailSum(own.mean, own.p50, dl.mean, dl.p50, phi),
        p95: tailSum(own.mean, own.p95, dl.mean, dl.p95, phi),
        p99: tailSum(own.mean, own.p99, dl.mean, dl.p99, phi),
      }
      outcome.set(rt.id, o)
    }

    // Totals at the clients.
    let served = 0
    const errs = zeroErrors()
    const lat = { mean: 0, p50: 0, p95: 0, p99: 0 }
    for (const s of this.sources) {
      const o = outcome.get(s.id) as Outcome
      served += perSource * o.ok
      for (const c of ERROR_CAUSES) errs[c] += perSource * o.e[c]
      const w = 1 / this.sources.length
      lat.mean += w * o.lat.mean
      lat.p50 += w * o.lat.p50
      lat.p95 += w * o.lat.p95
      lat.p99 += w * o.lat.p99
    }
    this.totals.offered.push(offered)
    this.totals.served.push(served)
    for (const c of ERROR_CAUSES) this.totals.errors[c].push(errs[c])
    this.totals.latencyMean.push(lat.mean)
    this.totals.latencyP50.push(lat.p50)
    this.totals.latencyP95.push(lat.p95)
    this.totals.latencyP99.push(lat.p99)
    this.time.push(t + dt)
    this.tick++
  }

  /** Telemetry shipped this tick: one unit per host unit the agent runs on (REQ-009.5). */
  private stepFlows(outs: Map<string, StepOutput>): void {
    for (const f of this.flows) {
      const out = f.host ? outs.get(f.host.id) : undefined
      const counts = out?.hostCounts
      const perUnit = f.spec.perUnit
      let units =
        counts?.[
          perUnit === 'node' && f.host?.id !== f.spec.hostId ? `node:${f.spec.hostId}` : perUnit
        ]
      units ??= perUnit === 'instance' ? (out?.instances?.serving ?? 1) : 1
      f.series.kbPerS.push(f.spec.ships ? (f.spec.kbPerMinute / 60) * units : 0)
    }
  }

  private gaussian(): number {
    // Always consumes two uniforms so the stream does not depend on the data.
    const u1 = Math.max(this.rng(), 1e-12)
    const u2 = this.rng()
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2)
  }

  private record(rt: NodeRuntime, arrival: number, out: StepOutput, t: number): void {
    const s = rt.series
    const k = this.tick
    const end = t + this.dt
    s.arrival.push(arrival)
    s.served.push(out.served)
    const byCause = zeroErrors()
    for (const e of out.errors) {
      byCause[e.cause] += e.rate
      if (e.rate > 0 && e.rate >= 1e-3 * arrival && !s.firstHits[e.limit]) {
        s.firstHits[e.limit] = { t: end, cause: e.cause }
      }
    }
    for (const c of ERROR_CAUSES) s.errors[c].push(byCause[c])
    s.queue.push(out.queue)
    s.latencyMean.push(out.latency.mean)
    s.latencyP50.push(out.latency.p50)
    s.latencyP95.push(out.latency.p95)
    s.latencyP99.push(out.latency.p99)
    s.utilisation.push(out.utilisation)
    s.load.push(out.load ?? out.utilisation)
    s.capacity.push(out.capacity ?? 0)
    s.state.push(classify(out, arrival))
    if (out.instances) {
      s.instances ??= { desired: [], serving: [], pending: [], warming: [] }
      pad(s.instances.desired, k).push(out.instances.desired)
      pad(s.instances.serving, k).push(out.instances.serving)
      pad(s.instances.pending, k).push(out.instances.pending)
      pad(s.instances.warming, k).push(out.instances.warming)
    }
    if (out.quotas) {
      for (const [name, q] of Object.entries(out.quotas)) {
        let series = s.quotas[name]
        if (!series) {
          series = { limit: [], used: [], throttled: [] }
          s.quotas[name] = series
        }
        pad(series.limit, k).push(q.limit)
        pad(series.used, k).push(q.used)
        pad(series.throttled, k).push(q.throttled)
      }
    }
    if (out.metrics) {
      for (const [name, v] of Object.entries(out.metrics)) {
        let series = s.metrics[name]
        if (!series) {
          series = []
          s.metrics[name] = series
        }
        pad(series, k).push(v)
      }
    }
    for (const ev of out.events ?? []) this.events.push({ ...ev, t: end, nodeId: rt.id })
  }

  /** Route the flow that leaves a node over its outgoing edges (TRD-004 section 4.2). */
  private fanOut(
    rt: NodeRuntime,
    forward: number,
    probe: (id: string) => NodeProbe | undefined,
    flowIn: Map<string, number>,
    latIn: Map<string, number>,
    pathLatency: number,
  ): FanGroup[] {
    const work = this.profile.work
    const tier: EdgeRuntime[] = []
    const calls: Record<'database' | 'cache' | 'queue', EdgeRuntime[]> = {
      database: [],
      cache: [],
      queue: [],
    }
    // A queue pointing at another queue is a dead-letter (redrive) link: that queue only receives
    // the messages that fail processing too often, so normal traffic never flows along it.
    const deadLetter: EdgeRuntime[] = []
    for (const er of rt.outgoing) {
      const role = er.target.role
      if (rt.role === 'queue' && role === 'queue') {
        deadLetter.push(er)
        continue
      }
      // What a CDN or a DNS record points at is an origin: one hop, whatever the origin is.
      if (role && CALL_ROLES.has(role) && rt.role !== 'edge') {
        calls[role as 'database' | 'cache' | 'queue'].push(er)
      } else tier.push(er)
    }
    const override = (edges: EdgeRuntime[], fallback: number): number => {
      const v = edges[0]?.edge.config.callsPerRequest
      return typeof v === 'number' && v >= 0 ? v : fallback
    }
    const groups: FanGroup[] = []

    if (tier.length > 0) {
      const targets: TargetView[] = tier.map((er) => ({
        edgeId: er.edge.id,
        nodeId: er.target.id,
        az: er.target.az,
        weight: probe(er.target.id)?.serving ?? 1,
      }))
      let shares: Record<string, number>
      if (rt.instance.distribute) {
        shares = rt.instance.distribute(targets, forward, probe)
      } else {
        const total = targets.reduce((s, x) => s + x.weight, 0)
        shares = {}
        // With nothing serving, still send to every target: the nodes report their own failure.
        for (const x of targets) {
          shares[x.edgeId] = total > 0 ? x.weight / total : 1 / targets.length
        }
      }
      groups.push({
        calls: override(tier, 1),
        readShare: work.readRatio,
        edges: tier.map((er) => ({ edge: er, share: shares[er.edge.id] ?? 0 })),
      })
    }

    const q = work.dbQueries
    if (calls.cache.length > 0) {
      groups.push({
        calls: override(calls.cache, q * work.readRatio),
        readShare: 1,
        edges: calls.cache.map((er) => ({ edge: er, share: 1 / calls.cache.length })),
      })
    }
    if (calls.database.length > 0) {
      const hit =
        calls.cache.length > 0
          ? calls.cache.reduce(
              (s, er) => s + (er.target.instance.hitRatio?.() ?? work.cacheHitRatio),
              0,
            ) / calls.cache.length
          : 0
      groups.push({
        calls: override(calls.database, q * (1 - work.readRatio * hit)),
        // behind a cache the reads that reach the table are only the misses
        readShare:
          1 - work.readRatio * hit > 0
            ? (work.readRatio * (1 - hit)) / (1 - work.readRatio * hit)
            : 0,
        edges: calls.database.map((er) => ({ edge: er, share: 1 / calls.database.length })),
      })
    }
    if (calls.queue.length > 0) {
      groups.push({
        calls: override(calls.queue, 1),
        readShare: work.readRatio,
        edges: calls.queue.map((er) => ({ edge: er, share: 1 / calls.queue.length })),
      })
    }

    for (const er of deadLetter) {
      er.series.rate.push(0)
      er.series.blocked.push(0)
    }
    for (const g of groups) {
      for (const fe of g.edges) {
        const flow = forward * g.calls * fe.share
        fe.edge.series.rate.push(flow)
        fe.edge.series.blocked.push(fe.edge.blocked ? flow : 0)
        if (!fe.edge.blocked && flow > 0) {
          const id = fe.edge.target.id
          flowIn.set(id, (flowIn.get(id) ?? 0) + flow)
          latIn.set(id, (latIn.get(id) ?? 0) + flow * pathLatency)
          this.readFlow.set(id, (this.readFlow.get(id) ?? 0) + flow * g.readShare)
        }
      }
    }
    return groups
  }

  result(): SimulationResult {
    const nodes: Record<string, NodeSeries> = {}
    for (const rt of this.order) {
      const s = rt.series
      // Series that appeared late are padded to full length.
      for (const q of Object.values(s.quotas)) {
        pad(q.limit, this.tick)
        pad(q.used, this.tick)
        pad(q.throttled, this.tick)
      }
      for (const m of Object.values(s.metrics)) pad(m, this.tick)
      nodes[rt.id] = s
    }
    const edges: Record<string, EdgeSeries> = {}
    for (const er of this.edges) {
      pad(er.series.rate, this.tick)
      pad(er.series.blocked, this.tick)
      edges[er.edge.id] = er.series
    }
    this.addSideNodes(nodes)
    return {
      version: 1,
      designId: this.design.id,
      seed: this.seed,
      tickMs: Math.round(this.dt * 1000),
      durationS: this.profile.durationS,
      ticks: this.tick,
      time: this.time,
      profile: this.profile,
      order: this.order.map((r) => r.id),
      nodes,
      edges,
      totals: this.totals,
      blockedHops: this.blockedHops,
      events: this.events,
      assumptions: this.assumptions,
      warnings: this.warnings,
      telemetry: this.flows.map((f) => f.series),
    }
  }

  /**
   * Nodes that are not on the request path but take part in a run: a NAT gateway whose processed
   * data grows with the telemetry that leaves through it (REQ-009.5). They are in `nodes`, not in
   * `order`, so the first-failure report never names them.
   */
  private addSideNodes(nodes: Record<string, NodeSeries>): void {
    const index = indexDesign(this.design)
    const byNat = new Map<string, FlowRuntime[]>()
    for (const f of this.flows) {
      const id = f.spec.natGatewayId
      if (id && f.spec.ships) byNat.set(id, [...(byNat.get(id) ?? []), f])
    }
    for (const [id, flows] of byNat) {
      const node = index.node(id)
      if (!node || nodes[id]) continue
      const zeros = () => new Array<number>(this.tick).fill(0)
      const perS = zeros().map((_, k) => flows.reduce((s, f) => s + (f.series.kbPerS[k] ?? 0), 0))
      let total = 0
      const cumulative = perS.map((v) => (total += v * this.dt))
      nodes[id] = {
        id,
        type: node.type,
        name: node.name || id,
        role: 'network',
        metricLabel: 'processed data',
        arrival: zeros(),
        served: zeros(),
        errors: { http5xx: zeros(), throttle: zeros(), timeout: zeros(), blocked: zeros() },
        queue: zeros(),
        latencyMean: zeros(),
        latencyP50: zeros(),
        latencyP95: zeros(),
        latencyP99: zeros(),
        utilisation: zeros(),
        load: zeros(),
        capacity: zeros(),
        quotas: {},
        metrics: { processedKbPerS: perS, processedKbTotal: cumulative },
        state: zeros().map(() => 'healthy' as const),
        firstHits: {},
        buffered: false,
        limits: {},
      }
    }
  }
}

/**
 * Run a design under a load profile and return every series (REQ-004.5 to .8, .16). Deterministic:
 * the same design, profile and seed give a deep-equal result. Throws `SimulationRefused` when
 * `checkRunnable` finds a problem. With no profile it uses the one stored in the design.
 */
export function runSimulation(
  design: Design,
  profile?: LoadProfileInput | LoadProfile,
  options: SimulationOptions = {},
): SimulationResult {
  return new Simulator(design, profile, options).run()
}
