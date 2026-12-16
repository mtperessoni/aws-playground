import { indexDesign } from '@/core/design/design'
import { newId } from '@/core/design/ids'
import type { Design, DesignEdge, DesignNode } from '@/core/design/schema'
import type { JsonObject } from '@/core/json'
import type { Explanation } from '@/core/rules/types'
import { formatCidr } from './cidr'
import { bool, defaults, LOCAL, NET, NETWORK_IDS, type RouteEntry, routesOf, str } from './config'
import {
  cidrOf,
  EDGE_TYPE,
  effectiveRoutes,
  internetGatewayOf,
  routeTableOf,
  securityGroupsOf,
  subnetRoutesToInternetGateway,
  subnetsOfVpc,
  vpcOf,
  wirings,
  zoneOf,
} from './model'

/**
 * "Suggest wiring" (PRD-001 decision log): given a VPC or a subnet, return the route tables,
 * routes, gateways, security groups and edges that would make it work, as data the canvas commits
 * in one `commit()` (one undo step) through `applySuggestion`.
 */

export type WiringGoal =
  /** Route to an internet gateway: instances with a public address are reachable from and reach the internet. */
  | 'public'
  /** Route to a NAT gateway: outbound internet only. */
  | 'private-egress'
  /** Local route only: no way in or out of the VPC. */
  | 'isolated'

export interface WiringSuggestion {
  goal: WiringGoal
  /** Nodes to add (parent ids are set; positions are a tidy default the canvas may re-layout). */
  nodes: DesignNode[]
  /** Edges to add (route table associations and security group attachments). */
  edges: DesignEdge[]
  /** Edges to delete: the old route table association of a subnet that gets a new one. */
  removeEdgeIds: string[]
  /** Config to merge into existing nodes. */
  patches: { nodeId: string; config: JsonObject }[]
  /** One line per step, in learner words. */
  summary: Explanation[]
}

const step = (key: string, fallback: string, params?: Explanation['params']): Explanation => ({
  key,
  fallback,
  params,
})

/** Nodes of these types are infrastructure, not workloads that need a security group. */
const NOT_WORKLOAD: readonly string[] = NETWORK_IDS.filter((id) => id !== NET.endpoint)

/** Interface endpoints have a network interface and take a security group; gateway endpoints do not. */
const takesSecurityGroup = (n: DesignNode) =>
  !NOT_WORKLOAD.includes(n.type) && (n.type !== NET.endpoint || str(n, 'type') === 'interface')

