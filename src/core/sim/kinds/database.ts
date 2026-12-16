import type { JsonObject } from '../../json'
import {
  assume,
  cite,
  type DbEngine,
  DOCS,
  dbInstanceClassMemory,
  RDS_FORMULAS,
  RDS_SPECS,
  rdsMaxConnections,
} from '../constants'
import { mmcK, responseQuantile } from '../math/queue'
import type {
  ConstantUse,
  Latency,
  LimitInfo,
  ModelContext,
  ModelInstance,
  SimModel,
  StepInput,
  StepOutput,
} from '../types'
import { limit, str } from './common'

export const DB_ENGINES: readonly DbEngine[] = ['mysql', 'mariadb', 'postgres']

export interface DatabaseParams {
  label: string
  instanceClass: string
  engine: DbEngine
  vcpu: number
  memoryGiB: number
  /** Connections the engine accepts at once (REQ-004.19). */
  maxConnections: number
  baseLatencyMs: number
  constants: ConstantUse[]
}

/** Reads an RDS instance's settings from a node's config (keys in TRD-004 section 6). */
export function rdsParams(config: JsonObject): DatabaseParams {
  const instanceClass =
    typeof config.instanceClass === 'string' ? config.instanceClass : 'db.t3.micro'
  const spec =
    RDS_SPECS[instanceClass] ?? (RDS_SPECS['db.t3.micro'] as { vcpu: number; memoryGiB: number })
  const known = instanceClass in RDS_SPECS
  const shown = known
    ? instanceClass
    : `db.t3.micro (stand-in: ${instanceClass} is not in the table yet)`
  const engine = str(config, 'engine', DB_ENGINES, 'mysql')
  const formula = rdsMaxConnections(engine, spec.memoryGiB)
  const override = typeof config.maxConnections === 'number' ? config.maxConnections : undefined
  const maxConnections = Math.max(1, Math.floor(override ?? formula))
  const baseLatencyMs = 0.5
  const constants: ConstantUse[] = [
    cite('rds.vcpu', `${shown} vCPUs`, spec.vcpu, DOCS.rdsClasses),
    cite('rds.memory', `${shown} memory`, spec.memoryGiB, DOCS.rdsClasses, { unit: 'GiB' }),
    cite(
      'rds.max-connections-formula',
      `${engine} max_connections default`,
      RDS_FORMULAS[engine],
      DOCS.rdsLimits,
    ),
    assume(
      'rds.reserved-memory',
      'Memory RDS reserves from DBInstanceClassMemory',
      `${Math.round(spec.memoryGiB * 1024 - dbInstanceClassMemory(spec.memoryGiB) / 1048576)} MiB`,
      'AWS does not publish the reservation per class. A linear fit through two documented points (about 60 connections on a db.t3.micro MySQL, about 630 on an 8 GiB class).',
      { docUrl: DOCS.rdsLimits },
    ),
    override === undefined
      ? cite(
          'rds.max-connections',
          'Maximum connections (computed)',
          maxConnections,
          DOCS.rdsLimits,
          {
            unit: 'connections',
            note: 'The default formula applied to the instance memory.',
          },
        )
      : assume(
          'rds.max-connections',
          'Maximum connections (set by the learner)',
          maxConnections,
          'Overrides the engine default in the parameter group.',
          {
            unit: 'connections',
            docUrl: DOCS.rdsLimits,
          },
        ),
    assume(
      'rds.base-latency',
      'Latency outside the query',
      baseLatencyMs,
      'Network round trip inside the VPC; AWS publishes no figure.',
      { unit: 'ms' },
    ),
    assume(
      'rds.queue-model',
      'Queueing model',
      'M/M/c/K, c = vCPUs, K = connections',
      'Each vCPU runs one query at a time; a query waiting for a vCPU still holds its connection.',
    ),
  ]
  return {
    label: 'RDS',
    instanceClass,
    engine,
    vcpu: spec.vcpu,
    memoryGiB: spec.memoryGiB,
    maxConnections,
    baseLatencyMs,
    constants,
  }
}

/**
 * A relational database (REQ-004.19): `c` vCPUs run queries and at most `maxConnections` queries
 * may be connected at once (running or waiting); the rest are refused. An M/M/c/K queue.
 */
export class Database {
  readonly params: DatabaseParams
  constructor(params: DatabaseParams) {
    this.params = params
  }

  constants(): ConstantUse[] {
    return this.params.constants
  }

  limits(): Record<string, LimitInfo> {
    const p = this.params
    return {
      'max-connections': limit(
        'max-connections',
        `${p.label} connections`,
        'connections',
        `All ${p.maxConnections} connections are in use, so new connections are refused (too many connections).`,
        'The engine caps simultaneous connections by instance memory, because each connection costs memory; queries waiting for a vCPU keep their connection open.',
        'rds.max-connections',
      ),
    }
  }

  step(i: StepInput): StepOutput {
    const p = this.params
    const mu = 1000 / Math.max(i.work.dbQueryMs, 0.01)
    const s = mmcK(p.vcpu, p.maxConnections, i.arrival, mu)
    const refused = i.arrival - s.throughput
    const theta = s.wq > 0 && s.pWait > 0 ? s.pWait / s.wq : Number.POSITIVE_INFINITY
    // A query that waits longer than the entry point's timeout has timed out for the client.
    const budgetS = i.budgetMs / 1000
    const lateShare = Number.isFinite(theta) ? Math.min(1, s.pWait * Math.exp(-theta * budgetS)) : 0
    const served = s.throughput * (1 - lateShare)
    const late = s.throughput * lateShare
    const q = (pr: number) =>
      (Number.isFinite(theta)
        ? responseQuantile(mu, s.pWait, theta, pr)
        : responseQuantile(mu, 0, 1, pr)) *
        1000 +
      p.baseLatencyMs
    const latency: Latency =
      s.throughput > 0
        ? {
            mean: Math.min(s.w * 1000 + p.baseLatencyMs, i.budgetMs),
            p50: Math.min(q(0.5), i.budgetMs),
            p95: Math.min(q(0.95), i.budgetMs),
            p99: Math.min(q(0.99), i.budgetMs),
          }
        : { mean: 0, p50: 0, p95: 0, p99: 0 }
    const capacity = p.vcpu * mu
    return {
      served,
      errors: [
        ...(refused > 1e-9
          ? [{ cause: 'http5xx' as const, rate: refused, limit: 'max-connections' }]
          : []),
        ...(late > 1e-9
          ? [{ cause: 'timeout' as const, rate: late, limit: 'max-connections' }]
          : []),
      ],
      queue: s.lq,
      latency,
      utilisation: Math.min(1, Math.max(s.l / p.maxConnections, s.busy / p.vcpu)),
      load: capacity > 0 ? i.arrival / capacity : 0,
      capacity,
      quotas: { connections: { limit: p.maxConnections, used: s.l, throttled: refused } },
      metrics: { connections: s.l },
    }
  }
}

export interface DatabaseModelOptions {
  type: string
  params: (ctx: ModelContext) => DatabaseParams
}

export function databaseModel(opts: DatabaseModelOptions): SimModel {
  return {
    type: opts.type,
    role: 'database',
    create(ctx): ModelInstance {
      const db = new Database(opts.params(ctx))
      return {
        metricLabel: 'connections',
        constants: () => db.constants(),
        limits: () => db.limits(),
        step: (i) => db.step(i),
      }
    },
  }
}
