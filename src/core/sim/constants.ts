import type { ConstantUse } from './types'

/**
 * Doc pages the simulation constants come from. Every number a model uses is built with `cite`
 * (a doc URL) or `assume` (our own number, labelled so), never a bare literal (vision principle 3).
 */
export const DOCS = {
  ec2General: 'https://docs.aws.amazon.com/ec2/latest/instancetypes/gp.html',
  ec2Compute: 'https://docs.aws.amazon.com/ec2/latest/instancetypes/co.html',
  ec2Credits:
    'https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-credits-baseline-concepts.html',
  ec2Unlimited:
    'https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-performance-instances-unlimited-mode-concepts.html',
  albIdleTimeout:
    'https://docs.aws.amazon.com/elasticloadbalancing/latest/application/edit-load-balancer-attributes.html',
  albHealthChecks:
    'https://docs.aws.amazon.com/elasticloadbalancing/latest/application/target-group-health-checks.html',
  asgWarmup:
    'https://docs.aws.amazon.com/autoscaling/ec2/userguide/ec2-auto-scaling-default-instance-warmup.html',
  asgTargetTracking:
    'https://docs.aws.amazon.com/autoscaling/ec2/userguide/as-scaling-target-tracking.html',
  asgCooldowns:
    'https://docs.aws.amazon.com/autoscaling/ec2/userguide/ec2-auto-scaling-scaling-cooldowns.html',
  apiGatewayQuotas: 'https://docs.aws.amazon.com/apigateway/latest/developerguide/limits.html',
  apiGatewayExecution:
    'https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-execution-service-limits-table.html',
  lambdaConcurrency: 'https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html',
  lambdaMemory: 'https://docs.aws.amazon.com/lambda/latest/dg/configuration-memory.html',
  rdsLimits: 'https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html',
  rdsClasses:
    'https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.DBInstanceClass.Summary.html',
  dynamoPartitions:
    'https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html',
  dynamoQuotas:
    'https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ServiceQuotas.html',
  s3Performance:
    'https://docs.aws.amazon.com/AmazonS3/latest/userguide/optimizing-performance.html',
  cloudFrontQuotas:
    'https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html',
  sqsQuotas:
    'https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-messages.html',
} as const

type Value = ConstantUse['value']

/** A constant that comes from an AWS (or vendor) doc page. */
export function cite(
  id: string,
  label: string,
  value: Value,
  docUrl: string,
  opts: { unit?: string; note?: string } = {},
): ConstantUse {
  return { id, label, value, docUrl, assumed: false, ...opts }
}

/**
 * A setting the learner can change: cited while it still has the AWS default, `assumed` (with the
 * doc as reference) once the learner moved it, so a custom value never looks like an AWS number.
 */
export function citeSetting(
  id: string,
  label: string,
  value: number,
  defaultValue: number,
  docUrl: string,
  opts: { unit?: string; note?: string } = {},
): ConstantUse {
  if (value === defaultValue) return cite(id, label, value, docUrl, opts)
  return assume(id, label, value, `Set by the learner; the AWS default is ${defaultValue}.`, {
    unit: opts.unit,
    docUrl,
  })
}

/** A constant that is our own assumption; `note` says how it was chosen. */
export function assume(
  id: string,
  label: string,
  value: Value,
  note: string,
  opts: { unit?: string; docUrl?: string } = {},
): ConstantUse {
  return { id, label, value, assumed: true, note, ...opts }
}

