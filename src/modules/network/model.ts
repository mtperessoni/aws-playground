import { type DesignIndex, indexDesign } from '@/core/design/design'
import type { Design, DesignEdge, DesignNode } from '@/core/design/schema'
import { type Cidr, formatCidr, parseCidr } from './cidr'
import { bool, LOCAL, NET, type RouteEntry, routesOf, str } from './config'

/**
 * Reads the network facts out of a design. Every function is pure and tolerant: a file may hold
 * a half-wired or invalid network, and these still answer.
 *
 * Edge kinds are decided by what the edge connects, not by `edge.type`, so a plain `traffic` edge
 * the canvas creates between a subnet and a route table is an association:
 *   subnet            - route-table      association (the subnet uses that table)
 *   vpc-endpoint      - route-table      association (gateway endpoint: adds its prefix-list route)
 *   any resource      - security-group   attachment
 *   vpc-peering       - vpc              peering link (two make a peering)
 */
export type WiringKind =
  'route-table-association' | 'endpoint-association' | 'sg-attachment' | 'peering-link'

export interface Wiring {
  kind: WiringKind
  edge: DesignEdge
  /** The first side named in `kind`: subnet, endpoint, resource or peering. */
  from: DesignNode
  /** The other side: route table, route table, security group or VPC. */
  to: DesignNode
}

/** The edge `type` the canvas should give a connection between two component types, if any. */
export function wiringEdgeType(a: string, b: string): WiringKind | undefined {
  const pair = (x: string, y: string) => (a === x && b === y) || (a === y && b === x)
  if (pair(NET.subnet, NET.routeTable)) return 'route-table-association'
  if (pair(NET.endpoint, NET.routeTable)) return 'endpoint-association'
  if (pair(NET.peering, NET.vpc)) return 'peering-link'
  if (a === NET.sg || b === NET.sg) return a === b ? undefined : 'sg-attachment'
  return undefined
}

/** `edge.type` values this module writes (reading never depends on them: see above). */
export const EDGE_TYPE = {
  association: 'association',
  securityGroup: 'security-group',
  peering: 'peering',
} as const

/**
 * The `edge.type` the canvas should give a connection drawn between two component types, or
 * `undefined` when the pair is not a network wiring (a plain `traffic` edge, owned by PRD-003).
 */
export function edgeTypeFor(a: string, b: string): string | undefined {
  const kind = wiringEdgeType(a, b)
  if (kind === 'route-table-association' || kind === 'endpoint-association')
    return EDGE_TYPE.association
  if (kind === 'sg-attachment') return EDGE_TYPE.securityGroup
  if (kind === 'peering-link') return EDGE_TYPE.peering
  return undefined
}

export function classifyEdge(index: DesignIndex, edge: DesignEdge): Wiring | undefined {
  const s = index.node(edge.source)
  const t = index.node(edge.target)
  if (!s || !t) return undefined
  const kind = wiringEdgeType(s.type, t.type)
  if (!kind) return undefined
  const [from, to] =
    kind === 'route-table-association' || kind === 'endpoint-association'
      ? s.type === NET.routeTable
        ? [t, s]
        : [s, t]
      : kind === 'sg-attachment'
        ? s.type === NET.sg
          ? [t, s]
          : [s, t]
        : s.type === NET.peering
          ? [s, t]
          : [t, s]
  return { kind, edge, from, to }
}

export function wirings(design: Design, kind?: WiringKind): Wiring[] {
  const index = indexDesign(design)
  const out: Wiring[] = []
  for (const e of design.edges) {
    const w = classifyEdge(index, e)
    if (w && (!kind || w.kind === kind)) out.push(w)
  }
  return out
}

export function cidrOf(node: DesignNode | undefined): Cidr | null {
  const text = node && str(node, 'cidr')
  return text ? parseCidr(text) : null
}

export function vpcOf(index: DesignIndex, nodeId: string): DesignNode | undefined {
  return index.ancestorOfType(nodeId, NET.vpc, true)
}

export function subnetOf(index: DesignIndex, nodeId: string): DesignNode | undefined {
  return index.ancestorOfType(nodeId, NET.subnet, true)
}

export function azOf(index: DesignIndex, nodeId: string): DesignNode | undefined {
  return index.ancestorOfType(nodeId, NET.az, true)
}

export function regionOf(index: DesignIndex, nodeId: string): DesignNode | undefined {
  return index.ancestorOfType(nodeId, NET.region, true)
}

/** The zone letter of the AZ a node sits in (`a`, `b`, ...), or `undefined`. */
export function zoneOf(index: DesignIndex, nodeId: string): string | undefined {
  const az = azOf(index, nodeId)
  return az ? str(az, 'zone') : undefined
}

export interface SubnetRouteTable {
  /** The table the subnet uses: its explicit association, else the VPC's main table. */
  table?: DesignNode
  /** `explicit` association edge, `main` table of the VPC, or `implicit` (no table drawn: local only). */
  source: 'explicit' | 'main' | 'implicit'
  /** More than one explicit association (invalid: a subnet has exactly one). */
  conflicting: DesignNode[]
}

