import type { DesignNode } from '@/core/design/schema'
import { canReach } from '@/core/reachability'
import type { Rule, RuleContext, Violation } from '@/core/rules/types'
import { discoverSimModels } from '@/core/sim/discover'
import {
  blockedHopOf,
  blockedKindLabel,
  edgeReach,
  listenPortOf,
  requestEdges,
} from '@/core/sim/paths'
import { getLoadProfile, parseLoadProfile } from '@/core/sim/profile'
import { getSimModel } from '@/core/sim/registry'
import { allowedTargets, findConnection } from './connections'
import { CLIENTS_ID, isServiceId, NETWORK_EXEMPT_IDS, NON_VPC_CALLEE_IDS, SERVICE_IDS } from './ids'
import {
  ex,
  flag,
  hasInternetGateway,
  hasPublicPath,
  labelOf,
  nameOf,
  str,
  vpcOf,
} from './topology'

const AWS = 'https://docs.aws.amazon.com'

/** True when the matrix has to judge an edge between these two component types. */
export function isMatrixPair(sourceType: string, targetType: string): boolean {
  const judged = (t: string) => isServiceId(t) || t === CLIENTS_ID
  if (!judged(sourceType) && !judged(targetType)) return false
  return !NETWORK_EXEMPT_IDS.has(sourceType) && !NETWORK_EXEMPT_IDS.has(targetType)
}

interface ResolvedEdge {
  edgeId: string
  source: DesignNode
  target: DesignNode
}

/** Every edge, whatever its type: a drawn connection must be supported, not only "traffic" ones. */
function trafficEdges(ctx: RuleContext): ResolvedEdge[] {
  const out: ResolvedEdge[] = []
  for (const e of ctx.design.edges) {
    const source = ctx.index.node(e.source)
    const target = ctx.index.node(e.target)
    if (source && target) out.push({ edgeId: e.id, source, target })
  }
  return out
}

/** Reasons worth saying out loud for the pairs learners try most often. */
const REASONS: Record<string, string> = {
  's3>rds':
    'S3 does not push data into databases. Put a Lambda function or an application between them.',
  's3>ec2':
    'S3 cannot call an instance. Instances read from S3, or S3 notifies a queue or a function.',
  'alb>s3':
    'A load balancer forwards requests to instances, IP addresses or a Lambda function, not to a bucket. To serve objects from S3, put CloudFront in front of the bucket.',
  'alb>rds':
    'A load balancer fronts HTTP targets; a database is reached by an application, not by a load balancer.',
  'nlb>lambda':
    'Network Load Balancers do not support Lambda targets. Use an Application Load Balancer.',
  'nlb>rds':
    'A load balancer fronts instances, IP addresses or an ALB; a database is reached by an application.',
  'sqs>rds':
    'SQS delivers messages to consumers (a Lambda event source mapping or a polling application), not straight into a database.',
  'sqs>s3': 'SQS delivers messages to consumers; an application or function writes the objects.',
  'route53>rds':
    'Alias records only work for the resources AWS lists: load balancers, CloudFront, API Gateway custom domains and S3 website endpoints. A database endpoint needs a plain CNAME record, which the playground does not model yet.',
  'route53>ec2':
    'Alias records cannot point at an instance. Point the name at a load balancer, or use a plain A record (not modelled yet).',
  'cloudfront>rds':
    'CloudFront origins are HTTP endpoints (a bucket, a load balancer, an API); a database is not one.',
  'cloudfront>dynamodb':
    'CloudFront origins are HTTP endpoints; put API Gateway or a function in front of the table.',
  'clients>rds':
    'Users reach data through an application. A database exposed to the internet is a mistake the playground does not offer as an edge.',
  'clients>dynamodb': 'Users do not call DynamoDB directly; put an API in front of it.',
  'clients>sqs': 'Users do not send messages to a queue directly; put an API in front of it.',
  'clients>elasticache': 'A cache is never exposed to users; applications use it.',
}

