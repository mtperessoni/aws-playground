import type { InstanceTypeSpec } from '@/modules/services/instanceTypes'

/**
 * Pod IP maths of an EKS cluster that uses the Amazon VPC CNI (REQ-007.3). Pure functions: no
 * design, no registry, so the simulation round can call them with live numbers.
 *
 * Sources (read on 2026-12-16):
 *  - maxPods formula and managed node group caps:
 *    https://docs.aws.amazon.com/eks/latest/userguide/choosing-instance-type.html
 *  - every pod gets its own VPC IP address, from the node's subnet:
 *    https://docs.aws.amazon.com/eks/latest/userguide/network-reqs.html
 *
 * The `+ 2` of the formula counts the Amazon VPC CNI and kube-proxy pods that run on every node and
 * "don't consume a Pod IP address", so a node holds `ENIs x (IPv4 per ENI - 1)` pods that do take
 * an address (`podIpSlots`) and `maxPodsPerNode` pods in total.
 */

export type NodeShape = Pick<InstanceTypeSpec, 'maxEnis' | 'ipv4PerEni' | 'vcpu'>

/** Pods that use the host network on every node (VPC CNI, kube-proxy): they take no pod IP. */
export const HOST_NETWORK_PODS = 2

/** The cap EKS puts on managed node groups: below 30 vCPUs and from 30 vCPUs up. */
export const MANAGED_MAX_PODS_SMALL = 110
export const MANAGED_MAX_PODS_LARGE = 250
export const MANAGED_MAX_PODS_VCPU_LIMIT = 30

/** Pod addresses a node can hand out: ENIs x (IPv4 addresses per ENI - 1), one address per ENI is its own. */
export function podIpSlots(spec: Pick<NodeShape, 'maxEnis' | 'ipv4PerEni'>): number {
  return Math.max(0, spec.maxEnis * (spec.ipv4PerEni - 1))
}

/**
 * REQ-007.3: the maximum pods per node, ENIs x (IPv4 addresses per ENI - 1) + 2. A managed node
 * group (without a custom AMI) also caps it at 110 below 30 vCPUs and at 250 from there.
 */
export function maxPodsPerNode(spec: NodeShape, opts: { managed?: boolean } = {}): number {
  const byEni = podIpSlots(spec) + HOST_NETWORK_PODS
  if (!opts.managed) return byEni
  const cap =
    spec.vcpu < MANAGED_MAX_PODS_VCPU_LIMIT ? MANAGED_MAX_PODS_SMALL : MANAGED_MAX_PODS_LARGE
  return Math.min(byEni, cap)
}

/** Pods of an application (not the two host-network ones) one node can run. */
export function appPodCapacity(spec: NodeShape, opts: { managed?: boolean } = {}): number {
  return Math.max(0, maxPodsPerNode(spec, opts) - HOST_NETWORK_PODS)
}

/** ENIs a node must have attached to hold `pods` application pods (at least the primary one). */
export function enisNeeded(spec: Pick<NodeShape, 'ipv4PerEni'>, pods: number): number {
  const perEni = Math.max(1, spec.ipv4PerEni - 1)
  return Math.max(1, Math.ceil(Math.max(0, pods) / perEni))
}

/**
 * Subnet addresses one node takes: the primary address of each attached ENI plus one per pod.
 * `warmEnis` models the VPC CNI keeping spare ENIs attached with all their addresses (the plugin's
 * WARM_ENI_TARGET); the playground uses 0 until the simulation round decides.
 */
export function ipsConsumedByNode(
  spec: Pick<NodeShape, 'ipv4PerEni' | 'maxEnis'>,
  pods: number,
  opts: { warmEnis?: number } = {},
): number {
  const enis = enisNeeded(spec, pods)
  const warm = Math.min(Math.max(0, opts.warmEnis ?? 0), Math.max(0, spec.maxEnis - enis))
  return enis + Math.max(0, pods) + warm * spec.ipv4PerEni
}

/** Splits `total` over `buckets` as evenly as possible, earlier buckets taking the remainder. */
export function distribute(total: number, buckets: number): number[] {
  if (buckets <= 0) return []
  const base = Math.floor(Math.max(0, total) / buckets)
  const extra = Math.max(0, total) % buckets
  return Array.from({ length: buckets }, (_, i) => base + (i < extra ? 1 : 0))
}

// ---------------------------------------------------------------------------------------------
// Placing pods by address (the IP half of scheduling; CPU and memory come with the simulation)
// ---------------------------------------------------------------------------------------------

export interface PodNode {
  id: string
  subnetId: string
  spec: NodeShape
  /** A managed node group applies the 110 / 250 cap. */
  managed: boolean
}

export type PendingReason = 'node-cap' | 'subnet-ips'

export interface PlacementResult {
  /** Application pods placed on each node that could start. */
  placed: Record<string, number>
  totalPlaced: number
  pending: number
  /** Why pods stayed Pending: every node full by its pod cap, or the subnet out of addresses. */
  pendingByReason: Record<PendingReason, number>
  /** Nodes that could not start because their subnet had no address left. */
  nodesWithoutIp: string[]
  /** Addresses taken in each subnet by these nodes and their pods. */
  subnetIpsUsed: Record<string, number>
}

const MAX_PODS_SIMULATED = 50_000

/**
 * REQ-007.3: place `count` pods on `nodes`, spreading them (the node with fewest pods first) and
 * leaving a pod Pending when no node has a pod slot left or the subnet of every node with a slot
 * has no free address. `freeIps` is the number of free addresses of each subnet before the nodes
 * start; a node needs one address to start at all.
 */
