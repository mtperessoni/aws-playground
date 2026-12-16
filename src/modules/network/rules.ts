import type { DesignIndex } from '@/core/design/design'
import type { Design, DesignNode } from '@/core/design/schema'
import type { Explanation, LessonRef, Rule, Violation } from '@/core/rules/types'
import {
  type Cidr,
  cidrContains,
  cidrOverlaps,
  formatCidr,
  isRfc1918,
  MAX_PREFIX,
  MIN_PREFIX,
  parseCidr,
  reservedRangeHit,
} from './cidr'
import {
  bool,
  GATEWAY_ENDPOINT_SERVICES,
  INTERNET_COMPONENTS,
  LOCAL,
  NET,
  routesOf,
  sgRulesOf,
  str,
} from './config'
import {
  cidrOf,
  effectiveRoutes,
  peerings,
  routeTableOf,
  securityGroupsOf,
  subnetRoutesToInternetGateway,
  vpcOf,
  type Wiring,
  wirings,
  zoneOf,
} from './model'

const DOC = 'https://docs.aws.amazon.com'
const URL = {
  vpcCidr: `${DOC}/vpc/latest/userguide/vpc-cidr-blocks.html`,
  subnets: `${DOC}/vpc/latest/userguide/configure-subnets.html`,
  subnetSizing: `${DOC}/vpc/latest/userguide/subnet-sizing.html`,
  igw: `${DOC}/vpc/latest/userguide/VPC_Internet_Gateway.html`,
  quotas: `${DOC}/vpc/latest/userguide/amazon-vpc-limits.html`,
  nat: `${DOC}/vpc/latest/userguide/vpc-nat-gateway.html`,
  natBasics: `${DOC}/vpc/latest/userguide/nat-gateway-basics.html`,
  natRegional: `${DOC}/vpc/latest/userguide/nat-gateways-regional.html`,
  gatewayEndpoints: `${DOC}/vpc/latest/privatelink/gateway-endpoints.html`,
  interfaceEndpoints: `${DOC}/vpc/latest/privatelink/create-interface-endpoint.html`,
  peering: `${DOC}/vpc/latest/peering/vpc-peering-basics.html`,
  routeTables: `${DOC}/vpc/latest/userguide/VPC_Route_Tables.html`,
  subnetRouteTables: `${DOC}/vpc/latest/userguide/subnet-route-tables.html`,
  securityGroups: `${DOC}/vpc/latest/userguide/vpc-security-groups.html`,
  securityGroupRules: `${DOC}/vpc/latest/userguide/security-group-rules.html`,
}

const ex = (key: string, fallback: string, params?: Explanation['params']): Explanation => ({
  key,
  fallback,
  params,
})
const lesson = (
  lessonId: string,
  section: LessonRef['section'] = 'common-mistakes',
): LessonRef => ({
  lessonId,
  section,
})
const label = (n: DesignNode) => n.name || n.type

type Eval = (ctx: { design: Design; index: DesignIndex }) => Violation[]
const rule = (r: Rule): Rule => r

/** One violation for each node of `type` whose parent is not one of `allowed`. */
function placement(
  type: string,
  allowed: readonly (string | null)[],
  what: (n: DesignNode, parentType: string | null) => Explanation,
  why: Explanation,
): Eval {
  return ({ index }) =>
    index.nodesOfType(type).flatMap((n) => {
      const parentType = index.parent(n.id)?.type ?? null
      return allowed.includes(parentType)
        ? []
        : [{ nodeIds: [n.id], what: what(n, parentType), why }]
    })
}

const where = (t: string | null) => (t ? `a ${t}` : 'the bare canvas')

// ---- REQ-002.1 / REQ-002.2: the containers -----------------------------------------------------

const regionPlacement = rule({
  id: 'net.region.placement',
  title: 'A Region sits at the top level',
  severity: 'block',
  docUrl: URL.vpcCidr,
  req: 'REQ-002.2',
  lesson: lesson('region', 'how-it-works'),
  evaluate: placement(
    NET.region,
    [null],
    (_n, p) =>
      ex(
        'net.region.placement.what',
        'A Region cannot be placed inside {{parent}}: Regions are the top level.',
        { parent: where(p) },
      ),
    ex(
      'net.region.placement.why',
      'A Region is a geographic area that holds Availability Zones and VPCs; nothing in AWS contains a Region.',
    ),
  ),
})

const azPlacement = rule({
  id: 'net.az.placement',
  title: 'An Availability Zone sits inside a VPC',
  severity: 'block',
  docUrl: URL.subnets,
  req: 'REQ-002.2',
  lesson: lesson('az', 'how-it-works'),
  evaluate: placement(
    NET.az,
    [NET.vpc],
    (_n, p) =>
      ex('net.az.placement.what', 'An Availability Zone belongs inside a VPC, not {{parent}}.', {
        parent: where(p),
      }),
    ex(
      'net.az.placement.why',
      'An AZ is drawn inside a VPC to show which zone each subnet of that VPC lives in; a VPC spans the AZs of one Region.',
    ),
  ),
})

const vpcPlacement = rule({
  id: 'net.vpc.placement',
  title: 'A VPC lives in a Region',
  severity: 'block',
  docUrl: URL.vpcCidr,
  req: 'REQ-002.1',
  lesson: lesson('vpc', 'how-it-works'),
  evaluate: placement(
    NET.vpc,
    [NET.region],
    (_n, p) =>
      ex('net.vpc.placement.what', 'A VPC must be created inside a Region, not {{parent}}.', {
        parent: where(p),
      }),
    ex(
      'net.vpc.placement.why',
      'A VPC is a regional resource: it exists in exactly one Region and spans every AZ of that Region.',
    ),
  ),
})

function vpcCidrState(n: DesignNode): { cidr?: Cidr; text: string } {
  const text = str(n, 'cidr') ?? ''
  return { cidr: parseCidr(text) ?? undefined, text }
}

const vpcCidrValid = rule({
  id: 'net.vpc.cidr-size',
  title: 'A VPC CIDR is valid and between /16 and /28',
  severity: 'block',
  docUrl: URL.vpcCidr,
  req: 'REQ-002.1',
  lesson: lesson('vpc', 'limits-and-quotas'),
  evaluate: ({ index }) =>
    index.nodesOfType(NET.vpc).flatMap((n): Violation[] => {
      const { cidr, text } = vpcCidrState(n)
      if (!cidr)
        return [
          {
            nodeIds: [n.id],
            discriminator: 'syntax',
            what: ex(
              'net.vpc.cidr-size.syntax',
              '"{{cidr}}" is not an IPv4 CIDR block such as 10.0.0.0/16.',
              { cidr: text },
            ),
            why: ex(
              'net.vpc.cidr-size.why',
              'AWS needs an IPv4 CIDR block with a /16 to /28 netmask: /16 gives 65,536 addresses and /28 gives 16.',
            ),
          },
        ]
      if (cidr.prefix < MIN_PREFIX || cidr.prefix > MAX_PREFIX)
        return [
          {
            nodeIds: [n.id],
            discriminator: 'size',
            what: ex(
              'net.vpc.cidr-size.what',
              'A VPC CIDR of /{{prefix}} is outside the allowed /16 to /28.',
              { prefix: cidr.prefix },
            ),
            why: ex(
              'net.vpc.cidr-size.why',
              'AWS needs an IPv4 CIDR block with a /16 to /28 netmask: /16 gives 65,536 addresses and /28 gives 16.',
            ),
          },
        ]
      return []
    }),
})

