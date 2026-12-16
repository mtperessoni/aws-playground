import { createDesign } from '../../design/design'
import type { Design, DesignNode } from '../../design/schema'
import { bool, resource, str, tpl } from '../hcl'
import type { TerraformMapper } from '../mapper'

/**
 * Test-local fake mappers for `region`, `vpc` and `subnet`. The real AWS mappings are written by
 * the network and services modules (`src/modules/<m>/terraform.ts`); these only prove the
 * framework and the validate pipeline end to end.
 */
export const fakeMappers: TerraformMapper[] = [
  { componentId: 'region', map: () => [] },
  {
    componentId: 'vpc',
    map: (ctx) => [
      resource('aws_vpc', ctx.name(), {
        cidr_block: ctx.variable({
          name: 'cidr_block',
          type: 'string',
          default: (ctx.node.config.cidr as string | undefined) ?? '10.0.0.0/16',
          description: `CIDR block of ${ctx.node.name}`,
        }),
        enable_dns_support: bool(true),
        tags: ctx.tags(),
      }),
    ],
  },
  {
    componentId: 'subnet',
    map: (ctx) => {
      const vpc = ctx.index.ancestorOfType(ctx.node.id, 'vpc')
      if (!vpc) throw new Error('A subnet needs a VPC')
      return [
        resource('aws_subnet', ctx.name(), {
          vpc_id: ctx.ref(vpc.id, 'aws_vpc'),
          cidr_block: ctx.variable({
            name: 'cidr_block',
            type: 'string',
            default: (ctx.node.config.cidr as string | undefined) ?? '10.0.1.0/24',
            description: `CIDR block of ${ctx.node.name}`,
          }),
          availability_zone: tpl(ctx.region, 'a'),
          tags: ctx.tags({ Tier: str('public') }),
        }),
      ]
    },
  },
]

function node(
  id: string,
  type: string,
  parentId: string | null,
  name: string,
  config: DesignNode['config'] = {},
): DesignNode {
  return { id, type, parentId, position: { x: 10, y: 10 }, name, config }
}

/** Region -> VPC -> two subnets. Nodes are listed children-first on purpose (ordering test). */
export function fixtureDesign(): Design {
  return {
    ...createDesign('Fixture network'),
    id: 'design-fixture',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    nodes: [
      node('sn-b', 'subnet', 'vpc-1', 'Public B', { cidr: '10.0.2.0/24' }),
      node('sn-a', 'subnet', 'vpc-1', 'Public A', { cidr: '10.0.1.0/24' }),
      node('vpc-1', 'vpc', 'region-1', 'Main VPC', { cidr: '10.0.0.0/16' }),
      node('region-1', 'region', null, 'eu-west-1', { region: 'eu-west-1' }),
    ],
    edges: [],
  }
}
