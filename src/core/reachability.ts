import type { Design } from './design/schema'
import type { Explanation } from './rules/types'

/**
 * Can traffic get from one node to another? Owned by the network module (PRD-002), consumed by the
 * simulation (path enforcement), observability (egress warnings) and the reachability trace UI.
 * The network module registers the real implementation from `src/modules/network/reachability.ts` (default export: `Partial<NetworkFacts>`).
 */
export interface Hop {
  nodeId: string
  /** The edge, route or rule that carried (or failed to carry) the traffic here. */
  via?: {
    kind: 'edge' | 'route' | 'security-group' | 'endpoint' | 'peering' | 'gateway'
    id: string
  }
  ok: boolean
  /** Why the hop passes or blocks, in learner words. */
  note?: Explanation
}

export interface ReachResult {
  reachable: boolean
  hops: Hop[]
  /** The first hop that stops the traffic, when `reachable` is false. */
  blockedAt?: Hop
}

/** `port`: the destination port to test; otherwise the port on the edge, else any port. */
export interface ReachQuery {
  port?: number
}

export type ReachabilityFn = (
  design: Design,
  fromId: string,
  toId: string,
  query?: ReachQuery,
) => ReachResult

/** Facts about the network that other modules' rules need (derived from routes, never a label). */
export interface NetworkFacts {
  canReach: ReachabilityFn
  /** A subnet is public when its route table sends 0.0.0.0/0 to an internet gateway. */
  isPublicSubnet(design: Design, subnetId: string): boolean
}

const fallback: NetworkFacts = {
  canReach(design, from, to) {
    const direct = design.edges.some((e) => e.source === from && e.target === to)
    const hops: Hop[] = [
      { nodeId: from, ok: true },
      { nodeId: to, ok: direct },
    ]
    return { reachable: direct, hops, blockedAt: direct ? undefined : hops[1] }
  },
  isPublicSubnet: () => false,
}

let facts: NetworkFacts = fallback

/** Called with the network module's implementation; tests of other modules call it with stubs. */
export function registerNetworkFacts(impl: Partial<NetworkFacts>): void {
  facts = { ...fallback, ...impl }
}

export function canReach(
  design: Design,
  fromId: string,
  toId: string,
  query?: ReachQuery,
): ReachResult {
  return facts.canReach(design, fromId, toId, query)
}

export function isPublicSubnet(design: Design, subnetId: string): boolean {
  return facts.isPublicSubnet(design, subnetId)
}
