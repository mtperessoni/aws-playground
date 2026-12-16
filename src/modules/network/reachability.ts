import { type DesignIndex, indexDesign } from '@/core/design/design'
import type { Design, DesignNode } from '@/core/design/schema'
import type { Hop, NetworkFacts, ReachResult } from '@/core/reachability'
import type { Explanation } from '@/core/rules/types'
import {
  type Cidr,
  cidrContains,
  cidrContainsIp,
  longestPrefixMatch,
  parseCidr,
  parseIp,
} from './cidr'
import {
  bool,
  ENDPOINT_SERVICE_OF_COMPONENT,
  INTERNET_COMPONENTS,
  INTERNET_ID,
  LOCAL,
  NET,
  sgRulesOf,
  str,
} from './config'
import {
  cidrOf,
  type EffectiveRoute,
  effectiveRoutes,
  internetGatewayOf,
  peeringBetween,
  peerings,
  routeTableOf,
  securityGroupsOf,
  subnetOf,
  subnetRoutesToInternetGateway,
  subnetsOfVpc,
  vpcOf,
} from './model'

/**
 * Reachability (REQ-002.5, REQ-002.7, REQ-002.10): "can A reach B?" answered hop by hop.
 *
 * Model (see TRD-002): a source security group must allow the traffic out, the subnet's route table
 * must send it somewhere that leads to the destination (local, internet gateway, NAT gateway,
 * gateway endpoint, peering connection), and a destination security group must allow it in. Return
 * traffic is allowed because security groups are stateful. Network ACLs are not modelled.
 *
 * Addresses are not drawn, so a node stands for its subnet: a CIDR rule matches when it covers the
 * whole subnet, and a security group reference matches when the other node uses that group. The
 * internet is the probe address 8.8.8.8.
 */

export interface ReachOptions {
  /** Destination port to test. Defaults to the port on a traffic edge from -> to, else any port (443 for AWS services). */
  port?: number
  protocol?: 'tcp' | 'udp' | 'icmp'
}

const PROBE_IP = parseIp('8.8.8.8') as number

const ex = (key: string, fallback: string, params?: Explanation['params']): Explanation => ({
  key,
  fallback,
  params,
})
const label = (n: DesignNode | undefined) => n?.name || n?.type || 'unknown'

type Ep =
  | { kind: 'vpc'; node: DesignNode; subnet: DesignNode; vpc: DesignNode }
  | { kind: 'internet'; node?: DesignNode }
  | { kind: 'service'; node: DesignNode; service?: string }

interface Ctx {
  design: Design
  index: DesignIndex
  port?: number
  protocol: 'tcp' | 'udp' | 'icmp'
}

class Trace {
  hops: Hop[] = []
  blocked?: Hop
  add(hop: Hop): boolean {
    this.hops.push(hop)
    if (!hop.ok) this.blocked = hop
    return hop.ok
  }
  result(): ReachResult {
    return { reachable: !this.blocked, hops: this.hops, blockedAt: this.blocked }
  }
}

const okHop = (nodeId: string, via: Hop['via'], note: Explanation): Hop => ({
  nodeId,
  via,
  ok: true,
  note,
})
const noHop = (nodeId: string, via: Hop['via'], note: Explanation): Hop => ({
  nodeId,
  via,
  ok: false,
  note,
})

// ---- endpoints ---------------------------------------------------------------------------------

type Resolved = { eps: Ep[] } | { error: Hop }

