import type { DesignIndex } from '../design/design'
import type { Design, DesignNode } from '../design/schema'
import type { JsonValue } from '../json'
import type { HclExpr, TfBlock } from './hcl'

/** Value types a Terraform variable can be declared with (checked against the default). */
export type VariableType = 'string' | 'number' | 'bool' | 'list(string)' | 'map(string)'

export interface VariableSpec {
  /**
   * Variable name. By default it is prefixed with the node's resource name (`main_cidr_block`) so
   * two VPCs never collide; pass `scope: 'global'` for a design-wide variable (`region`).
   */
  name: string
  type: VariableType
  /** The design's value: the export always has a working default (REQ-010.5). */
  default: JsonValue
  description?: string
  scope?: 'node' | 'global'
}

export interface RefOptions {
  /**
   * False when the reference must not order the nodes (the other node already depends on this one
   * the other way round, so ordering both ways would be a cycle between nodes).
   */
  order?: boolean
}

/** What a mapper sees while mapping one node. Everything it needs to stay pure and deterministic. */
export interface MapContext {
  node: DesignNode
  design: Design
  index: DesignIndex
  /**
   * Resource name (the second label of `resource "aws_x" "<name>"`) for a node. Unique and a valid
   * identifier. With `suffix` it names a second resource of the same node (`web_tg`).
   * Defaults to the node being mapped.
   */
  name(nodeId?: string, suffix?: string): string
  /**
   * Reference to an attribute of the resource another node (or this one) produces, e.g.
   * `ref(subnetId, 'aws_subnet')` -> `aws_subnet.public_a.id`. Records a dependency edge used for
   * ordering, and the export fails with an `unresolved-reference` diagnostic when no mapper
   * emitted that resource.
   */
  ref(
    nodeId: string,
    resourceType: string,
    attribute?: string,
    suffix?: string,
    options?: RefOptions,
  ): HclExpr
  /** Declare a variable (in `variables.tf`) and get the expression that reads it. */
  variable(spec: VariableSpec): HclExpr
  /** `var.region`: the provider region, which the generator exposes as a variable. */
  region: HclExpr
  /** The region code the design is drawn in, for mappers that need to derive names from it. */
  regionCode: string
  /** `{ Name = <node name>, ...extra }` for a `tags` attribute. */
  tags(extra?: Record<string, HclExpr>): HclExpr
}

export interface TerraformMapper {
  /** Catalog component id this mapper handles (`subnet`). An empty result is valid (a Region). */
  componentId: string
  /**
   * Turn one node into top-level blocks (`resource`, `data`, `locals`, `output`, `variable`).
   * Pure: same design, same blocks. `terraform`, `provider` and `module` blocks belong to the
   * generator; credentials, backends and account ids are never emitted.
   */
  map(ctx: MapContext): TfBlock[]
}

const mappers = new Map<string, TerraformMapper>()

export function registerTerraformMappers(defs: readonly TerraformMapper[]): void {
  for (const def of defs) mappers.set(def.componentId, def)
}

export function getTerraformMapper(componentId: string): TerraformMapper | undefined {
  return mappers.get(componentId)
}

export function listTerraformMappers(): TerraformMapper[] {
  return [...mappers.values()]
}

/** Test helper. */
export function clearTerraformMappers(): void {
  mappers.clear()
}
