/**
 * Terraform export (PRD-010). The UI imports from here; module mappers import from `./hcl` and
 * `./mapper` directly so discovery never becomes circular.
 */
export * from './coverage'
export * from './export'
export {
  AWS_PROVIDER_VERSION,
  DEFAULT_REGION,
  generateTerraform,
  resolveRegion,
  TERRAFORM_REQUIRED_VERSION,
} from './generate'
export * from './hcl'
export * from './mapper'
export * from './names'
export * from './safety'
export * from './types'