const vpcCidrReserved = rule({
  id: 'net.vpc.cidr-reserved',
  title: 'A VPC CIDR avoids the ranges AWS reserves',
  severity: 'block',
  docUrl: URL.vpcCidr,
  req: 'REQ-002.1',
  lesson: lesson('vpc', 'common-mistakes'),
  evaluate: ({ index }) =>
    index.nodesOfType(NET.vpc).flatMap((n): Violation[] => {
      const { cidr, text } = vpcCidrState(n)
      const hit = cidr && reservedRangeHit(cidr)
      if (!hit) return []
      return [
        {
          nodeIds: [n.id],
          what: ex(
            'net.vpc.cidr-reserved.what',
            '{{cidr}} falls inside {{range}} ({{label}}), which a VPC cannot use.',
            { cidr: text, range: hit.cidr, label: hit.label },
          ),
          why: ex(
            'net.vpc.cidr-reserved.why',
            'These ranges have a special meaning on every network (this-network, loopback, link-local, multicast), so AWS refuses them for a VPC.',
          ),
        },
      ]
    }),
})

const vpcCidrAdvice = rule({
  id: 'net.vpc.cidr-advice',
  title: 'A VPC CIDR uses a private range and avoids 172.17.0.0/16',
  severity: 'warn',
  docUrl: URL.vpcCidr,
  req: 'REQ-002.1',
  lesson: lesson('vpc', 'common-mistakes'),
  evaluate: ({ index }) => {
    const docker = parseCidr('172.17.0.0/16') as Cidr
    return index.nodesOfType(NET.vpc).flatMap((n): Violation[] => {
      const { cidr, text } = vpcCidrState(n)
      if (!cidr || reservedRangeHit(cidr)) return []
      if (cidrOverlaps(cidr, docker))
        return [
          {
            nodeIds: [n.id],
            discriminator: 'docker',
            what: ex(
              'net.vpc.cidr-advice.docker',
              '{{cidr}} overlaps 172.17.0.0/16, a range AWS tools such as Cloud9 and SageMaker use.',
              { cidr: text },
            ),
            why: ex(
              'net.vpc.cidr-advice.docker.why',
              'Some AWS services use 172.17.0.0/16 inside their own containers, so a VPC on that range can hit address conflicts. AWS advises against it.',
            ),
          },
        ]
      if (!isRfc1918(cidr))
        return [
          {
            nodeIds: [n.id],
            discriminator: 'public-range',
            what: ex(
              'net.vpc.cidr-advice.public',
              '{{cidr}} is outside the private RFC 1918 ranges (10/8, 172.16/12, 192.168/16).',
              { cidr: formatCidr(cidr) },
            ),
            why: ex(
              'net.vpc.cidr-advice.public.why',
              'AWS allows a publicly routable CIDR, but recommends RFC 1918 ranges: a public range can clash with real internet addresses you need to reach.',
            ),
          },
        ]
      return []
    })
  },
})

// ---- REQ-002.2 / REQ-002.11: subnets -----------------------------------------------------------

const subnetPlacement = rule({
  id: 'net.subnet.placement',
  title: 'A subnet sits in exactly one AZ of its VPC',
  severity: 'block',
  docUrl: URL.subnets,
  req: 'REQ-002.2',
  lesson: lesson('subnet', 'how-it-works'),
  evaluate: placement(
    NET.subnet,
    [NET.az],
    (_n, p) =>
      ex(
        'net.subnet.placement.what',
        'A subnet must be created inside an Availability Zone of a VPC, not {{parent}}.',
        { parent: where(p) },
      ),
    ex(
      'net.subnet.placement.why',
      'A subnet lives entirely in one Availability Zone and cannot span zones: that is how AWS keeps a zone failure from taking the subnet down with it.',
    ),
  ),
})

const subnetCidrSize = rule({
  id: 'net.subnet.cidr-size',
  title: 'A subnet CIDR is valid and between /16 and /28',
  severity: 'block',
  docUrl: URL.subnetSizing,
  req: 'REQ-002.11',
  lesson: lesson('subnet', 'limits-and-quotas'),
  evaluate: ({ index }) =>
    index.nodesOfType(NET.subnet).flatMap((n): Violation[] => {
      const text = str(n, 'cidr') ?? ''
      const cidr = parseCidr(text)
      const why = ex(
        'net.subnet.cidr-size.why',
        'A subnet takes a /16 to /28 block. AWS keeps five addresses of every block for itself, so a /28 leaves 11 usable.',
      )
      if (!cidr)
        return [
          {
            nodeIds: [n.id],
            discriminator: 'syntax',
            what: ex(
              'net.subnet.cidr-size.syntax',
              '"{{cidr}}" is not an IPv4 CIDR block such as 10.0.1.0/24.',
              { cidr: text },
            ),
            why,
          },
        ]
      if (cidr.prefix < MIN_PREFIX || cidr.prefix > MAX_PREFIX)
        return [
          {
            nodeIds: [n.id],
            discriminator: 'size',
            what: ex(
              'net.subnet.cidr-size.what',
              'A subnet CIDR of /{{prefix}} is outside the allowed /16 to /28.',
              { prefix: cidr.prefix },
            ),
            why,
          },
        ]
      return []
    }),
})

const subnetCidrInVpc = rule({
  id: 'net.subnet.cidr-in-vpc',
  title: 'A subnet CIDR lies inside its VPC CIDR',
  severity: 'block',
  docUrl: URL.subnetSizing,
  req: 'REQ-002.11',
  lesson: lesson('subnet', 'common-mistakes'),
  evaluate: ({ index }) =>
    index.nodesOfType(NET.subnet).flatMap((n): Violation[] => {
      const vpc = vpcOf(index, n.id)
      const sub = cidrOf(n)
      const parent = cidrOf(vpc)
      if (!vpc || !sub || !parent || cidrContains(parent, sub)) return []
      return [
        {
          nodeIds: [n.id, vpc.id],
          what: ex(
            'net.subnet.cidr-in-vpc.what',
            'Subnet {{subnet}} ({{cidr}}) is not inside the VPC CIDR {{vpc}}.',
            { subnet: label(n), cidr: formatCidr(sub), vpc: formatCidr(parent) },
          ),
          why: ex(
            'net.subnet.cidr-in-vpc.why',
            'A subnet is a slice of its VPC address space, so its CIDR must be the VPC CIDR or a part of it.',
          ),
        },
      ]
    }),
})

