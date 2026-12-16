import { getComponent } from '@/core/catalog/registry'
import type { DesignNode } from '@/core/design/schema'
import type { JsonObject, JsonValue } from '@/core/json'
import { isPublicSubnet } from '@/core/reachability'
import type { Explanation, RuleContext } from '@/core/rules/types'

/** Small readers over a node's loosely typed `config`. */
export function str(config: JsonObject, key: string, fallback = ''): string {
  const v = config[key]
  return typeof v === 'string' ? v : fallback
}

export function num(config: JsonObject, key: string, fallback: number): number {
  const v = config[key]
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

export function flag(config: JsonObject, key: string, fallback = false): boolean {
  const v = config[key]
  return typeof v === 'boolean' ? v : fallback
}

/**
 * A list of node ids stored in config. Stored as a JSON array; a comma or space separated string is
 * accepted too because the settings form has no node picker yet (it writes plain text).
 */
export function idList(value: JsonValue | undefined): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string' && !!v)
  if (typeof value === 'string')
    return value
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean)
  return []
}

export function configIds(config: JsonObject, key: string): string[] {
  return idList(config[key])
}

export function labelOf(type: string): string {
  return getComponent(type)?.label ?? type
}

export function ex(
  key: string,
  fallback: string,
  params?: Record<string, string | number | boolean>,
): Explanation {
  return params ? { key, fallback, params } : { key, fallback }
}

export function nameOf(node: DesignNode): string {
  return node.name || labelOf(node.type)
}

export function vpcOf(ctx: RuleContext, node: DesignNode): DesignNode | undefined {
  return ctx.index.ancestorOfType(node.id, 'vpc')
}

/** The AZ container a subnet sits in (the network module nests subnets inside AZs). */
export function azOf(ctx: RuleContext, subnet: DesignNode): DesignNode | undefined {
  return ctx.index.ancestorOfType(subnet.id, 'az')
}

export interface SubnetSelection {
  /** The VPC the component sits in (undefined when it is not inside one). */
  vpc: DesignNode | undefined
  /** Resolved subnets: the listed ones, or the automatic choice when none is listed. */
  subnets: DesignNode[]
  /** True when the learner listed subnet ids; false when the playground chose them. */
  explicit: boolean
  /** Listed ids that are not a subnet node of the design. */
  unknown: string[]
  /** Resolved subnets that belong to a different VPC than the component's. */
  foreign: DesignNode[]
}

/**
 * The subnets a VPC-spanning component (load balancer, Auto Scaling group, DB or cache subnet
 * group, VPC-attached Lambda) uses. Config key `subnetIds` lists them; when it is empty the
 * playground picks automatically (the console's default selection), so that dropping the component
 * into a valid network is valid:
 *   - an internet-facing load balancer prefers the public subnets of each AZ,
 *   - everything else takes every subnet of its VPC.
 */
export function selectSubnets(
  ctx: RuleContext,
  node: DesignNode,
  opts: { preferPublic?: boolean } = {},
): SubnetSelection {
  const vpc = vpcOf(ctx, node)
  const ids = configIds(node.config, 'subnetIds')
  if (ids.length > 0) {
    const subnets: DesignNode[] = []
    const unknown: string[] = []
    for (const id of ids) {
      const n = ctx.index.node(id)
      if (n && n.type === 'subnet') subnets.push(n)
      else unknown.push(id)
    }
    const home = vpc ?? (subnets[0] ? vpcOf(ctx, subnets[0]) : undefined)
    const foreign = home ? subnets.filter((s) => vpcOf(ctx, s)?.id !== home.id) : []
    return { vpc, subnets, explicit: true, unknown, foreign }
  }
  if (!vpc) return { vpc, subnets: [], explicit: false, unknown: [], foreign: [] }
  const all = ctx.index.descendants(vpc.id).filter((n) => n.type === 'subnet')
  let subnets = all
  if (opts.preferPublic) {
    // Per AZ: its public subnets when it has any, otherwise whatever subnets it has, so a layout
    // with public subnets in one AZ only still gets a selection that spans both AZs.
    const byAz = new Map<string, DesignNode[]>()
    for (const s of all) {
      const key = azOf(ctx, s)?.id ?? ''
      byAz.set(key, [...(byAz.get(key) ?? []), s])
    }
    subnets = [...byAz.values()].flatMap((group) => {
      const pub = group.filter((s) => isPublicSubnet(ctx.design, s.id))
      return pub.length > 0 ? pub : group
    })
  }
  return { vpc, subnets, explicit: false, unknown: [], foreign: [] }
}

