import type { TerraformMapper } from '@/core/terraform/mapper'

/** The learner's users on the internet are drawn, not deployed: no resource. */
const mappers: TerraformMapper[] = [{ componentId: 'clients', map: () => [] }]

export default mappers