const subnetCidrOverlap = rule({
  id: 'net.subnet.cidr-overlap',
  title: 'Subnet CIDRs in a VPC do not overlap',
  severity: 'block',
  docUrl: URL.subnetSizing,
  req: 'REQ-002.11',
  lesson: lesson('subnet', 'common-mistakes'),
  evaluate: ({ index }) => {
    const out: Violation[] = []
    for (const vpc of index.nodesOfType(NET.vpc)) {
      const subs = index
        .descendants(vpc.id)
        .filter((n) => n.type === NET.subnet)
        .flatMap((n) => {
          const c = cidrOf(n)
          return c ? [{ n, c }] : []
        })
      for (let i = 0; i < subs.length; i++) {
        for (let j = i + 1; j < subs.length; j++) {
          const a = subs[i]
          const b = subs[j]
          if (!a || !b || !cidrOverlaps(a.c, b.c)) continue
          out.push({
            nodeIds: [a.n.id, b.n.id],
            what: ex(
              'net.subnet.cidr-overlap.what',
              'Subnets {{a}} ({{ca}}) and {{b}} ({{cb}}) overlap.',
              { a: label(a.n), ca: formatCidr(a.c), b: label(b.n), cb: formatCidr(b.c) },
            ),
            why: ex(
              'net.subnet.cidr-overlap.why',
              'Every address in a VPC belongs to at most one subnet, otherwise the router could not tell where to deliver a packet.',
            ),
          })
        }
      }
    }
    return out
  },
})

// ---- REQ-002.3: internet gateway ---------------------------------------------------------------

const igwPlacement = rule({
  id: 'net.igw.placement',
  title: 'An internet gateway is attached to a VPC',
  severity: 'block',
  docUrl: URL.igw,
  req: 'REQ-002.3',
  lesson: lesson('internet-gateway', 'how-it-works'),
  evaluate: placement(
    NET.igw,
    [NET.vpc],
    (_n, p) =>
      ex(
        'net.igw.placement.what',
        'An internet gateway must be attached to a VPC, not {{parent}}.',
        { parent: where(p) },
      ),
    ex(
      'net.igw.placement.why',
      'An internet gateway does nothing until it is attached to a VPC and a route table points at it.',
    ),
  ),
})

const igwOnePerVpc = rule({
  id: 'net.igw.one-per-vpc',
  title: 'A VPC has at most one internet gateway',
  severity: 'block',
  docUrl: URL.quotas,
  req: 'REQ-002.3',
  lesson: lesson('internet-gateway', 'limits-and-quotas'),
  evaluate: ({ index }) =>
    index.nodesOfType(NET.vpc).flatMap((vpc): Violation[] => {
      const gateways = index.children(vpc.id).filter((n) => n.type === NET.igw)
      if (gateways.length < 2) return []
      return [
        {
          nodeIds: gateways.map((g) => g.id),
          what: ex(
            'net.igw.one-per-vpc.what',
            'VPC {{vpc}} has {{count}} internet gateways; only one can be attached.',
            { vpc: label(vpc), count: gateways.length },
          ),
          why: ex(
            'net.igw.one-per-vpc.why',
            'One internet gateway is already horizontally scaled and highly available, so AWS allows a single one per VPC.',
          ),
        },
      ]
    }),
})

// ---- REQ-002.6: NAT gateway --------------------------------------------------------------------

const natMode = (n: DesignNode): 'zonal' | 'regional' =>
  str(n, 'mode') === 'regional' ? 'regional' : 'zonal'

const natPlacement = rule({
  id: 'net.nat.placement',
  title: 'A NAT gateway sits in a subnet or at the VPC level',
  severity: 'block',
  docUrl: URL.natRegional,
  req: 'REQ-002.6',
  lesson: lesson('nat-gateway', 'how-it-works'),
  evaluate: placement(
    NET.nat,
    [NET.subnet, NET.vpc],
    (_n, p) =>
      ex(
        'net.nat.placement.what',
        'A NAT gateway cannot be placed in {{parent}}: use a public subnet (zonal) or the VPC (regional).',
        { parent: where(p) },
      ),
    ex(
      'net.nat.placement.why',
      'A zonal NAT gateway is created in one subnet of one AZ; a regional one is a VPC-level resource that follows your workloads across AZs.',
    ),
  ),
})

const natModePlacement = rule({
  id: 'net.nat.mode-placement',
  title: 'Zonal NAT gateways go in a subnet, regional ones at the VPC level',
  severity: 'warn',
  docUrl: URL.natRegional,
  req: 'REQ-002.6',
  lesson: lesson('nat-gateway', 'compared-with'),
  evaluate: ({ index }) =>
    index.nodesOfType(NET.nat).flatMap((n): Violation[] => {
      const parent = index.parent(n.id)?.type
      const mode = natMode(n)
      if (mode === 'zonal' && parent === NET.vpc)
        return [
          {
            nodeIds: [n.id],
            what: ex(
              'net.nat.mode-placement.zonal',
              'A zonal NAT gateway belongs in a public subnet; at the VPC level use regional mode.',
            ),
            why: ex(
              'net.nat.mode-placement.why',
              'Zonal mode is tied to one subnet and AZ. Regional mode needs no subnet and serves every AZ.',
            ),
          },
        ]
      if (mode === 'regional' && parent === NET.subnet)
        return [
          {
            nodeIds: [n.id],
            what: ex(
              'net.nat.mode-placement.regional',
              'A regional NAT gateway is a VPC-level resource: move it out of the subnet, or switch it to zonal.',
            ),
            why: ex(
              'net.nat.mode-placement.why',
              'Zonal mode is tied to one subnet and AZ. Regional mode needs no subnet and serves every AZ.',
            ),
          },
        ]
      return []
    }),
})

const natElasticIp = rule({
  id: 'net.nat.elastic-ip',
  title: 'A zonal public NAT gateway has an Elastic IP',
  severity: 'block',
  docUrl: URL.nat,
  req: 'REQ-002.6',
  lesson: lesson('nat-gateway', 'common-mistakes'),
  evaluate: ({ index }) =>
    index
      .nodesOfType(NET.nat)
      .filter((n) => natMode(n) === 'zonal' && bool(n, 'elasticIp') === false)
      .map((n) => ({
        nodeIds: [n.id],
        what: ex(
          'net.nat.elastic-ip.what',
          'The zonal NAT gateway {{nat}} has no Elastic IP address.',
          { nat: label(n) },
        ),
        why: ex(
          'net.nat.elastic-ip.why',
          'A public NAT gateway must have an Elastic IP associated at creation: the internet gateway translates its private address to that public one.',
        ),
      })),
})

const natPublicSubnet = rule({
  id: 'net.nat.public-subnet',
  title: 'A zonal NAT gateway sits in a public subnet',
  severity: 'warn',
  docUrl: URL.nat,
  req: 'REQ-002.6',
  lesson: lesson('nat-gateway', 'common-mistakes'),
  evaluate: ({ design, index }) =>
    index
      .nodesOfType(NET.nat)
      .filter((n) => natMode(n) === 'zonal' && index.parent(n.id)?.type === NET.subnet)
      .flatMap((n): Violation[] => {
        const subnet = index.parent(n.id) as DesignNode
        if (subnetRoutesToInternetGateway(design, subnet.id)) return []
        return [
          {
            nodeIds: [n.id, subnet.id],
            what: ex(
              'net.nat.public-subnet.what',
              'NAT gateway {{nat}} is in subnet {{subnet}}, which has no route to an internet gateway.',
              { nat: label(n), subnet: label(subnet) },
            ),
            why: ex(
              'net.nat.public-subnet.why',
              'A public NAT gateway forwards traffic to the internet gateway, so its own subnet needs a route to it. Otherwise nothing leaves.',
            ),
          },
        ]
      }),
})

