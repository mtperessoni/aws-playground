import type { TerraformMapper } from '@/core/terraform/mapper'

/**
 * Observability agents and vendor backends are software on a host and services outside AWS: the
 * AWS provider has no resource for them, so they map to nothing (an empty result is a statement,
 * not a gap). Log groups and dashboards are not generated: the playground does not model them.
 */
const none = (componentId: string): TerraformMapper => ({ componentId, map: () => [] })

const mappers: TerraformMapper[] = [
  none('agent-newrelic'),
  none('agent-datadog'),
  none('agent-cloudwatch'),
  none('agent-otel'),
  none('agent-fluent-bit'),
  none('backend'),
]

export default mappers
