import { designBuilder } from '@/core/design/builder'
import type { Design } from '@/core/design/schema'
import { asSmallExample } from '@/core/rules/practices'

/** A minimal valid design for one component, offered by the "Try it" button (PRD-005). */
export interface Example {
  componentId: string
  title: string
  build(): Design
}

type Builder = ReturnType<typeof designBuilder>

interface Network {
  region: string
  vpc: string
  subnetA: string
  subnetB: string
}

/**
 * Region > VPC > two AZs > one subnet each. Network config keys (`cidr`, `zone`) follow the network
 * module's contract (docs/trds/TRD-002-rules-engine/README.md).
 */
function network(b: Builder): Network {
  const region = b.node('region', { name: 'us-east-1' })
  const vpc = b.node('vpc', { parent: region, name: 'app-vpc', config: { cidr: '10.0.0.0/16' } })
  const azA = b.node('az', { parent: vpc, name: 'us-east-1a', config: { zone: 'us-east-1a' } })
  const azB = b.node('az', { parent: vpc, name: 'us-east-1b', config: { zone: 'us-east-1b' } })
  const subnetA = b.node('subnet', {
    parent: azA,
    name: 'private-a',
    config: { cidr: '10.0.1.0/24' },
  })
  const subnetB = b.node('subnet', {
    parent: azB,
    name: 'private-b',
    config: { cidr: '10.0.2.0/24' },
  })
  return { region, vpc, subnetA, subnetB }
}

/** Just the Region, for services that live outside a VPC. */
function regionOnly(b: Builder): string {
  return b.node('region', { name: 'us-east-1' })
}

const examples: Example[] = [
  {
    componentId: 'ec2',
    title: 'An EC2 instance in a subnet',
    build() {
      const b = designBuilder('EC2 in a subnet')
      const n = network(b)
      b.node('ec2', { parent: n.subnetA, name: 'web-1' })
      return b.build()
    },
  },
  {
    componentId: 'auto-scaling-group',
    title: 'An Auto Scaling group over two AZs',
    build() {
      const b = designBuilder('Auto Scaling group over two AZs')
      const n = network(b)
      b.node('auto-scaling-group', {
        parent: n.vpc,
        name: 'web-fleet',
        config: { subnetIds: [n.subnetA, n.subnetB], minSize: 2, desiredCapacity: 2, maxSize: 6 },
      })
      return b.build()
    },
  },
  {
    componentId: 'alb',
    title: 'An ALB across two AZs with an EC2 target',
    build() {
      const b = designBuilder('ALB across two AZs')
      const n = network(b)
      const alb = b.node('alb', {
        parent: n.vpc,
        name: 'web-alb',
        config: { scheme: 'internal', subnetIds: [n.subnetA, n.subnetB] },
      })
      const web = b.node('ec2', { parent: n.subnetA, name: 'web-1' })
      b.edge(alb, web)
      return b.build()
    },
  },
  {
    componentId: 'nlb',
    title: 'An NLB across two AZs with an EC2 target',
    build() {
      const b = designBuilder('NLB across two AZs')
      const n = network(b)
      const nlb = b.node('nlb', {
        parent: n.vpc,
        name: 'tcp-nlb',
        config: { scheme: 'internal', subnetIds: [n.subnetA, n.subnetB] },
      })
      const app = b.node('ec2', { parent: n.subnetB, name: 'app-1' })
      b.edge(nlb, app)
      return b.build()
    },
  },
  {
    componentId: 'lambda',
    title: 'A Lambda function writing to DynamoDB',
    build() {
      const b = designBuilder('Lambda writing to DynamoDB')
      const region = regionOnly(b)
      const fn = b.node('lambda', { parent: region, name: 'writer' })
      const table = b.node('dynamodb', { parent: region, name: 'orders' })
      b.edge(fn, table)
      return b.build()
    },
  },
  {
    componentId: 'rds',
    title: 'A Multi-AZ RDS database used by an instance',
    build() {
      const b = designBuilder('Multi-AZ RDS')
      const n = network(b)
      const db = b.node('rds', {
        parent: n.subnetA,
        name: 'orders-db',
        config: { multiAz: true, subnetIds: [n.subnetA, n.subnetB], standbySubnetId: n.subnetB },
      })
      const app = b.node('ec2', { parent: n.subnetA, name: 'app-1' })
      b.edge(app, db)
      return b.build()
    },
  },
  {
    componentId: 'elasticache',
    title: 'An ElastiCache cluster used by an instance',
    build() {
      const b = designBuilder('ElastiCache cluster')
      const n = network(b)
      const cache = b.node('elasticache', {
        parent: n.subnetA,
        name: 'sessions',
        config: { subnetIds: [n.subnetA, n.subnetB] },
      })
      const app = b.node('ec2', { parent: n.subnetA, name: 'app-1' })
      b.edge(app, cache)
      return b.build()
    },
  },
  {
    componentId: 'dynamodb',
    title: 'API Gateway putting items into DynamoDB',
    build() {
      const b = designBuilder('API Gateway to DynamoDB')
      const region = regionOnly(b)
      const api = b.node('api-gateway', { parent: region, name: 'orders-api' })
      const table = b.node('dynamodb', { parent: region, name: 'orders' })
      b.edge(api, table)
      return b.build()
    },
  },
  {
    componentId: 's3',
    title: 'An S3 bucket notifying a Lambda function',
    build() {
      const b = designBuilder('S3 event notification')
      const region = regionOnly(b)
      const bucket = b.node('s3', { parent: region, name: 'uploads' })
      const fn = b.node('lambda', { parent: region, name: 'thumbnailer' })
      b.edge(bucket, fn)
      return b.build()
    },
  },
  {
    componentId: 'sqs',
    title: 'An SQS queue consumed by Lambda',
    build() {
      const b = designBuilder('SQS consumed by Lambda')
      const region = regionOnly(b)
      const queue = b.node('sqs', { parent: region, name: 'jobs' })
      const fn = b.node('lambda', { parent: region, name: 'worker' })
      b.edge(queue, fn)
      return b.build()
    },
  },
  {
    componentId: 'api-gateway',
    title: 'API Gateway invoking a Lambda function',
    build() {
      const b = designBuilder('API Gateway to Lambda')
      const region = regionOnly(b)
      const api = b.node('api-gateway', { parent: region, name: 'public-api' })
      const fn = b.node('lambda', { parent: region, name: 'handler' })
      b.edge(api, fn)
      return b.build()
    },
  },
  {
    componentId: 'cloudfront',
    title: 'CloudFront in front of an S3 bucket',
    build() {
      const b = designBuilder('CloudFront and S3')
      const cdn = b.node('cloudfront', { name: 'site-cdn' })
      const region = regionOnly(b)
      const bucket = b.node('s3', { parent: region, name: 'site-assets' })
      b.edge(cdn, bucket)
      return b.build()
    },
  },
  {
    componentId: 'route53',
    title: 'Route 53 alias to CloudFront',
    build() {
      const b = designBuilder('Route 53 to CloudFront')
      const zone = b.node('route53', { name: 'example.com' })
      const cdn = b.node('cloudfront', { name: 'site-cdn' })
      const region = regionOnly(b)
      const bucket = b.node('s3', { parent: region, name: 'site-assets' })
      b.edge(zone, cdn)
      b.edge(cdn, bucket)
      return b.build()
    },
  },
]

/** Examples open at the `essentials` best-practice level (`core/rules/practices.ts`). */
export default examples.map(asSmallExample)
