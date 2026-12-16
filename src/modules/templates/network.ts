import type { DesignBuilder } from '@/core/design/builder'
import type { JsonObject } from '@/core/json'

/**
 * Small pieces the VPC-based templates share. Config keys follow the network module's contract
 * (docs/trds/TRD-002-rules-engine/README.md B1): routes are `{ destination, target }` with the
 * target a node id or `local`, security group rules name a protocol, ports and one source.
 */

const LOCAL = 'local'
const REGION = 'us-east-1'

export function region(b: DesignBuilder): string {
  return b.node('region', { id: 'region', name: REGION, config: { code: REGION } })
}

export function vpc(b: DesignBuilder, regionId: string, name: string, cidr = '10.0.0.0/16') {
  return b.node('vpc', { id: 'vpc', parent: regionId, name, config: { cidr } })
}

export function zone(b: DesignBuilder, vpcId: string, letter: string): string {
  return b.node('az', {
    id: `az-${letter}`,
    parent: vpcId,
    name: `${REGION}${letter}`,
    config: { zone: letter },
  })
}

export function subnet(
  b: DesignBuilder,
  azId: string,
  id: string,
  name: string,
  cidr: string,
  opts: { publicIp?: boolean } = {},
): string {
  return b.node('subnet', {
    id,
    parent: azId,
    name,
    config: { cidr, autoAssignPublicIp: opts.publicIp ?? false },
  })
}

/** A route table sending `0.0.0.0/0` to `target`, used by the given subnets (one table per subnet). */
export function defaultRoute(
  b: DesignBuilder,
  vpcId: string,
  id: string,
  name: string,
  target: string,
  subnets: string[],
): string {
  const table = b.node('route-table', {
    id,
    parent: vpcId,
    name,
    config: {
      main: false,
      routes: [
        { destination: LOCAL, target: LOCAL },
        { destination: '0.0.0.0/0', target },
      ],
    },
  })
  for (const s of subnets) b.edge(s, table, { id: `assoc-${s}`, type: 'association' })
  return table
}

export interface IngressRule {
  /** One of `cidr` or `from` (another security group's node id). */
  cidr?: string
  from?: string
  port: number
  note: string
}

/** A security group with allow-rules in, everything out (the AWS default). */
export function securityGroup(
  b: DesignBuilder,
  vpcId: string,
  id: string,
  name: string,
  description: string,
  inbound: IngressRule[],
): string {
  const rules: JsonObject[] = inbound.map((r) => ({
    protocol: 'tcp',
    fromPort: r.port,
    toPort: r.port,
    ...(r.from ? { securityGroupId: r.from } : { cidr: r.cidr ?? '0.0.0.0/0' }),
    description: r.note,
  }))
  return b.node('security-group', {
    id,
    parent: vpcId,
    name,
    config: { description, inbound: rules },
  })
}

/** Attach a security group to a resource (the network module reads `security-group` edges). */
export function attach(b: DesignBuilder, resourceId: string, sgId: string): void {
  b.edge(resourceId, sgId, { id: `sg-${resourceId}-${sgId}`, type: 'security-group' })
}
