import { assume } from '../constants'
import type { ConstantUse, ModelContext, ModelInstance, SimModel } from '../types'
import { fixedLatency } from './common'

export interface SourceParams {
  /** How long a client waits before it gives up, ms (REQ-004.5: 30 s, `assumed`). */
  timeoutMs: number
  /** Round trip over the internet added to every request, ms. */
  rttMs: number
}

export const DEFAULT_CLIENT_TIMEOUT_S = 30

/** The users on the internet where load enters. Emits the load profile; adds no failure of its own. */
export function sourceModel(opts: {
  type: string
  params: (ctx: ModelContext) => SourceParams
}): SimModel {
  return {
    type: opts.type,
    role: 'source',
    create(ctx): ModelInstance {
      const p = opts.params(ctx)
      const constants: ConstantUse[] = [
        assume(
          'clients.timeout',
          'Client timeout',
          p.timeoutMs / 1000,
          'Browsers and SDKs time out after tens of seconds; AWS publishes no client figure. Used when no entry point sets a timeout.',
          { unit: 's' },
        ),
        assume(
          'clients.rtt',
          'Internet round trip',
          p.rttMs,
          'Set by the learner; 0 leaves only the AWS-side latency.',
          { unit: 'ms' },
        ),
      ]
      return {
        metricLabel: 'request rate',
        timeoutMs: p.timeoutMs,
        constants: () => constants,
        limits: () => ({}),
        step: (i) => ({
          served: i.arrival,
          errors: [],
          queue: 0,
          latency: fixedLatency(p.rttMs),
          utilisation: 0,
          load: 0,
        }),
      }
    },
  }
}