export function suggestWiring(
  design: Design,
  targetId: string,
  opts: { goal?: WiringGoal } = {},
): WiringSuggestion {
  const goal = opts.goal ?? 'public'
  const index = indexDesign(design)
  const out: WiringSuggestion = {
    goal,
    nodes: [],
    edges: [],
    removeEdgeIds: [],
    patches: [],
    summary: [],
  }
  const target = index.node(targetId)
  const vpc = target ? vpcOf(index, targetId) : undefined
  if (!target || !vpc) return out

  const subnets = target.type === NET.subnet ? [target] : subnetsOfVpc(index, vpc.id)
  const vpcCidr = cidrOf(vpc)
  const slot = { next: 0 }
  const add = (type: string, parent: DesignNode, name: string, config: JsonObject): DesignNode => {
    const node: DesignNode = {
      id: newId(type),
      type,
      parentId: parent.id,
      position: { x: 24 + slot.next++ * 170, y: 36 },
      name,
      config,
    }
    out.nodes.push(node)
    return node
  }
  const link = (a: DesignNode, b: DesignNode) => {
    out.edges.push({
      id: newId('edge'),
      source: a.id,
      target: b.id,
      type: EDGE_TYPE.association,
      config: {},
    })
  }
  const patch = (node: DesignNode, config: JsonObject) => {
    const merged = out.patches.find((p) => p.nodeId === node.id)
    if (merged) Object.assign(merged.config, config)
    else out.patches.push({ nodeId: node.id, config: { ...config } })
  }

  // Gateways the goal needs.
  let igw = internetGatewayOf(index, vpc.id)
  const ensureIgw = (): DesignNode => {
    if (igw) return igw
    igw = add(NET.igw, vpc, 'Internet gateway', { ...defaults.igw })
    out.summary.push(
      step(
        'net.suggest.igw',
        'Add an internet gateway to {{vpc}}: a route to it is what makes a subnet public.',
        { vpc: vpc.name || 'the VPC' },
      ),
    )
    return igw
  }
  const existingNats = index.descendants(vpc.id).filter((n) => n.type === NET.nat)
  let regionalNat = existingNats.find((n) => str(n, 'mode') === 'regional')
  const natFor = (subnet: DesignNode): DesignNode => {
    const zone = zoneOf(index, subnet.id)
    const sameZone = existingNats.find(
      (n) => str(n, 'mode') !== 'regional' && zoneOf(index, n.id) === zone,
    )
    if (sameZone) return sameZone
    if (regionalNat) return regionalNat
    ensureIgw()
    regionalNat = add(NET.nat, vpc, 'Regional NAT gateway', { mode: 'regional', elasticIp: true })
    out.summary.push(
      step(
        'net.suggest.nat',
        'Add a regional NAT gateway: one gateway that serves every Availability Zone, with no public subnet to host it.',
      ),
    )
    return regionalNat
  }

  // Route tables, reused when the exact routes already exist or were just proposed.
  const proposed = new Map<string, DesignNode>()
  const tableFor = (routes: RouteEntry[]): { table: DesignNode; created: boolean } => {
    const key = JSON.stringify(routes)
    const known = proposed.get(key)
    if (known) return { table: known, created: false }
    const existing = index
      .children(vpc.id)
      .filter((n) => n.type === NET.routeTable)
      .find((t) => {
        const own = routesOf(t).filter((r) => r.target !== LOCAL)
        return JSON.stringify(own) === key
      })
    if (existing) return { table: existing, created: false }
    const name =
      goal === 'public'
        ? 'Public routes'
        : goal === 'private-egress'
          ? 'Private routes'
          : 'Isolated routes'
    const table = add(NET.routeTable, vpc, name, {
      main: false,
      routes: [{ destination: LOCAL, target: LOCAL }, ...routes],
    })
    proposed.set(key, table)
    out.summary.push(
      step('net.suggest.table', 'Add the route table "{{name}}" with {{routes}}.', {
        name,
        routes: routes.length
          ? routes
              .map((r) => `${r.destination} to ${r.target === LOCAL ? 'local' : 'the gateway'}`)
              .join(', ')
          : 'the local route only',
      }),
    )
    return { table, created: true }
  }

  const needsSg = new Map<string, DesignNode>()
  for (const subnet of subnets) {
    // A subnet that hosts a NAT gateway is the way out for the others: rewiring it for a
    // non-public goal would cut the NAT gateway off from the internet gateway.
    const hostsNat = index.children(subnet.id).some((n) => n.type === NET.nat)
    if (goal !== 'public' && hostsNat) {
      out.summary.push(
        step(
          'net.suggest.keeps-nat-subnet',
          'Keep {{subnet}} as it is: it hosts a NAT gateway, which needs the route to the internet gateway.',
          { subnet: subnet.name || 'subnet' },
        ),
      )
      continue
    }
    // Asked about a whole VPC, a public subnet already has its way out.
    if (
      goal === 'private-egress' &&
      target.type === NET.vpc &&
      subnetRoutesToInternetGateway(design, subnet.id)
    )
      continue
    const current = routeTableOf(design, subnet.id)
    const isPublic = subnetRoutesToInternetGateway(design, subnet.id)
    let routes: RouteEntry[] = []
    if (goal === 'public') {
      if (!isPublic) routes = [{ destination: '0.0.0.0/0', target: ensureIgw().id }]
    } else if (goal === 'private-egress') {
      const hasNat = effectiveRoutes(design, current.table, vpc).some(
        (r) => r.targetNode?.type === NET.nat,
      )
      if (isPublic || !hasNat) routes = [{ destination: '0.0.0.0/0', target: natFor(subnet).id }]
    }
    const satisfied =
      goal === 'public'
        ? isPublic
        : goal === 'private-egress'
          ? !isPublic && routes.length === 0
          : !isPublic && !effectiveRoutes(design, current.table, vpc).some((r) => !r.derived)

    if (!satisfied) {
      const { table } = tableFor(routes)
      for (const old of wirings(design, 'route-table-association')) {
        if (old.from.id === subnet.id) out.removeEdgeIds.push(old.edge.id)
      }
      link(subnet, table)
      out.summary.push(
        step('net.suggest.associate', 'Associate subnet {{subnet}} with that route table.', {
          subnet: subnet.name || 'subnet',
        }),
      )
    }
    const wantsPublicIp = goal === 'public'
    if ((bool(subnet, 'autoAssignPublicIp') ?? false) !== wantsPublicIp) {
      patch(subnet, { autoAssignPublicIp: wantsPublicIp })
      out.summary.push(
        step(
          wantsPublicIp ? 'net.suggest.auto-ip' : 'net.suggest.no-auto-ip',
          wantsPublicIp
            ? 'Turn on auto-assign public IPv4 for {{subnet}}: instances need a public address to use an internet gateway.'
            : 'Turn off auto-assign public IPv4 for {{subnet}}: a private subnet should not hand out public addresses.',
          { subnet: subnet.name || 'subnet' },
        ),
      )
    }
    for (const child of index.children(subnet.id)) {
      if (!takesSecurityGroup(child)) continue
      if (securityGroupsOf(design, child.id).length === 0) needsSg.set(child.id, child)
    }
  }

  if (needsSg.size > 0) {
    const open = goal === 'public'
    const sgName = open ? 'Web (HTTPS from anywhere)' : 'Internal (HTTPS from the VPC)'
    const source = open ? '0.0.0.0/0' : vpcCidr ? formatCidr(vpcCidr) : '10.0.0.0/8'
    const sg = add(NET.sg, vpc, sgName, {
      ...defaults.sg,
      description: open ? 'Allow HTTPS from the internet' : 'Allow HTTPS from inside the VPC',
      inbound: [{ protocol: 'tcp', fromPort: 443, toPort: 443, cidr: source }],
    })
    out.summary.push(
      step(
        'net.suggest.sg',
        'Add the security group "{{name}}": it allows HTTPS in from {{source}} and all traffic out.',
        { name: sgName, source },
      ),
    )
    for (const child of needsSg.values()) {
      out.edges.push({
        id: newId('edge'),
        source: child.id,
        target: sg.id,
        type: EDGE_TYPE.securityGroup,
        config: {},
      })
    }
  }

  if (
    out.nodes.length === 0 &&
    out.edges.length === 0 &&
    out.patches.length === 0 &&
    out.removeEdgeIds.length === 0
  ) {
    out.summary.push(
      step('net.suggest.nothing', 'Nothing to add: the wiring already matches this goal.'),
    )
  }
  return out
}

/** The design with a suggestion committed. Existing nodes and edges are untouched except for the config patches. */
export function applySuggestion(design: Design, suggestion: WiringSuggestion): Design {
  return {
    ...design,
    nodes: [
      ...design.nodes.map((n) => {
        const p = suggestion.patches.find((x) => x.nodeId === n.id)
        return p ? { ...n, config: { ...n.config, ...p.config } } : n
      }),
      ...suggestion.nodes,
    ],
    edges: [
      ...design.edges.filter((e) => !suggestion.removeEdgeIds.includes(e.id)),
      ...suggestion.edges,
    ],
  }
}
