import { z } from 'zod'
import type { JsonValue } from '../json'

export const JsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(JsonValueSchema),
    z.record(z.string(), JsonValueSchema),
  ]),
)

export const PointSchema = z.object({ x: z.number(), y: z.number() })
export const SizeSchema = z.object({ width: z.number().positive(), height: z.number().positive() })

/** A placed AWS component. `position` is relative to the parent's top-left (or the canvas origin). */
export const DesignNodeSchema = z.object({
  id: z.string().min(1),
  /** Component id registered in the catalog, e.g. `vpc`, `ec2`. Unknown ids load and are reported. */
  type: z.string().min(1),
  parentId: z.string().min(1).nullable().default(null),
  position: PointSchema,
  /** Present for containers (and nodes the learner resized). */
  size: SizeSchema.optional(),
  name: z.string().default(''),
  /** Component settings. Shape is owned by the component's `configSchema`. */
  config: z.record(z.string(), JsonValueSchema).default({}),
})

export const DesignEdgeSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  /** `traffic` is the default connection; modules may add kinds (e.g. `route`, `peering`). */
  type: z.string().min(1).default('traffic'),
  name: z.string().optional(),
  config: z.record(z.string(), JsonValueSchema).default({}),
})

export const DesignSchema = z.object({
  id: z.string().min(1),
  name: z.string().default('Untitled design'),
  createdAt: z.string(),
  updatedAt: z.string(),
  nodes: z.array(DesignNodeSchema).default([]),
  edges: z.array(DesignEdgeSchema).default([]),
  /**
   * Namespaced data owned by other modules (e.g. `simulation` load profile, `workloads`).
   * Unknown keys survive a load/save round trip.
   */
  extensions: z.record(z.string(), JsonValueSchema).default({}),
})

export type Point = z.infer<typeof PointSchema>
export type Size = z.infer<typeof SizeSchema>
export type DesignNode = z.infer<typeof DesignNodeSchema>
export type DesignEdge = z.infer<typeof DesignEdgeSchema>
export type Design = z.infer<typeof DesignSchema>

export const DEFAULT_EDGE_TYPE = 'traffic'
