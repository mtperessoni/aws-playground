import {
  bool,
  type HclExpr,
  list,
  num,
  resource,
  str,
  type TfBlock,
  tpl,
} from '@/core/terraform/hcl'
import { cfgBool, cfgString, zoneExpr, zoneLetter } from '@/core/terraform/helpers'
import type { MapContext, TerraformMapper } from '@/core/terraform/mapper'
import { LOCAL, NET, routesOf, type SecurityGroupRule, sgRulesOf } from './config'
import { internetGatewayOf, peerings, securityGroupsOf, vpcOf, wirings } from './model'

/**
 * Terraform mappings of the network components (PRD-010). Config keys are the module's contract,
 * docs/trds/TRD-002-rules-engine/README.md section B1. Routes, rules and associations are
 * separate provider resources so the code view can point at each one.
 */

function requireVpc(ctx: MapContext) {
  const vpc = vpcOf(ctx.index, ctx.node.id)
  if (!vpc) throw new Error(`"${ctx.node.name}" must sit inside a VPC`)
  return vpc
}

/** Security groups attached to a node (by edge or `securityGroupIds`), as references. */
export function securityGroupRefs(ctx: MapContext, nodeId: string): HclExpr[] {
  return securityGroupsOf(ctx.design, nodeId).map((sg) => ctx.ref(sg.id, 'aws_security_group'))
}

const vpcMapper: TerraformMapper = {
  componentId: NET.vpc,
  map: (ctx) => [
    resource('aws_vpc', ctx.name(), {
      cidr_block: ctx.variable({
        name: 'cidr_block',
        type: 'string',
        default: cfgString(ctx.node, 'cidr', '10.0.0.0/16'),
        description: `IPv4 CIDR block of ${ctx.node.name || 'the VPC'}`,
      }),
      enable_dns_support: bool(cfgBool(ctx.node, 'enableDnsSupport', true)),
      enable_dns_hostnames: bool(cfgBool(ctx.node, 'enableDnsHostnames', true)),
      tags: ctx.tags(),
    }),
  ],
}

const subnetMapper: TerraformMapper = {
  componentId: NET.subnet,
  map: (ctx) => {
    const vpc = requireVpc(ctx)
    const az = ctx.index.ancestorOfType(ctx.node.id, NET.az)
    return [
      resource('aws_subnet', ctx.name(), {
        vpc_id: ctx.ref(vpc.id, 'aws_vpc'),
        cidr_block: ctx.variable({
          name: 'cidr_block',
          type: 'string',
          default: cfgString(ctx.node, 'cidr', '10.0.1.0/24'),
          description: `IPv4 CIDR block of ${ctx.node.name || 'the subnet'}`,
        }),
        availability_zone: zoneExpr(ctx, zoneLetter(az)),
        map_public_ip_on_launch: bool(cfgBool(ctx.node, 'autoAssignPublicIp', false)),
        tags: ctx.tags(),
      }),
    ]
  },
}

const igwMapper: TerraformMapper = {
  componentId: NET.igw,
  map: (ctx) => [
    resource('aws_internet_gateway', ctx.name(), {
      vpc_id: ctx.ref(requireVpc(ctx).id, 'aws_vpc'),
      tags: ctx.tags(),
    }),
  ],
}

const natMapper: TerraformMapper = {
  componentId: NET.nat,
  map: (ctx) => {
    const regional = cfgString(ctx.node, 'mode', 'zonal') === 'regional'
    const vpc = requireVpc(ctx)
    const igw = internetGatewayOf(ctx.index, vpc.id)
    const dependsOn = igw ? list(ctx.ref(igw.id, 'aws_internet_gateway', '')) : undefined
    const publicNat = cfgBool(ctx.node, 'elasticIp', true)
    const blocks: TfBlock[] = []
    if (regional) {
      // A Regional NAT gateway belongs to the VPC and manages its own addresses and zones.
      blocks.push(
        resource('aws_nat_gateway', ctx.name(), {
          vpc_id: ctx.ref(vpc.id, 'aws_vpc'),
          availability_mode: str('regional'),
          connectivity_type: str(publicNat ? 'public' : 'private'),
          tags: ctx.tags(),
          depends_on: dependsOn,
        }),
      )
      return blocks
    }
    const subnet = ctx.index.ancestorOfType(ctx.node.id, NET.subnet)
    if (!subnet) throw new Error(`The zonal NAT gateway "${ctx.node.name}" must sit in a subnet`)
    if (publicNat) {
      blocks.push(
        resource('aws_eip', ctx.name(ctx.node.id, 'eip'), {
          domain: str('vpc'),
          tags: ctx.tags(),
        }),
      )
    }
    blocks.push(
      resource('aws_nat_gateway', ctx.name(), {
        allocation_id: publicNat ? ctx.ref(ctx.node.id, 'aws_eip', 'id', 'eip') : undefined,
        subnet_id: ctx.ref(subnet.id, 'aws_subnet'),
        connectivity_type: str(publicNat ? 'public' : 'private'),
        tags: ctx.tags(),
        depends_on: dependsOn,
      }),
    )
    return blocks
  },
}