export function placePods(
  count: number,
  nodes: readonly PodNode[],
  freeIps: Readonly<Record<string, number>>,
  opts: { warmEnis?: number } = {},
): PlacementResult {
  const left: Record<string, number> = { ...freeIps }
  const used: Record<string, number> = {}
  const take = (subnet: string, n: number) => {
    left[subnet] = (left[subnet] ?? 0) - n
    used[subnet] = (used[subnet] ?? 0) + n
  }
  const launched: { node: PodNode; pods: number; cap: number; ips: number }[] = []
  const nodesWithoutIp: string[] = []
  for (const node of nodes) {
    const base = ipsConsumedByNode(node.spec, 0, opts)
    if ((left[node.subnetId] ?? 0) < base) {
      nodesWithoutIp.push(node.id)
      continue
    }
    take(node.subnetId, base)
    launched.push({
      node,
      pods: 0,
      cap: appPodCapacity(node.spec, { managed: node.managed }),
      ips: base,
    })
  }

  const total = Math.min(Math.max(0, Math.floor(count)), MAX_PODS_SIMULATED)
  const pendingByReason: Record<PendingReason, number> = { 'node-cap': 0, 'subnet-ips': 0 }
  let placedTotal = 0
  for (let i = 0; i < total; i++) {
    let best: (typeof launched)[number] | undefined
    let blockedByIp = false
    for (const n of launched) {
      if (n.pods >= n.cap) continue
      const delta = ipsConsumedByNode(n.node.spec, n.pods + 1, opts) - n.ips
      if (delta > (left[n.node.subnetId] ?? 0)) {
        blockedByIp = true
        continue
      }
      if (!best || n.pods < best.pods) best = n
    }
    if (!best) {
      // Nothing changes from here on: every remaining pod is Pending for the same reason.
      pendingByReason[blockedByIp ? 'subnet-ips' : 'node-cap'] += total - i
      break
    }
    const next = ipsConsumedByNode(best.node.spec, best.pods + 1, opts)
    take(best.node.subnetId, next - best.ips)
    best.ips = next
    best.pods += 1
    placedTotal += 1
  }
  const overflow = Math.max(0, Math.floor(count) - total)
  if (overflow > 0) pendingByReason['node-cap'] += overflow

  return {
    placed: Object.fromEntries(launched.map((n) => [n.node.id, n.pods])),
    totalPlaced: placedTotal,
    pending: pendingByReason['node-cap'] + pendingByReason['subnet-ips'],
    pendingByReason,
    nodesWithoutIp,
    subnetIpsUsed: used,
  }
}

export interface FargatePlacement {
  /** Pods placed in each subnet of the profile. */
  placed: Record<string, number>
  totalPlaced: number
  pending: number
}

/** Fargate gives every pod its own ENI and one address of a profile subnet. */
export function placeFargatePods(
  count: number,
  subnetIds: readonly string[],
  freeIps: Readonly<Record<string, number>>,
): FargatePlacement {
  const left: Record<string, number> = {}
  for (const s of subnetIds) left[s] = freeIps[s] ?? 0
  const placed: Record<string, number> = Object.fromEntries(subnetIds.map((s) => [s, 0]))
  let totalPlaced = 0
  const total = Math.max(0, Math.floor(count))
  while (totalPlaced < total) {
    let best: string | undefined
    for (const s of subnetIds) {
      if ((left[s] ?? 0) <= 0) continue
      if (best === undefined || (placed[s] ?? 0) < (placed[best] ?? 0)) best = s
    }
    if (best === undefined) break
    left[best] = (left[best] ?? 0) - 1
    placed[best] = (placed[best] ?? 0) + 1
    totalPlaced += 1
  }
  return { placed, totalPlaced, pending: total - totalPlaced }
}

// ---------------------------------------------------------------------------------------------
// Fargate profile selectors
// ---------------------------------------------------------------------------------------------

/** `*` matches none, one or many characters and `?` exactly one; nothing else is a wildcard. */
export function wildcardMatch(pattern: string, value: string): boolean {
  let p = 0
  let v = 0
  let star = -1
  let mark = 0
  while (v < value.length) {
    if (p < pattern.length && (pattern[p] === '?' || pattern[p] === value[v])) {
      p++
      v++
    } else if (p < pattern.length && pattern[p] === '*') {
      star = p++
      mark = v
    } else if (star !== -1) {
      p = star + 1
      v = ++mark
    } else return false
  }
  while (p < pattern.length && pattern[p] === '*') p++
  return p === pattern.length
}

/** `app=web, tier=front` to `{ app: 'web', tier: 'front' }`; entries without `=` are ignored. */
export function parseLabels(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of text.split(',')) {
    const i = part.indexOf('=')
    if (i <= 0) continue
    const key = part.slice(0, i).trim()
    if (key) out[key] = part.slice(i + 1).trim()
  }
  return out
}

export interface FargateSelector {
  namespace: string
  labels: Record<string, string>
}

/**
 * A pod matches a selector when its namespace matches and it carries every label of the selector
 * (wildcards allowed in namespaces, label keys and label values).
 */
export function matchesSelector(
  selector: FargateSelector,
  pod: { namespace: string; labels: Record<string, string> },
): boolean {
  if (!wildcardMatch(selector.namespace, pod.namespace)) return false
  return Object.entries(selector.labels).every(([k, v]) =>
    Object.entries(pod.labels).some(([pk, pv]) => wildcardMatch(k, pk) && wildcardMatch(v, pv)),
  )
}