const natInternetGateway = rule({
  id: 'net.nat.internet-gateway',
  title: 'A public NAT gateway has an internet gateway to send traffic to',
  severity: 'warn',
  docUrl: URL.nat,
  req: 'REQ-002.6',
  lesson: lesson('nat-gateway', 'how-it-works'),
  evaluate: ({ index }) =>
    index.nodesOfType(NET.nat).flatMap((n): Violation[] => {
      const vpc = vpcOf(index, n.id)
      if (!vpc || index.children(vpc.id).some((c) => c.type === NET.igw)) return []
      return [
        {
          nodeIds: [n.id, vpc.id],
          what: ex(
            'net.nat.internet-gateway.what',
            'VPC {{vpc}} has a NAT gateway but no internet gateway.',
            { vpc: label(vpc) },
          ),
          why: ex(
            'net.nat.internet-gateway.why',
            'The NAT gateway hides private addresses, but it still leaves the VPC through an internet gateway.',
          ),
        },
      ]
    }),
})

const natCrossAz = rule({
  id: 'net.nat.cross-az',
  title: 'Private subnets use the NAT gateway of their own AZ',
  severity: 'warn',
  docUrl: URL.natBasics,
  req: 'REQ-002.6',
  lesson: lesson('nat-gateway', 'cost-model'),
  evaluate: ({ design, index }) =>
    index.nodesOfType(NET.subnet).flatMap((subnet): Violation[] => {
      const { table } = routeTableOf(design, subnet.id)
      const zone = zoneOf(index, subnet.id)
      if (!table || !zone) return []
      return effectiveRoutes(design, table, vpcOf(index, subnet.id)).flatMap((r): Violation[] => {
        const nat = r.targetNode
        if (nat?.type !== NET.nat || natMode(nat) !== 'zonal') return []
        const natZone = zoneOf(index, nat.id)
        if (!natZone || natZone === zone) return []
        return [
          {
            nodeIds: [subnet.id, nat.id],
            what: ex(
              'net.nat.cross-az.what',
              'Subnet {{subnet}} (zone {{zone}}) sends traffic through NAT gateway {{nat}} in zone {{natZone}}.',
              { subnet: label(subnet), zone, nat: label(nat), natZone },
            ),
            why: ex(
              'net.nat.cross-az.why',
              'If the NAT gateway zone fails, this subnet loses internet access, and cross-AZ traffic costs extra. AWS advises one NAT gateway per AZ, or a regional one.',
            ),
          },
        ]
      })
    }),
})

// ---- REQ-002.8: endpoints ----------------------------------------------------------------------

const endpointType = (n: DesignNode) => (str(n, 'type') === 'interface' ? 'interface' : 'gateway')

const endpointPlacement = rule({
  id: 'net.endpoint.placement',
  title: 'A VPC endpoint sits in a VPC or a subnet',
  severity: 'block',
  docUrl: URL.gatewayEndpoints,
  req: 'REQ-002.8',
  lesson: lesson('vpc-endpoint', 'how-it-works'),
  evaluate: placement(
    NET.endpoint,
    [NET.vpc, NET.subnet],
    (_n, p) =>
      ex(
        'net.endpoint.placement.what',
        'A VPC endpoint cannot be placed in {{parent}}: gateway endpoints belong to a VPC, interface endpoints to a subnet.',
        { parent: where(p) },
      ),
    ex(
      'net.endpoint.placement.why',
      'An endpoint connects a VPC to a service: a gateway endpoint is a route target for the VPC, an interface endpoint is a network interface in a subnet.',
    ),
  ),
})

const endpointTypePlacement = rule({
  id: 'net.endpoint.type-placement',
  title: 'Gateway endpoints go at the VPC level, interface endpoints in a subnet',
  severity: 'warn',
  docUrl: URL.interfaceEndpoints,
  req: 'REQ-002.8',
  lesson: lesson('vpc-endpoint', 'compared-with'),
  evaluate: ({ index }) =>
    index.nodesOfType(NET.endpoint).flatMap((n): Violation[] => {
      const parent = index.parent(n.id)?.type
      const type = endpointType(n)
      const why = ex(
        'net.endpoint.type-placement.why',
        'AWS creates an interface endpoint as a network interface in each subnet you choose; a gateway endpoint has no network interface and is reached through route tables.',
      )
      if (type === 'interface' && parent === NET.vpc)
        return [
          {
            nodeIds: [n.id],
            what: ex(
              'net.endpoint.type-placement.interface',
              'An interface endpoint needs a subnet: AWS places its network interface there.',
            ),
            why,
          },
        ]
      if (type === 'gateway' && parent === NET.subnet)
        return [
          {
            nodeIds: [n.id],
            what: ex(
              'net.endpoint.type-placement.gateway',
              'A gateway endpoint is not in a subnet: it is attached to route tables of the VPC.',
            ),
            why,
          },
        ]
      return []
    }),
})

const endpointGatewayService = rule({
  id: 'net.endpoint.gateway-service',
  title: 'Gateway endpoints exist only for S3 and DynamoDB',
  severity: 'block',
  docUrl: URL.gatewayEndpoints,
  req: 'REQ-002.8',
  lesson: lesson('vpc-endpoint', 'common-mistakes'),
  evaluate: ({ index }) =>
    index
      .nodesOfType(NET.endpoint)
      .filter(
        (n) =>
          endpointType(n) === 'gateway' &&
          !(GATEWAY_ENDPOINT_SERVICES as readonly string[]).includes(str(n, 'service') ?? ''),
      )
      .map((n) => ({
        nodeIds: [n.id],
        what: ex(
          'net.endpoint.gateway-service.what',
          'There is no gateway endpoint for {{service}}: only S3 and DynamoDB have one.',
          { service: str(n, 'service') ?? '?' },
        ),
        why: ex(
          'net.endpoint.gateway-service.why',
          'Gateway endpoints are an older route-based mechanism AWS offers for just S3 and DynamoDB. Every other service uses an interface endpoint (AWS PrivateLink).',
        ),
      })),
})

const endpointRouteTables = rule({
  id: 'net.endpoint.route-tables',
  title: 'A gateway endpoint is associated with route tables',
  severity: 'warn',
  docUrl: URL.gatewayEndpoints,
  req: 'REQ-002.8',
  lesson: lesson('vpc-endpoint', 'how-it-works'),
  evaluate: ({ design, index }) => {
    const linked = new Set(wirings(design, 'endpoint-association').map((w) => w.from.id))
    return index
      .nodesOfType(NET.endpoint)
      .filter((n) => endpointType(n) === 'gateway' && !linked.has(n.id))
      .map((n) => ({
        nodeIds: [n.id],
        what: ex(
          'net.endpoint.route-tables.what',
          'Gateway endpoint {{endpoint}} is not associated with any route table, so no traffic uses it.',
          { endpoint: label(n) },
        ),
        why: ex(
          'net.endpoint.route-tables.why',
          'AWS adds the endpoint route to each route table you associate. Subnets whose table has no such route keep using the public service address.',
        ),
      }))
  },
})