const routeTableMapper: TerraformMapper = {
  componentId: NET.routeTable,
  map: (ctx) => {
    const vpc = requireVpc(ctx)
    const blocks: TfBlock[] = [
      resource('aws_route_table', ctx.name(), {
        vpc_id: ctx.ref(vpc.id, 'aws_vpc'),
        tags: ctx.tags(),
      }),
    ]
    const table = ctx.ref(ctx.node.id, 'aws_route_table')

    // The local route is implicit in AWS; every other stored route is an aws_route.
    for (const route of routesOf(ctx.node)) {
      if (route.target === LOCAL || route.destination === LOCAL) continue
      const target = ctx.index.node(route.target)
      if (!target) throw new Error(`Route to ${route.destination} points at a missing node`)
      let targetAttr: [string, HclExpr] | undefined
      if (target.type === NET.igw)
        targetAttr = ['gateway_id', ctx.ref(target.id, 'aws_internet_gateway')]
      else if (target.type === NET.nat)
        targetAttr = ['nat_gateway_id', ctx.ref(target.id, 'aws_nat_gateway')]
      else if (target.type === NET.peering)
        targetAttr = ['vpc_peering_connection_id', ctx.ref(target.id, 'aws_vpc_peering_connection')]
      // A gateway endpoint adds its own route through its association, never a stored one.
      if (!targetAttr) continue
      blocks.push(
        resource(
          'aws_route',
          ctx.name(ctx.node.id, `to_${route.destination.replace(/[^0-9A-Za-z]+/g, '_')}`),
          {
            route_table_id: table,
            destination_cidr_block: str(route.destination),
            [targetAttr[0]]: targetAttr[1],
          },
        ),
      )
    }

    if (cfgBool(ctx.node, 'main', false)) {
      blocks.push(
        resource('aws_main_route_table_association', ctx.name(ctx.node.id, 'main'), {
          vpc_id: ctx.ref(vpc.id, 'aws_vpc'),
          route_table_id: table,
        }),
      )
    }

    for (const w of wirings(ctx.design, 'route-table-association')) {
      if (w.to.id !== ctx.node.id) continue
      blocks.push({
        ...resource('aws_route_table_association', ctx.name(w.from.id, `assoc_${ctx.name()}`), {
          subnet_id: ctx.ref(w.from.id, 'aws_subnet'),
          route_table_id: table,
        }),
        nodeIds: [ctx.node.id, w.from.id],
        edgeId: w.edge.id,
      })
    }
    return blocks
  },
}

function ruleBlock(
  ctx: MapContext,
  direction: 'inbound' | 'outbound',
  index: number,
  rule: SecurityGroupRule,
): TfBlock {
  const type =
    direction === 'inbound'
      ? 'aws_vpc_security_group_ingress_rule'
      : 'aws_vpc_security_group_egress_rule'
  const all = rule.protocol === 'all'
  const icmp = rule.protocol === 'icmp'
  return resource(
    type,
    ctx.name(ctx.node.id, `${direction === 'inbound' ? 'in' : 'out'}_${index}`),
    {
      security_group_id: ctx.ref(ctx.node.id, 'aws_security_group'),
      ip_protocol: str(all ? '-1' : rule.protocol),
      from_port: all ? undefined : num(icmp ? -1 : rule.fromPort),
      to_port: all ? undefined : num(icmp ? -1 : rule.toPort),
      cidr_ipv4: rule.cidr ? str(rule.cidr) : undefined,
      referenced_security_group_id: rule.securityGroupId
        ? ctx.ref(rule.securityGroupId, 'aws_security_group', 'id', undefined, { order: false })
        : undefined,
      description: rule.description ? str(rule.description) : undefined,
    },
  )
}