function resolve(ctx: Ctx, id: string): Resolved {
  if (id === INTERNET_ID) return { eps: [{ kind: 'internet' }] }
  const node = ctx.index.node(id)
  if (!node)
    return {
      error: noHop(
        id,
        undefined,
        ex('net.reach.missing', 'There is no node "{{id}}" in the design.', { id }),
      ),
    }
  if (INTERNET_COMPONENTS.includes(node.type)) return { eps: [{ kind: 'internet', node }] }
  if (
    node.type === NET.region ||
    node.type === NET.az ||
    node.type === NET.vpc ||
    node.type === NET.subnet ||
    node.type === NET.routeTable ||
    node.type === NET.igw ||
    node.type === NET.nat ||
    node.type === NET.sg ||
    node.type === NET.peering ||
    (node.type === NET.endpoint && str(node, 'type') !== 'interface')
  )
    return {
      error: noHop(
        id,
        undefined,
        ex(
          'net.reach.not-endpoint',
          '{{node}} ({{type}}) does not send or receive traffic by itself: ask about a resource inside a subnet.',
          { node: label(node), type: node.type },
        ),
      ),
    }
  const subnet = subnetOf(ctx.index, id)
  if (subnet) {
    const vpc = vpcOf(ctx.index, id)
    return vpc
      ? { eps: [{ kind: 'vpc', node, subnet, vpc }] }
      : {
          error: noHop(
            id,
            undefined,
            ex('net.reach.no-vpc', '{{node}} is not inside a VPC.', { node: label(node) }),
          ),
        }
  }
  const vpc = vpcOf(ctx.index, id)
  if (!vpc)
    return {
      eps: [
        { kind: 'service', node, service: ENDPOINT_SERVICE_OF_COMPONENT[node.type] ?? node.type },
      ],
    }
  // In a VPC but not in a subnet (for example a load balancer drawn at the VPC level): it can use any subnet it lists, else every subnet of the VPC.
  const listed = Array.isArray(node.config.subnetIds)
    ? node.config.subnetIds.filter((s): s is string => typeof s === 'string')
    : []
  const all = subnetsOfVpc(ctx.index, vpc.id)
  const subnets = listed.length ? all.filter((s) => listed.includes(s.id)) : all
  if (subnets.length === 0)
    return {
      error: noHop(
        id,
        undefined,
        ex(
          'net.reach.no-subnet',
          '{{node}} sits at the VPC level and the VPC has no subnet to route through.',
          { node: label(node) },
        ),
      ),
    }
  return { eps: subnets.map((subnet) => ({ kind: 'vpc' as const, node, subnet, vpc })) }
}

/** An address standing for an endpoint, for security group and route matching. */
function addressOf(ep: Ep): { ip: number; cidr?: Cidr } {
  if (ep.kind !== 'vpc') return { ip: PROBE_IP }
  const cidr = cidrOf(ep.subnet)
  return { ip: cidr ? cidr.network + 4 : 0, cidr: cidr ?? undefined }
}

// ---- security groups ---------------------------------------------------------------------------

function portMatches(
  rule: { protocol: string; fromPort: number; toPort: number },
  ctx: Ctx,
  port: number | undefined,
): boolean {
  if (rule.protocol === 'all') return true
  if (rule.protocol !== ctx.protocol) return false
  if (rule.protocol === 'icmp') return true
  return port === undefined || (rule.fromPort <= port && port <= rule.toPort)
}

