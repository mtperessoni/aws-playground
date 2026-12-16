import type { DesignNode } from '@/core/design/schema'
import { isPublicSubnet } from '@/core/reachability'
import type { LessonRef, Rule, RuleContext, Violation } from '@/core/rules/types'
import connectionRules from './connectionRules'
import {
  azIds,
  azOf,
  configIds,
  ex,
  flag,
  hasInternetGateway,
  labelOf,
  nameOf,
  prefixOf,
  selectSubnets,
  str,
  usableAddresses,
  usedAddresses,
  vpcOf,
} from './topology'

const AWS = 'https://docs.aws.amazon.com'

function where(parent: DesignNode | undefined): string {
  return parent ? `${labelOf(parent.type)} "${nameOf(parent)}"` : 'the canvas root'
}

// ---------------------------------------------------------------------------------------------
// Placement by parent scope
// ---------------------------------------------------------------------------------------------

interface PlacementSpec {
  id: string
  type: string
  /** Allowed parent component types; `null` stands for the canvas root (global scope). */
  parents: (string | null)[]
  what: string
  why: string
  req: string
  docUrl: string
  lesson: LessonRef
  /** Defaults to block. */
  severity?: 'block' | 'warn'
}

function placementRule(spec: PlacementSpec): Rule {
  return {
    id: spec.id,
    title: spec.what.replace(', not {{where}}', '').replace(' {{where}}', ''),
    severity: spec.severity ?? 'block',
    docUrl: spec.docUrl,
    req: spec.req,
    lesson: spec.lesson,
    evaluate({ index }) {
      const out: Violation[] = []
      for (const node of index.nodesOfType(spec.type)) {
        const parent = index.parent(node.id)
        if (spec.parents.includes(parent ? parent.type : null)) continue
        out.push({
          nodeIds: [node.id],
          what: ex(spec.id, spec.what, { where: where(parent), name: nameOf(node) }),
          why: ex(`${spec.id}.why`, spec.why),
        })
      }
      return out
    },
  }
}

