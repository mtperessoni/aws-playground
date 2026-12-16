import type { CategoryId } from '@/core/catalog/types'

export type { CategoryId }

/** Static class names per category (written in full so Tailwind finds them). */
export const CATEGORY_STYLES: Record<CategoryId, { text: string; tint: string; label: string }> = {
  network: { text: 'text-cat-network', tint: 'bg-cat-network-subtle', label: 'Network' },
  compute: { text: 'text-cat-compute', tint: 'bg-cat-compute-subtle', label: 'Compute' },
  data: { text: 'text-cat-data', tint: 'bg-cat-data-subtle', label: 'Data' },
  messaging: { text: 'text-cat-messaging', tint: 'bg-cat-messaging-subtle', label: 'Messaging' },
  edge: { text: 'text-cat-edge', tint: 'bg-cat-edge-subtle', label: 'Edge' },
  containers: {
    text: 'text-cat-containers',
    tint: 'bg-cat-containers-subtle',
    label: 'Containers',
  },
  observability: {
    text: 'text-cat-observability',
    tint: 'bg-cat-observability-subtle',
    label: 'Observability',
  },
  external: { text: 'text-cat-external', tint: 'bg-cat-external-subtle', label: 'External' },
}

/**
 * Category of every component id fixed in the engineering guide (section 7). Used when a caller
 * has only the id; a `ComponentDefinition.category` always wins when it is available.
 */
export const COMPONENT_CATEGORY: Record<string, CategoryId> = {
  region: 'network',
  az: 'network',
  vpc: 'network',
  subnet: 'network',
  'route-table': 'network',
  'internet-gateway': 'network',
  'nat-gateway': 'network',
  'security-group': 'network',
  'vpc-endpoint': 'network',
  'vpc-peering': 'network',
  ec2: 'compute',
  'auto-scaling-group': 'compute',
  lambda: 'compute',
  alb: 'network',
  nlb: 'network',
  rds: 'data',
  elasticache: 'data',
  dynamodb: 'data',
  s3: 'data',
  sqs: 'messaging',
  'api-gateway': 'edge',
  cloudfront: 'edge',
  route53: 'edge',
  clients: 'external',
  'eks-cluster': 'containers',
  'eks-node-group': 'containers',
  'fargate-profile': 'containers',
  'ecs-cluster': 'containers',
  'ecs-service': 'containers',
  'agent-newrelic': 'observability',
  'agent-datadog': 'observability',
  'agent-cloudwatch': 'observability',
  'agent-otel': 'observability',
  'agent-fluent-bit': 'observability',
  backend: 'external',
}

export function categoryOf(componentId: string): CategoryId {
  return COMPONENT_CATEGORY[componentId] ?? 'external'
}
