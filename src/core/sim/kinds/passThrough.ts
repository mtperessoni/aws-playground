import { assume } from '../constants'
import type {
  ConstantUse,
  EntryVerdict,
  ModelContext,
  ModelInstance,
  NodeRole,
  SimModel,
  StepInput,
  StepOutput,
} from '../types'
import { fixedLatency, limit } from './common'

export interface PassThroughOptions {
  type: string
  role?: Extract<NodeRole, 'edge' | 'network' | 'gateway'>
  /** Latency this hop adds, in ms. */
  latencyMs?: (ctx: ModelContext) => number
  /** A hard cap in requests per second, when the component has a published one. */
  capacityRps?: (ctx: ModelContext) => number | undefined
  /** Extra constants (with their sources) the component wants on the assumptions list. */
  constants?: (ctx: ModelContext) => ConstantUse[]
  internetEntry?: (ctx: ModelContext) => EntryVerdict
  /** Entry-point timeout the component declares, in ms. */
  timeoutMs?: (ctx: ModelContext) => number | undefined
}

export const DEFAULT_HOP_LATENCY_MS = 1

/** Forwards everything it receives (Route 53, an internet gateway, a route, ...) after a fixed latency. */
export function passThroughModel(opts: PassThroughOptions): SimModel {
  return {
    type: opts.type,
    role: opts.role ?? 'edge',
    internetEntry: opts.internetEntry,
    create(ctx): ModelInstance {
      const latencyMs = opts.latencyMs?.(ctx) ?? DEFAULT_HOP_LATENCY_MS
      const cap = opts.capacityRps?.(ctx)
      const constants: ConstantUse[] = [
        assume(
          `${opts.type}.hop-latency`,
          'Latency added by this hop',
          latencyMs,
          'Network and processing time of a pass-through hop; AWS publishes no figure.',
          { unit: 'ms' },
        ),
        ...(opts.constants?.(ctx) ?? []),
      ]
      return {
        metricLabel: 'traffic',
        timeoutMs: opts.timeoutMs?.(ctx),
        constants: () => constants,
        limits: () => ({
          capacity: limit(
            'passthrough-capacity',
            'Throughput limit',
            'throughput',
            'Traffic above the limit is dropped.',
            'This component has a published throughput ceiling.',
          ),
        }),
        step(i: StepInput): StepOutput {
          const served = cap === undefined ? i.arrival : Math.min(i.arrival, cap)
          const dropped = i.arrival - served
          return {
            served,
            errors: dropped > 0 ? [{ cause: 'throttle', rate: dropped, limit: 'capacity' }] : [],
            queue: 0,
            latency: fixedLatency(latencyMs),
            utilisation: cap ? Math.min(1, served / cap) : 0,
            load: cap ? i.arrival / cap : 0,
            capacity: cap,
          }
        },
      }
    },
  }
}