const placements: PlacementSpec[] = [
  {
    id: 'svc.ec2.in-subnet',
    type: 'ec2',
    parents: ['subnet'],
    what: 'An EC2 instance must be launched in a subnet, not in {{where}}.',
    why: 'An instance gets its network interface and private IP address from one subnet, and a subnet lives in one Availability Zone. A VPC or a Region has no address space to give it.',
    req: 'REQ-003.3',
    docUrl: `${AWS}/AWSEC2/latest/UserGuide/using-vpc.html`,
    lesson: { lessonId: 'ec2', section: 'common-mistakes' },
  },
  {
    id: 'svc.asg.in-vpc',
    type: 'auto-scaling-group',
    parents: ['vpc'],
    what: 'An Auto Scaling group sits on a VPC, not in {{where}}.',
    why: 'A group spreads its instances over the subnets you choose, in several Availability Zones of one VPC. It belongs to the VPC and lists its subnets; it is not placed in a single subnet.',
    req: 'REQ-003.3',
    docUrl: `${AWS}/autoscaling/ec2/userguide/auto-scaling-benefits.html`,
    lesson: { lessonId: 'auto-scaling-group', section: 'common-mistakes' },
  },
  {
    id: 'svc.alb.in-vpc',
    type: 'alb',
    parents: ['vpc'],
    what: 'An Application Load Balancer sits on a VPC, not in {{where}}.',
    why: 'A load balancer runs one node in each Availability Zone it is enabled for, so it spans several subnets. It belongs to the VPC and lists its subnets.',
    req: 'REQ-003.4',
    docUrl: `${AWS}/elasticloadbalancing/latest/application/application-load-balancers.html`,
    lesson: { lessonId: 'alb', section: 'common-mistakes' },
  },
  {
    id: 'svc.nlb.in-vpc',
    type: 'nlb',
    parents: ['vpc'],
    what: 'A Network Load Balancer sits on a VPC, not in {{where}}.',
    why: 'A load balancer runs one node in each Availability Zone it is enabled for, so it can span several subnets. It belongs to the VPC and lists its subnets.',
    req: 'REQ-003.5',
    docUrl: `${AWS}/elasticloadbalancing/latest/network/network-load-balancers.html`,
    lesson: { lessonId: 'nlb', section: 'common-mistakes' },
  },
  {
    id: 'svc.rds.in-subnet',
    type: 'rds',
    parents: ['subnet'],
    what: 'An RDS instance is launched in a subnet of its DB subnet group, not in {{where}}.',
    why: "RDS picks a subnet and an IP address from the DB subnet group and runs the instance in that subnet's Availability Zone. Place the instance in one of the group's subnets.",
    req: 'REQ-003.6',
    docUrl: `${AWS}/AmazonRDS/latest/UserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html`,
    lesson: { lessonId: 'rds', section: 'common-mistakes' },
  },
  {
    id: 'svc.elasticache.in-subnet',
    type: 'elasticache',
    parents: ['subnet'],
    what: 'An ElastiCache cluster is launched through a subnet group of one VPC, not in {{where}}.',
    why: 'A node-based ElastiCache cluster in a VPC takes its addresses from a subnet group. It cannot exist outside a VPC, so place it in a subnet of the group.',
    req: 'REQ-003.7',
    docUrl: `${AWS}/AmazonElastiCache/latest/dg/SubnetGroups.html`,
    lesson: { lessonId: 'elasticache', section: 'common-mistakes' },
  },
  {
    id: 'svc.s3.regional',
    type: 's3',
    parents: ['region'],
    what: 'An S3 bucket lives in a Region, not in {{where}}.',
    why: 'A bucket is a regional resource you reach through S3 endpoints; it is not part of a VPC or a subnet. A VPC reaches S3 through a gateway endpoint or the internet.',
    req: 'REQ-003.8',
    docUrl: `${AWS}/AmazonS3/latest/userguide/creating-buckets-s3.html`,
    lesson: { lessonId: 's3', section: 'common-mistakes' },
  },
  {
    id: 'svc.dynamodb.regional',
    type: 'dynamodb',
    parents: ['region'],
    what: 'A DynamoDB table lives in a Region, not in {{where}}.',
    why: 'A table is a regional resource reached through the DynamoDB regional endpoint; it is not part of a VPC or a subnet.',
    req: 'REQ-003.8',
    docUrl: `${AWS}/general/latest/gr/ddb.html`,
    lesson: { lessonId: 'dynamodb', section: 'common-mistakes' },
  },
  {
    id: 'svc.sqs.regional',
    type: 'sqs',
    parents: ['region'],
    what: 'An SQS queue lives in a Region, not in {{where}}.',
    why: 'A queue is a regional resource reached through the SQS regional endpoint; it is not part of a VPC or a subnet.',
    req: 'REQ-003.8',
    docUrl: `${AWS}/general/latest/gr/sqs-service.html`,
    lesson: { lessonId: 'sqs', section: 'common-mistakes' },
  },
  {
    id: 'svc.api-gateway.regional',
    type: 'api-gateway',
    parents: ['region'],
    what: 'An API Gateway API lives in a Region, not in {{where}}.',
    why: 'An API is a regional resource with its own regional endpoint (edge-optimized APIs add CloudFront in front); it is not part of a VPC or a subnet.',
    req: 'REQ-003.8',
    docUrl: `${AWS}/general/latest/gr/apigateway.html`,
    lesson: { lessonId: 'api-gateway', section: 'common-mistakes' },
  },
  {
    id: 'svc.lambda.placement',
    type: 'lambda',
    parents: ['region', 'vpc'],
    what: 'A Lambda function sits in a Region, or on the VPC it is attached to, not in {{where}}.',
    why: 'Every function runs in a VPC that Lambda owns. By default it sits in the Region; attaching it to your VPC (by dropping it on the VPC) gives it network interfaces in the subnets you list, not a place inside one subnet.',
    req: 'REQ-003.9',
    docUrl: `${AWS}/lambda/latest/dg/configuration-vpc.html`,
    lesson: { lessonId: 'lambda', section: 'how-it-works' },
  },
  {
    id: 'svc.cloudfront.global',
    type: 'cloudfront',
    parents: [null],
    what: 'A CloudFront distribution is global: it lives outside every Region, not in {{where}}.',
    why: 'CloudFront serves content from a worldwide network of edge locations and is configured once for all of them, so it does not belong to a Region.',
    req: 'REQ-003.10',
    docUrl: `${AWS}/AmazonCloudFront/latest/DeveloperGuide/Introduction.html`,
    lesson: { lessonId: 'cloudfront', section: 'how-it-works' },
  },
  {
    id: 'svc.route53.global',
    type: 'route53',
    parents: [null],
    what: 'A Route 53 hosted zone is global: it lives outside every Region, not in {{where}}.',
    why: 'Route 53 is a global service with a single endpoint and name servers worldwide, so a hosted zone does not belong to a Region.',
    req: 'REQ-003.10',
    docUrl: `${AWS}/general/latest/gr/r53.html`,
    lesson: { lessonId: 'route53', section: 'how-it-works' },
  },
]