function sgCheck(
  ctx: Ctx,
  trace: Trace,
  direction: 'inbound' | 'outbound',
  owner: DesignNode,
  peer: Ep,
  port: number | undefined,
): boolean {
  const attached = securityGroupsOf(ctx.design, owner.id)
  const addr = addressOf(peer)
  const peerSgs =
    peer.kind === 'internet' || !peer.node ? [] : securityGroupsOf(ctx.design, peer.node.id)
  const side = direction === 'outbound' ? 'out of' : 'into'
  const portText = port === undefined ? 'any port' : `port ${port}`

  if (attached.length === 0) {
    // No security group drawn: AWS applies the VPC's default group, which allows all outbound traffic and inbound traffic only from members of that same group.
    if (direction === 'outbound')
      return trace.add(
        okHop(
          owner.id,
          { kind: 'security-group', id: owner.id },
          ex(
            'net.reach.sg-out.default',
            '{{node}} has no security group drawn, so the default one applies and allows all outbound traffic.',
            { node: label(owner) },
          ),
        ),
      )
    const sameGroup =
      peer.kind === 'vpc' && peerSgs.length === 0 && peer.vpc.id === vpcOf(ctx.index, owner.id)?.id
    return trace.add(
      sameGroup
        ? okHop(
            owner.id,
            { kind: 'security-group', id: owner.id },
            ex(
              'net.reach.sg-in.default-peer',
              'Both use the default security group, which allows traffic between its members.',
            ),
          )
        : noHop(
            owner.id,
            { kind: 'security-group', id: owner.id },
            ex(
              'net.reach.sg-in.default',
              'security group: {{node}} has no security group drawn, so the default one applies and allows no inbound traffic from other groups.',
              { node: label(owner) },
            ),
          ),
    )
  }

  for (const sg of attached) {
    for (const r of sgRulesOf(sg, direction)) {
      if (!portMatches(r, ctx, port)) continue
      let peerMatches = false
      if (r.cidr) {
        const c = parseCidr(r.cidr)
        peerMatches = !!c && (addr.cidr ? cidrContains(c, addr.cidr) : cidrContainsIp(c, addr.ip))
      } else if (r.securityGroupId) {
        peerMatches = peerSgs.some((s) => s.id === r.securityGroupId)
      }
      if (peerMatches)
        return trace.add(
          okHop(
            sg.id,
            { kind: 'security-group', id: sg.id },
            ex(
              `net.reach.sg-${direction}.ok`,
              '{{sg}} allows {{portText}} {{side}} {{node}} ({{source}}).',
              {
                sg: label(sg),
                portText,
                side,
                node: label(owner),
                source: r.cidr ?? label(ctx.index.node(r.securityGroupId ?? '')),
              },
            ),
          ),
        )
    }
  }
  const first = attached[0] as DesignNode
  return trace.add(
    noHop(
      first.id,
      { kind: 'security-group', id: first.id },
      direction === 'inbound'
        ? ex(
            'net.reach.sg-inbound.blocked',
            'security group: no inbound rule of {{sgs}} allows {{portText}} from this source. Security groups allow nothing that is not listed.',
            { sgs: attached.map(label).join(', '), portText },
          )
        : ex(
            'net.reach.sg-outbound.blocked',
            'security group: no outbound rule of {{sgs}} allows {{portText}} to this destination.',
            { sgs: attached.map(label).join(', '), portText },
          ),
    ),
  )
}

// ---- routing -----------------------------------------------------------------------------------

interface Lookup {
  table?: DesignNode
  tableId: string
  routes: EffectiveRoute[]
}

function lookupTable(ctx: Ctx, subnet: DesignNode, vpc: DesignNode): Lookup {
  const { table } = routeTableOf(ctx.design, subnet.id)
  return { table, tableId: table?.id ?? subnet.id, routes: effectiveRoutes(ctx.design, table, vpc) }
}

function bestRoute(routes: EffectiveRoute[], ip: number): EffectiveRoute | undefined {
  const withCidr = routes.flatMap((r) => (r.cidr ? [{ cidr: r.cidr, r }] : []))
  return longestPrefixMatch(withCidr, ip)?.r
}

const routeVia = (l: Lookup): Hop['via'] => ({ kind: 'route', id: l.tableId })
const tableName = (l: Lookup, subnet: DesignNode) =>
  l.table ? label(l.table) : `the implicit main route table of ${label(subnet)}`

function hasPublicAddress(node: DesignNode, subnet: DesignNode): boolean | undefined {
  if (node.type === 'ec2') {
    // An Elastic IP or an explicit public address always counts; otherwise the launch setting
    // (the instance's own, else the subnet's auto-assign) decides.
    if (bool(node, 'elasticIp') || bool(node, 'publicIp')) return true
    return bool(node, 'associatePublicIp') ?? bool(subnet, 'autoAssignPublicIp') ?? false
  }
  if (node.type === 'rds') return bool(node, 'publiclyAccessible') ?? false
  return undefined
}

