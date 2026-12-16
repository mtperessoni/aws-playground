import type { ConnectionEntry } from '@/modules/services/connections'
import { CTR } from './ids'

/**
 * The connection pairs of the containers module, read by the services module's matrix
 * (docs/trds/TRD-002-rules-engine/services.md section 1: `src/modules/<name>/connections.ts`).
 * Edges end at the cluster (`eks-cluster`) or at the service (`ecs-service`): workloads run inside
 * them, so a call from "the pods" or "the tasks" is drawn from that node. Node groups and Fargate
 * profiles are capacity, not callers, and take no traffic edges.
 *
 * Direction: an edge runs source to target in the direction the request flows; queue consumers
 * are `sqs -> consumer` with the consumer opening the connection.
 */

type Spec = Omit<ConnectionEntry, 'from' | 'to'>

function link(from: string[], to: string[], spec: Spec): ConnectionEntry[] {
  return from.flatMap((f) => to.map((t) => ({ from: f, to: t, ...spec })))
}

const AWS = 'https://docs.aws.amazon.com'
const WORKLOAD_HOSTS = [CTR.eksCluster, CTR.ecsService]

const entries: ConnectionEntry[] = [
  // Load balancers in front of pods and tasks.
  ...link(['alb'], [CTR.eksCluster], {
    integration: 'target-group-binding',
    protocol: 'HTTP/HTTPS',
    port: 'pod port',
    initiator: 'source',
    docUrl:
      'https://kubernetes-sigs.github.io/aws-load-balancer-controller/latest/guide/targetgroupbinding/targetgroupbinding/',
    summary:
      'An ALB sends requests to pods registered in its target group by the AWS Load Balancer Controller.',
  }),
  ...link(['nlb'], [CTR.eksCluster], {
    integration: 'target-group-binding',
    protocol: 'TCP/UDP/TLS',
    port: 'pod port',
    initiator: 'source',
    docUrl:
      'https://kubernetes-sigs.github.io/aws-load-balancer-controller/latest/guide/targetgroupbinding/targetgroupbinding/',
    summary:
      'An NLB sends connections to pods registered in its target group by the AWS Load Balancer Controller.',
  }),
  ...link(['alb'], [CTR.ecsService], {
    integration: 'service-load-balancing',
    protocol: 'HTTP/HTTPS',
    port: 'container port',
    initiator: 'source',
    docUrl: `${AWS}/AmazonECS/latest/developerguide/service-load-balancing.html`,
    summary: 'An ECS service registers its tasks as targets of an Application Load Balancer.',
  }),
  ...link(['nlb'], [CTR.ecsService], {
    integration: 'service-load-balancing',
    protocol: 'TCP/UDP/TLS',
    port: 'container port',
    initiator: 'source',
    docUrl: `${AWS}/AmazonECS/latest/developerguide/service-load-balancing.html`,
    summary: 'An ECS service registers its tasks as targets of a Network Load Balancer.',
  }),

  // Pods and tasks calling the services around them.
  ...link(WORKLOAD_HOSTS, ['rds'], {
    integration: 'database-connection',
    protocol: 'TCP (database wire protocol)',
    port: '3306 / 5432 / engine port',
    initiator: 'source',
    docUrl: `${AWS}/AmazonRDS/latest/UserGuide/USER_VPC.Scenarios.html`,
    summary: 'An application in the VPC connects to the DB instance endpoint.',
  }),
  ...link(WORKLOAD_HOSTS, ['elasticache'], {
    integration: 'cache-connection',
    protocol: 'TCP (Redis / Valkey / Memcached)',
    port: '6379 / 11211',
    initiator: 'source',
    docUrl: `${AWS}/AmazonElastiCache/latest/dg/accessing-elasticache.html`,
    summary: 'An application in the VPC connects to the cache endpoint.',
  }),
  ...link(WORKLOAD_HOSTS, ['dynamodb'], {
    integration: 'service-api',
    protocol: 'HTTPS (service API)',
    port: '443',
    initiator: 'source',
    docUrl: `${AWS}/amazondynamodb/latest/developerguide/Programming.SDKOverview.html`,
    summary: 'An application reads and writes a table through the DynamoDB API.',
  }),
  ...link(WORKLOAD_HOSTS, ['s3'], {
    integration: 'service-api',
    protocol: 'HTTPS (service API)',
    port: '443',
    initiator: 'source',
    docUrl: `${AWS}/AmazonS3/latest/userguide/Welcome.html`,
    summary: 'An application reads and writes objects through the S3 API.',
  }),
  ...link(WORKLOAD_HOSTS, ['sqs'], {
    integration: 'service-api',
    protocol: 'HTTPS (service API)',
    port: '443',
    initiator: 'source',
    docUrl: `${AWS}/AWSSimpleQueueService/latest/SQSDeveloperGuide/welcome.html`,
    summary: 'A producer sends messages to a queue with SendMessage.',
  }),
  ...link(WORKLOAD_HOSTS, ['lambda'], {
    integration: 'lambda-invoke',
    protocol: 'HTTPS (Invoke API)',
    port: '443',
    initiator: 'source',
    docUrl: `${AWS}/lambda/latest/api/API_Invoke.html`,
    summary: 'An application invokes a function through the Lambda Invoke API.',
  }),
  ...link(WORKLOAD_HOSTS, ['api-gateway'], {
    integration: 'api-call',
    protocol: 'HTTPS',
    port: '443',
    initiator: 'source',
    docUrl: `${AWS}/apigateway/latest/developerguide/how-to-call-api.html`,
    summary: 'An application calls an API through its invoke URL.',
  }),
  ...link(WORKLOAD_HOSTS, ['alb', 'nlb'], {
    integration: 'private-network',
    protocol: 'HTTP/HTTPS or TCP',
    port: 'listener port',
    initiator: 'source',
    docUrl: `${AWS}/vpc/latest/userguide/how-it-works.html`,
    summary:
      'A client component calls a load balancer, typically an internal one in front of another tier.',
  }),

  // Queue consumers running in containers.
  ...link(['sqs'], WORKLOAD_HOSTS, {
    integration: 'polling-consumer',
    protocol: 'HTTPS (ReceiveMessage)',
    port: '443',
    initiator: 'target',
    docUrl: `${AWS}/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-short-and-long-polling.html`,
    summary: 'The consumer polls the queue with ReceiveMessage; messages flow towards it.',
  }),
]

export default entries