// ---------------------------------------------------------------------------------------------
// Subnet lists
// ---------------------------------------------------------------------------------------------

/** Violations common to every component that lists subnets: unknown ids and subnets of another VPC. */
function subnetListProblems(
  ctx: RuleContext,
  node: DesignNode,
  sel: ReturnType<typeof selectSubnets>,
  key: string,
  subject: string,
): Violation[] {
  const out: Violation[] = []
  if (sel.unknown.length > 0)
    out.push({
      nodeIds: [node.id],
      discriminator: 'unknown-subnet',
      what: ex(`${key}.unknown`, '{{name}} lists {{ids}}, which is not a subnet of this design.', {
        name: nameOf(node),
        ids: sel.unknown.join(', '),
      }),
      why: ex(
        `${key}.unknown.why`,
        `${subject} can only use subnets that exist. Fix the list or add the subnet.`,
      ),
    })
  if (sel.foreign.length > 0) {
    const home = sel.vpc ?? vpcOf(ctx, sel.foreign[0] as DesignNode)
    out.push({
      nodeIds: [node.id],
      discriminator: 'foreign-subnet',
      what: ex(
        `${key}.vpc`,
        '{{name}} uses subnets of more than one VPC ({{ids}} is not in {{vpc}}).',
        {
          name: nameOf(node),
          ids: sel.foreign.map(nameOf).join(', '),
          vpc: home ? nameOf(home) : 'its VPC',
        },
      ),
      why: ex(
        `${key}.vpc.why`,
        `${subject} lives in one VPC: every subnet it uses must belong to that VPC, because a VPC is a separate network.`,
      ),
    })
  }
  return out
}

function mustHaveSubnets(
  node: DesignNode,
  sel: ReturnType<typeof selectSubnets>,
  key: string,
  subject: string,
): Violation[] {
  if (sel.subnets.length > 0 || sel.unknown.length > 0) return []
  return [
    {
      nodeIds: [node.id],
      discriminator: 'no-subnet',
      what: ex(`${key}.none`, '{{name}} has no subnet to use: its VPC has none.', {
        name: nameOf(node),
      }),
      why: ex(
        `${key}.none.why`,
        `${subject} needs at least one subnet. Add subnets to the VPC (one per Availability Zone), then place it again.`,
      ),
    },
  ]
}

const asgSubnets: Rule = {
  id: 'svc.asg.subnets',
  title: 'An Auto Scaling group uses subnets of a single VPC',
  severity: 'block',
  docUrl: `${AWS}/autoscaling/ec2/userguide/asg-in-vpc.html`,
  req: 'REQ-003.3',
  lesson: { lessonId: 'auto-scaling-group', section: 'common-mistakes' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType('auto-scaling-group')) {
      const sel = selectSubnets(ctx, node)
      if (!sel.vpc && !sel.explicit) continue
      const subject = 'An Auto Scaling group'
      out.push(
        ...subnetListProblems(ctx, node, sel, 'svc.asg.subnets', subject),
        ...mustHaveSubnets(node, sel, 'svc.asg.subnets', subject),
      )
    }
    return out
  },
}