function refusal(ruleId: string, r: ResolvedEdge): Violation {
  const from = r.source.type
  const to = r.target.type
  const reason = REASONS[`${from}>${to}`]
  const allowed = [...new Set(allowedTargets(from))].map(labelOf)
  const reverse = findConnection(to, from)
  const hints = [
    reason,
    reverse
      ? `The opposite direction (${labelOf(to)} to ${labelOf(from)}) is supported.`
      : undefined,
    allowed.length
      ? `${labelOf(from)} can connect to: ${allowed.join(', ')}.`
      : `${labelOf(from)} does not open connections to other services.`,
  ].filter(Boolean)
  return {
    nodeIds: [r.source.id, r.target.id],
    edgeIds: [r.edgeId],
    discriminator: `${from}>${to}`,
    what: ex(
      'svc.conn.refused',
      '{{from}} ({{fromId}}) cannot connect to {{to}} ({{toId}}): AWS has no supported integration for this pair (rule {{rule}}).',
      { from: labelOf(from), to: labelOf(to), fromId: from, toId: to, rule: ruleId },
    ),
    why: ex(
      'svc.conn.refused.why',
      `Connections must follow an integration AWS supports, and a pair that is not listed is refused so no meaningless edge can be drawn. ${hints.join(' ')}`,
      { from: labelOf(from), to: labelOf(to) },
    ),
  }
}

interface SourceRuleSpec {
  /** The edge source type the rule judges. */
  source: string
  docUrl: string
  req: string
}

const SOURCE_RULES: SourceRuleSpec[] = [
  {
    source: CLIENTS_ID,
    req: 'REQ-003.1',
    docUrl: `${AWS}/elasticloadbalancing/latest/userguide/how-elastic-load-balancing-works.html`,
  },
  { source: 'ec2', req: 'REQ-003.1', docUrl: `${AWS}/AWSEC2/latest/UserGuide/using-vpc.html` },
  {
    source: 'auto-scaling-group',
    req: 'REQ-003.1',
    docUrl: `${AWS}/autoscaling/ec2/userguide/what-is-amazon-ec2-auto-scaling.html`,
  },
  {
    source: 'alb',
    req: 'REQ-003.11',
    docUrl: `${AWS}/elasticloadbalancing/latest/application/load-balancer-target-groups.html`,
  },
  {
    source: 'nlb',
    req: 'REQ-003.11',
    docUrl: `${AWS}/elasticloadbalancing/latest/network/load-balancer-target-groups.html`,
  },
  { source: 'lambda', req: 'REQ-003.1', docUrl: `${AWS}/lambda/latest/dg/lambda-services.html` },
  {
    source: 'rds',
    req: 'REQ-003.1',
    docUrl: `${AWS}/AmazonRDS/latest/UserGuide/USER_VPC.Scenarios.html`,
  },
  {
    source: 'elasticache',
    req: 'REQ-003.1',
    docUrl: `${AWS}/AmazonElastiCache/latest/dg/accessing-elasticache.html`,
  },
  {
    source: 'dynamodb',
    req: 'REQ-003.1',
    docUrl: `${AWS}/amazondynamodb/latest/developerguide/Streams.Lambda.html`,
  },
  {
    source: 's3',
    req: 'REQ-003.16',
    docUrl: `${AWS}/AmazonS3/latest/userguide/EventNotifications.html`,
  },
  { source: 'sqs', req: 'REQ-003.16', docUrl: `${AWS}/lambda/latest/dg/with-sqs.html` },
  {
    source: 'api-gateway',
    req: 'REQ-003.20',
    docUrl: `${AWS}/apigateway/latest/developerguide/api-gateway-api-integration-types.html`,
  },
  {
    source: 'cloudfront',
    req: 'REQ-003.14',
    docUrl: `${AWS}/AmazonCloudFront/latest/DeveloperGuide/DownloadDistS3AndCustomOrigins.html`,
  },
  {
    source: 'route53',
    req: 'REQ-003.15',
    docUrl: `${AWS}/Route53/latest/DeveloperGuide/resource-record-sets-choosing-alias-non-alias.html`,
  },
]

/** Id of the rule that judges edges leaving a component type. */
export function matrixRuleId(sourceType: string): string {
  return isServiceId(sourceType) || sourceType === CLIENTS_ID
    ? `svc.conn.from-${sourceType}`
    : 'svc.conn.from-other'
}

