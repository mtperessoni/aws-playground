import { registerInstanceSpecs } from '@/core/sim/constants'
import {
  alwaysEntry,
  apiGatewayParams,
  asgParams,
  autoScalingGroupModel,
  cacheModel,
  cacheParams,
  cdnModel,
  cdnParams,
  databaseModel,
  dynamoParams,
  ex,
  functionPoolModel,
  instanceParams,
  internetFacingEntry,
  lambdaParams,
  loadBalancerModel,
  loadBalancerParams,
  num,
  partitionedStoreModel,
  passThroughModel,
  queueModel,
  rateLimitModel,
  rdsParams,
  s3Params,
  serverPoolModel,
  sqsParams,
} from '@/core/sim/kinds'
import type { EntryVerdict, ModelContext, SimModel } from '@/core/sim/types'
import { getInstanceType } from './instanceTypes'
import { hasPublicPath } from './topology'

/**
 * Simulation models of the 13 services (PRD-004), built from the engine's kinds. Each reads the
 * real config keys of `components.ts` (TRD-002 services.md section 5).
 */

// The simulation reads the same instance table as the palette form; the engine's own table only
// supplies the baseline CPU of burstable types.
registerInstanceSpecs((type) => {
  const spec = getInstanceType(type)
  return (
    spec && {
      vcpu: spec.vcpu,
      memoryGiB: spec.memoryGiB,
      networkGbps: spec.baselineGbps,
      networkDocumented: true,
      doc: spec.docUrl,
    }
  )
})

/** An instance or Auto Scaling group is an entry point only with a public address in a public subnet. */
function publicPathEntry(ctx: ModelContext): EntryVerdict {
  const name = ctx.node.name || ctx.node.id
  if (hasPublicPath({ design: ctx.design, index: ctx.index }, ctx.node)) return { ok: true }
  const why =
    ctx.config.associatePublicIp !== true
      ? ex('sim.entry.no-public-ip', '{{name}} has no public IP address', { name })
      : ex(
          'sim.entry.private-subnet',
          '{{name}} is in a private subnet with no route to an internet gateway',
          { name },
        )
  return { ok: false, missing: why }
}

const DB_PORT: Record<string, number> = { postgres: 5432, mysql: 3306, mariadb: 3306 }
const CACHE_PORT: Record<string, number> = { valkey: 6379, redis: 6379, memcached: 11211 }

const models: SimModel[] = [
  serverPoolModel({
    type: 'ec2',
    params: (ctx) => instanceParams(ctx.config, { overhead: ctx.overhead }),
    internetEntry: publicPathEntry,
  }),
  autoScalingGroupModel({
    type: 'auto-scaling-group',
    params: (ctx) => asgParams(ctx.config, ctx),
    internetEntry: publicPathEntry,
  }),
  loadBalancerModel({
    type: 'alb',
    params: (ctx) => loadBalancerParams(ctx.config),
    internetEntry: (ctx) => internetFacingEntry(ctx),
    listenPort: (ctx) => num(ctx.config, 'listenerPort', 443),
  }),
  loadBalancerModel({
    type: 'nlb',
    declaresTimeout: false,
    params: (ctx) => loadBalancerParams(ctx.config),
    internetEntry: (ctx) => internetFacingEntry(ctx),
    listenPort: (ctx) => num(ctx.config, 'listenerPort', 443),
  }),
  functionPoolModel({
    type: 'lambda',
    params: (ctx) => lambdaParams(ctx.config, ctx.overhead),
  }),
  {
    ...databaseModel({ type: 'rds', params: (ctx) => rdsParams(ctx.config) }),
    listenPort: (ctx) => DB_PORT[String(ctx.config.engine)] ?? 5432,
  },
  {
    ...cacheModel({ type: 'elasticache', params: (ctx) => cacheParams(ctx.config) }),
    listenPort: (ctx) => CACHE_PORT[String(ctx.config.engine)] ?? 6379,
  },
  partitionedStoreModel({ type: 'dynamodb', params: (ctx) => dynamoParams(ctx.config) }),
  partitionedStoreModel({ type: 's3', params: (ctx) => s3Params(ctx.config) }),
  queueModel({ type: 'sqs', params: (ctx) => sqsParams(ctx.config) }),
  rateLimitModel({
    type: 'api-gateway',
    params: (ctx) =>
      // The stage throttle cannot go above the account quota (10,000 req/s, burst 5,000).
      apiGatewayParams({
        ratePerS: Math.min(num(ctx.config, 'throttleRateLimit', 10_000), 10_000),
        burst: Math.min(num(ctx.config, 'throttleBurstLimit', 5000), 5000),
      }),
    internetEntry: alwaysEntry,
  }),
  cdnModel({
    type: 'cloudfront',
    params: (ctx) => cdnParams(ctx.config),
    internetEntry: alwaysEntry,
  }),
  passThroughModel({
    type: 'route53',
    role: 'edge',
    // Name resolution happens once per client, not per request.
    latencyMs: () => 0,
    internetEntry: alwaysEntry,
  }),
]

export default models
