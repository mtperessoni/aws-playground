import type { DesignNode } from '@/core/design/schema'
import type { Rule, Violation } from '@/core/rules/types'
import { agentNodes, attachmentsOf } from '@/modules/observability/topology'
import { getInstanceType } from '@/modules/services/instanceTypes'
import { DOCS, hubUrl, nameOf, perNode, practice, text, trafficInto, trafficOutOf, WA } from './kit'

// ---- cost ------------------------------------------------------------------------------------

const GATEWAY_SERVICES = ['s3', 'dynamodb'] as const
const VPC_COMPUTE = new Set([
  'ec2',
  'auto-scaling-group',
  'lambda',
  'ecs-service',
  'eks-node-group',
])

const gatewayEndpoint = practice({
  id: 'bp.cost.gateway-endpoint',
  title: 'S3 and DynamoDB traffic from private subnets uses a free gateway endpoint',
  pillar: 'cost',
  source: 'service-guide',
  level: 'essentials',
  docUrl: `${DOCS}/vpc/latest/privatelink/gateway-endpoints.html`,
  lesson: { lessonId: 'compare-nat-gateway-vpc-endpoint', section: 'cost-model' },
  evaluate: ({ index }) => {
    const out: Violation[] = []
    for (const vpc of index.nodesOfType('vpc')) {
      const inside = index.descendants(vpc.id)
      if (!inside.some((n) => n.type === 'nat-gateway')) continue
      const endpoints = new Set(
        inside
          .filter((n) => n.type === 'vpc-endpoint' && text(n, 'type') === 'gateway')
          .map((n) => text(n, 'service')),
      )
      for (const service of GATEWAY_SERVICES) {
        if (endpoints.has(service)) continue
        const callers = inside.filter(
          (n) =>
            VPC_COMPUTE.has(n.type) && trafficOutOf(index, n.id).some((t) => t.type === service),
        )
        if (callers.length === 0) continue
        out.push({
          nodeIds: [vpc.id],
          discriminator: service,
          what: {
            key: 'bp.cost.gateway-endpoint.what',
            fallback:
              '{{callers}} reach {{service}} through the NAT gateway of {{vpc}}, which has no gateway endpoint for it.',
            params: {
              callers: callers.map(nameOf).join(', '),
              service: service === 's3' ? 'S3' : 'DynamoDB',
              vpc: nameOf(vpc),
            },
          },
          why: {
            key: 'bp.cost.gateway-endpoint.why',
            fallback:
              'A NAT gateway charges for every gigabyte it processes. A gateway endpoint for S3 or DynamoDB costs nothing and keeps that traffic on the AWS network: add one and associate it with the private route tables.',
          },
        })
      }
    }
    return out
  },
})

// ---- performance -----------------------------------------------------------------------------

const cdnForWebsite = practice({
  id: 'bp.perf.cdn-for-website',
  title: 'A website bucket is served through CloudFront',
  pillar: 'performance',
  source: 'service-guide',
  level: 'production',
  docUrl: `${DOCS}/AmazonS3/latest/userguide/website-hosting-cloudfront-walkthrough.html`,
  lesson: { lessonId: 'cloudfront', section: 'when-to-use' },
  evaluate: ({ index }) =>
    perNode(
      'bp.perf.cdn-for-website',
      index.nodesOfType('s3'),
      (n) => {
        const sources = trafficInto(index, n.id)
        return (
          sources.some((s) => s.type === 'clients' || s.type === 'route53') &&
          !sources.some((s) => s.type === 'cloudfront')
        )
      },
      'Users download {{name}} straight from its Region.',
      'Every visitor waits for a round trip to one Region. CloudFront caches the files at edge locations near them, which cuts latency and the load on the bucket, and adds HTTPS.',
    ),
})

// ---- sustainability --------------------------------------------------------------------------

const lambdaArm = practice({
  id: 'bp.sus.lambda-arm64',
  title: 'Lambda functions run on Graviton (arm64)',
  pillar: 'sustainability',
  source: 'service-guide',
  level: 'production',
  docUrl: `${DOCS}/lambda/latest/dg/foundation-arch.html`,
  lesson: { lessonId: 'lambda', section: 'cost-model' },
  evaluate: ({ index }) =>
    perNode(
      'bp.sus.lambda-arm64',
      index.nodesOfType('lambda'),
      (n) => text(n, 'architecture', 'x86_64') === 'x86_64',
      '{{name}} runs on x86_64.',
      'Functions on arm64 (AWS Graviton) cost less per GB-second and use less energy for the same work. Most Node.js and Python code runs unchanged; check native dependencies first.',
    ),
})

/** The Graviton family that replaces an x86 family in the instance list, if any. */
const GRAVITON: Record<string, string> = {
  t3: 't4g',
  m5: 'm7g',
  m6i: 'm7g',
  m7i: 'm7g',
  c5: 'c7g',
  c6i: 'c7g',
  c7i: 'c7g',
  r5: 'r7g',
  r6i: 'r7g',
  r7i: 'r7g',
}