const endpointOneRoute = rule({
  id: 'net.endpoint.one-route-per-service',
  title: 'A route table has one gateway endpoint per service',
  severity: 'block',
  docUrl: URL.gatewayEndpoints,
  req: 'REQ-002.8',
  lesson: lesson('vpc-endpoint', 'limits-and-quotas'),
  evaluate: ({ design, index }) => {
    const byTable = new Map<string, Map<string, DesignNode[]>>()
    for (const w of wirings(design, 'endpoint-association')) {
      if (endpointType(w.from) !== 'gateway') continue
      const services = byTable.get(w.to.id) ?? new Map<string, DesignNode[]>()
      const service = str(w.from, 'service') ?? '?'
      services.set(service, [...(services.get(service) ?? []), w.from])
      byTable.set(w.to.id, services)
    }
    const out: Violation[] = []
    for (const [tableId, services] of byTable) {
      for (const [service, eps] of services) {
        const unique = [...new Map(eps.map((e) => [e.id, e])).values()]
        if (unique.length < 2) continue
        out.push({
          nodeIds: [tableId, ...unique.map((e) => e.id)],
          what: ex(
            'net.endpoint.one-route-per-service.what',
            'Route table {{table}} is associated with {{count}} gateway endpoints for {{service}}.',
            { table: label(index.node(tableId) as DesignNode), count: unique.length, service },
          ),
          why: ex(
            'net.endpoint.one-route-per-service.why',
            'A route table can hold one endpoint route per service (the prefix list for it); a second would make the destination ambiguous.',
          ),
        })
      }
    }
    return out
  },
})

const endpointSecurityGroup = rule({
  id: 'net.endpoint.security-group',
  title: 'An interface endpoint has a security group',
  severity: 'warn',
  docUrl: URL.interfaceEndpoints,
  req: 'REQ-002.8',
  lesson: lesson('vpc-endpoint', 'common-mistakes'),
  evaluate: ({ design, index }) =>
    index
      .nodesOfType(NET.endpoint)
      .filter((n) => endpointType(n) === 'interface' && securityGroupsOf(design, n.id).length === 0)
      .map((n) => ({
        nodeIds: [n.id],
        what: ex(
          'net.endpoint.security-group.what',
          'Interface endpoint {{endpoint}} has no security group: nothing is allowed to reach it.',
          { endpoint: label(n) },
        ),
        why: ex(
          'net.endpoint.security-group.why',
          'The endpoint network interface is filtered by a security group that must allow the traffic from your resources, usually HTTPS (443) inbound.',
        ),
      })),
})

const endpointPrivateDns = rule({
  id: 'net.endpoint.private-dns',
  title: 'Private DNS needs DNS support and DNS hostnames on the VPC',
  severity: 'warn',
  docUrl: URL.interfaceEndpoints,
  req: 'REQ-002.8',
  lesson: lesson('vpc-endpoint', 'common-mistakes'),
  evaluate: ({ index }) =>
    index.nodesOfType(NET.endpoint).flatMap((n): Violation[] => {
      if (endpointType(n) !== 'interface' || bool(n, 'privateDns') === false) return []
      const vpc = vpcOf(index, n.id)
      if (
        !vpc ||
        (bool(vpc, 'enableDnsSupport') !== false && bool(vpc, 'enableDnsHostnames') !== false)
      )
        return []
      return [
        {
          nodeIds: [n.id, vpc.id],
          what: ex(
            'net.endpoint.private-dns.what',
            'Endpoint {{endpoint}} uses private DNS but VPC {{vpc}} has DNS support or DNS hostnames turned off.',
            { endpoint: label(n), vpc: label(vpc) },
          ),
          why: ex(
            'net.endpoint.private-dns.why',
            'Private DNS makes the public service name resolve to the endpoint, which only works when the VPC resolves DNS and assigns DNS hostnames.',
          ),
        },
      ]
    }),
})

// ---- REQ-002.9: peering ------------------------------------------------------------------------

const peeringPlacement = rule({
  id: 'net.peering.placement',
  title: 'A VPC peering connection sits in a Region',
  severity: 'block',
  docUrl: URL.peering,
  req: 'REQ-002.9',
  lesson: lesson('vpc-peering', 'how-it-works'),
  evaluate: placement(
    NET.peering,
    [NET.region],
    (_n, p) =>
      ex(
        'net.peering.placement.what',
        'A VPC peering connection belongs in a Region (outside both VPCs), not {{parent}}.',
        { parent: where(p) },
      ),
    ex(
      'net.peering.placement.why',
      'A peering connection belongs to neither VPC: it is a link between two, drawn beside them and attached to each.',
    ),
  ),
})

const peeringVpcs = rule({
  id: 'net.peering.vpcs',
  title: 'A peering connection links exactly two VPCs',
  severity: 'block',
  docUrl: URL.peering,
  req: 'REQ-002.9',
  lesson: lesson('vpc-peering', 'common-mistakes'),
  evaluate: ({ design }) =>
    peerings(design).flatMap(({ node, vpcs }): Violation[] => {
      const why = ex(
        'net.peering.vpcs.why',
        'A peering connection is a one-to-one relationship between two VPCs. To connect a third, create another peering.',
      )
      if (vpcs.length > 2)
        return [
          {
            nodeIds: [node.id, ...vpcs.map((v) => v.id)],
            what: ex(
              'net.peering.vpcs.many',
              'Peering {{peering}} is linked to {{count}} VPCs; it can link only two.',
              { peering: label(node), count: vpcs.length },
            ),
            why,
          },
        ]
      if (vpcs.length < 2)
        return [
          {
            severity: 'warn',
            nodeIds: [node.id, ...vpcs.map((v) => v.id)],
            what: ex(
              'net.peering.vpcs.few',
              'Peering {{peering}} is linked to {{count}} VPC: connect it to a second one.',
              { peering: label(node), count: vpcs.length },
            ),
            why,
          },
        ]
      return []
    }),
})

const peeringOverlap = rule({
  id: 'net.peering.cidr-overlap',
  title: 'Peered VPCs have non-overlapping CIDRs',
  severity: 'block',
  docUrl: URL.peering,
  req: 'REQ-002.9',
  lesson: lesson('vpc-peering', 'common-mistakes'),
  evaluate: ({ design }) =>
    peerings(design).flatMap(({ node, vpcs }): Violation[] => {
      const [a, b] = vpcs
      const ca = cidrOf(a)
      const cb = cidrOf(b)
      if (vpcs.length !== 2 || !a || !b || !ca || !cb || !cidrOverlaps(ca, cb)) return []
      return [
        {
          nodeIds: [node.id, a.id, b.id],
          what: ex(
            'net.peering.cidr-overlap.what',
            'VPCs {{a}} ({{ca}}) and {{b}} ({{cb}}) overlap, so they cannot be peered.',
            { a: label(a), ca: formatCidr(ca), b: label(b), cb: formatCidr(cb) },
          ),
          why: ex(
            'net.peering.cidr-overlap.why',
            'With the same addresses on both sides a router cannot tell which VPC a packet is for, so AWS refuses the peering.',
          ),
        },
      ]
    }),
})