const albTwoAzs: Rule = {
  id: 'svc.alb.two-azs',
  title: 'An Application Load Balancer needs subnets in at least two Availability Zones',
  severity: 'block',
  docUrl: `${AWS}/elasticloadbalancing/latest/application/application-load-balancers.html`,
  req: 'REQ-003.4',
  lesson: { lessonId: 'alb', section: 'common-mistakes' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType('alb')) {
      const sel = selectSubnets(ctx, node, { preferPublic: !isInternalLb(node) })
      if (!sel.vpc && !sel.explicit) continue
      out.push(...subnetListProblems(ctx, node, sel, 'svc.alb.two-azs', 'A load balancer'))
      const azs = azIds(ctx, sel.subnets)
      if (azs.size < 2)
        out.push({
          nodeIds: [node.id],
          discriminator: 'azs',
          what: ex(
            'svc.alb.two-azs.what',
            '{{name}} has subnets in {{count}} Availability Zone(s); an Application Load Balancer needs at least two.',
            { name: nameOf(node), count: azs.size },
          ),
          why: ex(
            'svc.alb.two-azs.why',
            'An ALB enables one zone per subnet you pick and must have at least two Availability Zones, each from a different AZ, so it survives the loss of one. Add a subnet in a second AZ.',
          ),
        })
    }
    return out
  },
}

function isInternalLb(node: DesignNode): boolean {
  return str(node.config, 'scheme', 'internet-facing') === 'internal'
}

const albInternetGateway: Rule = {
  id: 'svc.alb.internet-gateway',
  title: 'An internet-facing load balancer needs an internet gateway in its VPC',
  severity: 'block',
  docUrl: `${AWS}/elasticloadbalancing/latest/application/create-application-load-balancer.html`,
  req: 'REQ-003.4',
  lesson: { lessonId: 'alb', section: 'common-mistakes' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType('alb')) {
      if (isInternalLb(node)) continue
      const vpc = vpcOf(ctx, node)
      if (!vpc || hasInternetGateway(ctx, vpc)) continue
      out.push({
        nodeIds: [node.id, vpc.id],
        what: ex(
          'svc.alb.internet-gateway.what',
          'The internet-facing load balancer {{name}} is in {{vpc}}, which has no internet gateway.',
          { name: nameOf(node), vpc: nameOf(vpc) },
        ),
        why: ex(
          'svc.alb.internet-gateway.why',
          "An internet-facing load balancer receives traffic from the internet through the VPC's internet gateway. Attach an internet gateway to the VPC, or make the load balancer internal.",
        ),
      })
    }
    return out
  },
}

const albPublicSubnets: Rule = {
  id: 'svc.alb.public-subnets',
  title: 'An internet-facing load balancer belongs in public subnets',
  severity: 'warn',
  docUrl: `${AWS}/autoscaling/ec2/userguide/asg-in-vpc.html`,
  req: 'REQ-003.4',
  lesson: { lessonId: 'alb', section: 'common-mistakes' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType('alb')) {
      if (isInternalLb(node)) continue
      const sel = selectSubnets(ctx, node, { preferPublic: true })
      const priv = sel.subnets.filter((s) => !isPublicSubnet(ctx.design, s.id))
      if (priv.length === 0) continue
      out.push({
        nodeIds: [node.id],
        what: ex(
          'svc.alb.public-subnets.what',
          'The internet-facing load balancer {{name}} uses private subnets ({{subnets}}).',
          { name: nameOf(node), subnets: priv.map(nameOf).join(', ') },
        ),
        why: ex(
          'svc.alb.public-subnets.why',
          'AWS creates an internet-facing load balancer in public subnets so it can be resolved and reached from the internet. In private subnets it will not receive internet traffic. Use public subnets, or make the load balancer internal.',
        ),
      })
    }
    return out
  },
}