const gravitonInstances = practice({
  id: 'bp.sus.graviton-instances',
  title: 'Instances use Graviton where a Graviton family exists',
  pillar: 'sustainability',
  source: 'well-architected',
  level: 'production',
  docUrl: `${WA}/sustainability-pillar/sus_sus_hardware_a3.html`,
  lesson: { lessonId: 'ec2', section: 'cost-model' },
  evaluate: ({ index }) => {
    const hosts = ['ec2', 'auto-scaling-group', 'eks-node-group'].flatMap((t) =>
      index.nodesOfType(t),
    )
    const familyOf = (n: DesignNode) => {
      const spec = getInstanceType(text(n, 'instanceType'))
      return spec && spec.arch === 'x86_64' ? GRAVITON[spec.family] : undefined
    }
    return perNode(
      'bp.sus.graviton-instances',
      hosts,
      (n) => familyOf(n) !== undefined,
      '{{name}} runs {{type}}, an x86 type with a Graviton counterpart ({{family}}).',
      'Graviton instances deliver the same work with less energy and usually at a lower price. Well-Architected advises picking the instance type with the least impact; test the workload on arm64 and switch when it runs.',
      (n) => ({ type: text(n, 'instanceType'), family: familyOf(n) ?? '' }),
    )
  },
})

// ---- operational excellence ------------------------------------------------------------------

const HOSTS = ['ec2', 'auto-scaling-group', 'eks-node-group']

const hostTelemetry = practice({
  id: 'bp.ops.host-telemetry',
  title: 'Servers send logs and system metrics',
  pillar: 'operational-excellence',
  source: 'service-guide',
  level: 'production',
  docUrl: `${DOCS}/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html`,
  lesson: { lessonId: 'compare-observability-agents', section: 'when-to-use' },
  evaluate: ({ index }) => {
    const watched = new Set(
      agentNodes(index).flatMap((a) => attachmentsOf(index, a).map((x) => x.host.id)),
    )
    // An agent attached to the cluster covers its node groups.
    const covered = (n: DesignNode) =>
      watched.has(n.id) ||
      (n.type === 'eks-node-group' && watched.has(index.parent(n.id)?.id ?? ''))
    return perNode(
      'bp.ops.host-telemetry',
      HOSTS.flatMap((t) => index.nodesOfType(t)),
      (n) => !covered(n),
      '{{name}} has no agent sending its logs and memory or disk metrics.',
      'EC2 reports CPU and network on its own, but not memory, disk or application logs. Without them you notice a full disk or a crash loop from your users. Attach the CloudWatch agent (or another agent) to the host.',
    )
  },
})

const albAccessLogs = practice({
  id: 'bp.ops.alb-access-logs',
  title: 'An Application Load Balancer writes access logs',
  pillar: 'operational-excellence',
  source: 'security-hub',
  control: 'ELB.5',
  level: 'production',
  docUrl: hubUrl('ELB.5'),
  lesson: { lessonId: 'alb', section: 'how-it-works' },
  evaluate: ({ index }) =>
    perNode(
      'bp.ops.alb-access-logs',
      index.nodesOfType('alb'),
      (n) => index.node(text(n, 'accessLogsBucketId').trim())?.type !== 's3',
      '{{name}} keeps no record of the requests it serves.',
      'Access logs record every request: client, path, status, latency and target. They are how you investigate an incident or an attack after the fact. Pick an S3 bucket of the design as the access logs bucket.',
    ),
})

const s3AccessLogs = practice({
  id: 'bp.ops.s3-access-logs',
  title: 'An S3 bucket writes server access logs',
  pillar: 'operational-excellence',
  source: 'security-hub',
  control: 'S3.9',
  level: 'production',
  docUrl: hubUrl('S3.9'),
  lesson: { lessonId: 's3', section: 'how-it-works' },
  evaluate: ({ design, index }) => {
    // Log buckets themselves are left alone: logging a bucket into itself loops.
    const logBuckets = new Set(
      design.nodes
        .filter((n) => n.type === 'alb' || n.type === 's3')
        .map((n) => ({ from: n.id, to: text(n, 'accessLogsBucketId').trim() }))
        .filter((x) => x.to && x.to !== x.from)
        .map((x) => x.to),
    )
    return perNode(
      'bp.ops.s3-access-logs',
      index.nodesOfType('s3'),
      (n) => {
        if (logBuckets.has(n.id)) return false
        const target = index.node(text(n, 'accessLogsBucketId').trim())
        return target?.type !== 's3' || target.id === n.id
      },
      '{{name}} keeps no record of who reads and writes its objects.',
      'Server access logs record each request made to the bucket. Send them to a separate bucket of the design, never to the bucket itself.',
    )
  },
})

const rules: Rule[] = [
  gatewayEndpoint,
  cdnForWebsite,
  lambdaArm,
  gravitonInstances,
  hostTelemetry,
  albAccessLogs,
  s3AccessLogs,
]

export default rules