const peeringDuplicate = rule({
  id: 'net.peering.duplicate',
  title: 'Two VPCs have at most one peering connection',
  severity: 'block',
  docUrl: URL.peering,
  req: 'REQ-002.9',
  lesson: lesson('vpc-peering', 'limits-and-quotas'),
  evaluate: ({ design }) => {
    const byPair = new Map<string, DesignNode[]>()
    for (const { node, vpcs } of peerings(design)) {
      if (vpcs.length !== 2) continue
      const key = vpcs
        .map((v) => v.id)
        .sort()
        .join('|')
      byPair.set(key, [...(byPair.get(key) ?? []), node])
    }
    return [...byPair.values()]
      .filter((nodes) => nodes.length > 1)
      .map((nodes) => ({
        nodeIds: nodes.map((n) => n.id),
        what: ex(
          'net.peering.duplicate.what',
          'These VPCs already have a peering connection; a second one is not allowed.',
        ),
        why: ex(
          'net.peering.duplicate.why',
          'AWS allows one peering connection between two VPCs at a time.',
        ),
      }))
  },
})

// ---- REQ-002.4: route tables -------------------------------------------------------------------

const routeTablePlacement = rule({
  id: 'net.route-table.placement',
  title: 'A route table belongs to a VPC',
  severity: 'block',
  docUrl: URL.routeTables,
  req: 'REQ-002.4',
  lesson: lesson('route-table', 'how-it-works'),
  evaluate: placement(
    NET.routeTable,
    [NET.vpc],
    (_n, p) =>
      ex(
        'net.route-table.placement.what',
        'A route table must be created inside a VPC, not {{parent}}.',
        { parent: where(p) },
      ),
    ex(
      'net.route-table.placement.why',
      'A route table is a VPC resource: its subnets and its local route come from that VPC.',
    ),
  ),
})

const routeTableMain = rule({
  id: 'net.route-table.one-main',
  title: 'A VPC has one main route table',
  severity: 'block',
  docUrl: URL.subnetRouteTables,
  req: 'REQ-002.4',
  lesson: lesson('route-table', 'common-mistakes'),
  evaluate: ({ index }) =>
    index.nodesOfType(NET.vpc).flatMap((vpc): Violation[] => {
      const mains = index
        .children(vpc.id)
        .filter((n) => n.type === NET.routeTable && bool(n, 'main') === true)
      if (mains.length < 2) return []
      return [
        {
          nodeIds: mains.map((m) => m.id),
          what: ex(
            'net.route-table.one-main.what',
            'VPC {{vpc}} has {{count}} main route tables; it can have only one.',
            { vpc: label(vpc), count: mains.length },
          ),
          why: ex(
            'net.route-table.one-main.why',
            'The main route table is the default for every subnet without an explicit association, so there must be exactly one.',
          ),
        },
      ]
    }),
})

const routeTableLocal = rule({
  id: 'net.route-table.local-route',
  title: 'The local route stays in every route table',
  severity: 'block',
  docUrl: URL.subnetRouteTables,
  req: 'REQ-002.4',
  lesson: lesson('route-table', 'how-it-works'),
  evaluate: ({ index }) =>
    index
      .nodesOfType(NET.routeTable)
      .filter((n) => !routesOf(n).some((r) => r.target === LOCAL))
      .map((n) => ({
        nodeIds: [n.id],
        what: ex(
          'net.route-table.local-route.what',
          'Route table {{table}} lost its local route (VPC CIDR to local).',
          { table: label(n) },
        ),
        why: ex(
          'net.route-table.local-route.why',
          'Every route table has a local route so resources of the VPC can talk to each other. You can change its target in AWS but you cannot delete it.',
        ),
      })),
})

const ROUTE_TARGET_TYPES: readonly string[] = [NET.igw, NET.nat, NET.peering]

const routeDestination = rule({
  id: 'net.route.destination',
  title: 'A route destination is a CIDR block',
  severity: 'block',
  docUrl: URL.subnetRouteTables,
  req: 'REQ-002.4',
  lesson: lesson('route-table', 'common-mistakes'),
  evaluate: ({ index }) =>
    index.nodesOfType(NET.routeTable).flatMap((t) =>
      routesOf(t)
        .filter(
          (r) =>
            r.destination !== LOCAL &&
            !r.destination.startsWith('pl:') &&
            !parseCidr(r.destination),
        )
        .map((r) => ({
          nodeIds: [t.id],
          discriminator: r.destination,
          what: ex(
            'net.route.destination.what',
            'Route destination "{{destination}}" in {{table}} is not an IPv4 CIDR block.',
            { destination: r.destination, table: label(t) },
          ),
          why: ex(
            'net.route.destination.why',
            'A route says "traffic for this range goes to this target", so the destination must be a CIDR block such as 0.0.0.0/0.',
          ),
        })),
    ),
})

const routeTarget = rule({
  id: 'net.route.target',
  title: 'A route targets a gateway or peering of its own VPC',
  severity: 'block',
  docUrl: URL.subnetRouteTables,
  req: 'REQ-002.4',
  lesson: lesson('route-table', 'common-mistakes'),
  evaluate: ({ design, index }) =>
    index.nodesOfType(NET.routeTable).flatMap((t) => {
      const vpc = vpcOf(index, t.id)
      return routesOf(t).flatMap((r): Violation[] => {
        const target = r.target === LOCAL ? undefined : index.node(r.target)
        if (!target) return []
        const why = ex(
          'net.route.target.why',
          'A route table can send traffic to an internet gateway, NAT gateway or peering connection of its own VPC. Gateway endpoint routes are added by associating the endpoint.',
        )
        if (!ROUTE_TARGET_TYPES.includes(target.type))
          return [
            {
              nodeIds: [t.id, target.id],
              discriminator: r.destination,
              what: ex(
                'net.route.target.type',
                '{{table}} routes {{destination}} to {{target}}, a {{type}}, which is not a route target.',
                {
                  table: label(t),
                  destination: r.destination,
                  target: label(target),
                  type: target.type,
                },
              ),
              why,
            },
          ]
        const sameVpc =
          target.type === NET.peering
            ? peerings(design).some(
                (p) => p.node.id === target.id && p.vpcs.some((v) => v.id === vpc?.id),
              )
            : vpcOf(index, target.id)?.id === vpc?.id
        if (!sameVpc)
          return [
            {
              nodeIds: [t.id, target.id],
              discriminator: r.destination,
              what: ex(
                'net.route.target.vpc',
                '{{table}} routes {{destination}} to {{target}}, which does not belong to the same VPC.',
                { table: label(t), destination: r.destination, target: label(target) },
              ),
              why,
            },
          ]
        return []
      })
    }),
})

