import { indexDesign } from '../design/design'
import type { Design, DesignEdge } from '../design/schema'
import { canReach, type ReachResult } from '../reachability'
import type { Explanation } from '../rules/types'
import { buildContext, type ModelLookup, modelLookup, TRAFFIC_EDGE } from './context'
import { getLoadProfile, type LoadProfile, parseLoadProfile } from './profile'
import { getSimModel } from './registry'
import type { BlockedHop } from './types'

/**
 * Whether the requests of one traffic edge get through the network, asked exactly as the
 * simulation asks it. The simulation and the design rules share it, so a hint on the canvas and a
 * blocked hop in a run never disagree.
 */

/**
 * The traffic edges requests travel, as the simulation walks them: those reachable from a traffic
 * source (Clients), without an edge that closes a loop (the run ignores it). An edge nothing sends
 * requests along (an agent installed on a host, a connection drawn off the path) is left out.
 */
export function requestEdges(
  design: Design,
  isSource: (type: string) => boolean = (type) => getSimModel(type)?.role === 'source',
): DesignEdge[] {
  const nodes = new Set(design.nodes.map((n) => n.id))
  const outgoing = new Map<string, DesignEdge[]>()
  for (const e of design.edges) {
    if (e.type !== TRAFFIC_EDGE || !nodes.has(e.source) || !nodes.has(e.target)) continue
    outgoing.set(e.source, [...(outgoing.get(e.source) ?? []), e])
  }
  // The same depth-first walk as the engine's plan, so the same edges count as closing a loop.
  const visiting = new Map<string, 1 | 2>()
  const out: DesignEdge[] = []
  const visit = (id: string): void => {
    visiting.set(id, 1)
    for (const e of outgoing.get(id) ?? []) {
      const state = visiting.get(e.target)
      if (state === 1) continue
      out.push(e)
      if (state === undefined) visit(e.target)
    }
    visiting.set(id, 2)
  }
  for (const n of design.nodes) if (isSource(n.type) && !visiting.has(n.id)) visit(n.id)
  return out
}

/**
 * The port a component listens on, from its simulation model (a load balancer's listener).
 * `profile` defaults to the design's; a caller asking for many nodes passes it once.
 */
export function listenPortOf(
  design: Design,
  nodeId: string,
  lookup: ModelLookup = modelLookup(),
  profile: LoadProfile = parseLoadProfile(getLoadProfile(design) ?? {}),
): number | undefined {
  const node = indexDesign(design).node(nodeId)
  const model = node ? lookup(node.type) : undefined
  if (!node || !model?.listenPort) return undefined
  return model.listenPort(buildContext(design, node, profile, 1, lookup, []))
}

/**
 * Can the requests of `edge` reach its target? The port drawn on the edge wins; otherwise the
 * target's listener port (`listenPort`) is asked for.
 */
export function edgeReach(
  design: Design,
  edge: DesignEdge,
  listenPort: number | undefined,
): ReachResult {
  const port = typeof edge.config.port === 'number' ? edge.config.port : listenPort
  return canReach(design, edge.source, edge.target, port === undefined ? undefined : { port })
}

const KIND_LABEL: Record<string, string> = {
  'security-group': 'security group',
  route: 'route table',
  endpoint: 'VPC endpoint',
  peering: 'VPC peering',
  gateway: 'gateway',
  edge: 'connection',
}

/** The words for the kind of network rule that stopped the traffic: `security group`, `route table`. */
export function blockedKindLabel(via: { kind: string } | undefined): string {
  return via ? (KIND_LABEL[via.kind] ?? via.kind) : 'network rules'
}

const ex = (key: string, fallback: string, params?: Explanation['params']): Explanation => ({
  key,
  fallback,
  params,
})

/** The English fallback of an explanation with its `{{params}}` filled in. */
function fillParams(e: Explanation): string {
  const params = e.params
  if (!params) return e.fallback
  return e.fallback.replace(/\{\{(\w+)\}\}/g, (m, name: string) =>
    name in params ? String(params[name]) : m,
  )
}

/** Where and why the requests of `edge` stop, in learner words. */
export function blockedHopOf(design: Design, edge: DesignEdge, res: ReachResult): BlockedHop {
  const index = indexDesign(design)
  const hopId = res.blockedAt?.nodeId ?? edge.target
  const hop = index.node(hopId)
  const via = res.blockedAt?.via
  const kind = blockedKindLabel(via)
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
