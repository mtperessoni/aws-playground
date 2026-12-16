import { listComponents } from '../catalog/registry'
import { listTerraformMappers, type TerraformMapper } from './mapper'

/**
 * Component ids the engineering guide fixes for the skeleton (section 7). Containers that produce
 * no resource (`region`, `az`) still need a mapper that says so, and `clients` is the learner's
 * users outside AWS, so its mapper returns nothing.
 */
export const SKELETON_COMPONENT_IDS: readonly string[] = [
  'region',
  'az',
  'vpc',
  'subnet',
  'route-table',
  'internet-gateway',
  'nat-gateway',
  'security-group',
  'vpc-endpoint',
  'vpc-peering',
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
  'clients',
]

export interface MappingCoverage {
  covered: string[]
  missing: string[]
}

/** REQ-010.2: which components have a mapper and which do not. */
export function mappingCoverage(
  componentIds: readonly string[],
  mappers: readonly TerraformMapper[] = listTerraformMappers(),
): MappingCoverage {
  const have = new Set(mappers.map((m) => m.componentId))
  const ids = [...new Set(componentIds)].sort()
  return {
    covered: ids.filter((id) => have.has(id)),
    missing: ids.filter((id) => !have.has(id)),
  }
}

/** Coverage over the registered catalog plus the fixed skeleton list. */
export function catalogCoverage(
  mappers: readonly TerraformMapper[] = listTerraformMappers(),
): MappingCoverage {
  return mappingCoverage([...SKELETON_COMPONENT_IDS, ...listComponents().map((c) => c.id)], mappers)
}
