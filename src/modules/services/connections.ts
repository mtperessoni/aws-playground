/**
 * The connection matrix (REQ-003.1): which component may connect to which, in which direction,
 * through which AWS integration, protocol and port. It is DEFAULT-DENY: an ordered pair that is not
 * listed here is refused, because a missing pair must fail safe instead of drawing a nonsense edge
 * (docs/adr/0005-connection-matrix.md).
 *
 * Direction: an edge runs source -> target in the direction the request, or the data, flows. A
 * queue consumer is the exception that proves the rule: the edge is `sqs -> consumer` (messages
 * flow to it) while the consumer is the one that opens the connection (`initiator: 'target'`).
 *
 * Other modules add their own pairs (clients, containers, observability) by exporting
 * `ConnectionEntry[]` from `src/modules/<name>/connections.ts`; `allConnectionEntries()` merges
 * every file found.
 */

export type Initiator =
  /** The edge source opens the connection (an app calls a database). */
  | 'source'
  /** The edge target opens the connection (a consumer polls a queue). */
  | 'target'
  /** An AWS service performs it outside your VPC (event source mappings, notifications, replication). */
  | 'managed'

export interface ConnectionEntry {
  /** Component id of the edge source. */
  from: string
  /** Component id of the edge target. */
  to: string
  /** Short name of the AWS mechanism, e.g. `target-group`, `event-source-mapping`. */
  integration: string
  protocol: string
  port?: string
  initiator: Initiator
  /** The AWS doc page that documents this integration. */
  docUrl: string
  /** Why AWS supports it, in learner words (shown when the edge is accepted or inspected). */
  summary: string
}

type Spec = Omit<ConnectionEntry, 'from' | 'to'>

/** Expand `from x to` into one entry per ordered pair. */
function link(from: string[], to: string[], spec: Spec): ConnectionEntry[] {
  return from.flatMap((f) => to.map((t) => ({ from: f, to: t, ...spec })))
}

const AWS = 'https://docs.aws.amazon.com'
const SERVERS = ['ec2', 'auto-scaling-group']
const COMPUTE = [...SERVERS, 'lambda']

