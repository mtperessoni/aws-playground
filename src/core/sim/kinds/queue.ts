import type { JsonObject } from '../../json'
import { assume, cite, DOCS } from '../constants'
import type {
  ConstantUse,
  LimitInfo,
  ModelContext,
  ModelInstance,
  SimModel,
  StepInput,
  StepOutput,
} from '../types'
import { bool, fixedLatency, limit } from './common'

export interface QueueParams {
  label: string
  fifo: boolean
  /** Messages per second the queue accepts; `undefined` is "nearly unlimited" (standard queue). */
  maxRps: number | undefined
  baseLatencyMs: number
  constants: ConstantUse[]
}

/** Reads a queue's settings from a node's config (keys in TRD-004 section 6). */
export function sqsParams(config: JsonObject): QueueParams {
  const fifo = config.queueType === 'fifo' || bool(config, 'fifo', false)
  const baseLatencyMs = 10
  const constants: ConstantUse[] = [
    cite('sqs.retention', 'Message retention (default)', '4 days', DOCS.sqsQuotas),
    cite('sqs.visibility-timeout', 'Visibility timeout (default)', 30, DOCS.sqsQuotas, {
      unit: 's',
    }),
    assume('sqs.latency', 'Send latency', baseLatencyMs, 'AWS publishes no figure.', {
      unit: 'ms',
    }),
  ]
  if (fifo) {
    constants.push(
      cite('sqs.fifo-throughput', 'FIFO queue throughput per partition', 300, DOCS.sqsQuotas, {
        unit: 'msg/s',
        note: 'Per API action without batching and without high-throughput mode.',
      }),
    )
  } else {
    constants.push(
      cite(
        'sqs.standard-throughput',
        'Standard queue throughput',
        'nearly unlimited',
        DOCS.sqsQuotas,
      ),
    )
  }
  return { label: 'SQS', fifo, maxRps: fifo ? 300 : undefined, baseLatencyMs, constants }
}

/**
 * A queue between producers and consumers. Producers succeed as soon as the message is accepted;
 * consumers receive at most what they can process, so a slow consumer makes the backlog (and the
 * age of the oldest message) grow instead of failing requests.
 */
export class MessageQueue {
  readonly params: QueueParams
  private depth = 0
  private readonly consumers: string[]
  constructor(params: QueueParams, consumers: string[]) {
    this.params = params
    this.consumers = consumers
  }

  constants(): ConstantUse[] {
    return this.params.constants
  }

  limits(): Record<string, LimitInfo> {
    return {
      'fifo-throughput': limit(
        'fifo-throughput',
        'FIFO queue throughput',
        'messages per second',
        'The FIFO queue accepts at most 300 messages per second per partition; the rest are throttled.',
        'FIFO queues keep order, which limits how much of the work can run in parallel.',
        'sqs.fifo-throughput',
      ),
    }
  }

  step(i: StepInput): StepOutput {
    const p = this.params
    const accepted = p.maxRps === undefined ? i.arrival : Math.min(i.arrival, p.maxRps)
    const throttled = i.arrival - accepted
    // What the consumers can take: their capacity as of the previous tick (unknown on the first tick).
    let consumerCap = Number.POSITIVE_INFINITY
    if (this.consumers.length > 0) {
      let sum = 0
      let limited = true
      let seen = 0
      for (const id of this.consumers) {
        const probe = i.probe(id)
        if (!probe) continue
        seen++
        // A consumer with no limit of its own (pass-through, unmodelled) takes everything.
        if (probe.capacity === undefined) limited = false
        else sum += probe.capacity
      }
      if (seen > 0 && limited) consumerCap = sum
    }
    const available = this.depth / i.dt + accepted
    const forward = this.consumers.length === 0 ? 0 : Math.min(available, consumerCap)
    this.depth = Math.max(0, this.depth + (accepted - forward) * i.dt)
    const age = forward > 0 ? this.depth / forward : this.depth > 0 ? Number.MAX_SAFE_INTEGER : 0
    return {
      served: accepted,
      forward,
      errors:
        throttled > 0 ? [{ cause: 'throttle', rate: throttled, limit: 'fifo-throughput' }] : [],
      queue: this.depth,
      latency: fixedLatency(p.baseLatencyMs),
      utilisation: p.maxRps ? Math.min(1, accepted / p.maxRps) : 0,
      load: p.maxRps ? i.arrival / p.maxRps : 0,
      capacity: p.maxRps,
      metrics: { depth: this.depth, ageOfOldestS: Math.min(age, 1e9) },
    }
  }
}

export interface QueueModelOptions {
  type: string
  params: (ctx: ModelContext) => QueueParams
}

export function queueModel(opts: QueueModelOptions): SimModel {
  return {
    type: opts.type,
    role: 'queue',
    create(ctx): ModelInstance {
      const q = new MessageQueue(
        opts.params(ctx),
        // A queue pointing at a queue is a dead-letter link, not a consumer.
        ctx.downstream.filter((d) => d.role !== 'queue').map((d) => d.nodeId),
      )
      return {
        metricLabel: 'messages',
        async: true,
        constants: () => q.constants(),
        limits: () => q.limits(),
        step: (i) => q.step(i),
      }
    },
  }
}
