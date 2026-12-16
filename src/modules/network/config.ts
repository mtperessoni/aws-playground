import { z } from 'zod'
import type { DesignNode } from '@/core/design/schema'
import type { JsonObject } from '@/core/json'

/**
 * The `config` shape of every network component. These keys are written into saved files and read
 * by templates, simulation and Terraform: add keys freely, never rename or remove one.
 * Documented in docs/trds/TRD-002-rules-engine/README.md.
 */

export const NET = {
  region: 'region',
  az: 'az',
  vpc: 'vpc',
  subnet: 'subnet',
  routeTable: 'route-table',
  igw: 'internet-gateway',
  nat: 'nat-gateway',
  sg: 'security-group',
  endpoint: 'vpc-endpoint',
  peering: 'vpc-peering',
} as const

/** Component ids this module owns. */
export const NETWORK_IDS: readonly string[] = Object.values(NET)

export const REGION_OPTIONS = [
  { value: 'us-east-1', label: 'us-east-1 (N. Virginia)' },
  { value: 'us-east-2', label: 'us-east-2 (Ohio)' },
  { value: 'us-west-2', label: 'us-west-2 (Oregon)' },
  { value: 'eu-west-1', label: 'eu-west-1 (Ireland)' },
  { value: 'eu-central-1', label: 'eu-central-1 (Frankfurt)' },
  { value: 'sa-east-1', label: 'sa-east-1 (Sao Paulo)' },
  { value: 'ap-southeast-1', label: 'ap-southeast-1 (Singapore)' },
] as const

export const ZONE_OPTIONS = ['a', 'b', 'c', 'd', 'e', 'f'].map((z) => ({
  value: z,
  label: `Zone ${z}`,
}))

/** Services that have a gateway endpoint (the only two AWS offers). */
export const GATEWAY_ENDPOINT_SERVICES = ['s3', 'dynamodb'] as const

/** Services offered for interface endpoints in the palette (S3 and DynamoDB included). */
export const ENDPOINT_SERVICES = [
  { value: 's3', label: 'Amazon S3' },
  { value: 'dynamodb', label: 'Amazon DynamoDB' },
  { value: 'sqs', label: 'Amazon SQS' },
  { value: 'sns', label: 'Amazon SNS' },
  { value: 'lambda', label: 'AWS Lambda' },
  { value: 'execute-api', label: 'Amazon API Gateway (execute-api)' },
  { value: 'secretsmanager', label: 'AWS Secrets Manager' },
  { value: 'ssm', label: 'AWS Systems Manager' },
  { value: 'kms', label: 'AWS KMS' },
  { value: 'sts', label: 'AWS STS' },
  { value: 'logs', label: 'Amazon CloudWatch Logs' },
  { value: 'monitoring', label: 'Amazon CloudWatch' },
  { value: 'ecr.api', label: 'Amazon ECR (API)' },
  { value: 'ecr.dkr', label: 'Amazon ECR (Docker)' },
  { value: 'ec2', label: 'Amazon EC2 API' },
  { value: 'events', label: 'Amazon EventBridge' },
] as const

/** Component id of a service that lives outside the VPC -> the endpoint `service` that reaches it. */
export const ENDPOINT_SERVICE_OF_COMPONENT: Record<string, string> = {
  s3: 's3',
  dynamodb: 'dynamodb',
  sqs: 'sqs',
  lambda: 'lambda',
  'api-gateway': 'execute-api',
}

/** Nodes that stand for "the internet": the learner's clients and vendor backends. */
export const INTERNET_COMPONENTS: readonly string[] = ['clients', 'backend']
/** `canReach(design, from, INTERNET_ID)` asks about the internet without a node on the canvas. */
export const INTERNET_ID = 'internet'

export type Protocol = 'tcp' | 'udp' | 'icmp' | 'all'

export interface SecurityGroupRule {
  protocol: Protocol
  /** Ignored when `protocol` is `all`. */
  fromPort: number
  toPort: number
  /** Source (inbound) or destination (outbound) as a CIDR... */
  cidr?: string
  /** ...or as another security group's node id. Exactly one of the two is set. */
  securityGroupId?: string
  description?: string
}

export type RouteEntry = {
  /** A CIDR, or `local` (the VPC CIDR), or `pl:<service>` for an endpoint's prefix list. */
  destination: string
  /** `local` or the node id of an internet gateway, NAT gateway, gateway endpoint or peering. */
  target: string
}

export const LOCAL = 'local'

const portSchema = z.number().int().min(0).max(65535)

export const securityGroupRuleSchema = z.object({
  protocol: z.enum(['tcp', 'udp', 'icmp', 'all']),
  fromPort: portSchema,
  toPort: portSchema,
  cidr: z.string().optional(),
  securityGroupId: z.string().optional(),
  description: z.string().optional(),
})

export const routeEntrySchema = z.object({ destination: z.string(), target: z.string() })

