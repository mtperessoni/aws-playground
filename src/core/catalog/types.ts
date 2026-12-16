import type { ComponentType } from 'react'
import type { z } from 'zod'
import type { Size } from '../design/schema'
import type { JsonObject } from '../json'

export const CATEGORIES = [
  { id: 'network', label: 'Network' },
  { id: 'compute', label: 'Compute' },
  { id: 'data', label: 'Data' },
  { id: 'messaging', label: 'Messaging' },
  { id: 'edge', label: 'Edge' },
  { id: 'containers', label: 'Containers' },
  { id: 'observability', label: 'Observability' },
  { id: 'external', label: 'External' },
] as const

export type CategoryId = (typeof CATEGORIES)[number]['id']

interface FieldBase {
  /** Key inside the node's `config`. */
  key: string
  label: string
  help?: string
  /** Hide the field unless this returns true for the current config. */
  visibleWhen?: (config: JsonObject) => boolean
}

/** Declarative description of the settings form; the settings panel renders it. */
export type SettingField =
  | (FieldBase & { kind: 'text'; placeholder?: string })
  | (FieldBase & { kind: 'number'; min?: number; max?: number; step?: number; unit?: string })
  | (FieldBase & { kind: 'select'; options: { value: string; label: string }[] })
  | (FieldBase & { kind: 'switch' })
  | (FieldBase & { kind: 'cidr'; placeholder?: string })
  /** Pick one or several other nodes by id (e.g. subnets, security groups). Value: id or id[]. */
  | (FieldBase & { kind: 'node-refs'; nodeTypes: string[]; multiple?: boolean })
  /** A list of small records (route table routes, security group rules). Value: object[]. */
  | (FieldBase & {
      kind: 'list'
      itemFields: SettingField[]
      itemLabel?: string
      addLabel?: string
    })

export type Phase = 'skeleton' | 'next' | 'later'

export interface ComponentDefinition {
  /** Stable id used in saved files: lowercase kebab-case, e.g. `nat-gateway`. Never rename. */
  id: string
  category: CategoryId
  label: string
  /** Extra search terms for the palette ("load balancer" for `alb`). */
  aliases: string[]
  /** One sentence for the palette tooltip. */
  summary: string
  /** Icon key resolved by the design system's `ComponentIcon`; unknown keys fall back to a generic one. */
  icon: string
  /** Containers hold other components and draw as a boundary (Region, AZ, VPC, subnet). */
  container: boolean
  defaultSize: Size
  minSize?: Size
  defaultConfig: JsonObject
  /** Structural validation of `config` (types, ranges). AWS rules live in `Rule`s, not here. */
  configSchema: z.ZodType<JsonObject>
  settings: SettingField[]
  /** Lesson file id (defaults to `id`). */
  lessonId?: string
  /** Hide from the palette (components created only by other actions). */
  hidden?: boolean
  phase?: Phase
  /** Optional visual body drawn inside the node (e.g. instance type badge). */
  Body?: ComponentType<{ nodeId: string; config: JsonObject }>
}