const albFreeIps: Rule = {
  id: 'svc.alb.subnet-size',
  title: 'ALB subnets need 8 free IP addresses and should be at least /27',
  severity: 'block',
  docUrl: `${AWS}/elasticloadbalancing/latest/application/application-load-balancers.html`,
  req: 'REQ-003.17',
  lesson: { lessonId: 'alb', section: 'limits-and-quotas' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType('alb')) {
      const sel = selectSubnets(ctx, node, { preferPublic: !isInternalLb(node) })
      for (const subnet of sel.subnets) {
        const cidr = str(subnet.config, 'cidr')
        const usable = usableAddresses(cidr)
        const prefix = prefixOf(cidr)
        if (usable === undefined || prefix === undefined) continue
        const free = usable - usedAddresses(ctx, subnet)
        if (free < 8)
          out.push({
            nodeIds: [node.id, subnet.id],
            discriminator: `free:${subnet.id}`,
            what: ex(
              'svc.alb.subnet-size.free',
              'The subnet {{subnet}} of {{name}} has {{free}} free IP addresses; a load balancer subnet needs at least 8.',
              { subnet: nameOf(subnet), name: nameOf(node), free: Math.max(0, free) },
            ),
            why: ex(
              'svc.alb.subnet-size.free.why',
              'The load balancer scales by adding nodes, and each node takes an address from its subnet. Without 8 free addresses it cannot scale out and can enter a failed state. Use a larger subnet or free addresses.',
            ),
          })
        else if (prefix > 27)
          out.push({
            severity: 'warn',
            nodeIds: [node.id, subnet.id],
            discriminator: `size:${subnet.id}`,
            what: ex(
              'svc.alb.subnet-size.small',
              'The subnet {{subnet}} of {{name}} is a /{{prefix}}, smaller than the recommended /27.',
              { subnet: nameOf(subnet), name: nameOf(node), prefix },
            ),
            why: ex(
              'svc.alb.subnet-size.small.why',
              'AWS advises a CIDR of at least /27 for every load balancer subnet so the load balancer has room to scale out.',
            ),
          })
      }
    }
    return out
  },
}

const nlbSubnets: Rule = {
  id: 'svc.nlb.subnets',
  title: 'A Network Load Balancer uses one or more subnets of one VPC',
  severity: 'block',
  docUrl: `${AWS}/elasticloadbalancing/latest/network/network-load-balancers.html`,
  req: 'REQ-003.5',
  lesson: { lessonId: 'nlb', section: 'common-mistakes' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType('nlb')) {
      const sel = selectSubnets(ctx, node, { preferPublic: !isInternalLb(node) })
      if (!sel.vpc && !sel.explicit) continue
      const subject = 'A Network Load Balancer'
      out.push(
        ...subnetListProblems(ctx, node, sel, 'svc.nlb.subnets', subject),
        ...mustHaveSubnets(node, sel, 'svc.nlb.subnets', subject),
      )
    }
    return out
  },
}

// ---------------------------------------------------------------------------------------------
// RDS and ElastiCache
// ---------------------------------------------------------------------------------------------

