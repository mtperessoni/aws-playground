import { getComponent } from '../catalog/registry'
import type { JsonObject } from '../json'
import { createDesign } from './design'
import { newId } from './ids'
import { autoLayout } from './layout'
import type { Design, DesignEdge, DesignNode } from './schema'

export interface NodeSpec {
  /** Parent node id (a value returned by `node()`). */
  parent?: string
  name?: string
  /** Merged over the component's `defaultConfig`. */
  config?: JsonObject
  /** Fix an id (stable ids make templates and tests readable). Defaults to a generated one. */
  id?: string
}

export interface DesignBuilder {
  node(type: string, spec?: NodeSpec): string
  edge(
    source: string,
    target: string,
    opts?: { type?: string; name?: string; config?: JsonObject; id?: string },
  ): string
  extension(key: string, value: JsonObject): DesignBuilder
  /** Lays the design out (rows inside containers) and returns it. */
  build(): Design
}

/**
 * Fluent construction of valid designs for templates, "Try it" examples and tests:
 *
 *   const b = designBuilder('Single EC2')
 *   const region = b.node('region', { name: 'us-east-1' })
 *   const vpc = b.node('vpc', { parent: region, config: { cidr: '10.0.0.0/16' } })
 *   ...
 *   export default b.build()
 */
export function designBuilder(name: string): DesignBuilder {
  const nodes: DesignNode[] = []
  const edges: DesignEdge[] = []
  const extensions: Record<string, JsonObject> = {}
  const self: DesignBuilder = {
    node(type, spec = {}) {
      const def = getComponent(type)
      const id = spec.id ?? newId(type)
      nodes.push({
        id,
        type,
        parentId: spec.parent ?? null,
        position: { x: 0, y: 0 },
        name: spec.name ?? def?.label ?? type,
        config: { ...(def?.defaultConfig ?? {}), ...(spec.config ?? {}) },
      })
      return id
    },
    edge(source, target, opts = {}) {
      const id = opts.id ?? newId('edge')
      edges.push({
        id,
        source,
        target,
        type: opts.type ?? 'traffic',
        name: opts.name,
        config: opts.config ?? {},
      })
      return id
    },
    extension(key, value) {
      extensions[key] = value
      return self
    },
    build() {
      return autoLayout({ ...createDesign(name), nodes, edges, extensions })
    },
  }
  return self
}