/** Problems with a constant's source label; empty when it is traceable. */
export function constantProblems(c: ConstantUse): string[] {
  const problems: string[] = []
  if (!c.id) problems.push('missing id')
  if (!c.assumed && !(c.docUrl && /^https:\/\//.test(c.docUrl))) {
    problems.push(`${c.id}: not assumed and no doc URL`)
  }
  if (c.assumed && !c.note) problems.push(`${c.id}: assumed without a note`)
  return problems
}

export interface Ec2Spec {
  vcpu: number
  memoryGiB: number
  /** Baseline CPU per vCPU for burstable types (a fraction). */
  baselinePerVcpu?: number
  /** Sustained network bandwidth, Gbps. */
  networkGbps: number
  /** True when the bandwidth was read from the network specifications table (cited, not assumed). */
  networkDocumented?: boolean
  doc: string
}

const T3_DOC = DOCS.ec2General

/** Instance types the engine knows (TRD-004 section 5). Add a type here with its doc page. */
export const EC2_SPECS: Record<string, Ec2Spec> = {
  't3.nano': { vcpu: 2, memoryGiB: 0.5, baselinePerVcpu: 0.05, networkGbps: 0.032, doc: T3_DOC },
  't3.micro': { vcpu: 2, memoryGiB: 1, baselinePerVcpu: 0.1, networkGbps: 0.064, doc: T3_DOC },
  't3.small': { vcpu: 2, memoryGiB: 2, baselinePerVcpu: 0.2, networkGbps: 0.128, doc: T3_DOC },
  't3.medium': { vcpu: 2, memoryGiB: 4, baselinePerVcpu: 0.2, networkGbps: 0.256, doc: T3_DOC },
  't3.large': { vcpu: 2, memoryGiB: 8, baselinePerVcpu: 0.3, networkGbps: 0.512, doc: T3_DOC },
  't3.xlarge': { vcpu: 4, memoryGiB: 16, baselinePerVcpu: 0.4, networkGbps: 1.024, doc: T3_DOC },
  't3.2xlarge': { vcpu: 8, memoryGiB: 32, baselinePerVcpu: 0.4, networkGbps: 2.048, doc: T3_DOC },
  'm5.large': { vcpu: 2, memoryGiB: 8, networkGbps: 0.75, doc: T3_DOC },
  'm5.xlarge': { vcpu: 4, memoryGiB: 16, networkGbps: 1.25, doc: T3_DOC },
  'm5.2xlarge': { vcpu: 8, memoryGiB: 32, networkGbps: 2.5, doc: T3_DOC },
  'm5.4xlarge': { vcpu: 16, memoryGiB: 64, networkGbps: 5, doc: T3_DOC },
  'c5.large': { vcpu: 2, memoryGiB: 4, networkGbps: 0.75, doc: DOCS.ec2Compute },
  'c5.xlarge': { vcpu: 4, memoryGiB: 8, networkGbps: 1.25, doc: DOCS.ec2Compute },
  'c5.2xlarge': { vcpu: 8, memoryGiB: 16, networkGbps: 2.5, doc: DOCS.ec2Compute },
  'c5.4xlarge': { vcpu: 16, memoryGiB: 32, networkGbps: 5, doc: DOCS.ec2Compute },
}

export const DEFAULT_INSTANCE_TYPE = 't3.micro'

let specProvider: ((instanceType: string) => Ec2Spec | undefined) | undefined

/**
 * The services module registers its instance type table here, so the simulation reads the same
 * numbers the palette form does. The table here only supplies what that one lacks (the baseline CPU
 * of burstable types).
 */
export function registerInstanceSpecs(
  provider: ((instanceType: string) => Ec2Spec | undefined) | undefined,
): void {
  specProvider = provider
}

/** The spec of a type, or `undefined` when no table knows it. */
export function findEc2Spec(instanceType: string): Ec2Spec | undefined {
  const own = EC2_SPECS[instanceType]
  const registered = specProvider?.(instanceType)
  if (!registered) return own
  return { ...registered, baselinePerVcpu: registered.baselinePerVcpu ?? own?.baselinePerVcpu }
}

export function ec2Spec(instanceType: string): Ec2Spec {
  return (
    findEc2Spec(instanceType) ??
    findEc2Spec(DEFAULT_INSTANCE_TYPE) ??
    (EC2_SPECS[DEFAULT_INSTANCE_TYPE] as Ec2Spec)
  )
}

/** The numbers REQ-004.4 shows when the learner hovers an instance, each with its source. */
export function ec2Constants(instanceType: string, idPrefix = 'ec2'): ConstantUse[] {
  const known = findEc2Spec(instanceType) !== undefined
  const spec = ec2Spec(instanceType)
  const type = known ? instanceType : DEFAULT_INSTANCE_TYPE
  const out: ConstantUse[] = [
    cite(`${idPrefix}.vcpu`, `${type} vCPUs`, spec.vcpu, spec.doc),
    cite(`${idPrefix}.memory`, `${type} memory`, spec.memoryGiB, spec.doc, { unit: 'GiB' }),
    spec.networkDocumented
      ? cite(
          `${idPrefix}.network`,
          `${type} baseline network bandwidth`,
          spec.networkGbps,
          spec.doc,
          {
            unit: 'Gbps',
          },
        )
      : assume(
          `${idPrefix}.network`,
          `${type} sustained network bandwidth`,
          spec.networkGbps,
          'Baseline bandwidth from the instance network specification table; not re-verified per size.',
          { unit: 'Gbps', docUrl: spec.doc },
        ),
  ]
  if (spec.baselinePerVcpu !== undefined) {
    out.push(
      cite(
        `${idPrefix}.baseline`,
        `${type} baseline CPU per vCPU`,
        spec.baselinePerVcpu,
        DOCS.ec2Credits,
        { note: 'Share of one vCPU a burstable instance may use continuously.' },
      ),
    )
  }
  return out
}

export interface RdsSpec {
  vcpu: number
  memoryGiB: number
}

export const RDS_SPECS: Record<string, RdsSpec> = {
  'db.t3.micro': { vcpu: 2, memoryGiB: 1 },
  'db.t3.small': { vcpu: 2, memoryGiB: 2 },
  'db.t3.medium': { vcpu: 2, memoryGiB: 4 },
  'db.t3.large': { vcpu: 2, memoryGiB: 8 },
  'db.t3.xlarge': { vcpu: 4, memoryGiB: 16 },
  'db.m5.large': { vcpu: 2, memoryGiB: 8 },
  'db.m5.xlarge': { vcpu: 4, memoryGiB: 16 },
  'db.m5.2xlarge': { vcpu: 8, memoryGiB: 32 },
  'db.m5.4xlarge': { vcpu: 16, memoryGiB: 64 },
}

export type DbEngine = 'mysql' | 'mariadb' | 'postgres'

/**
 * `DBInstanceClassMemory` in bytes: the instance memory minus what RDS reserves for the operating
 * system and its management processes. AWS does not publish the reservation per class; this linear
 * fit reproduces the two documented points (about 60 connections for a db.t3.micro MySQL, about 630
 * for an 8 GiB class), so the result is `assumed`.
 */
export function dbInstanceClassMemory(memoryGiB: number): number {
  const reservedMiB = 246 + 48 * memoryGiB
  return Math.max(0, memoryGiB * 1024 - reservedMiB) * 1024 * 1024
}

/** The `max_connections` default formula of the engine (CHAP_Limits), computed for the memory. */
export function rdsMaxConnections(engine: DbEngine, memoryGiB: number): number {
  const mem = dbInstanceClassMemory(memoryGiB)
  switch (engine) {
    case 'mysql':
      return Math.max(1, Math.min(16_000, Math.floor(mem / 12_582_880)))
    case 'mariadb':
      return Math.max(1, Math.min(12_000, Math.floor(mem / 25_165_760)))
    case 'postgres':
      return Math.max(1, Math.min(5000, Math.floor(mem / 9_531_392)))
  }
}

export const RDS_FORMULAS: Record<DbEngine, string> = {
  mysql: 'DBInstanceClassMemory / 12582880 (at most 16,000)',
  mariadb: 'LEAST(DBInstanceClassMemory / 25165760, 12000)',
  postgres: 'LEAST(DBInstanceClassMemory / 9531392, 5000)',
}