function sourceRule(spec: SourceRuleSpec): Rule {
  const id = matrixRuleId(spec.source)
  return {
    id,
    title: `Connections allowed from ${spec.source}`,
    severity: 'block',
    docUrl: spec.docUrl,
    req: spec.req,
    lesson: {
      lessonId: spec.source,
      section: 'how-it-works',
    },
    evaluate(ctx) {
      const out: Violation[] = []
      for (const r of trafficEdges(ctx)) {
        if (r.source.type !== spec.source) continue
        if (r.source.id === r.target.id) {
          out.push({
            nodeIds: [r.source.id],
            edgeIds: [r.edgeId],
            discriminator: 'self',
            what: ex('svc.conn.self', '{{name}} cannot connect to itself.', {
              name: nameOf(r.source),
            }),
            why: ex(
              'svc.conn.self.why',
              'An edge shows traffic between two components, so it needs two different ends.',
            ),
          })
          continue
        }
        if (!isMatrixPair(r.source.type, r.target.type)) continue
        if (!findConnection(r.source.type, r.target.type)) out.push(refusal(id, r))
      }
      return out
    },
  }
}

/** Catch-all: an edge from any other module's component into a service needs a listed pair too. */
const fromOther: Rule = {
  id: 'svc.conn.from-other',
  title: 'What other components may connect to services',
  severity: 'block',
  docUrl: `${AWS}/vpc/latest/userguide/how-it-works.html`,
  req: 'REQ-003.1',
  lesson: { lessonId: 'vpc', section: 'how-it-works' },
  evaluate(ctx) {
    const out: Violation[] = []
    const known = new Set<string>([...SERVICE_IDS, CLIENTS_ID])
    for (const r of trafficEdges(ctx)) {
      if (known.has(r.source.type) || r.source.id === r.target.id) continue
      if (!isMatrixPair(r.source.type, r.target.type)) continue
      if (!findConnection(r.source.type, r.target.type)) out.push(refusal('svc.conn.from-other', r))
    }
    return out
  },
}

// ---------------------------------------------------------------------------------------------
// Conditions on listed pairs
// ---------------------------------------------------------------------------------------------

function isInternal(node: DesignNode): boolean {
  return str(node.config, 'scheme', 'internet-facing') === 'internal'
}

/** A component the internet can reach on its own: a public subnet and a public IPv4 address. */
const inPublicSubnet = hasPublicPath

/** REQ-003.12: private integrations only through a VPC link, to a load balancer. */
const vpcLink: Rule = {
  id: 'svc.conn.vpc-link',
  title: 'API Gateway private integrations use a VPC link',
  severity: 'block',
  docUrl: `${AWS}/apigateway/latest/developerguide/set-up-private-integration.html`,
  req: 'REQ-003.12',
  lesson: { lessonId: 'api-gateway', section: 'how-it-works' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const r of trafficEdges(ctx)) {
      if (r.source.type !== 'api-gateway') continue
      const t = r.target
      if (
        (t.type === 'alb' || t.type === 'nlb') &&
        isInternal(t) &&
        !flag(r.source.config, 'vpcLink')
      ) {
        out.push({
          nodeIds: [r.source.id, t.id],
          edgeIds: [r.edgeId],
          discriminator: 'no-vpc-link',
          what: ex(
            'svc.conn.vpc-link.missing',
            '{{api}} reaches the internal {{lb}} {{target}} without a VPC link.',
            { api: nameOf(r.source), lb: labelOf(t.type), target: nameOf(t) },
          ),
          why: ex(
            'svc.conn.vpc-link.missing.why',
            'API Gateway runs outside your VPC, so it cannot reach an internal load balancer on its own. A private integration goes through a VPC link: turn on "VPC link" in the API settings, or use an internet-facing load balancer.',
          ),
        })
      }
      if (t.type === 'ec2' && !inPublicSubnet(ctx, t)) {
        out.push({
          nodeIds: [r.source.id, t.id],
          edgeIds: [r.edgeId],
          discriminator: 'private-ec2',
          what: ex(
            'svc.conn.vpc-link.ec2',
            '{{api}} cannot reach the instance {{target}}: it has no public endpoint.',
            { api: nameOf(r.source), target: nameOf(t) },
          ),
          why: ex(
            'svc.conn.vpc-link.ec2.why',
            'API Gateway reaches an instance only as a public HTTP endpoint (a public subnet and a public IPv4 address). A private integration can only target an Application Load Balancer, a Network Load Balancer or a Cloud Map service, through a VPC link, so put an internal load balancer in front of the instance.',
          ),
        })
      }
    }
    return out
  },
}