const loose = <T extends z.ZodRawShape>(shape: T) =>
  z.object(shape).loose() as unknown as z.ZodType<JsonObject>

export const schemas = {
  region: loose({ code: z.string().min(1) }),
  az: loose({ zone: z.string().regex(/^[a-z]$/) }),
  vpc: loose({
    cidr: z.string(),
    enableDnsSupport: z.boolean(),
    enableDnsHostnames: z.boolean(),
  }),
  subnet: loose({ cidr: z.string(), autoAssignPublicIp: z.boolean() }),
  routeTable: loose({ main: z.boolean(), routes: z.array(routeEntrySchema) }),
  igw: loose({}),
  nat: loose({ mode: z.enum(['zonal', 'regional']), elasticIp: z.boolean() }),
  sg: loose({
    description: z.string(),
    inbound: z.array(securityGroupRuleSchema),
    outbound: z.array(securityGroupRuleSchema),
  }),
  endpoint: loose({
    type: z.enum(['gateway', 'interface']),
    service: z.string().min(1),
    privateDns: z.boolean(),
  }),
  peering: loose({}),
}

export const defaults = {
  region: { code: 'us-east-1' },
  az: { zone: 'a' },
  vpc: { cidr: '10.0.0.0/16', enableDnsSupport: true, enableDnsHostnames: true },
  subnet: { cidr: '10.0.1.0/24', autoAssignPublicIp: false },
  routeTable: { main: false, routes: [{ destination: LOCAL, target: LOCAL }] },
  igw: {},
  nat: { mode: 'zonal', elasticIp: true },
  sg: {
    description: 'Managed by AWS Playground',
    inbound: [],
    outbound: [{ protocol: 'all', fromPort: 0, toPort: 65535, cidr: '0.0.0.0/0' }],
  },
  endpoint: { type: 'gateway', service: 's3', privateDns: true },
  peering: {},
} satisfies Record<string, JsonObject>

// ---- tolerant readers (a file may hold anything: never throw) -------------------------------

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

export function str(node: DesignNode, key: string): string | undefined {
  const v = node.config[key]
  return typeof v === 'string' ? v : undefined
}

export function bool(node: DesignNode, key: string): boolean | undefined {
  const v = node.config[key]
  return typeof v === 'boolean' ? v : undefined
}

export function routesOf(node: DesignNode): RouteEntry[] {
  const raw = node.config.routes
  if (!Array.isArray(raw)) return []
  return raw.flatMap((r) =>
    isObject(r) && typeof r.destination === 'string' && typeof r.target === 'string'
      ? [{ destination: r.destination, target: r.target }]
      : [],
  )
}

export function sgRulesOf(
  node: DesignNode,
  direction: 'inbound' | 'outbound',
): SecurityGroupRule[] {
  const raw = node.config[direction]
  if (!Array.isArray(raw)) return []
  return raw.flatMap((r): SecurityGroupRule[] => {
    if (!isObject(r)) return []
    const protocol = r.protocol
    if (protocol !== 'tcp' && protocol !== 'udp' && protocol !== 'icmp' && protocol !== 'all')
      return []
    const fromPort = typeof r.fromPort === 'number' ? r.fromPort : 0
    const toPort = typeof r.toPort === 'number' ? r.toPort : 65535
    return [
      {
        protocol,
        fromPort,
        toPort,
        cidr: typeof r.cidr === 'string' ? r.cidr : undefined,
        securityGroupId: typeof r.securityGroupId === 'string' ? r.securityGroupId : undefined,
        description: typeof r.description === 'string' ? r.description : undefined,
      },
    ]
  })
}

// ---- config patches the settings panel can hand to `proposeConfig` --------------------------

/** Append a route; replaces an existing route with the same destination. */
export function withRoute(node: DesignNode, route: RouteEntry): JsonObject {
  const routes = routesOf(node).filter((r) => r.destination !== route.destination)
  return { routes: [...routes, route] }
}

/** Remove the route to `destination`. The local route is removed too when asked: the rule refuses it. */
export function withoutRoute(node: DesignNode, destination: string): JsonObject {
  return { routes: routesOf(node).filter((r) => r.destination !== destination) }
}

export function withSgRule(
  node: DesignNode,
  direction: 'inbound' | 'outbound',
  rule: SecurityGroupRule,
): JsonObject {
  const rules = sgRulesOf(node, direction).map((r) => ({ ...r }) as JsonObject)
  return { [direction]: [...rules, JSON.parse(JSON.stringify(rule)) as JsonObject] }
}

export function withoutSgRule(
  node: DesignNode,
  direction: 'inbound' | 'outbound',
  index: number,
): JsonObject {
  const rules = sgRulesOf(node, direction)
    .filter((_, i) => i !== index)
    .map((r) => JSON.parse(JSON.stringify(r)) as JsonObject)
  return { [direction]: rules }
}