const entries: ConnectionEntry[] = [
  // --- The internet (clients module) enters through edge services or a public instance.
  ...link(['clients'], ['alb', 'nlb'], {
    integration: 'public-endpoint',
    protocol: 'HTTP/HTTPS or TCP',
    port: 'listener port',
    initiator: 'source',
    docUrl: `${AWS}/elasticloadbalancing/latest/userguide/how-elastic-load-balancing-works.html`,
    summary: 'Users reach an internet-facing load balancer through its public DNS name.',
  }),
  ...link(['clients'], ['cloudfront'], {
    integration: 'public-endpoint',
    protocol: 'HTTPS',
    port: '443',
    initiator: 'source',
    docUrl: `${AWS}/AmazonCloudFront/latest/DeveloperGuide/Introduction.html`,
    summary: 'Users fetch content from the nearest CloudFront edge location.',
  }),
  ...link(['clients'], ['api-gateway'], {
    integration: 'public-endpoint',
    protocol: 'HTTPS',
    port: '443',
    initiator: 'source',
    docUrl: `${AWS}/apigateway/latest/developerguide/how-to-call-api.html`,
    summary: 'Users call the API through its invoke URL or custom domain.',
  }),
  ...link(['clients'], ['route53'], {
    integration: 'dns-query',
    protocol: 'DNS',
    port: '53',
    initiator: 'source',
    docUrl: `${AWS}/Route53/latest/DeveloperGuide/Welcome.html`,
    summary: 'Users resolve your domain name through Route 53 name servers.',
  }),
  ...link(['clients'], ['s3'], {
    integration: 'public-endpoint',
    protocol: 'HTTPS',
    port: '443',
    initiator: 'source',
    docUrl: `${AWS}/AmazonS3/latest/userguide/WebsiteHosting.html`,
    summary: 'Users download objects from a bucket website endpoint or with pre-signed URLs.',
  }),
  ...link(['clients'], ['ec2'], {
    integration: 'public-endpoint',
    protocol: 'TCP',
    port: 'application port',
    initiator: 'source',
    docUrl: `${AWS}/AWSEC2/latest/UserGuide/using-vpc.html`,
    summary:
      'An instance in a public subnet with a public address can be reached from the internet.',
  }),
  ...link(['clients'], ['lambda'], {
    integration: 'function-url',
    protocol: 'HTTPS',
    port: '443',
    initiator: 'source',
    docUrl: `${AWS}/lambda/latest/dg/lambda-urls.html`,
    summary: 'A function URL gives a function a dedicated HTTPS endpoint.',
  }),

  // --- Route 53 alias records (REQ-003.15).
  ...link(['route53'], ['alb', 'nlb'], {
    integration: 'alias-record',
    protocol: 'DNS',
    initiator: 'source',
    docUrl: `${AWS}/Route53/latest/DeveloperGuide/routing-to-elb-load-balancer.html`,
    summary: 'An alias record points a name at a load balancer.',
  }),
  ...link(['route53'], ['cloudfront'], {
    integration: 'alias-record',
    protocol: 'DNS',
    initiator: 'source',
    docUrl: `${AWS}/Route53/latest/DeveloperGuide/routing-to-cloudfront-distribution.html`,
    summary: 'An alias record points a name at a CloudFront distribution.',
  }),
  ...link(['route53'], ['api-gateway'], {
    integration: 'alias-record',
    protocol: 'DNS',
    initiator: 'source',
    docUrl: `${AWS}/Route53/latest/DeveloperGuide/routing-to-api-gateway.html`,
    summary: 'An alias record points a name at the custom domain name of an API.',
  }),
  ...link(['route53'], ['s3'], {
    integration: 'alias-record',
    protocol: 'DNS',
    initiator: 'source',
    docUrl: `${AWS}/Route53/latest/DeveloperGuide/RoutingToS3Bucket.html`,
    summary: 'An alias record points a name at the website endpoint of a bucket.',
  }),

  // --- CloudFront origins (REQ-003.14).
  ...link(['cloudfront'], ['s3'], {
    integration: 'origin',
    protocol: 'HTTPS',
    port: '443',
    initiator: 'source',
    docUrl: `${AWS}/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html`,
    summary:
      'CloudFront fetches objects from a bucket origin, optionally through origin access control.',
  }),
  ...link(['cloudfront'], ['alb', 'nlb', 'ec2', 'api-gateway', 'lambda'], {
    integration: 'origin',
    protocol: 'HTTP/HTTPS',
    port: 'origin port',
    initiator: 'source',
    docUrl: `${AWS}/AmazonCloudFront/latest/DeveloperGuide/DownloadDistS3AndCustomOrigins.html`,
    summary:
      'CloudFront forwards cache misses to a custom origin: a load balancer, an instance, an API or a function URL.',
  }),

  // --- API Gateway integrations (REQ-003.12, REQ-003.20).
  ...link(['api-gateway'], ['lambda'], {
    integration: 'lambda-integration',
    protocol: 'HTTPS (Invoke API)',
    initiator: 'managed',
    docUrl: `${AWS}/lambda/latest/dg/services-apigateway.html`,
    summary: 'API Gateway invokes a function (Lambda proxy or custom integration).',
  }),
  ...link(['api-gateway'], ['alb', 'nlb'], {
    integration: 'http-integration',
    protocol: 'HTTP/HTTPS',
    port: 'target port',
    initiator: 'source',
    docUrl: `${AWS}/apigateway/latest/developerguide/set-up-private-integration.html`,
    summary:
      'API Gateway reaches a public load balancer as an HTTP endpoint, or an internal one through a VPC link.',
  }),
  ...link(['api-gateway'], ['ec2'], {
    integration: 'http-integration',
    protocol: 'HTTP/HTTPS',
    port: 'target port',
    initiator: 'source',
    docUrl: `${AWS}/apigateway/latest/developerguide/api-gateway-api-integration-types.html`,
    summary:
      'API Gateway proxies to a public HTTP endpoint such as an instance with a public address.',
  }),
  ...link(['api-gateway'], ['sqs', 'dynamodb', 's3'], {
    integration: 'aws-service-integration',
    protocol: 'HTTPS (service API)',
    initiator: 'managed',
    docUrl: `${AWS}/apigateway/latest/developerguide/api-gateway-api-integration-types.html`,
    summary:
      'An AWS integration exposes a service action (SQS SendMessage, DynamoDB PutItem, S3 PutObject) as an API method.',
  }),

  // --- Load balancer targets (REQ-003.11).
  ...link(['alb'], ['ec2', 'auto-scaling-group'], {
    integration: 'target-group',
    protocol: 'HTTP/HTTPS',
    port: 'target group port',
    initiator: 'source',
    docUrl: `${AWS}/elasticloadbalancing/latest/application/load-balancer-target-groups.html`,
    summary: 'An ALB target group registers instances, directly or through an Auto Scaling group.',
  }),
  ...link(['alb'], ['lambda'], {
    integration: 'lambda-target',
    protocol: 'HTTPS (Invoke API)',
    initiator: 'managed',
    docUrl: `${AWS}/elasticloadbalancing/latest/application/lambda-functions.html`,
    summary: 'An ALB can invoke one Lambda function as a target.',
  }),
  ...link(['nlb'], ['ec2', 'auto-scaling-group'], {
    integration: 'target-group',
    protocol: 'TCP/UDP/TLS',
    port: 'target group port',
    initiator: 'source',
    docUrl: `${AWS}/elasticloadbalancing/latest/network/load-balancer-target-groups.html`,
    summary: 'An NLB target group registers instances, directly or through an Auto Scaling group.',
  }),
  ...link(['nlb'], ['alb'], {
    integration: 'alb-target',
    protocol: 'TCP',
    port: 'listener port',
    initiator: 'source',
    docUrl: `${AWS}/elasticloadbalancing/latest/network/application-load-balancer-target.html`,
    summary: 'An NLB can forward to an ALB, to give the ALB static IP addresses or PrivateLink.',
  }),

  // --- Compute calling other compute and the load balancers in front of it.
  ...link(COMPUTE, SERVERS, {
    integration: 'private-network',
    protocol: 'TCP',
    port: 'application port',
    initiator: 'source',
    docUrl: `${AWS}/vpc/latest/userguide/how-it-works.html`,
    summary: 'Components in a VPC talk to each other over private IP addresses.',
  }),
  ...link(COMPUTE, ['alb', 'nlb'], {
    integration: 'private-network',
    protocol: 'HTTP/HTTPS or TCP',
    port: 'listener port',
    initiator: 'source',
    docUrl: `${AWS}/vpc/latest/userguide/how-it-works.html`,
    summary:
      'A client component calls a load balancer, typically an internal one in front of another tier.',
  }),
  ...link(SERVERS, ['lambda'], {
    integration: 'lambda-invoke',
    protocol: 'HTTPS (Invoke API)',
    port: '443',
    initiator: 'source',
    docUrl: `${AWS}/lambda/latest/api/API_Invoke.html`,
    summary: 'An application invokes a function through the Lambda Invoke API.',
  }),
  ...link(['lambda'], ['lambda'], {
    integration: 'lambda-invoke',
    protocol: 'HTTPS (Invoke API)',
    port: '443',
    initiator: 'source',
    docUrl: `${AWS}/lambda/latest/dg/invocation-sync.html`,
    summary: 'A function invokes another function through the Lambda Invoke API.',
  }),
  ...link(COMPUTE, ['api-gateway'], {
    integration: 'api-call',
    protocol: 'HTTPS',
    port: '443',
    initiator: 'source',
    docUrl: `${AWS}/apigateway/latest/developerguide/how-to-call-api.html`,
    summary: 'A component calls an API through its invoke URL.',
  }),

  // --- Compute using data services.
  ...link(SERVERS, ['rds'], {
    integration: 'database-connection',
    protocol: 'TCP (database wire protocol)',
    port: '3306 / 5432 / engine port',
    initiator: 'source',
    docUrl: `${AWS}/AmazonRDS/latest/UserGuide/USER_VPC.Scenarios.html`,
    summary: 'An application connects to the DB instance endpoint from inside the same VPC.',
  }),
  ...link(['lambda'], ['rds'], {
    integration: 'database-connection',
    protocol: 'TCP (database wire protocol)',
    port: '3306 / 5432 / engine port',
    initiator: 'source',
    docUrl: `${AWS}/lambda/latest/dg/services-rds.html`,
    summary: 'A function attached to the VPC connects to the DB instance endpoint.',
  }),
  ...link(SERVERS, ['elasticache'], {
    integration: 'cache-connection',
    protocol: 'TCP (Redis / Valkey / Memcached)',
    port: '6379 / 11211',
    initiator: 'source',
    docUrl: `${AWS}/AmazonElastiCache/latest/dg/accessing-elasticache.html`,
    summary: 'An application connects to the cache endpoint from inside the same VPC.',
  }),
  ...link(['lambda'], ['elasticache'], {
    integration: 'cache-connection',
    protocol: 'TCP (Redis / Valkey / Memcached)',
    port: '6379 / 11211',
    initiator: 'source',
    docUrl: `${AWS}/AmazonElastiCache/latest/dg/LambdaRedis.html`,
    summary: 'A function attached to the VPC connects to the cache endpoint.',
  }),
  ...link(COMPUTE, ['dynamodb'], {
    integration: 'service-api',
    protocol: 'HTTPS (service API)',
    port: '443',
    initiator: 'source',
    docUrl: `${AWS}/amazondynamodb/latest/developerguide/Programming.SDKOverview.html`,
    summary: 'A component reads and writes a table through the DynamoDB API.',
  }),
  ...link(COMPUTE, ['s3'], {
    integration: 'service-api',
    protocol: 'HTTPS (service API)',
    port: '443',
    initiator: 'source',
    docUrl: `${AWS}/AmazonS3/latest/userguide/Welcome.html`,
    summary: 'A component reads and writes objects through the S3 API.',
  }),
  ...link(COMPUTE, ['sqs'], {
    integration: 'service-api',
    protocol: 'HTTPS (service API)',
    port: '443',
    initiator: 'source',
    docUrl: `${AWS}/AWSSimpleQueueService/latest/SQSDeveloperGuide/welcome.html`,
    summary: 'A producer sends messages to a queue with SendMessage.',
  }),

  // --- SQS consumers and event-driven pairs (REQ-003.16).
  ...link(['sqs'], ['lambda'], {
    integration: 'event-source-mapping',
    protocol: 'HTTPS (poller run by Lambda)',
    initiator: 'managed',
    docUrl: `${AWS}/lambda/latest/dg/with-sqs.html`,
    summary:
      'Lambda polls the queue itself (an event source mapping) and invokes the function with batches.',
  }),
  ...link(['sqs'], SERVERS, {
    integration: 'polling-consumer',
    protocol: 'HTTPS (ReceiveMessage)',
    port: '443',
    initiator: 'target',
    docUrl: `${AWS}/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-short-and-long-polling.html`,
    summary: 'The consumer polls the queue with ReceiveMessage; messages flow towards it.',
  }),
  ...link(['sqs'], ['sqs'], {
    integration: 'dead-letter-queue',
    protocol: 'service-managed',
    initiator: 'managed',
    docUrl: `${AWS}/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-dead-letter-queues.html`,
    summary: 'A queue moves messages it could not deliver to a dead-letter queue.',
  }),
  ...link(['s3'], ['sqs'], {
    integration: 'event-notification',
    protocol: 'service-managed',
    initiator: 'managed',
    docUrl: `${AWS}/AmazonS3/latest/userguide/EventNotifications.html`,
    summary: 'A bucket sends event notifications (such as object created) to a queue.',
  }),
  ...link(['s3'], ['lambda'], {
    integration: 'event-notification',
    protocol: 'service-managed',
    initiator: 'managed',
    docUrl: `${AWS}/lambda/latest/dg/with-s3.html`,
    summary: 'A bucket invokes a function when objects change.',
  }),
  ...link(['s3'], ['s3'], {
    integration: 'replication',
    protocol: 'service-managed',
    initiator: 'managed',
    docUrl: `${AWS}/AmazonS3/latest/userguide/replication.html`,
    summary: 'A bucket replicates objects to another bucket in the same or another Region.',
  }),
  ...link(['dynamodb'], ['lambda'], {
    integration: 'event-source-mapping',
    protocol: 'service-managed',
    initiator: 'managed',
    docUrl: `${AWS}/amazondynamodb/latest/developerguide/Streams.Lambda.html`,
    summary: 'DynamoDB Streams trigger a function through an event source mapping.',
  }),
  ...link(['dynamodb'], ['dynamodb'], {
    integration: 'global-table-replication',
    protocol: 'service-managed',
    initiator: 'managed',
    docUrl: `${AWS}/amazondynamodb/latest/developerguide/GlobalTables.html`,
    summary: 'A global table replicates to a replica table in another Region.',
  }),
  ...link(['rds'], ['rds'], {
    integration: 'read-replica',
    protocol: 'service-managed',
    initiator: 'managed',
    docUrl: `${AWS}/AmazonRDS/latest/UserGuide/USER_ReadRepl.html`,
    summary: 'A DB instance replicates to a read replica.',
  }),
]