/** Distinct AZ container ids covered by the subnets (subnets outside an AZ container are skipped). */
export function azIds(ctx: RuleContext, subnets: DesignNode[]): Set<string> {
  const out = new Set<string>()
  for (const s of subnets) {
    const az = azOf(ctx, s)
    if (az) out.add(az.id)
  }
  return out
}

/**
 * Whether the VPC has an internet gateway. The network module owns the facts; this accepts the
 * shapes it can take: an `internet-gateway` node inside the VPC, one linked to the VPC by an edge
 * or by `config.vpcId`, or (derived from routes) any public subnet at all.
 */
export function hasInternetGateway(ctx: RuleContext, vpc: DesignNode): boolean {
  const { index, design } = ctx
  if (index.descendants(vpc.id).some((n) => n.type === 'internet-gateway')) return true
  for (const igw of index.nodesOfType('internet-gateway')) {
    if (igw.config.vpcId === vpc.id) return true
    if (index.edgesOf(igw.id).some((e) => e.source === vpc.id || e.target === vpc.id)) return true
  }
  return index.descendants(vpc.id).some((n) => n.type === 'subnet' && isPublicSubnet(design, n.id))
}

/** Usable IPv4 addresses of a subnet CIDR: block size minus the 5 AWS reserves (REQ-002.11). */
export function usableAddresses(cidr: string): number | undefined {
  const m = /^(\d{1,3}\.){3}\d{1,3}\/(\d{1,2})$/.exec(cidr.trim())
  if (!m) return undefined
  const prefix = Number(m[2])
  if (prefix < 0 || prefix > 32) return undefined
  return Math.max(0, 2 ** (32 - prefix) - 5)
}

export function prefixOf(cidr: string): number | undefined {
  const m = /\/(\d{1,2})$/.exec(cidr.trim())
  return m ? Number(m[1]) : undefined
}

/**
 * Addresses already taken in a subnet: one per component placed in it (ElastiCache nodes count
 * once each), one per Lambda ENI and the share of each Auto Scaling group spread over it.
 * Load balancers are not counted: they are what the free-address rule is about.
 */
export function usedAddresses(ctx: RuleContext, subnet: DesignNode): number {
  let used = 0
  for (const child of ctx.index.children(subnet.id)) {
    used += child.type === 'elasticache' ? Math.max(1, num(child.config, 'nodeCount', 1)) : 1
  }
  const vpc = vpcOf(ctx, subnet)
  if (vpc) {
    for (const n of ctx.index.descendants(vpc.id)) {
      if (n.type !== 'auto-scaling-group' && !(n.type === 'lambda' && n.parentId === vpc.id))
        continue
      const sel = selectSubnets(ctx, n)
      if (!sel.subnets.some((s) => s.id === subnet.id)) continue
      used +=
        n.type === 'lambda'
          ? 1
          : Math.ceil(num(n.config, 'desiredCapacity', 1) / Math.max(1, sel.subnets.length))
    }
  }
  return used
}

/**
 * Whether a component can use the internet gateway for itself: it sits in public subnets and has a
 * public IPv4 address (config `associatePublicIp`). A public subnet alone is not enough.
 */
export function hasPublicPath(ctx: RuleContext, node: DesignNode): boolean {
  if (!flag(node.config, 'associatePublicIp')) return false
  if (node.type === 'ec2') {
    const parent = ctx.index.parent(node.id)
    return parent?.type === 'subnet' && isPublicSubnet(ctx.design, parent.id)
  }
  if (node.type === 'auto-scaling-group') {
    const { subnets } = selectSubnets(ctx, node)
    return subnets.length > 0 && subnets.every((s) => isPublicSubnet(ctx.design, s.id))
  }
  return false
}
