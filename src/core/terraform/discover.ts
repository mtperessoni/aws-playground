import { registerTerraformMappers, type TerraformMapper } from './mapper'

/**
 * Mappers are discovered by convention, like components and rules:
 *   src/modules/<name>/terraform.ts   default export: TerraformMapper[]
 * Module files import from `@/core/terraform/hcl` and `@/core/terraform/mapper` only (never from
 * the index, which imports this file).
 */
const files = import.meta.glob<{ default: TerraformMapper[] }>('/src/modules/*/terraform.ts', {
  eager: true,
})

/** Throws when two files map the same component: the export would silently pick one. */
export function assertUniqueMappers(entries: [path: string, mappers: TerraformMapper[]][]): void {
  const seen = new Map<string, string>()
  for (const [path, mappers] of entries) {
    for (const m of mappers) {
      const prev = seen.get(m.componentId)
      if (prev)
        throw new Error(`Duplicate Terraform mapper for "${m.componentId}" in ${path} and ${prev}`)
      seen.set(m.componentId, path)
    }
  }
}

const entries = Object.entries(files).map(
  ([path, m]) => [path, m.default] as [string, TerraformMapper[]],
)
assertUniqueMappers(entries)
for (const [, mappers] of entries) registerTerraformMappers(mappers)

export const discoveredMapperFiles = entries.map(([path]) => path)