export function routeTableOf(design: Design, subnetId: string): SubnetRouteTable {
  const index = indexDesign(design)
  const links = wirings(design, 'route-table-association').filter((w) => w.from.id === subnetId)
  const explicit = links.map((w) => w.to)
  if (explicit.length > 0) {
    return {
      table: explicit[0],
      source: 'explicit',
      conflicting: explicit.length > 1 ? explicit : [],
    }
  }
  const vpc = vpcOf(index, subnetId)
  const main = vpc
    ? index.children(vpc.id).find((n) => n.type === NET.routeTable && bool(n, 'main') === true)
    : undefined
  return main
    ? { table: main, source: 'main', conflicting: [] }
    : { source: 'implicit', conflicting: [] }
}

export interface EffectiveRoute {
  destination: string
  cidr: Cidr | null
  /** `local`, or a node id. */
  target: string
  /** Added by AWS (the local route, a gateway endpoint's prefix-list route), not stored as a route. */
  derived: boolean
  targetNode?: DesignNode
}

/**
 * The routes a table really holds: the stored ones, the local route resolved to the VPC CIDR (it is
 * always there, even if the table was edited to drop it) and the prefix-list routes of the gateway
 * endpoints associated with the table. A `undefined` table is the implicit main table: local only.
 */
export function effectiveRoutes(
  design: Design,
  table: DesignNode | undefined,
  vpc: DesignNode | undefined,
): EffectiveRoute[] {
  const index = indexDesign(design)
  const vpcCidr = cidrOf(vpc)
  const routes: EffectiveRoute[] = []
  routes.push({
    destination: vpcCidr ? formatCidr(vpcCidr) : LOCAL,
    cidr: vpcCidr,
    target: LOCAL,
    derived: true,
  })
  if (!table) return routes
  for (const r of routesOf(table) as RouteEntry[]) {
    if (r.target === LOCAL) continue
    routes.push({
      destination: r.destination,
      cidr: parseCidr(r.destination),
      target: r.target,
      derived: false,
      targetNode: index.node(r.target),
    })
  }
  for (const w of wirings(design, 'endpoint-association')) {
    if (w.to.id !== table.id || str(w.from, 'type') !== 'gateway') continue
    routes.push({
      destination: `pl:${str(w.from, 'service') ?? '?'}`,
      cidr: null,
      target: w.from.id,
      derived: true,
      targetNode: w.from,
    })
  }
  return routes
}

/** Security groups attached to a node: by edge, or listed in `config.securityGroupIds`. */
export function securityGroupsOf(design: Design, nodeId: string): DesignNode[] {
  const index = indexDesign(design)
  const found = new Map<string, DesignNode>()
  for (const w of wirings(design, 'sg-attachment')) {
    if (w.from.id === nodeId) found.set(w.to.id, w.to)
  }
  const ids = index.node(nodeId)?.config.securityGroupIds
  if (Array.isArray(ids)) {
    for (const id of ids) {
      const sg = typeof id === 'string' ? index.node(id) : undefined
      if (sg?.type === NET.sg) found.set(sg.id, sg)
    }
  }
  return [...found.values()]
}

export interface PeeringInfo {
  node: DesignNode
  vpcs: DesignNode[]
}

/** Every peering node with the VPCs it links (deduplicated). */
export function peerings(design: Design): PeeringInfo[] {
  const index = indexDesign(design)
  const byPeering = new Map<string, Map<string, DesignNode>>()
  for (const w of wirings(design, 'peering-link')) {
    const set = byPeering.get(w.from.id) ?? new Map<string, DesignNode>()
    set.set(w.to.id, w.to)
    byPeering.set(w.from.id, set)
  }
  return index.nodesOfType(NET.peering).map((node) => ({
    node,
    vpcs: [...(byPeering.get(node.id)?.values() ?? [])],
  }))
}

/** The peering that directly links two VPCs, when it is complete (two VPCs). */
export function peeringBetween(design: Design, a: string, b: string): DesignNode | undefined {
  return peerings(design).find(
    (p) => p.vpcs.length === 2 && p.vpcs.some((v) => v.id === a) && p.vpcs.some((v) => v.id === b),
  )?.node
}

/** Subnets of a VPC (children of its AZs). */
export function subnetsOfVpc(index: DesignIndex, vpcId: string): DesignNode[] {
  return index.descendants(vpcId).filter((n) => n.type === NET.subnet)
}

export function internetGatewayOf(index: DesignIndex, vpcId: string): DesignNode | undefined {
  return index.children(vpcId).find((n) => n.type === NET.igw)
}

/** Public/private is derived from routes, never stored (REQ-002.5). */
export function subnetRoutesToInternetGateway(design: Design, subnetId: string): boolean {
  const index = indexDesign(design)
  const vpc = vpcOf(index, subnetId)
  const { table } = routeTableOf(design, subnetId)
  return effectiveRoutes(design, table, vpc).some((r) => r.targetNode?.type === NET.igw)
}