/** From a subnet towards the internet: route table, NAT gateway or internet gateway. */
function egressToInternet(ctx: Ctx, trace: Trace, src: Extract<Ep, { kind: 'vpc' }>): boolean {
  const l = lookupTable(ctx, src.subnet, src.vpc)
  const route = bestRoute(l.routes, PROBE_IP)
  if (!route || route.target === LOCAL)
    return trace.add(
      noHop(
        l.tableId,
        routeVia(l),
        ex(
          'net.reach.no-internet-route',
          'route table: no route to a NAT or internet gateway. {{table}} only has routes inside the VPC, so traffic for the internet has nowhere to go.',
          { table: tableName(l, src.subnet) },
        ),
      ),
    )
  const target = route.targetNode
  if (!target)
    return trace.add(
      noHop(
        l.tableId,
        routeVia(l),
        ex(
          'net.reach.blackhole',
          'route table: the route to {{destination}} points at a gateway that no longer exists (a blackhole), so the traffic is dropped.',
          { destination: route.destination },
        ),
      ),
    )
  if (vpcOf(ctx.index, target.id)?.id !== src.vpc.id)
    return trace.add(
      noHop(
        l.tableId,
        routeVia(l),
        ex(
          'net.reach.target-other-vpc',
          'route table: {{target}} belongs to another VPC, so it cannot carry this traffic.',
          { target: label(target) },
        ),
      ),
    )
  trace.add(
    okHop(
      l.tableId,
      routeVia(l),
      ex('net.reach.route-ok', '{{table}} sends {{destination}} to {{target}}.', {
        table: tableName(l, src.subnet),
        destination: route.destination,
        target: label(target),
      }),
    ),
  )

  if (target.type === NET.igw) return throughIgw(trace, src, target)
  if (target.type === NET.nat) {
    const natMode = str(target, 'mode') === 'regional' ? 'regional' : 'zonal'
    if (natMode === 'zonal' && bool(target, 'elasticIp') === false)
      return trace.add(
        noHop(
          target.id,
          { kind: 'gateway', id: target.id },
          ex(
            'net.reach.nat-no-eip',
            'NAT gateway: {{nat}} has no Elastic IP, so it cannot reach the internet.',
            { nat: label(target) },
          ),
        ),
      )
    trace.add(
      okHop(
        target.id,
        { kind: 'gateway', id: target.id },
        ex('net.reach.nat-ok', '{{nat}} translates the private address and forwards the traffic.', {
          nat: label(target),
        }),
      ),
    )
    const igw = internetGatewayOf(ctx.index, src.vpc.id)
    if (natMode === 'zonal') {
      const natSubnet = subnetOf(ctx.index, target.id)
      if (!natSubnet)
        return trace.add(
          noHop(
            target.id,
            { kind: 'gateway', id: target.id },
            ex(
              'net.reach.nat-no-subnet',
              'NAT gateway: the zonal NAT gateway {{nat}} is not in a subnet.',
              { nat: label(target) },
            ),
          ),
        )
      const nl = lookupTable(ctx, natSubnet, src.vpc)
      const nr = bestRoute(nl.routes, PROBE_IP)
      if (nr?.targetNode?.type !== NET.igw)
        return trace.add(
          noHop(
            nl.tableId,
            routeVia(nl),
            ex(
              'net.reach.nat-subnet-no-igw',
              'route table: the subnet of NAT gateway {{nat}} has no route to an internet gateway, so the NAT gateway cannot send anything out. A NAT gateway belongs in a public subnet.',
              { nat: label(target) },
            ),
          ),
        )
      trace.add(
        okHop(
          nl.tableId,
          routeVia(nl),
          ex('net.reach.route-ok', '{{table}} sends {{destination}} to {{target}}.', {
            table: tableName(nl, natSubnet),
            destination: nr.destination,
            target: label(nr.targetNode),
          }),
        ),
      )
      return throughIgw(trace, src, nr.targetNode, false)
    }
    if (!igw)
      return trace.add(
        noHop(
          src.vpc.id,
          undefined,
          ex(
            'net.reach.regional-nat-no-igw',
            'internet gateway: the regional NAT gateway needs an internet gateway attached to {{vpc}}.',
            { vpc: label(src.vpc) },
          ),
        ),
      )
    return throughIgw(trace, src, igw, false)
  }
  return trace.add(
    noHop(
      l.tableId,
      routeVia(l),
      ex(
        'net.reach.target-not-internet',
        'route table: {{target}} ({{type}}) does not lead to the internet.',
        { target: label(target), type: target.type },
      ),
    ),
  )
}

