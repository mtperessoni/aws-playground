import type { DesignIndex } from '../design/design'
import type { Design, DesignNode } from '../design/schema'
import type { JsonObject } from '../json'
import type { Explanation, LessonRef } from '../rules/types'
import type { LoadProfile, WorkProfile } from './profile'

/** Why a request failed (PRD-004 REQ-004.12 split). */
export const ERROR_CAUSES = ['http5xx', 'throttle', 'timeout', 'blocked'] as const
export type ErrorCause = (typeof ERROR_CAUSES)[number]

export type ErrorRates = Record<ErrorCause, number>

export function zeroErrors(): ErrorRates {
  return { http5xx: 0, throttle: 0, timeout: 0, blocked: 0 }
}

/**
 * What a node does for traffic. `source` starts a request; the rest decide how the engine routes
 * the flow that leaves the node (see TRD-004 section 4): "tier" roles split a request across their
 * targets, "call" roles (database, cache, queue) are called per request by the node in front.
 */
export type NodeRole =
  | 'source'
  | 'edge'
  | 'network'
  | 'loadBalancer'
  | 'gateway'
  | 'compute'
  | 'database'
  | 'cache'
  | 'queue'

export const CALL_ROLES: ReadonlySet<NodeRole> = new Set<NodeRole>(['database', 'cache', 'queue'])

/** A number the model used, with where it comes from (vision principle 3, REQ-004.15). */
export interface ConstantUse {
  /** Stable id, unique within a component type, e.g. `apigw.throttle-rps`. */
  id: string
  label: string
  value: number | string | boolean
  unit?: string
  /** AWS (or vendor) doc page the number comes from. */
  docUrl?: string
  /** True when the number is our own assumption; the learner sees the label. */
  assumed: boolean
  /** Short note: how an assumed number was derived, or which sentence of the doc holds a cited one. */
  note?: string
}

/** One row of the assumptions panel: a constant and the nodes that used it. */
export interface Assumption extends ConstantUse {
  nodeIds: string[]
  nodeType: string
}

export interface Latency {
  mean: number
  p50: number
  p95: number
  p99: number
}

export const NO_LATENCY: Latency = { mean: 0, p50: 0, p95: 0, p99: 0 }

/** Text the first-failure report and the node hover show for a limit a model can hit. */
export interface LimitInfo {
  label: string
  /** The metric the limit bounds, as the learner reads it: `CPU`, `connections`, `request rate`. */
  metricLabel: string
  /** What happens when the limit is hit (one sentence). */
  what: Explanation
  /** Why AWS works that way. */
  why: Explanation
  /** Constant (from `constants()`) that holds the limit's value, when there is one. */
  constantId?: string
  /** Lesson section to open. Defaults to the component lesson's limits section. */
  lesson?: LessonRef
}

export interface ErrorOut {
  cause: ErrorCause
  /** Requests per second that failed this way. */
  rate: number
  /** Key into `ModelInstance.limits()`: which limit caused it. */
  limit: string
}

export interface QuotaSample {
  limit: number
  used: number
  throttled: number
}

export interface InstanceCounts {
  desired: number
  serving: number
  /** Launching, booting or waiting for the first passed health check. */
  pending: number
  /** Serving but inside the instance warm-up (kept out of scaling metrics). */
  warming: number
}

export type SimEventKind =
  | 'scale-out'
  | 'scale-in'
  | 'instance-in-service'
  | 'target-unhealthy'
  | 'target-healthy'
  | 'fail-open'
  | 'quota-exhausted'
  | 'credits-depleted'

export interface SimEventDraft {
  kind: SimEventKind
  message: Explanation
}

export interface SimEvent extends SimEventDraft {
  t: number
  nodeId: string
}

export interface StepOutput {
  /** Requests per second that finished this node's own work successfully. */
  served: number
  errors: ErrorOut[]
  /** Requests waiting (queue length, backlog, messages in a queue). */
  queue: number
  /** Latency of the requests this node served, its own part only. */
  latency: Latency
  /** Busy fraction of the node's binding limit, 0..1 (what the overlay colours). */
  utilisation: number
  /** Offered load over capacity; above 1 the node cannot keep up. */
  load?: number
  /** Requests per second the node can sustain right now. */
  capacity?: number
  /** Requests per second leaving for the next hop. Defaults to `served`. */
  forward?: number
  instances?: InstanceCounts
  quotas?: Record<string, QuotaSample>
  /** Extra series by name (`connections`, `cpuCredits`, `lcu`, ...). */
  metrics?: Record<string, number>
  events?: SimEventDraft[]
}

/** A node's previous-tick sample, read by other models (health checks, queue consumers). */
export interface NodeProbe {
  arrival: number
  served: number
  errorRate: number
  latencyMean: number
  utilisation: number
  /** Requests per second the node can sustain; `undefined` when it has no limit of its own. */
  capacity: number | undefined
  serving: number
}

export interface StepInput {
  /** Simulated seconds at the start of the tick. */
  t: number
  /** Tick length in seconds. */
  dt: number
  /** Requests per second offered to this node. */
  arrival: number
  /** Time left before the entry point's timeout fires, after the upstream hops. */
  budgetMs: number
  work: WorkProfile
  /**
   * Share of the requests reaching this node that are reads. It differs from `work.readRatio`
   * behind a cache, where only the missed reads arrive.
   */
  readRatio: number
  /** Seeded, one stream per node; consume it deterministically or not at all. */
  rng: () => number
  /** Previous-tick sample of another node on the graph. */
  probe: (nodeId: string) => NodeProbe | undefined
}