/** REQ-003.14: private origins need a VPC origin, and the VPC needs an internet gateway. */
const vpcOrigin: Rule = {
  id: 'svc.conn.cloudfront-vpc-origin',
  title: 'CloudFront reaches private origins through a VPC origin',
  severity: 'block',
  docUrl: `${AWS}/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html`,
  req: 'REQ-003.14',
  lesson: { lessonId: 'cloudfront', section: 'how-it-works' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const r of trafficEdges(ctx)) {
      if (r.source.type !== 'cloudfront') continue
      const t = r.target
      const isPrivate =
        ((t.type === 'alb' || t.type === 'nlb') && isInternal(t)) ||
        (t.type === 'ec2' && !inPublicSubnet(ctx, t))
      if (!isPrivate) continue
      if (!flag(r.source.config, 'vpcOrigin')) {
        out.push({
          nodeIds: [r.source.id, t.id],
          edgeIds: [r.edgeId],
          discriminator: 'no-vpc-origin',
          what: ex(
            'svc.conn.vpc-origin.missing',
            '{{cdn}} cannot reach the private {{target}} without a VPC origin.',
            { cdn: nameOf(r.source), target: nameOf(t) },
          ),
          why: ex(
            'svc.conn.vpc-origin.missing.why',
            'CloudFront runs at the edge, outside your VPC. To reach a load balancer or an instance in a private subnet it needs a VPC origin: turn on "VPC origins" in the distribution settings.',
          ),
        })
        continue
      }
      const vpc = vpcOf(ctx, t)
      if (vpc && !hasInternetGateway(ctx, vpc)) {
        out.push({
          nodeIds: [r.source.id, t.id],
          edgeIds: [r.edgeId],
          discriminator: 'vpc-origin-no-igw',
          what: ex(
            'svc.conn.vpc-origin.igw',
            'The VPC origin {{target}} is in a VPC with no internet gateway.',
            { target: nameOf(t) },
          ),
          why: ex(
            'svc.conn.vpc-origin.igw.why',
            'A VPC origin needs an internet gateway attached to the VPC, which marks the VPC as able to receive traffic from the internet. CloudFront does not use it to route to the origin.',
          ),
        })
      }
    }
    return out
  },
}

/** REQ-003.15: an alias only works when the target is set up for it. */
const aliasTarget: Rule = {
  id: 'svc.conn.route53-alias-target',
  title: 'Route 53 alias targets are set up for aliases',
  severity: 'block',
  docUrl: `${AWS}/Route53/latest/DeveloperGuide/routing-to-api-gateway.html`,
  req: 'REQ-003.15',
  lesson: { lessonId: 'route53', section: 'how-it-works' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const r of trafficEdges(ctx)) {
      if (r.source.type !== 'route53') continue
      const t = r.target
      if (t.type === 'api-gateway' && !str(t.config, 'customDomain').trim()) {
        out.push({
          nodeIds: [r.source.id, t.id],
          edgeIds: [r.edgeId],
          discriminator: 'no-custom-domain',
          what: ex(
            'svc.conn.alias.domain',
            'The alias to {{target}} needs a custom domain name on the API.',
            {
              target: nameOf(t),
            },
          ),
          why: ex(
            'svc.conn.alias.domain.why',
            'Route 53 points an alias at the custom domain name of an API, whose name must match the record. Set "Custom domain name" in the API Gateway settings.',
          ),
        })
      }
      if (t.type === 's3' && !flag(t.config, 'staticWebsite')) {
        out.push({
          nodeIds: [r.source.id, t.id],
          edgeIds: [r.edgeId],
          discriminator: 'no-website',
          what: ex(
            'svc.conn.alias.website',
            'The alias to {{target}} needs static website hosting on the bucket.',
            {
              target: nameOf(t),
            },
          ),
          why: ex(
            'svc.conn.alias.website.why',
            'Route 53 aliases target the website endpoint of a bucket, not its REST endpoint. Turn on "Static website hosting" in the bucket settings.',
          ),
        })
      }
    }
    return out
  },
}