/** The internet gateway hop. `needsPublicIp`: direct routes need the instance to hold a public address, NAT-translated ones do not. */
function throughIgw(
  trace: Trace,
  src: Extract<Ep, { kind: 'vpc' }>,
  igw: DesignNode,
  needsPublicIp = true,
): boolean {
  if (needsPublicIp && hasPublicAddress(src.node, src.subnet) === false)
    return trace.add(
      noHop(
        src.node.id,
        undefined,
        ex(
          'net.reach.no-public-ip',
          'public address: {{node}} has no public IPv4 address or Elastic IP. The internet gateway only translates traffic of instances that have one, even in a public subnet.',
          { node: label(src.node) },
        ),
      ),
    )
  return trace.add(
    okHop(
      igw.id,
      { kind: 'gateway', id: igw.id },
      ex('net.reach.igw-ok', '{{igw}} carries the traffic to the internet.', { igw: label(igw) }),
    ),
  )
}

// ---- the paths ---------------------------------------------------------------------------------

function portFor(ctx: Ctx, from: Ep, to: Ep): number | undefined {
  if (ctx.port !== undefined) return ctx.port
  if (from.node && to.node) {
    const edge = ctx.design.edges.find(
      (e) =>
        e.source === from.node?.id && e.target === to.node?.id && typeof e.config.port === 'number',
    )
    if (edge) return edge.config.port as number
  }
  return to.kind === 'service' ? 443 : undefined
}

function vpcToVpc(
  ctx: Ctx,
  trace: Trace,
  src: Extract<Ep, { kind: 'vpc' }>,
  dst: Extract<Ep, { kind: 'vpc' }>,
  port: number | undefined,
): ReachResult {
  if (!sgCheck(ctx, trace, 'outbound', src.node, dst, port)) return trace.result()
  const dcidr = addressOf(dst)
  const l = lookupTable(ctx, src.subnet, src.vpc)
  const route = bestRoute(l.routes, dcidr.ip)

  if (src.vpc.id === dst.vpc.id) {
    if (route?.target !== LOCAL) {
      trace.add(
        noHop(
          l.tableId,
          routeVia(l),
          ex(
            'net.reach.not-local',
            'route table: {{table}} sends traffic for {{subnet}} somewhere other than the VPC, so it does not arrive.',
            { table: tableName(l, src.subnet), subnet: label(dst.subnet) },
          ),
        ),
      )
      return trace.result()
    }
    trace.add(
      okHop(
        l.tableId,
        routeVia(l),
        ex('net.reach.local-ok', 'The local route of {{table}} keeps traffic inside the VPC.', {
          table: tableName(l, src.subnet),
        }),
      ),
    )
  } else {
    if (!route || route.target === LOCAL) {
      trace.add(
        noHop(
          l.tableId,
          routeVia(l),
          ex(
            'net.reach.no-peer-route',
            'route table: {{table}} has no route to {{vpc}} ({{cidr}}). Add a route for that range to the peering connection.',
            {
              table: tableName(l, src.subnet),
              vpc: label(dst.vpc),
              cidr: str(dst.vpc, 'cidr') ?? '?',
            },
          ),
        ),
      )
      return trace.result()
    }
    const target = route.targetNode
    if (!target || target.type !== NET.peering) {
      trace.add(
        noHop(
          l.tableId,
          routeVia(l),
          ex(
            'net.reach.route-not-peering',
            'route table: the route to {{destination}} leads to {{target}}, not to a peering connection with {{vpc}}. Gateways cannot deliver to the private addresses of another VPC.',
            {
              destination: route.destination,
              target: target ? label(target) : 'nothing',
              vpc: label(dst.vpc),
            },
          ),
        ),
      )
      return trace.result()
    }
    const direct = peeringBetween(ctx.design, src.vpc.id, dst.vpc.id)
    if (direct?.id !== target.id) {
      const linked =
        peerings(ctx.design)
          .find((p) => p.node.id === target.id)
          ?.vpcs.filter((v) => v.id !== src.vpc.id) ?? []
      trace.add(
        noHop(
          target.id,
          { kind: 'peering', id: target.id },
          ex(
            'net.reach.transitive',
            'VPC peering is not transitive: {{peering}} connects {{from}} to {{linked}}, not to {{to}}. Peer {{from}} with {{to}} directly.',
            {
              peering: label(target),
              from: label(src.vpc),
              linked: linked.map(label).join(', ') || 'nothing',
              to: label(dst.vpc),
            },
          ),
        ),
      )
      return trace.result()
    }
    const a = cidrOf(src.vpc)
    const b = cidrOf(dst.vpc)
    if (a && b && a.network <= b.last && b.network <= a.last) {
      trace.add(
        noHop(
          target.id,
          { kind: 'peering', id: target.id },
          ex(
            'net.reach.peering-overlap',
            'VPC peering: the CIDRs of {{a}} and {{b}} overlap, so AWS cannot create this connection.',
            { a: label(src.vpc), b: label(dst.vpc) },
          ),
        ),
      )
      return trace.result()
    }
    trace.add(
      okHop(
        l.tableId,
        routeVia(l),
        ex('net.reach.route-ok', '{{table}} sends {{destination}} to {{target}}.', {
          table: tableName(l, src.subnet),
          destination: route.destination,
          target: label(target),
        }),
      ),
    )
    trace.add(
      okHop(
        target.id,
        { kind: 'peering', id: target.id },
        ex('net.reach.peering-ok', '{{peering}} carries the traffic to {{vpc}}.', {
          peering: label(target),
          vpc: label(dst.vpc),
        }),
      ),
    )
    // The destination VPC needs a route back to the source VPC through the same connection.
    const back = lookupTable(ctx, dst.subnet, dst.vpc)
    const backRoute = bestRoute(back.routes, addressOf(src).ip)
    if (backRoute?.target !== target.id) {
      trace.add(
        noHop(
          back.tableId,
          routeVia(back),
          ex(
            'net.reach.no-return-route',
            'route table: {{table}} in {{vpc}} has no route back to {{source}} through {{peering}}, so replies are lost. Both VPCs need a route to the other.',
            {
              table: tableName(back, dst.subnet),
              vpc: label(dst.vpc),
              source: label(src.vpc),
              peering: label(target),
            },
          ),
        ),
      )
      return trace.result()
    }
    trace.add(
      okHop(
        back.tableId,
        routeVia(back),
        ex('net.reach.return-route-ok', '{{table}} routes replies back through {{peering}}.', {
          table: tableName(back, dst.subnet),
          peering: label(target),
        }),
      ),
    )
  }
  sgCheck(ctx, trace, 'inbound', dst.node, src, port)
  return trace.result()
}

