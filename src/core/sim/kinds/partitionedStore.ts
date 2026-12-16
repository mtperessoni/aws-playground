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
import { bool, fixedLatency, limit, num } from './common'

export interface PartitionedStoreParams {
  label: string
  /** Read units one partition delivers per second. */
  readUnitsPerPartition: number
  /** Write units one partition delivers per second. */
  writeUnitsPerPartition: number
  /** Share of the traffic that lands on the busiest partition (1 = a single hot key). */
  hotShare: number
  /** Strongly consistent reads cost twice an eventually consistent one. */
  consistentReads: boolean
  baseLatencyMs: number
  constants: ConstantUse[]
}

/** Reads a DynamoDB table's settings from a node's config (keys in TRD-004 section 6). */
export function dynamoParams(config: JsonObject): PartitionedStoreParams {
  const partitions = Math.max(1, Math.floor(num(config, 'partitions', 10)))
  const hotShare = Math.min(1, Math.max(0, num(config, 'hotKeyShare', 1 / partitions)))
  const consistentReads = bool(config, 'consistentReads', false)
  const baseLatencyMs = 5
  return {
    label: 'DynamoDB',
    readUnitsPerPartition: 3000,
    writeUnitsPerPartition: 1000,
    hotShare,
    consistentReads,
    baseLatencyMs,
    constants: [
      cite(
        'dynamodb.partition-read-units',
        'Read units per partition per second',
        3000,
        DOCS.dynamoPartitions,
        {
          unit: 'RRU/s',
          note: 'One read unit is one strongly consistent read of up to 4 KB per second, or two eventually consistent reads.',
        },
      ),
      cite(
        'dynamodb.partition-write-units',
        'Write units per partition per second',
        1000,
        DOCS.dynamoPartitions,
        {
          unit: 'WRU/s',
          note: 'One write unit is one write of up to 1 KB per second.',
        },
      ),
      assume(
        'dynamodb.hot-share',
        'Share of traffic on the busiest partition',
        hotShare,
        'Set by the learner (hot key share); defaults to an even spread over the partitions.',
      ),
      assume(
        'dynamodb.latency',
        'Request latency',
        baseLatencyMs,
        'DynamoDB advertises single-digit millisecond latency; no exact figure.',
        { unit: 'ms' },
      ),
    ],
  }
}

/**
 * A key-value table with per-partition throughput limits (REQ-004.18): the partition that takes
 * `hotShare` of the traffic is throttled beyond 3,000 read or 1,000 write units per second.
 */
export class PartitionedStore {
  readonly params: PartitionedStoreParams
  constructor(params: PartitionedStoreParams) {
    this.params = params
  }

  constants(): ConstantUse[] {
    return this.params.constants
  }

  limits(): Record<string, LimitInfo> {
    return {
      'partition-writes': limit(
        'partition-writes',
        'Partition write throughput',
        'write units',
        'The busiest partition passed 1,000 write units per second; further writes to it are throttled.',
        'DynamoDB spreads items over partitions by key, and each partition has a fixed throughput; one hot key cannot use the table total.',
        'dynamodb.partition-write-units',
      ),
      'partition-reads': limit(
        'partition-reads',
        'Partition read throughput',
        'read units',
        'The busiest partition passed 3,000 read units per second; further reads from it are throttled.',
        'DynamoDB spreads items over partitions by key, and each partition has a fixed throughput.',
        'dynamodb.partition-read-units',
      ),
    }
  }

  step(i: StepInput): StepOutput {
    const p = this.params
    const itemKB = Math.max(i.work.payloadKB, 0.001)
    const readCost = Math.ceil(itemKB / 4) * (p.consistentReads ? 1 : 0.5)
    const writeCost = Math.ceil(itemKB)
    const reads = i.arrival * i.readRatio
    const writes = i.arrival - reads
    const hotReadUnits = reads * readCost * p.hotShare
    const hotWriteUnits = writes * writeCost * p.hotShare
    const readPass =
      hotReadUnits > p.readUnitsPerPartition ? p.readUnitsPerPartition / hotReadUnits : 1
    const writePass =
      hotWriteUnits > p.writeUnitsPerPartition ? p.writeUnitsPerPartition / hotWriteUnits : 1
    const readServed = reads * (1 - p.hotShare + p.hotShare * readPass)
    const writeServed = writes * (1 - p.hotShare + p.hotShare * writePass)
    const errors: StepOutput['errors'] = []
    if (reads - readServed > 1e-9)
      errors.push({ cause: 'throttle', rate: reads - readServed, limit: 'partition-reads' })
    if (writes - writeServed > 1e-9)
      errors.push({ cause: 'throttle', rate: writes - writeServed, limit: 'partition-writes' })
    const util = Math.max(
      Math.min(1, hotReadUnits / p.readUnitsPerPartition),
      Math.min(1, hotWriteUnits / p.writeUnitsPerPartition),
    )
    const capacity = Math.min(
      p.hotShare > 0 ? p.readUnitsPerPartition / (readCost * p.hotShare) : Number.MAX_SAFE_INTEGER,
      p.hotShare > 0
        ? p.writeUnitsPerPartition / (writeCost * p.hotShare)
        : Number.MAX_SAFE_INTEGER,
    )
    return {
      served: readServed + writeServed,
      errors,
      queue: 0,
      latency: fixedLatency(p.baseLatencyMs),
      utilisation: util,
      load: Math.max(
        hotReadUnits / p.readUnitsPerPartition,
        hotWriteUnits / p.writeUnitsPerPartition,
      ),
      capacity: Math.min(capacity, Number.MAX_SAFE_INTEGER),
      quotas: {
        partitionReadUnits: {
          limit: p.readUnitsPerPartition,
          used: Math.min(hotReadUnits, p.readUnitsPerPartition),
          throttled: Math.max(0, hotReadUnits - p.readUnitsPerPartition),
        },
        partitionWriteUnits: {
          limit: p.writeUnitsPerPartition,
          used: Math.min(hotWriteUnits, p.writeUnitsPerPartition),
          throttled: Math.max(0, hotWriteUnits - p.writeUnitsPerPartition),
        },
      },
    }
  }
}

export interface PartitionedStoreModelOptions {
  type: string
  params: (ctx: ModelContext) => PartitionedStoreParams
}

export function partitionedStoreModel(opts: PartitionedStoreModelOptions): SimModel {
  return {
    type: opts.type,
    role: 'database',
    create(ctx): ModelInstance {
      const store = new PartitionedStore(opts.params(ctx))
      return {
        metricLabel: 'throughput',
        constants: () => store.constants(),
        limits: () => store.limits(),
        step: (i) => store.step(i),
      }
    },
  }
}