// ---------------------------------------------------------------------------------------------
// REQ-003.13: private components need a path to regional services
// ---------------------------------------------------------------------------------------------

interface Call {
  edgeId: string
  initiator: DesignNode
  callee: DesignNode
}

/** Edges where a component of this VPC opens a connection to a service that lives outside it. */
function outboundCalls(ctx: RuleContext, initiatorType: string): Call[] {
  const out: Call[] = []
  for (const r of trafficEdges(ctx)) {
    const entry = findConnection(r.source.type, r.target.type)
    if (!entry || entry.initiator === 'managed') continue
    const initiator = entry.initiator === 'source' ? r.source : r.target
    const callee = entry.initiator === 'source' ? r.target : r.source
    if (initiator.type !== initiatorType || !NON_VPC_CALLEE_IDS.has(callee.type)) continue
    out.push({ edgeId: r.edgeId, initiator, callee })
  }
  return out
}

function missingPath(
  ruleKey: string,
  ctx: RuleContext,
  call: Call,
  where: string,
): Violation | undefined {
  const reach = canReach(ctx.design, call.initiator.id, call.callee.id)
  if (reach.reachable) return undefined
  const gateway = call.callee.type === 's3' || call.callee.type === 'dynamodb'
  const hop = reach.blockedAt?.note?.fallback
  return {
    nodeIds: [call.initiator.id, call.callee.id],
    edgeIds: [call.edgeId],
    what: ex(
      `${ruleKey}.what`,
      '{{from}} {{where}} and calls {{to}}, but nothing gives it a path: add a NAT gateway or a VPC endpoint for {{service}}.',
      {
        from: nameOf(call.initiator),
        where,
        to: nameOf(call.callee),
        service: labelOf(call.callee.type),
      },
    ),
    why: ex(
      `${ruleKey}.why`,
      `Regional services such as ${labelOf(call.callee.type)} live outside your VPC. Without an internet route a private component needs one of two things: a NAT gateway in a public subnet, or a VPC endpoint (${gateway ? 'a gateway endpoint, which is free, or an interface endpoint' : 'an interface endpoint'}).${hop ? ` Trace: ${hop}.` : ''}`,
    ),
  }
}

const egressPrivateSubnet: Rule = {
  id: 'svc.conn.egress-private-subnet',
  title: 'Private subnets reach regional services through NAT or an endpoint',
  severity: 'block',
  docUrl: `${AWS}/vpc/latest/userguide/vpc-nat-gateway.html`,
  req: 'REQ-003.13',
  lesson: { lessonId: 'nat-gateway', section: 'when-to-use' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const type of ['ec2', 'auto-scaling-group']) {
      for (const call of outboundCalls(ctx, type)) {
        // A public subnet is not enough: the instance also needs a public IPv4 address.
        if (hasPublicPath(ctx, call.initiator)) continue
        const v = missingPath(
          'svc.conn.egress',
          ctx,
          call,
          'has no route out (private subnet or no public IP)',
        )
        if (v) out.push(v)
      }
    }
    return out
  },
}

const egressVpcLambda: Rule = {
  id: 'svc.conn.egress-vpc-lambda',
  title: 'VPC-attached Lambda functions reach regional services through NAT or an endpoint',
  severity: 'block',
  docUrl: `${AWS}/lambda/latest/dg/configuration-vpc-internet.html`,
  req: 'REQ-003.13',
  lesson: { lessonId: 'lambda', section: 'common-mistakes' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const call of outboundCalls(ctx, 'lambda')) {
      const parent = ctx.index.parent(call.initiator.id)
      if (parent?.type !== 'vpc') continue
      const v = missingPath('svc.conn.egress-lambda', ctx, call, 'is attached to a VPC')
      if (v) out.push(v)
    }
    return out
  },
}

