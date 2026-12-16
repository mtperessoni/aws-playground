import { getComponent } from '@/core/catalog/registry'
import type { Design } from '@/core/design/schema'
import { TEMPLATE_EXTENSION_KEY, type Template } from './types'

/** Component ids a card does not list: the boundaries a design is drawn in, plumbing and the traffic source. */
const NOT_LISTED = new Set(['region', 'az', 'vpc', 'subnet', 'route-table', 'clients'])

/** Distinct component ids of a design that are worth naming on a card, in design order. */
export function deriveComponentsUsed(design: Design): string[] {
  const seen = new Set<string>()
  for (const node of design.nodes) {
    if (NOT_LISTED.has(node.type) || getComponent(node.type)?.container) continue
    seen.add(node.type)
  }
  return [...seen]
}

type TemplateSpec = Omit<Template, 'componentsUsed' | 'build'> & {
  build(): Design
}

/**
 * Builds a `Template` from its data. `componentsUsed` is derived from the design the first time it
 * is read (the catalog is registered by then), so it can never disagree with `build()`. Every copy
 * records the template it came from in `extensions.templates`.
 */
export function defineTemplate(spec: TemplateSpec): Template {
  let used: readonly string[] | undefined
  const { build, ...rest } = spec
  const template: Template = {
    ...rest,
    get componentsUsed() {
      used ??= deriveComponentsUsed(build())
      return used
    },
    build() {
      const design = build()
      return {
        ...design,
        extensions: { ...design.extensions, [TEMPLATE_EXTENSION_KEY]: { id: spec.id } },
      }
    },
  }
  return template
}