function vpcToInternet(
  ctx: Ctx,
  trace: Trace,
  src: Extract<Ep, { kind: 'vpc' }>,
  dst: Ep,
  port: number | undefined,
): ReachResult {
  if (!sgCheck(ctx, trace, 'outbound', src.node, dst, port)) return trace.result()
  if (!egressToInternet(ctx, trace, src)) return trace.result()
  trace.add(
    okHop(
      dst.node?.id ?? INTERNET_ID,
      undefined,
      ex(
        'net.reach.arrived',
        'The traffic leaves AWS and arrives. Replies are allowed back because security groups are stateful.',
      ),
    ),
  )
  return trace.result()
}

function internetToVpc(
  ctx: Ctx,
  trace: Trace,
  src: Ep,
  dst: Extract<Ep, { kind: 'vpc' }>,
  port: number | undefined,
): ReachResult {
  trace.add(
    okHop(
      src.node?.id ?? INTERNET_ID,
      undefined,
      ex('net.reach.origin-internet', 'The request starts on the internet.'),
    ),
  )
  const igw = internetGatewayOf(ctx.index, dst.vpc.id)
  if (!igw) {
    trace.add(
      noHop(
        dst.vpc.id,
        undefined,
        ex(
          'net.reach.no-igw',
          'internet gateway: {{vpc}} has no internet gateway, so nothing from the internet can enter it.',
          { vpc: label(dst.vpc) },
        ),
      ),
    )
    return trace.result()
  }
  trace.add(
    okHop(
      igw.id,
      { kind: 'gateway', id: igw.id },
      ex('net.reach.igw-in', '{{igw}} accepts traffic for addresses of {{vpc}}.', {
        igw: label(igw),
        vpc: label(dst.vpc),
      }),
    ),
  )
  const l = lookupTable(ctx, dst.subnet, dst.vpc)
  // Replies go to a public address, so the best route for it must be the internet gateway: a
  // default route to a NAT gateway with only a narrow internet gateway route is not enough.
  if (bestRoute(l.routes, PROBE_IP)?.targetNode?.type !== NET.igw) {
    trace.add(
      noHop(
        l.tableId,
        routeVia(l),
        ex(
          'net.reach.private-subnet',
          'route table: {{subnet}} is a private subnet (its route table {{table}} does not send internet traffic to an internet gateway), so it is not reachable from the internet. A NAT gateway only serves outbound traffic.',
          { subnet: label(dst.subnet), table: tableName(l, dst.subnet) },
        ),
      ),
    )
    return trace.result()
  }
  trace.add(
    okHop(
      l.tableId,
      routeVia(l),
      ex(
        'net.reach.public-subnet',
        '{{subnet}} is a public subnet: its route table sends traffic to an internet gateway.',
        { subnet: label(dst.subnet) },
      ),
    ),
  )
  if (hasPublicAddress(dst.node, dst.subnet) === false) {
    trace.add(
      noHop(
        dst.node.id,
        undefined,
        ex(
          'net.reach.no-public-ip',
          'public address: {{node}} has no public IPv4 address or Elastic IP. The internet gateway only translates traffic of instances that have one, even in a public subnet.',
          { node: label(dst.node) },
        ),
      ),
    )
    return trace.result()
  }
  sgCheck(ctx, trace, 'inbound', dst.node, src, port)
  return trace.result()
}