/** A candidate for a tier-routing decision (load balancer targets). */
export interface TargetView {
  edgeId: string
  nodeId: string
  az: string
  /** Serving instances behind the target (1 for a single instance). */
  weight: number
}

export interface ModelInstance {
  step(input: StepInput): StepOutput
  /** Every constant this instance uses, for the assumptions list and the hover (REQ-004.4, .15). */
  constants(): ConstantUse[]
  /** What each `ErrorOut.limit` means. */
  limits(): Record<string, LimitInfo>
  /** The learner-facing name of the binding metric when no limit applies, e.g. `CPU`. */
  metricLabel: string
  /** Entry-point timeout this node declares (ALB idle timeout, API Gateway integration, client). */
  timeoutMs?: number
  /** Cache hit ratio, read by the node that calls the cache. */
  hitRatio?(): number
  /** Share of the traffic per target edge. Defaults to proportional to `weight`. */
  distribute?(
    targets: TargetView[],
    rate: number,
    probe: StepInput['probe'],
  ): Record<string, number>
  /** True when the requests leave the request path here (a queue): downstream faults do not fail the caller. */
  async?: boolean
}

export interface NeighbourRef {
  nodeId: string
  type: string
  role: NodeRole | undefined
}

/** What a model sees when it is created for one node. */
export interface ModelContext {
  design: Design
  index: DesignIndex
  node: DesignNode
  config: JsonObject
  profile: LoadProfile
  work: WorkProfile
  /** Tick length in seconds. */
  dt: number
  upstream: NeighbourRef[]
  downstream: NeighbourRef[]
  /** Availability zone of a node: the `az` ancestor, else the `az` config of it or an ancestor. */
  azOf(nodeId: string): string
}

export interface EntryVerdict {
  ok: boolean
  /** What is missing, when not ok. */
  missing?: Explanation
}

/** How one component type behaves under load. Registered by `src/modules/<m>/sim.ts`. */
export interface SimModel {
  /** The component id this model serves. */
  type: string
  role: NodeRole
  create(ctx: ModelContext): ModelInstance
  /**
   * Present on types the internet can reach on their own (Route 53, CloudFront, internet-facing
   * load balancer, API Gateway, an instance with a public IP in a public subnet).
   */
  internetEntry?(ctx: ModelContext): EntryVerdict
  /**
   * The port traffic arrives on (an ALB listener, a database engine port), so the security-group
   * check of the network module asks about that port. An edge's own `config.port` wins.
   */
  listenPort?(ctx: ModelContext): number | undefined
}

export type NodeState = 'healthy' | 'warm' | 'saturated' | 'down'

export interface NodeSeries {
  id: string
  type: string
  name: string
  role: NodeRole | undefined
  metricLabel: string
  arrival: number[]
  served: number[]
  errors: Record<ErrorCause, number[]>
  queue: number[]
  latencyMean: number[]
  latencyP50: number[]
  latencyP95: number[]
  latencyP99: number[]
  utilisation: number[]
  load: number[]
  capacity: number[]
  instances?: { desired: number[]; serving: number[]; pending: number[]; warming: number[] }
  quotas: Record<string, { limit: number[]; used: number[]; throttled: number[] }>
  metrics: Record<string, number[]>
  state: NodeState[]
  /** First time each limit caused errors on this node. */
  firstHits: Record<string, { t: number; cause: ErrorCause }>
  limits: Record<string, LimitInfo>
}

export interface EdgeSeries {
  id: string
  source: string
  target: string
  /** Requests per second sent along the edge. */
  rate: number[]
  /** Requests per second stopped at a blocked hop on this edge. */
  blocked: number[]
}

export interface TotalsSeries {
  offered: number[]
  served: number[]
  errors: Record<ErrorCause, number[]>
  latencyMean: number[]
  latencyP50: number[]
  latencyP95: number[]
  latencyP99: number[]
}

/** A hop that stopped traffic, named for the learner (REQ-004.3). */
export interface BlockedHop {
  edgeId: string
  source: string
  target: string
  /** The node where the traffic stopped. */
  hopNodeId: string
  via?: { kind: string; id: string }
  reason: Explanation
}

export interface SimulationResult {
  version: 1
  designId: string
  seed: number
  tickMs: number
  durationS: number
  ticks: number
  /** Simulated seconds at the end of each tick. */
  time: number[]
  profile: LoadProfile
  /** Nodes in the order traffic reaches them. */
  order: string[]
  nodes: Record<string, NodeSeries>
  edges: Record<string, EdgeSeries>
  totals: TotalsSeries
  blockedHops: BlockedHop[]
  events: SimEvent[]
  assumptions: Assumption[]
  warnings: Explanation[]
}

export interface SimulationOptions {
  /** Seed for the arrival noise (default 1). */
  seed?: number
  /** Tick length in milliseconds, 100 to 10,000 (default 1,000). */
  tickMs?: number
  /** `poisson` (default) jitters arrivals like real traffic; `none` gives the smooth mean. */
  noise?: 'poisson' | 'none'
  /** Use these models instead of the registered ones (tests, comparisons). */
  models?: readonly SimModel[]
  /** Called about every 2 % of the run with the ticks done and the total (not part of the result). */
  onProgress?: (done: number, total: number) => void
  /** Abort the run: it throws `SimulationCancelled` at the next check. */
  signal?: AbortSignal
}

export interface RunProblem {
  code: 'no-clients' | 'no-entry-point' | 'no-traffic-path' | 'invalid-profile'
  what: Explanation
  why?: Explanation
  nodeIds: string[]
}

export interface RunCheck {
  ok: boolean
  problems: RunProblem[]
}
