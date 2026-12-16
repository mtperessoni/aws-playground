/**
 * Why each step of the learning path changes the design (REQ-006.6). The components that differ
 * between two templates are computed from their designs (`diffTemplates`); only the reasons are
 * authored here, one entry per component id, keyed `<from>><to>`. The order of the keys is the
 * order the "next step" panel lists them in, most important first.
 */
export interface NextStepReasons {
  /** One sentence for the whole step. */
  summary: string
  added: Record<string, string>
  removed: Record<string, string>
}

const NEXT_STEPS: Record<string, NextStepReasons> = {
  'single-ec2>ha-web': {
    summary:
      'Remove the single point of failure: put a load balancer in front of a fleet that spans two Availability Zones, and give the data its own Multi-AZ database.',
    added: {
      alb: 'A load balancer gives users one stable entry point and spreads their requests over several servers, so no single server is the front door.',
      'auto-scaling-group':
        'A fleet of identical servers replaces the lone instance: it replaces servers that fail and adds more when the load grows.',
      az: 'A second Availability Zone means losing one data center no longer takes the whole site down.',
      rds: 'The database moves to its own Multi-AZ instance, so the data lives outside any web server and survives the loss of a zone.',
      elasticache:
        'A cache answers repeated reads from memory, which keeps the load off the database as traffic grows.',
      route53:
        'A DNS name in front of the load balancer lets users reach the site by name and lets you change what sits behind it.',
      'nat-gateway':
        'The servers now live in private subnets, so a NAT gateway in each zone gives them outbound internet access without exposing them.',
      subnet:
        'Public subnets hold the load balancer and the NAT gateways, and private subnets hold the servers and the data, one of each in every zone.',
      'security-group':
        'Each tier gets its own firewall: only the load balancer may reach the servers, and only the servers may reach the data.',
      'route-table':
        'Each private subnet needs its own route table that sends outbound traffic to the NAT gateway of its own zone.',
      'agent-cloudwatch':
        'The CloudWatch agent on every server sends its logs and its memory and disk metrics, so you see a failing server before your users do.',
      s3: 'An S3 bucket keeps the access logs of the load balancer: one line per request, for investigating incidents later.',
    },
    removed: {
      ec2: 'The single instance is replaced by the Auto Scaling group, which launches identical instances for you.',
    },
  },
  'ha-web>serverless-api': {
    summary:
      'Stop managing servers and networks: let API Gateway, Lambda and DynamoDB run and scale the same job, and meet their account limits instead of instance limits.',
    added: {
      'api-gateway':
        'API Gateway takes over as the public front door, and it also throttles and authorises calls for you.',
      lambda:
        'Lambda replaces the server fleet: your code runs only while a request is in flight, and AWS scales it.',
      dynamodb:
        'DynamoDB replaces the relational database with a table that scales without connections to manage.',
    },
    removed: {
      alb: 'API Gateway is now the front door, so there is no load balancer to run.',
      'auto-scaling-group':
        'There are no servers left to scale: Lambda adds and removes capacity by itself.',
      rds: 'A DynamoDB table replaces the database and its connection limit.',
      elasticache:
        'DynamoDB answers single-item reads fast enough that this workload needs no separate cache.',
      route53:
        'The API has its own HTTPS address, so the walkthrough needs no domain name; add one later with a custom domain.',
      vpc: 'Lambda and DynamoDB run outside your network, so there is no VPC to design here.',
      az: 'Availability Zones are handled by the services themselves, so you no longer place anything in one.',
      subnet: 'Without servers in your network there are no subnets to carve up.',
      'internet-gateway': 'No VPC means no internet gateway: API Gateway is already public.',
      'nat-gateway': 'Nothing runs in a private subnet any more, so nothing needs outbound NAT.',
      'route-table': 'With no subnets there are no routes to maintain.',
      'security-group':
        'Access is controlled with IAM and API Gateway settings instead of network firewalls.',
      'agent-cloudwatch':
        'Lambda sends its logs and metrics to CloudWatch by itself, so there is no agent to install.',
      s3: 'API Gateway and Lambda log to CloudWatch, so there is no access log bucket to keep.',
    },
  },
  'serverless-api>static-site': {
    summary:
      'Serve content that does not change per user from the edge: files in S3 behind CloudFront need no code at all.',
    added: {
      cloudfront:
        'CloudFront caches your files at edge locations near every visitor, so most requests never reach your origin.',
      s3: 'S3 stores the files durably and cheaply, and it is the origin CloudFront fetches from on a cache miss.',
      route53: 'Route 53 points your own domain name at the distribution.',
    },
    removed: {
      'api-gateway': 'A static site has no API to call: the browser downloads files.',
      lambda: 'There is no per-request code to run, because the files are already built.',
      dynamodb: 'A static site keeps no per-user data, so there is no table.',
    },
  },
  'static-site>async-worker': {
    summary:
      'Add work that must not make the caller wait: accept it through an API, queue it, and let workers process it at their own pace.',
    added: {
      'api-gateway':
        'API Gateway accepts job requests and writes them to the queue without running any code.',
      sqs: 'Queues buffer the jobs, so a burst becomes a backlog instead of errors, and a dead-letter queue keeps the jobs that keep failing.',
      lambda: 'Lambda workers read the queue in batches and scale out while there is a backlog.',
      dynamodb: 'DynamoDB stores the result of each job, so the answer outlives the worker.',
    },
    removed: {
      cloudfront:
        'Job requests are different every time, so there is nothing to cache at the edge.',
      s3: 'The files are replaced by jobs and their results, which live in a queue and a table.',
      route53: 'The walkthrough calls the API by its generated address instead of a domain name.',
    },
  },
}

/** The authored reasons for `from` to `to`, or `undefined` when that pair is not a step of the path. */
export function nextStepReasons(fromId: string, toId: string): NextStepReasons | undefined {
  return NEXT_STEPS[`${fromId}>${toId}`]
}

export const NEXT_STEP_PAIRS: readonly string[] = Object.keys(NEXT_STEPS)