function vpcToService(
  ctx: Ctx,
  src: Extract<Ep, { kind: 'vpc' }>,
  dst: Extract<Ep, { kind: 'service' }>,
  port: number | undefined,
): ReachResult {
  const service = dst.service ?? dst.node.type
  const l = lookupTable(ctx, src.subnet, src.vpc)
  const start = (): Trace => {
    const t = new Trace()
    t.add(
      okHop(
        src.node.id,
        undefined,
        ex('net.reach.origin', 'The request starts at {{node}}.', { node: label(src.node) }),
      ),
    )
    return t
  }
  const failures: ReachResult[] = []

  // 1. A gateway endpoint for this service associated with the subnet's route table.
  const pl = l.routes.find(
    (r) => r.destination === `pl:${service}` && r.derived && r.targetNode?.type === NET.endpoint,
  )
  if (pl?.targetNode) {
    const t1 = start()
    if (sgCheck(ctx, t1, 'outbound', src.node, dst, port)) {
      t1.add(
        okHop(
          l.tableId,
          routeVia(l),
          ex(
            'net.reach.endpoint-route',
            '{{table}} has the {{service}} endpoint route, so traffic for {{service}} stays inside AWS.',
            { table: tableName(l, src.subnet), service },
          ),
        ),
      )
      t1.add(
        okHop(
          pl.targetNode.id,
          { kind: 'endpoint', id: pl.targetNode.id },
          ex(
            'net.reach.endpoint-ok',
            '{{endpoint}} carries the traffic to {{service}} without an internet gateway or NAT.',
            { endpoint: label(pl.targetNode), service },
          ),
        ),
      )
      return t1.result()
    }
    failures.push(t1.result())
  }

  // 2. An interface endpoint for this service in the VPC, when private DNS points the service name at it.
  const dnsOn =
    bool(src.vpc, 'enableDnsSupport') !== false && bool(src.vpc, 'enableDnsHostnames') !== false
  const iface = ctx.index
    .nodesOfType(NET.endpoint)
    .find(
      (e) =>
        str(e, 'type') === 'interface' &&
        str(e, 'service') === service &&
        bool(e, 'privateDns') !== false &&
        dnsOn &&
        vpcOf(ctx.index, e.id)?.id === src.vpc.id,
    )
  const esub = iface && subnetOf(ctx.index, iface.id)
  if (iface && esub) {
    const t2 = start()
    const endpointEp: Ep = { kind: 'vpc', node: iface, subnet: esub, vpc: src.vpc }
    if (sgCheck(ctx, t2, 'outbound', src.node, endpointEp, port)) {
      t2.add(
        okHop(
          l.tableId,
          routeVia(l),
          ex('net.reach.local-ok', 'The local route of {{table}} keeps traffic inside the VPC.', {
            table: tableName(l, src.subnet),
          }),
        ),
      )
      t2.add(
        okHop(
          iface.id,
          { kind: 'endpoint', id: iface.id },
          ex(
            'net.reach.interface-endpoint',
            '{{endpoint}} is a network interface in {{subnet}} that connects to {{service}} privately.',
            { endpoint: label(iface), subnet: label(esub), service },
          ),
        ),
      )
      if (sgCheck(ctx, t2, 'inbound', iface, src, port)) return t2.result()
    }
    failures.push(t2.result())
  }

  // 3. The public service address through a NAT or internet gateway.
  const t3 = start()
  if (sgCheck(ctx, t3, 'outbound', src.node, dst, port) && egressToInternet(ctx, t3, src)) {
    t3.add(
      okHop(
        dst.node.id,
        undefined,
        ex('net.reach.arrived-service', 'The traffic reaches the public endpoint of {{service}}.', {
          service,
        }),
      ),
    )
    return t3.result()
  }
  return failures[0] ?? t3.result()
}

