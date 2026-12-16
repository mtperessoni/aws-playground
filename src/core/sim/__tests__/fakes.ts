import { createDesign } from '../../design/design'
import type { Design, DesignNode } from '../../design/schema'
import type { JsonObject } from '../../json'
import { registerNetworkFacts } from '../../reachability'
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
  functionPoolModel,
  instanceParams,
  internetFacingEntry,
  lambdaParams,
  loadBalancerModel,
  loadBalancerParams,
  partitionedStoreModel,
  passThroughModel,
  publicInstanceEntry,
  queueModel,
  rateLimitModel,
  rdsParams,
  serverPoolModel,
  sourceModel,
  sqsParams,
} from '../kinds'
import { num } from '../kinds/common'
import type { LoadProfileInput } from '../profile'
import { withLoadProfile } from '../profile'
import type { SimModel } from '../types'

/**
 * Test-local fake components: ids borrowed from the real catalog, models built from the engine's
 * kinds with the config keys documented in TRD-004 section 6. The real components arrive later.
 */
export const FAKE_MODELS: SimModel[] = [
  sourceModel({
    type: 'clients',
    params: (ctx) => ({ timeoutMs: num(ctx.config, 'clientTimeoutS', 30) * 1000, rttMs: 0 }),
  }),
  serverPoolModel({
    type: 'ec2',
    params: (ctx) => instanceParams(ctx.config),
    internetEntry: (ctx) => publicInstanceEntry(ctx),
  }),
  autoScalingGroupModel({
    type: 'auto-scaling-group',
    params: (ctx) => asgParams(ctx.config, ctx),
  }),
  loadBalancerModel({
    type: 'alb',
    params: (ctx) => loadBalancerParams(ctx.config),
    internetEntry: (ctx) => internetFacingEntry(ctx),
  }),
  rateLimitModel({
    type: 'api-gateway',
    params: () => apiGatewayParams(),
    internetEntry: alwaysEntry,
  }),
  functionPoolModel({
    type: 'lambda',
    params: (ctx) => lambdaParams(ctx.config),
    internetEntry: alwaysEntry,
  }),
  databaseModel({ type: 'rds', params: (ctx) => rdsParams(ctx.config) }),
  partitionedStoreModel({ type: 'dynamodb', params: (ctx) => dynamoParams(ctx.config) }),
  cacheModel({ type: 'elasticache', params: (ctx) => cacheParams(ctx.config) }),
  queueModel({ type: 'sqs', params: (ctx) => sqsParams(ctx.config) }),
  cdnModel({
    type: 'cloudfront',
    params: (ctx) => cdnParams(ctx.config),
    internetEntry: alwaysEntry,
  }),
  passThroughModel({ type: 'route53', internetEntry: alwaysEntry }),
]

export type NodeSpec = [id: string, type: string, config?: JsonObject, parentId?: string | null]

export function makeDesign(
  nodes: NodeSpec[],
  edges: [source: string, target: string][],
  profile?: LoadProfileInput,
): Design {
  const base = createDesign('test')
  const design: Design = {
    ...base,
    id: 'test-design',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    nodes: nodes.map(
      ([id, type, config = {}, parentId = null]): DesignNode => ({
        id,
        type,
        parentId,
        position: { x: 0, y: 0 },
        name: id,
        config,
      }),
    ),
    edges: edges.map(([source, target], i) => ({
      id: `e${i}_${source}_${target}`,
      source,
      target,
      type: 'traffic',
      config: {},
    })),
    extensions: {},
  }
  return profile ? withLoadProfile(design, profile) : design
}

/** clients -> ec2 with a public IP in a public subnet. */
export function singleEc2(config: JsonObject = {}, profile?: LoadProfileInput): Design {
  return makeDesign(
    [
      ['region', 'region'],
      ['vpc', 'vpc', {}, 'region'],
      ['pub', 'subnet', {}, 'vpc'],
      ['clients', 'clients'],
      ['web', 'ec2', { instanceType: 't3.micro', publicIp: true, ...config }, 'pub'],
    ],
    [['clients', 'web']],
    profile,
  )
}

/** Treat every subnet as public, and a direct edge as reachable. */
export function publicNetwork(): void {
  registerNetworkFacts({ isPublicSubnet: () => true })
}

export function privateNetwork(): void {
  registerNetworkFacts({ isPublicSubnet: () => false })
}

export function resetNetwork(): void {
  registerNetworkFacts({})
}

export function last<T>(a: readonly T[]): T {
  return a[a.length - 1] as T
}