const routeBlackhole = rule({
  id: 'net.route.blackhole',
  title: 'A route points at something that exists',
  severity: 'warn',
  docUrl: URL.routeTables,
  req: 'REQ-002.4',
  lesson: lesson('route-table', 'common-mistakes'),
  evaluate: ({ index }) =>
    index.nodesOfType(NET.routeTable).flatMap((t) =>
      routesOf(t)
        .filter((r) => r.target !== LOCAL && !index.node(r.target))
        .map((r) => ({
          nodeIds: [t.id],
          discriminator: r.destination,
          what: ex(
            'net.route.blackhole.what',
            'The route to {{destination}} in {{table}} points at a target that is gone (a blackhole).',
            { destination: r.destination, table: label(t) },
          ),
          why: ex(
            'net.route.blackhole.why',
            'When a gateway is deleted AWS keeps the route and marks it blackhole: matching traffic is dropped silently.',
          ),
        })),
    ),
})

const associationRouteTable = rule({
  id: 'net.association.subnet-route-table',
  title: 'A subnet uses exactly one route table of its VPC',
  severity: 'block',
  docUrl: URL.subnetRouteTables,
  req: 'REQ-002.4',
  lesson: lesson('route-table', 'how-it-works'),
  evaluate: ({ design, index }) => {
    const out: Violation[] = []
    const bySubnet = new Map<string, Wiring[]>()
    for (const w of wirings(design, 'route-table-association')) {
      bySubnet.set(w.from.id, [...(bySubnet.get(w.from.id) ?? []), w])
      const sv = vpcOf(index, w.from.id)
      const tv = vpcOf(index, w.to.id)
      if (sv && tv && sv.id !== tv.id)
        out.push({
          nodeIds: [w.from.id, w.to.id],
          edgeIds: [w.edge.id],
          discriminator: 'vpc',
          what: ex(
            'net.association.vpc',
            'Subnet {{subnet}} cannot use route table {{table}}: it belongs to another VPC.',
            { subnet: label(w.from), table: label(w.to) },
          ),
          why: ex(
            'net.association.vpc.why',
            'A route table can only be associated with subnets of its own VPC.',
          ),
        })
    }
    for (const [subnetId, links] of bySubnet) {
      const tables = [...new Map(links.map((l) => [l.to.id, l.to])).values()]
      if (tables.length < 2) continue
      out.push({
        nodeIds: [subnetId, ...tables.map((t) => t.id)],
        edgeIds: links.map((l) => l.edge.id),
        discriminator: 'many',
        what: ex(
          'net.association.many',
          'Subnet {{subnet}} is associated with {{count}} route tables; it uses exactly one.',
          { subnet: label(index.node(subnetId) as DesignNode), count: tables.length },
        ),
        why: ex(
          'net.association.many.why',
          'A subnet can be associated with only one route table at a time (many subnets can share one table).',
        ),
      })
    }
    return out
  },
})

const associationEndpoint = rule({
  id: 'net.association.endpoint-route-table',
  title: 'Only gateway endpoints associate with route tables of their VPC',
  severity: 'block',
  docUrl: URL.gatewayEndpoints,
  req: 'REQ-002.8',
  lesson: lesson('vpc-endpoint', 'how-it-works'),
  evaluate: ({ design, index }) =>
    wirings(design, 'endpoint-association').flatMap((w): Violation[] => {
      const why = ex(
        'net.association.endpoint.why',
        'Gateway endpoints add their route to route tables of their own VPC. Interface endpoints use network interfaces, not routes.',
      )
      if (endpointType(w.from) !== 'gateway')
        return [
          {
            nodeIds: [w.from.id, w.to.id],
            edgeIds: [w.edge.id],
            discriminator: 'type',
            what: ex(
              'net.association.endpoint.type',
              'Interface endpoint {{endpoint}} has no route table association: only gateway endpoints do.',
              { endpoint: label(w.from) },
            ),
            why,
          },
        ]
      const ev = vpcOf(index, w.from.id)
      const tv = vpcOf(index, w.to.id)
      if (ev && tv && ev.id !== tv.id)
        return [
          {
            nodeIds: [w.from.id, w.to.id],
            edgeIds: [w.edge.id],
            discriminator: 'vpc',
            what: ex(
              'net.association.endpoint.vpc',
              'Endpoint {{endpoint}} cannot be associated with {{table}}: it belongs to another VPC.',
              { endpoint: label(w.from), table: label(w.to) },
            ),
            why,
          },
        ]
      return []
    }),
})

// ---- REQ-002.7: security groups ----------------------------------------------------------------

const sgPlacement = rule({
  id: 'net.sg.placement',
  title: 'A security group belongs to a VPC',
  severity: 'block',
  docUrl: URL.securityGroups,
  req: 'REQ-002.7',
  lesson: lesson('security-group', 'how-it-works'),
  evaluate: placement(
    NET.sg,
    [NET.vpc],
    (_n, p) =>
      ex(
        'net.sg.placement.what',
        'A security group must be created inside a VPC, not {{parent}}.',
        { parent: where(p) },
      ),
    ex(
      'net.sg.placement.why',
      'A security group is a VPC resource: its rules apply to the network interfaces of that VPC.',
    ),
  ),
})

function sgRuleProblem(raw: unknown): string | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return 'it is not a rule'
  const r = raw as Record<string, unknown>
  if (r.protocol !== 'tcp' && r.protocol !== 'udp' && r.protocol !== 'icmp' && r.protocol !== 'all')
    return 'the protocol must be tcp, udp, icmp or all'
  if (r.protocol === 'tcp' || r.protocol === 'udp') {
    const { fromPort, toPort } = r
    if (
      typeof fromPort !== 'number' ||
      typeof toPort !== 'number' ||
      !Number.isInteger(fromPort) ||
      !Number.isInteger(toPort) ||
      fromPort < 0 ||
      toPort > 65535 ||
      fromPort > toPort
    )
      return 'the port range must be whole numbers from 0 to 65535 with the first not above the last'
  }
  const hasCidr = typeof r.cidr === 'string' && r.cidr !== ''
  const hasSg = typeof r.securityGroupId === 'string' && r.securityGroupId !== ''
  if (hasCidr === hasSg)
    return 'it needs either a CIDR block or a security group, not both and not neither'
  if (hasCidr && !parseCidr(r.cidr as string)) return `"${r.cidr}" is not an IPv4 CIDR block`
  return undefined
}

const sgRuleShape = rule({
  id: 'net.sg.rule',
  title: 'A security group rule names a protocol, ports and a source or destination',
  severity: 'block',
  docUrl: URL.securityGroupRules,
  req: 'REQ-002.7',
  lesson: lesson('security-group', 'how-it-works'),
  evaluate: ({ index }) =>
    index.nodesOfType(NET.sg).flatMap((n) =>
      (['inbound', 'outbound'] as const).flatMap((direction) => {
        const raw = n.config[direction]
        if (!Array.isArray(raw)) return []
        return raw.flatMap((entry): Violation[] => {
          const problem = sgRuleProblem(entry)
          if (!problem) return []
          return [
            {
              nodeIds: [n.id],
              discriminator: `${direction}:${JSON.stringify(entry)}`,
              what: ex(
                'net.sg.rule.what',
                'A {{direction}} rule of {{sg}} is not valid: {{problem}}.',
                { direction, sg: label(n), problem },
              ),
              why: ex(
                'net.sg.rule.why',
                'A rule allows one protocol and port range from or to one CIDR block or security group. AWS has allow rules only, no deny rules.',
              ),
            },
          ]
        })
      }),
    ),
})