const rdsSubnetGroup: Rule = {
  id: 'svc.rds.subnet-group',
  title: 'An RDS instance needs a DB subnet group covering at least two Availability Zones',
  severity: 'block',
  docUrl: `${AWS}/AmazonRDS/latest/UserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html`,
  req: 'REQ-003.6',
  lesson: { lessonId: 'rds', section: 'common-mistakes' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType('rds')) {
      const sel = selectSubnets(ctx, node)
      if (!sel.vpc && !sel.explicit) continue
      out.push(...subnetListProblems(ctx, node, sel, 'svc.rds.subnet-group', 'A DB subnet group'))
      const azs = azIds(ctx, sel.subnets)
      if (azs.size < 2)
        out.push({
          nodeIds: [node.id],
          discriminator: 'azs',
          what: ex(
            'svc.rds.subnet-group.azs',
            'The DB subnet group of {{name}} covers {{count}} Availability Zone(s); it needs at least two.',
            { name: nameOf(node), count: azs.size },
          ),
          why: ex(
            'svc.rds.subnet-group.azs.why',
            'A DB subnet group must have subnets in at least two Availability Zones, so RDS can place or replace the standby of a Multi-AZ deployment in another zone even if you start with a single instance.',
          ),
        })
      const parent = ctx.index.parent(node.id)
      if (sel.explicit && parent?.type === 'subnet' && !sel.subnets.some((s) => s.id === parent.id))
        out.push({
          nodeIds: [node.id, parent.id],
          discriminator: 'primary-not-in-group',
          what: ex(
            'svc.rds.subnet-group.primary',
            '{{name}} sits in {{subnet}}, which is not in its DB subnet group.',
            { name: nameOf(node), subnet: nameOf(parent) },
          ),
          why: ex(
            'svc.rds.subnet-group.primary.why',
            "RDS chooses the instance's subnet from its DB subnet group, so the subnet it sits in must be one of the group's.",
          ),
        })
    }
    return out
  },
}

const rdsStandby: Rule = {
  id: 'svc.rds.standby-az',
  title: 'An RDS Multi-AZ standby is in a different Availability Zone',
  severity: 'block',
  docUrl: `${AWS}/AmazonRDS/latest/UserGuide/Concepts.MultiAZSingleStandby.html`,
  req: 'REQ-003.18',
  lesson: { lessonId: 'rds', section: 'how-it-works' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType('rds')) {
      if (!flag(node.config, 'multiAz')) continue
      const standbyId = str(node.config, 'standbySubnetId').trim()
      if (!standbyId) continue
      const parent = ctx.index.parent(node.id)
      const standby = ctx.index.node(standbyId)
      const sel = selectSubnets(ctx, node)
      if (standby?.type !== 'subnet' || !sel.subnets.some((s) => s.id === standby.id)) {
        out.push({
          nodeIds: [node.id],
          discriminator: 'standby-not-in-group',
          what: ex(
            'svc.rds.standby-az.group',
            'The standby subnet {{id}} of {{name}} is not in its DB subnet group.',
            {
              id: standbyId,
              name: nameOf(node),
            },
          ),
          why: ex(
            'svc.rds.standby-az.group.why',
            'RDS creates the standby in a subnet of the same DB subnet group, in another Availability Zone.',
          ),
        })
        continue
      }
      const primaryAz = parent?.type === 'subnet' ? azOf(ctx, parent) : undefined
      const standbyAz = azOf(ctx, standby)
      if (primaryAz && standbyAz && primaryAz.id === standbyAz.id)
        out.push({
          nodeIds: [node.id, standby.id],
          discriminator: 'same-az',
          what: ex(
            'svc.rds.standby-az.same',
            'The standby of {{name}} is in {{az}}, the same Availability Zone as its primary.',
            { name: nameOf(node), az: nameOf(primaryAz) },
          ),
          why: ex(
            'svc.rds.standby-az.same.why',
            'Multi-AZ keeps a synchronous standby in a different Availability Zone so the database survives the loss of one zone. A standby next to the primary protects nothing.',
          ),
        })
    }
    return out
  },
}