interface EntryProblem {
  key: string
  what: string
  why: string
}

/** Why internet clients cannot reach `t`, when a rule of the public entry says so. */
function publicEntryProblem(ctx: RuleContext, t: DesignNode): EntryProblem | undefined {
  if ((t.type === 'alb' || t.type === 'nlb') && isInternal(t))
    return {
      key: 'internal-lb',
      what: 'Internet clients cannot reach the internal {{lb}} {{target}}.',
      why: 'An internal load balancer has private addresses only. Make it internet-facing, or reach it through CloudFront with a VPC origin or API Gateway with a VPC link.',
    }
  if (t.type === 'ec2' && !hasPublicPath(ctx, t))
    return {
      key: 'private-ec2',
      what: 'Internet clients cannot reach the instance {{target}}: it has no public endpoint.',
      why: 'An instance is reachable from the internet only in a public subnet with a public IPv4 address (turn on "Public IPv4 address"). Usually a load balancer in front of it is the better design.',
    }
  if (t.type === 'route53' && str(t.config, 'zoneType', 'public') === 'private')
    return {
      key: 'private-zone',
      what: 'Internet clients cannot resolve names in the private hosted zone {{target}}.',
      why: 'A private hosted zone answers only queries that come from the VPCs associated with it. Use a public hosted zone for names the internet must resolve.',
    }
  return undefined
}

/** True when Clients reach `zone` and it is a private hosted zone they cannot resolve. */
function reachesPrivateZone(ctx: RuleContext, zone: DesignNode): boolean {
  return (
    str(zone.config, 'zoneType', 'public') === 'private' &&
    ctx.index.edgesTo(zone.id).some((e) => ctx.index.node(e.source)?.type === CLIENTS_ID)
  )
}

/** The internet (clients) reaches only what is exposed to it. */
const publicEntry: Rule = {
  id: 'svc.conn.public-entry',
  title: 'Internet clients reach only publicly exposed components',
  severity: 'block',
  docUrl: `${AWS}/elasticloadbalancing/latest/userguide/how-elastic-load-balancing-works.html`,
  req: 'REQ-003.1',
  lesson: { lessonId: 'alb', section: 'how-it-works' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const r of trafficEdges(ctx)) {
      if (r.source.type !== CLIENTS_ID) continue
      const t = r.target
      const problem = publicEntryProblem(ctx, t)
      if (!problem) continue
      out.push({
        nodeIds: [r.source.id, t.id],
        focusNodeId: t.id,
        edgeIds: [r.edgeId],
        discriminator: problem.key,
        what: ex(`svc.conn.public-entry.${problem.key}`, problem.what, {
          lb: labelOf(t.type),
          target: nameOf(t),
        }),
        why: ex(`svc.conn.public-entry.${problem.key}.why`, problem.why),
      })
    }
    return out
  },
}

/**
 * REQ-003.21: a drawn traffic connection whose requests the network stops (a security group, a
 * route table, a missing internet gateway) is flagged before any run, with the hop and the reason
 * the simulation would report. It asks the same question the simulation asks (`edgeReach`), so the
 * hint and a run never disagree. It is a warning: AWS accepts the design, the requests just fail.
 */