/** AWS accepts a limited character set in a security group description. */
function sgDescription(text: string): string {
  const clean = text
    .replace(/[^a-zA-Z0-9. _\-:/()#,@[\]+=&;{}!$*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return clean || 'Managed by AWS Playground'
}

const sgMapper: TerraformMapper = {
  componentId: NET.sg,
  map: (ctx) => {
    const vpc = requireVpc(ctx)
    const blocks: TfBlock[] = [
      resource('aws_security_group', ctx.name(), {
        name_prefix: str(`${ctx.name().replace(/_/g, '-').slice(0, 30)}-`),
        description: str(sgDescription(cfgString(ctx.node, 'description', ''))),
        vpc_id: ctx.ref(vpc.id, 'aws_vpc'),
        tags: ctx.tags(),
      }),
    ]
    // Rules are separate resources, so two groups can refer to each other without a cycle.
    for (const direction of ['inbound', 'outbound'] as const) {
      sgRulesOf(ctx.node, direction).forEach((rule, i) => {
        blocks.push(ruleBlock(ctx, direction, i, rule))
      })
    }
    return blocks
  },
}

const endpointMapper: TerraformMapper = {
  componentId: NET.endpoint,
  map: (ctx) => {
    const vpc = requireVpc(ctx)
    const type = cfgString(ctx.node, 'type', 'gateway')
    const service = cfgString(ctx.node, 'service', 's3')
    const serviceName = tpl('com.amazonaws.', ctx.region, `.${service}`)
    if (type === 'gateway') {
      const tables = wirings(ctx.design, 'endpoint-association')
        .filter((w) => w.from.id === ctx.node.id)
        .map((w) => ctx.ref(w.to.id, 'aws_route_table'))
      return [
        resource('aws_vpc_endpoint', ctx.name(), {
          vpc_id: ctx.ref(vpc.id, 'aws_vpc'),
          service_name: serviceName,
          vpc_endpoint_type: str('Gateway'),
          route_table_ids: list(...tables),
          tags: ctx.tags(),
        }),
      ]
    }
    const subnet = ctx.index.ancestorOfType(ctx.node.id, NET.subnet)
    return [
      resource('aws_vpc_endpoint', ctx.name(), {
        vpc_id: ctx.ref(vpc.id, 'aws_vpc'),
        service_name: serviceName,
        vpc_endpoint_type: str('Interface'),
        subnet_ids: subnet ? list(ctx.ref(subnet.id, 'aws_subnet')) : undefined,
        security_group_ids: list(...securityGroupRefs(ctx, ctx.node.id)),
        private_dns_enabled: bool(cfgBool(ctx.node, 'privateDns', true)),
        tags: ctx.tags(),
      }),
    ]
  },
}

const peeringMapper: TerraformMapper = {
  componentId: NET.peering,
  map: (ctx) => {
    const info = peerings(ctx.design).find((p) => p.node.id === ctx.node.id)
    const [a, b] = info?.vpcs ?? []
    // A peering that does not link two VPCs yet maps to nothing (the rules flag it).
    if (!a || !b) return []
    return [
      resource('aws_vpc_peering_connection', ctx.name(), {
        vpc_id: ctx.ref(a.id, 'aws_vpc'),
        peer_vpc_id: ctx.ref(b.id, 'aws_vpc'),
        // Same account and Region: the playground never has another account to accept from.
        auto_accept: bool(true),
        tags: ctx.tags(),
      }),
    ]
  },
}

const mappers: TerraformMapper[] = [
  // Containers that are not resources: a Region is the provider's region, an AZ is a letter.
  { componentId: NET.region, map: () => [] },
  { componentId: NET.az, map: () => [] },
  vpcMapper,
  subnetMapper,
  routeTableMapper,
  igwMapper,
  natMapper,
  sgMapper,
  endpointMapper,
  peeringMapper,
]

export default mappers