export default entries

// ---------------------------------------------------------------------------------------------
// Lookups. Other modules contribute entries from their own connections.ts.
// ---------------------------------------------------------------------------------------------

const moduleFiles = import.meta.glob<{ default: ConnectionEntry[] }>(
  '/src/modules/*/connections.ts',
  { eager: true },
)

let cache: { list: ConnectionEntry[]; byPair: Map<string, ConnectionEntry> } | undefined

function load() {
  if (!cache) {
    // Vite leaves the importing file out of its own glob, so add this file's entries explicitly.
    const list = [...new Set([...entries, ...Object.values(moduleFiles).flatMap((m) => m.default)])]
    const byPair = new Map<string, ConnectionEntry>()
    for (const e of list) {
      if (!byPair.has(pairKey(e.from, e.to))) byPair.set(pairKey(e.from, e.to), e)
    }
    cache = { list, byPair }
  }
  return cache
}

export function pairKey(from: string, to: string): string {
  return `${from}>${to}`
}

/** Every entry of every module (the services matrix plus those other modules contribute). */
export function allConnectionEntries(): readonly ConnectionEntry[] {
  return load().list
}

/** The entry that makes `from -> to` legal, or undefined when the pair is refused (default-deny). */
export function findConnection(from: string, to: string): ConnectionEntry | undefined {
  return load().byPair.get(pairKey(from, to))
}

/** Component ids `from` may connect to. */
export function allowedTargets(from: string): string[] {
  return allConnectionEntries()
    .filter((e) => e.from === from)
    .map((e) => e.to)
}