const networkPath: Rule = {
  id: 'svc.conn.network-path',
  title: 'The requests of a connection get through the network',
  severity: 'warn',
  docUrl: `${AWS}/vpc/latest/userguide/vpc-security-groups.html`,
  req: 'REQ-003.21',
  lesson: { lessonId: 'security-group', section: 'common-mistakes' },
  evaluate(ctx) {
    const out: Violation[] = []
    // The listener ports and the traffic sources come from the simulation models: the same ones
    // a run uses, whatever imported this rule first (idempotent).
    discoverSimModels()
    const isSource = (type: string) => type === CLIENTS_ID || getSimModel(type)?.role === 'source'
    const profile = parseLoadProfile(getLoadProfile(ctx.design) ?? {})
    const port = (nodeId: string) => listenPortOf(ctx.design, nodeId, undefined, profile)
    for (const e of requestEdges(ctx.design, isSource)) {
      const source = ctx.index.node(e.source)
      const target = ctx.index.node(e.target)
      // Only requests that enter a VPC: calls out of one are the egress rules' (REQ-003.13).
      if (!source || !target || !vpcOf(ctx, target)) continue
      // API Gateway and CloudFront reach into a VPC through a VPC link or a VPC origin, which
      // their own rules judge (REQ-003.12, .14); what clients cannot reach is a block already.
      if (source.type === 'api-gateway' || source.type === 'cloudfront') continue
      if (source.type === CLIENTS_ID && publicEntryProblem(ctx, target)) continue
      // A name clients cannot resolve is refused on the edge into it: nothing travels further.
      if (source.type === 'route53' && reachesPrivateZone(ctx, source)) continue
      const named = { from: nameOf(source), to: nameOf(target) }
      if (
        source.type === 'route53' &&
        str(source.config, 'zoneType', 'public') !== 'private' &&
        (target.type === 'alb' || target.type === 'nlb') &&
        isInternal(target)
      ) {
        out.push({
          nodeIds: [source.id, target.id],
          focusNodeId: target.id,
          edgeIds: [e.id],
          discriminator: 'internal-lb',
          what: ex(
            'svc.conn.network-path.internal-lb',
            'Unreachable: {{to}} is an internal load balancer, so requests from {{from}} cannot reach it.',
            named,
          ),
          why: ex(
            'svc.conn.network-path.internal-lb.why',
            'A public record that points at an internal load balancer resolves to private addresses, which internet clients cannot reach. Make the load balancer internet-facing in public subnets, or put CloudFront with a VPC origin in front of it.',
          ),
        })
        continue
      }
      const reach = edgeReach(ctx.design, e, port(target.id))
      if (reach.reachable) continue
      const hop = blockedHopOf(ctx.design, e, reach)
      const at = ctx.index.node(hop.hopNodeId)
      out.push({
        nodeIds: [...new Set([source.id, target.id, ...(at ? [at.id] : [])])],
        // The hop that stops the requests: what "show me" brings into view.
        focusNodeId: at?.id ?? target.id,
        edgeIds: [e.id],
        discriminator: 'blocked',
        what: ex(
          'svc.conn.network-path.blocked',
          'Blocked by the {{kind}} at {{hop}}: requests from {{from}} to {{to}} stop there.',
          { ...named, hop: at ? nameOf(at) : hop.hopNodeId, kind: blockedKindLabel(hop.via) },
        ),
        why: hop.reason,
      })
    }
    return out
  },
}

/** HTTP APIs integrate with fewer AWS services than REST APIs. */
const apiServiceIntegration: Rule = {
  id: 'svc.conn.api-gateway-service-integration',
  title: 'HTTP APIs support fewer AWS service integrations than REST APIs',
  severity: 'block',
  docUrl: `${AWS}/apigateway/latest/developerguide/http-api-develop-integrations-aws-services.html`,
  req: 'REQ-003.20',
  lesson: { lessonId: 'api-gateway', section: 'compared-with' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const r of trafficEdges(ctx)) {
      if (r.source.type !== 'api-gateway' || str(r.source.config, 'apiType', 'rest') !== 'http')
        continue
      if (r.target.type !== 'dynamodb' && r.target.type !== 's3') continue
      out.push({
        nodeIds: [r.source.id, r.target.id],
        edgeIds: [r.edgeId],
        what: ex(
          'svc.conn.api-service.what',
          'The HTTP API {{api}} cannot call {{service}} directly.',
          { api: nameOf(r.source), service: labelOf(r.target.type) },
        ),
        why: ex(
          'svc.conn.api-service.why',
          'HTTP APIs have first-class integrations for a short list of AWS services (SQS, EventBridge, Kinesis, Step Functions, AppConfig). Calling DynamoDB or S3 directly needs a REST API, or a Lambda function in between.',
        ),
      })
    }
    return out
  },
}

const connectionRules: Rule[] = [
  ...SOURCE_RULES.map(sourceRule),
  fromOther,
  vpcLink,
  vpcOrigin,
  aliasTarget,
  publicEntry,
  networkPath,
  apiServiceIntegration,
  egressPrivateSubnet,
  egressVpcLambda,
]

export default connectionRules