const SG_NEVER: readonly string[] = [
  NET.region,
  NET.az,
  NET.vpc,
  NET.subnet,
  NET.routeTable,
  NET.igw,
  NET.nat,
  NET.peering,
  ...INTERNET_COMPONENTS,
]

const sgAttachment = rule({
  id: 'net.sg.attachment',
  title: 'Security groups attach to resources with a network interface',
  severity: 'block',
  docUrl: URL.securityGroups,
  req: 'REQ-002.7',
  lesson: lesson('security-group', 'common-mistakes'),
  evaluate: ({ design }) =>
    wirings(design, 'sg-attachment').flatMap((w): Violation[] => {
      const never =
        SG_NEVER.includes(w.from.type) ||
        (w.from.type === NET.endpoint && str(w.from, 'type') !== 'interface')
      if (!never) return []
      return [
        {
          nodeIds: [w.from.id, w.to.id],
          edgeIds: [w.edge.id],
          what: ex(
            'net.sg.attachment.what',
            'A security group cannot be attached to {{what}} ({{type}}).',
            { what: label(w.from), type: w.from.type },
          ),
          why: ex(
            'net.sg.attachment.why',
            'Security groups filter the traffic of network interfaces (instances, load balancers, databases, interface endpoints). A NAT gateway, subnet or route table has none to attach to.',
          ),
        },
      ]
    }),
})

const sgSameVpc = rule({
  id: 'net.sg.same-vpc',
  title: 'A security group is attached to resources of its own VPC',
  severity: 'warn',
  docUrl: URL.securityGroups,
  req: 'REQ-002.7',
  lesson: lesson('security-group', 'common-mistakes'),
  evaluate: ({ design, index }) =>
    wirings(design, 'sg-attachment').flatMap((w): Violation[] => {
      const rv = vpcOf(index, w.from.id)
      const sv = vpcOf(index, w.to.id)
      if (!rv || !sv || rv.id === sv.id) return []
      return [
        {
          nodeIds: [w.from.id, w.to.id],
          edgeIds: [w.edge.id],
          what: ex(
            'net.sg.same-vpc.what',
            '{{what}} is in VPC {{rv}} but security group {{sg}} belongs to VPC {{sv}}.',
            { what: label(w.from), rv: label(rv), sg: label(w.to), sv: label(sv) },
          ),
          why: ex(
            'net.sg.same-vpc.why',
            'A security group is assigned to resources of its own VPC, unless you associate it with other VPCs of the same Region explicitly.',
          ),
        },
      ]
    }),
})

const sgReference = rule({
  id: 'net.sg.reference',
  title: 'A rule refers to a security group of the same or a peered VPC',
  severity: 'warn',
  docUrl: URL.securityGroupRules,
  req: 'REQ-002.7',
  lesson: lesson('security-group', 'how-it-works'),
  evaluate: ({ design, index }) =>
    index.nodesOfType(NET.sg).flatMap((sg) =>
      (['inbound', 'outbound'] as const).flatMap((direction) =>
        sgRulesOf(sg, direction).flatMap((r): Violation[] => {
          if (!r.securityGroupId) return []
          const ref = index.node(r.securityGroupId)
          const why = ex(
            'net.sg.reference.why',
            'A rule can name a security group of its own VPC or of a VPC peered with it; anything else is a stale reference that matches nothing.',
          )
          if (ref?.type !== NET.sg)
            return [
              {
                nodeIds: [sg.id],
                discriminator: `${direction}:${r.securityGroupId}`,
                what: ex(
                  'net.sg.reference.missing',
                  'A {{direction}} rule of {{sg}} refers to a security group that does not exist.',
                  { direction, sg: label(sg) },
                ),
                why,
              },
            ]
          const a = vpcOf(index, sg.id)
          const b = vpcOf(index, ref.id)
          if (!a || !b || a.id === b.id) return []
          const peered = peerings(design).some(
            (p) =>
              p.vpcs.length === 2 &&
              p.vpcs.some((v) => v.id === a.id) &&
              p.vpcs.some((v) => v.id === b.id),
          )
          if (peered) return []
          return [
            {
              nodeIds: [sg.id, ref.id],
              discriminator: `${direction}:${ref.id}`,
              what: ex(
                'net.sg.reference.vpc',
                'A {{direction}} rule of {{sg}} refers to {{ref}} in VPC {{vpc}}, which is not peered with its VPC.',
                { direction, sg: label(sg), ref: label(ref), vpc: label(b) },
              ),
              why,
            },
          ]
        }),
      ),
    ),
})

const sgOpenAdmin = rule({
  id: 'net.sg.open-admin',
  title: 'SSH and RDP are not open to the whole internet',
  severity: 'warn',
  docUrl: URL.securityGroups,
  req: 'REQ-002.7',
  lesson: lesson('security-group', 'common-mistakes'),
  evaluate: ({ index }) =>
    index.nodesOfType(NET.sg).flatMap((sg) =>
      sgRulesOf(sg, 'inbound').flatMap((r): Violation[] => {
        const cidr = r.cidr ? parseCidr(r.cidr) : null
        if (cidr?.prefix !== 0) return []
        const covers = (port: number) =>
          r.protocol === 'all' || (r.protocol === 'tcp' && r.fromPort <= port && port <= r.toPort)
        const port = covers(22) ? 22 : covers(3389) ? 3389 : undefined
        if (port === undefined) return []
        return [
          {
            nodeIds: [sg.id],
            discriminator: `port:${port}:${r.protocol}`,
            what: ex(
              'net.sg.open-admin.what',
              '{{sg}} lets anyone on the internet reach port {{port}}.',
              { sg: label(sg), port },
            ),
            why: ex(
              'net.sg.open-admin.why',
              'AWS advises authorizing only specific IP ranges for SSH (22) and RDP (3389): 0.0.0.0/0 lets any address try to log in.',
            ),
          },
        ]
      }),
    ),
})

const rules: Rule[] = [
  regionPlacement,
  azPlacement,
  vpcPlacement,
  vpcCidrValid,
  vpcCidrReserved,
  vpcCidrAdvice,
  subnetPlacement,
  subnetCidrSize,
  subnetCidrInVpc,
  subnetCidrOverlap,
  igwPlacement,
  igwOnePerVpc,
  natPlacement,
  natModePlacement,
  natElasticIp,
  natPublicSubnet,
  natInternetGateway,
  natCrossAz,
  endpointPlacement,
  endpointTypePlacement,
  endpointGatewayService,
  endpointRouteTables,
  endpointOneRoute,
  endpointSecurityGroup,
  endpointPrivateDns,
  peeringPlacement,
  peeringVpcs,
  peeringOverlap,
  peeringDuplicate,
  routeTablePlacement,
  routeTableMain,
  routeTableLocal,
  routeDestination,
  routeTarget,
  routeBlackhole,
  associationRouteTable,
  associationEndpoint,
  sgPlacement,
  sgRuleShape,
  sgAttachment,
  sgSameVpc,
  sgReference,
  sgOpenAdmin,
]

export default rules
