/**
 * Component ids the services module owns, and the ids of other modules it has to know about.
 * Ids are written into saved files: never rename one (docs/engineering/README.md section 7).
 */
export const SERVICE_IDS = [
  'ec2',
  'auto-scaling-group',
  'alb',
  'nlb',
  'lambda',
  'rds',
  'elasticache',
  'dynamodb',
  's3',
  'sqs',
  'api-gateway',
  'cloudfront',
  'route53',
] as const

export type ServiceId = (typeof SERVICE_IDS)[number]

const serviceSet: ReadonlySet<string> = new Set(SERVICE_IDS)

export function isServiceId(id: string): id is ServiceId {
  return serviceSet.has(id)
}

/** The learner's users on the internet (owned by the clients module, PRD-004). */
export const CLIENTS_ID = 'clients'

/** Containers owned by the network module. A traffic edge to one of them is meaningless. */
export const NETWORK_CONTAINER_IDS = ['region', 'az', 'vpc', 'subnet'] as const

/**
 * Network configuration components. They attach to services through the network module's own
 * wiring (security groups, routes, endpoints), so the connection matrix does not judge their edges.
 */
export const NETWORK_EXEMPT_IDS: ReadonlySet<string> = new Set([
  'route-table',
  'internet-gateway',
  'nat-gateway',
  'security-group',
  'vpc-endpoint',
  'vpc-peering',
])

/** Services that live outside every VPC and are reached through an AWS API or edge endpoint. */
export const NON_VPC_CALLEE_IDS: ReadonlySet<string> = new Set([
  's3',
  'dynamodb',
  'sqs',
  'api-gateway',
  'lambda',
])