const rdsPublicAccess: Rule = {
  id: 'svc.rds.public-access',
  title: 'A publicly accessible RDS instance needs public subnets',
  severity: 'block',
  docUrl: `${AWS}/AmazonRDS/latest/UserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html`,
  req: 'REQ-003.19',
  lesson: { lessonId: 'rds', section: 'common-mistakes' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType('rds')) {
      if (!flag(node.config, 'publiclyAccessible')) continue
      const sel = selectSubnets(ctx, node)
      const priv = sel.subnets.filter((s) => !isPublicSubnet(ctx.design, s.id))
      if (priv.length > 0)
        out.push({
          nodeIds: [node.id],
          discriminator: 'private-subnet',
          what: ex(
            'svc.rds.public-access.private',
            '{{name}} is publicly accessible but its DB subnet group includes private subnets ({{subnets}}).',
            { name: nameOf(node), subnets: priv.map(nameOf).join(', ') },
          ),
          why: ex(
            'svc.rds.public-access.private.why',
            'For a DB instance to be publicly accessible, every subnet of its DB subnet group must be public (route to an internet gateway). Do not mix public and private subnets in the group.',
          ),
        })
      out.push({
        severity: 'warn',
        nodeIds: [node.id],
        discriminator: 'exposed',
        what: ex('svc.rds.public-access.exposed', '{{name}} is exposed to the internet.', {
          name: nameOf(node),
        }),
        why: ex(
          'svc.rds.public-access.exposed.why',
          'A publicly accessible database gets a public IP address. Only its security group stands between it and the internet, so keep databases private unless you must reach them from outside.',
        ),
      })
    }
    return out
  },
}

const elasticacheSubnetGroup: Rule = {
  id: 'svc.elasticache.subnet-group',
  title: 'An ElastiCache cluster uses a subnet group of one VPC',
  severity: 'block',
  docUrl: `${AWS}/AmazonElastiCache/latest/dg/SubnetGroups.html`,
  req: 'REQ-003.7',
  lesson: { lessonId: 'elasticache', section: 'common-mistakes' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType('elasticache')) {
      const sel = selectSubnets(ctx, node)
      if (!sel.vpc && !sel.explicit) continue
      const subject = 'A subnet group'
      out.push(
        ...subnetListProblems(ctx, node, sel, 'svc.elasticache.subnet-group', subject),
        ...mustHaveSubnets(node, sel, 'svc.elasticache.subnet-group', subject),
      )
    }
    return out
  },
}

// ---------------------------------------------------------------------------------------------
// Lambda in a VPC
// ---------------------------------------------------------------------------------------------

const lambdaVpcConfig: Rule = {
  id: 'svc.lambda.vpc-config',
  title: 'A VPC-attached Lambda function needs subnets and security groups of that VPC',
  severity: 'block',
  docUrl: `${AWS}/lambda/latest/dg/configuration-vpc.html`,
  req: 'REQ-003.9',
  lesson: { lessonId: 'lambda', section: 'how-it-works' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType('lambda')) {
      const parent = ctx.index.parent(node.id)
      if (parent?.type !== 'vpc') continue
      const sel = selectSubnets(ctx, node)
      const subject = 'A function attached to a VPC'
      out.push(
        ...subnetListProblems(ctx, node, sel, 'svc.lambda.vpc-config', subject),
        ...mustHaveSubnets(node, sel, 'svc.lambda.vpc-config', subject),
      )
      const bad = configIds(node.config, 'securityGroupIds').filter((id) => {
        const sg = ctx.index.node(id)
        return sg?.type !== 'security-group' || vpcOf(ctx, sg)?.id !== parent.id
      })
      if (bad.length > 0)
        out.push({
          nodeIds: [node.id],
          discriminator: 'security-group',
          what: ex(
            'svc.lambda.vpc-config.sg',
            '{{name}} lists {{ids}}, which is not a security group of {{vpc}}.',
            { name: nameOf(node), ids: bad.join(', '), vpc: nameOf(parent) },
          ),
          why: ex(
            'svc.lambda.vpc-config.sg.why',
            'A function attached to a VPC gets network interfaces in your subnets, protected by security groups of that same VPC. Security groups of another VPC cannot be used.',
          ),
        })
    }
    return out
  },
}

const rules: Rule[] = [
  ...placements.map(placementRule),
  asgSubnets,
  albTwoAzs,
  albInternetGateway,
  albPublicSubnets,
  albFreeIps,
  nlbSubnets,
  rdsSubnetGroup,
  rdsStandby,
  rdsPublicAccess,
  elasticacheSubnetGroup,
  lambdaVpcConfig,
  ...connectionRules,
]

export default rules