function serviceToVpc(
  ctx: Ctx,
  src: Ep,
  dst: Extract<Ep, { kind: 'vpc' }>,
  port: number | undefined,
): ReachResult {
  return internetToVpc(ctx, new Trace(), src, dst, port)
}

function trace(ctx: Ctx, from: Ep, to: Ep): ReachResult {
  const t = new Trace()
  const port = portFor(ctx, from, to)
  if (from.node && to.node && from.node.id === to.node.id) {
    t.add(
      okHop(
        from.node.id,
        undefined,
        ex('net.reach.same-node', 'The source and destination are the same node.'),
      ),
    )
    return t.result()
  }
  if (from.kind === 'vpc' && to.kind === 'vpc') {
    t.add(
      okHop(
        from.node.id,
        undefined,
        ex('net.reach.origin', 'The request starts at {{node}}.', { node: label(from.node) }),
      ),
    )
    return vpcToVpc(ctx, t, from, to, port)
  }
  if (from.kind === 'vpc' && to.kind === 'internet') {
    t.add(
      okHop(
        from.node.id,
        undefined,
        ex('net.reach.origin', 'The request starts at {{node}}.', { node: label(from.node) }),
      ),
    )
    return vpcToInternet(ctx, t, from, to, port)
  }
  if (from.kind === 'vpc' && to.kind === 'service') return vpcToService(ctx, from, to, port)
  if (to.kind === 'vpc') return serviceToVpc(ctx, from, to, port)
  t.add(
    okHop(
      from.node?.id ?? INTERNET_ID,
      undefined,
      ex(
        'net.reach.outside',
        'Both sides are outside any VPC and reach each other over public addresses.',
      ),
    ),
  )
  t.add(
    okHop(
      to.node?.id ?? INTERNET_ID,
      undefined,
      ex(
        'net.reach.arrived',
        'The traffic leaves AWS and arrives. Replies are allowed back because security groups are stateful.',
      ),
    ),
  )
  return t.result()
}

/**
 * Can traffic get from `fromId` to `toId`? `toId`/`fromId` may be `'internet'` (see `INTERNET_ID`)
 * or a `clients`/`backend` node. Returns every hop up to and including the first blocking one.
 */
export function canReach(
  design: Design,
  fromId: string,
  toId: string,
  opts: ReachOptions = {},
): ReachResult {
  const ctx: Ctx = {
    design,
    index: indexDesign(design),
    port: opts.port,
    protocol: opts.protocol ?? 'tcp',
  }
  const src = resolve(ctx, fromId)
  if ('error' in src) return { reachable: false, hops: [src.error], blockedAt: src.error }
  const dst = resolve(ctx, toId)
  if ('error' in dst) return { reachable: false, hops: [dst.error], blockedAt: dst.error }
  let best: ReachResult | undefined
  for (const s of src.eps) {
    for (const d of dst.eps) {
      const r = trace(ctx, s, d)
      if (r.reachable) return r
      best ??= r
    }
  }
  return best as ReachResult
}

/** A subnet is public when its route table holds any route to an internet gateway (REQ-002.5). */
export function isPublicSubnet(design: Design, subnetId: string): boolean {
  const node = indexDesign(design).node(subnetId)
  return node?.type === NET.subnet && subnetRoutesToInternetGateway(design, subnetId)
}

const facts: Partial<NetworkFacts> = { canReach, isPublicSubnet }
export default facts
