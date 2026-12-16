import { designBuilder } from '@/core/design/builder'
import { defineTemplate } from '../define'
import { region } from '../network'

/** An API with no servers to manage: API Gateway calls a Lambda function that reads and writes DynamoDB. */
export default defineTemplate({
  id: 'serverless-api',
  name: 'Serverless API',
  level: 'beginner',
  description:
    'API Gateway receives HTTPS requests and calls a Lambda function, which stores and reads items in a DynamoDB table. There is no VPC, no server to patch and nothing to size up front: AWS runs the code only while requests arrive and scales it for you, within account limits you can hit.',
  nextTemplateId: 'static-site',
  build() {
    const b = designBuilder('Serverless API')
    const users = b.node('clients', { id: 'users', name: 'Users' })
    const reg = region(b)
    const api = b.node('api-gateway', {
      id: 'api',
      parent: reg,
      name: 'orders-api',
      config: { apiType: 'rest', endpointType: 'regional' },
    })
    const fn = b.node('lambda', {
      id: 'handler',
      parent: reg,
      name: 'orders-handler',
      config: { runtime: 'nodejs22.x', architecture: 'arm64', memoryMb: 1769, timeoutSeconds: 10 },
    })
    const table = b.node('dynamodb', {
      id: 'orders',
      parent: reg,
      name: 'orders',
      config: { billingMode: 'on-demand', pointInTimeRecovery: true },
    })
    b.edge(users, api, { id: 'e-users-api' })
    b.edge(api, fn, { id: 'e-api-handler' })
    b.edge(fn, table, { id: 'e-handler-orders' })
    return b.build()
  },
  tour: [
    {
      nodeId: 'api',
      why: 'API Gateway is the front door: it takes the HTTPS call, checks and throttles it, and hands it to your code.',
      lesson: { lessonId: 'api-gateway', section: 'how-it-works' },
    },
    {
      nodeId: 'handler',
      why: 'The Lambda function holds your business logic and runs only while a request is in flight, so you pay for use and manage no servers, and at 1,769 MB it gets the equivalent of one full vCPU.',
      lesson: { lessonId: 'lambda', section: 'how-it-works' },
    },
    {
      nodeId: 'orders',
      why: 'DynamoDB stores the orders in a table that scales with traffic, and it needs no VPC because the function reaches it through its public API.',
      lesson: { lessonId: 'dynamodb', section: 'how-it-works' },
    },
  ],
  load: {
    targetRps: 100_000,
    shape: 'ramp',
    durationSeconds: 60,
    entryNodeId: 'users',
    work: { readRatio: 0.5, payloadKb: 2, cpuMs: 30, dbQueries: 1, cacheHitRatio: 0 },
    rationale:
      'A hundred thousand requests per second is ten times what an API Gateway account serves by default, which makes the limit visible.',
  },
  expected: {
    summary:
      'API Gateway serves only its account throttle (about 10,000 requests per second) and rejects the rest with 429 errors. Lambda has the same ceiling at the default quotas (ten requests per second for each of its 1,000 concurrent executions), so a bigger function would not lift it, and DynamoDB on-demand has room to spare.',
    firstFailure: {
      nodeId: 'api',
      componentId: 'api-gateway',
      cause:
        'Throttling: the account-level quota of about 10,000 requests per second is exceeded, so API Gateway answers the excess with 429 errors.',
    },
  },
})
