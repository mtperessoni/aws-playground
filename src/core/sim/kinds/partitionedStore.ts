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
  /** `capacity-units`: DynamoDB (4 KB reads, 1 KB writes). `requests`: one unit per request (S3). */
  costs: 'capacity-units' | 'requests'
  /** Units per second the whole table delivers (DynamoDB table quota or provisioned capacity). */
  tableReadUnits?: number
  tableWriteUnits?: number
  baseLatencyMs: number
  /** Constant ids behind the three limits, for the explanations. */
  ids: { partitionRead: string; partitionWrite: string; table: string }
  unitNames: { read: string; write: string }
  constants: ConstantUse[]
}

/** Reads a DynamoDB table's settings from a node's config (keys in TRD-004 section 6). */
export function dynamoParams(config: JsonObject): PartitionedStoreParams {
  const partitions = Math.max(1, Math.floor(num(config, 'partitions', 10)))
  const hotShare = Math.min(1, Math.max(0, num(config, 'hotKeyShare', 1 / partitions)))
  const consistentReads = bool(config, 'consistentReads', false)
  const provisioned = config.billingMode === 'provisioned'
  const tableRead = provisioned ? Math.max(1, num(config, 'readCapacityUnits', 5)) : 40_000
  const tableWrite = provisioned ? Math.max(1, num(config, 'writeCapacityUnits', 5)) : 40_000
  const baseLatencyMs = 5
  const tableConstants: ConstantUse[] = provisioned
    ? [
        assume(
          'dynamodb.table-read-units',
          'Provisioned read capacity of the table',
          tableRead,
          'Set by the learner; a provisioned table throttles above it (burst capacity is not modelled).',
          { unit: 'RCU', docUrl: DOCS.dynamoQuotas },
        ),
        assume(
          'dynamodb.table-write-units',
          'Provisioned write capacity of the table',
          tableWrite,
          'Set by the learner; a provisioned table throttles above it (burst capacity is not modelled).',
          { unit: 'WCU', docUrl: DOCS.dynamoQuotas },
        ),
      ]
    : [
        cite('dynamodb.table-read-units', 'On-demand table read quota', 40_000, DOCS.dynamoQuotas, {
          unit: 'RRU/s',
          note: 'Per table, default; can be raised.',
        }),
        cite(
          'dynamodb.table-write-units',
          'On-demand table write quota',
          40_000,
          DOCS.dynamoQuotas,
          { unit: 'WRU/s', note: 'Per table, default; can be raised.' },
        ),
      ]
  return {
    label: 'DynamoDB',
    readUnitsPerPartition: 3000,
    writeUnitsPerPartition: 1000,
    hotShare,
    consistentReads,
    costs: 'capacity-units',
    tableReadUnits: tableRead,
    tableWriteUnits: tableWrite,
    baseLatencyMs,
    ids: {
      partitionRead: 'dynamodb.partition-read-units',
      partitionWrite: 'dynamodb.partition-write-units',
      table: 'dynamodb.table-write-units',
    },
    unitNames: { read: 'read units', write: 'write units' },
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
      ...tableConstants,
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
 * An S3 bucket: 11,000 GET/HEAD and 3,500 PUT/COPY/POST/DELETE requests per second per partitioned
 * prefix. S3 scales prefixes on its own as traffic grows, so `prefixes` (default 100, `assumed`)
 * stands for a key space that is already spread out.
 */
export function s3Params(config: JsonObject): PartitionedStoreParams {
  const prefixes = Math.max(1, Math.floor(num(config, 'prefixes', 100)))
  const hotShare = Math.min(1, Math.max(0, num(config, 'hotKeyShare', 1 / prefixes)))
  const baseLatencyMs = 100
  return {
    label: 'S3',
    readUnitsPerPartition: 11_000,
    writeUnitsPerPartition: 3500,
    hotShare,
    consistentReads: true,
    costs: 'requests',
    baseLatencyMs,
    ids: { partitionRead: 's3.get-per-prefix', partitionWrite: 's3.put-per-prefix', table: '' },
    unitNames: { read: 'GET requests', write: 'PUT requests' },
    constants: [
      cite(
        's3.get-per-prefix',
        'GET/HEAD requests per second per partitioned prefix',
        11_000,
        DOCS.s3Performance,
        {
          unit: 'req/s',
          note: 'At least; S3 scales prefixes up gradually and may answer 503 Slow Down meanwhile.',
        },
      ),
      cite(
        's3.put-per-prefix',
        'PUT/COPY/POST/DELETE requests per second per partitioned prefix',
        3500,
        DOCS.s3Performance,
        {
          unit: 'req/s',
        },
      ),
      assume(
        's3.prefixes',
        'Partitioned prefixes the requests spread over',
        prefixes,
        'S3 partitions prefixes automatically as traffic grows; we assume a well spread key space. Set hotKeyShare to concentrate the traffic.',
      ),
      assume(
        's3.latency',
        'First-byte latency',
        baseLatencyMs,
        'The S3 guide quotes roughly 100 to 200 ms for small objects.',
        {
          unit: 'ms',
          docUrl: DOCS.s3Performance,
        },
      ),
    ],
  }
}

/**
 * A key-value store with per-partition and per-table throughput limits (REQ-004.18): the partition
 * that takes `hotShare` of the traffic is throttled beyond 3,000 read or 1,000 write units per
 * second, and the table as a whole beyond its quota or provisioned capacity.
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
    const p = this.params
    const out: Record<string, LimitInfo> = {
      'partition-writes': limit(
        'partition-writes',
        `${p.label} partition write throughput`,
        p.unitNames.write,
        `The busiest partition passed ${p.writeUnitsPerPartition.toLocaleString('en-US')} ${p.unitNames.write} per second; further writes to it are throttled.`,
        'Items are spread over partitions by key, and each partition has a fixed throughput; one hot key cannot use the total.',
        p.ids.partitionWrite,
      ),
      'partition-reads': limit(
        'partition-reads',
        `${p.label} partition read throughput`,
        p.unitNames.read,
        `The busiest partition passed ${p.readUnitsPerPartition.toLocaleString('en-US')} ${p.unitNames.read} per second; further reads from it are throttled.`,
        'Items are spread over partitions by key, and each partition has a fixed throughput.',
        p.ids.partitionRead,
      ),
    }
    if (p.tableReadUnits !== undefined) {
      out['table-reads'] = limit(
        'table-reads',
        `${p.label} table read throughput`,
        'read units',
        'The table reached its read throughput (quota or provisioned capacity); further reads are throttled.',
        'A table can only deliver the capacity it has: the on-demand table quota, or the units you provisioned.',
        'dynamodb.table-read-units',
      )
      out['table-writes'] = limit(
        'table-writes',
        `${p.label} table write throughput`,
        'write units',
        'The table reached its write throughput (quota or provisioned capacity); further writes are throttled.',
        'A table can only deliver the capacity it has: the on-demand table quota, or the units you provisioned.',
        'dynamodb.table-write-units',
      )
    }
    return out
  }

  step(i: StepInput): StepOutput {
    const p = this.params
    const itemKB = Math.max(i.work.payloadKB, 0.001)
    const units = p.costs === 'requests'
    const readCost = units ? 1 : Math.ceil(itemKB / 4) * (p.consistentReads ? 1 : 0.5)
    const writeCost = units ? 1 : Math.ceil(itemKB)
    const reads = i.arrival * i.readRatio
    const writes = i.arrival - reads
    const hotReadUnits = reads * readCost * p.hotShare
    const hotWriteUnits = writes * writeCost * p.hotShare
    const readPass =
      hotReadUnits > p.readUnitsPerPartition ? p.readUnitsPerPartition / hotReadUnits : 1
    const writePass =
      hotWriteUnits > p.writeUnitsPerPartition ? p.writeUnitsPerPartition / hotWriteUnits : 1
    const readAfterPartition = reads * (1 - p.hotShare + p.hotShare * readPass)
    const writeAfterPartition = writes * (1 - p.hotShare + p.hotShare * writePass)
    // The table as a whole.
    const tableReadPass =
      p.tableReadUnits !== undefined && readAfterPartition * readCost > p.tableReadUnits
        ? p.tableReadUnits / (readAfterPartition * readCost)
        : 1
    const tableWritePass =
      p.tableWriteUnits !== undefined && writeAfterPartition * writeCost > p.tableWriteUnits
        ? p.tableWriteUnits / (writeAfterPartition * writeCost)
        : 1
    const readServed = readAfterPartition * tableReadPass
    const writeServed = writeAfterPartition * tableWritePass
    const errors: StepOutput['errors'] = []
    const add = (rate: number, limitId: string) => {
      if (rate > 1e-9) errors.push({ cause: 'throttle', rate, limit: limitId })
    }
    add(reads - readAfterPartition, 'partition-reads')
    add(writes - writeAfterPartition, 'partition-writes')
    add(readAfterPartition - readServed, 'table-reads')
    add(writeAfterPartition - writeServed, 'table-writes')

    const tableReadUse = p.tableReadUnits ? (readServed * readCost) / p.tableReadUnits : 0
    const tableWriteUse = p.tableWriteUnits ? (writeServed * writeCost) / p.tableWriteUnits : 0
    const partitionRead = hotReadUnits / p.readUnitsPerPartition
    const partitionWrite = hotWriteUnits / p.writeUnitsPerPartition
    const load = Math.max(partitionRead, partitionWrite, tableReadUse, tableWriteUse)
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
      utilisation: Math.min(1, load),
      load,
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
