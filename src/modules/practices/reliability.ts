import type { DesignNode } from '@/core/design/schema'
import type { Rule, RuleContext, Violation } from '@/core/rules/types'
import { pickSubnets } from '@/modules/containers/topology'
import { azIds, selectSubnets } from '@/modules/services/topology'
import { readWorkloadsSafe } from '@/modules/workloads/model'
import {
  bool,
  DOCS,
  hubUrl,
  LOAD_BALANCERS,
  loadBalancersOf,
  nameOf,
  number,
  perNode,
  practice,
  text,
  trafficInto,
  trafficOutOf,
  WA,
} from './kit'

const MULTI_AZ = `${WA}/reliability-pillar/rel_fault_isolation_multiaz_region_system.html`

/** The Availability Zones a fleet-like component spreads over (undefined: not in a VPC yet). */
function zonesOf(ctx: RuleContext, n: DesignNode): Set<string> | undefined {
  if (n.type === 'lambda' && ctx.index.parent(n.id)?.type !== 'vpc') return undefined
  const sel =
    n.type === 'eks-node-group' ? pickSubnets(ctx, n, 'private-first') : selectSubnets(ctx, n)
  if (sel.subnets.length === 0) return undefined
  return azIds(ctx, sel.subnets)
}

const multiAz = practice({
  id: 'bp.rel.multi-az',
  title: 'Compute runs in at least two Availability Zones',
  pillar: 'reliability',
  source: 'well-architected',
  level: 'production',
  docUrl: MULTI_AZ,
  lesson: { lessonId: 'az', section: 'when-to-use' },
  evaluate: (ctx) => {
    const out: Violation[] = []
    const fleets = ['auto-scaling-group', 'eks-node-group', 'lambda', 'ecs-service'].flatMap((t) =>
      ctx.index.nodesOfType(t),
    )
    for (const n of fleets) {
      const zones = zonesOf(ctx, n)
      if (zones?.size !== 1) continue
      out.push({
        nodeIds: [n.id],
        what: {
          key: 'bp.rel.multi-az.what',
          fallback: '{{name}} runs in a single Availability Zone.',
          params: { name: nameOf(n) },
        },
        why: {
          key: 'bp.rel.multi-az.why',
          fallback:
            'An Availability Zone can fail as a whole. Spread the fleet over subnets in at least two zones so the loss of one leaves capacity running in the other (Security Hub AutoScaling.2 and Lambda.5 check the same thing).',
        },
      })
    }
    // Standalone instances that serve traffic, all in the same zone.
    const byVpc = new Map<string, { zones: Set<string>; nodes: DesignNode[] }>()
    for (const n of ctx.index.nodesOfType('ec2')) {
      if (trafficInto(ctx.index, n.id).length === 0) continue
      const vpc = ctx.index.ancestorOfType(n.id, 'vpc')
      const az = ctx.index.ancestorOfType(n.id, 'az')
      if (!vpc || !az) continue
      const entry = byVpc.get(vpc.id) ?? { zones: new Set(), nodes: [] }
      entry.zones.add(az.id)
      entry.nodes.push(n)
      byVpc.set(vpc.id, entry)
    }
    for (const { zones, nodes } of byVpc.values()) {
      if (zones.size !== 1 || nodes.length < 2) continue
      out.push({
        nodeIds: nodes.map((n) => n.id),
        discriminator: 'instances',
        what: {
          key: 'bp.rel.multi-az.instances',
          fallback: 'The instances {{names}} all run in the same Availability Zone.',
          params: { names: nodes.map(nameOf).join(', ') },
        },
        why: {
          key: 'bp.rel.multi-az.why',
          fallback:
            'An Availability Zone can fail as a whole. Spread the fleet over subnets in at least two zones so the loss of one leaves capacity running in the other (Security Hub AutoScaling.2 and Lambda.5 check the same thing).',
        },
      })
    }
    return out
  },
})

/** Instances and fleets a load balancer sends to. */
function computeTargets(ctx: RuleContext, lb: DesignNode): DesignNode[] {
  return trafficOutOf(ctx.index, lb.id).filter(
    (n) => n.type === 'ec2' || n.type === 'auto-scaling-group',
  )
}

const singleInstance = practice({
  id: 'bp.rel.single-instance',
  title: 'Traffic is not served by one lone instance',
  pillar: 'reliability',
  source: 'well-architected',
  level: 'production',
  docUrl: `${WA}/reliability-pillar/rel_withstand_component_failures_auto_healing_system.html`,
  lesson: { lessonId: 'auto-scaling-group', section: 'when-to-use' },
  evaluate: (ctx) =>
    perNode(
      'bp.rel.single-instance',
      ctx.index.nodesOfType('ec2'),
      (n) => {
        const sources = trafficInto(ctx.index, n.id)
        if (sources.length === 0) return false
        // Fine when a load balancer spreads the traffic over this and other compute.
        return !sources.some(
          (s) => LOAD_BALANCERS.has(s.type) && computeTargets(ctx, s).length >= 2,
        )
      },
      '{{name}} is the only server behind its traffic: a single point of failure.',
      'When this instance fails or is replaced, the service stops until someone acts. Put the instances in an Auto Scaling group behind a load balancer: the group replaces unhealthy servers by itself and the load balancer stops sending them traffic.',
    ),
})

const asgMinCapacity = practice({
  id: 'bp.rel.asg-min-capacity',
  title: 'A fleet behind a load balancer keeps at least two instances',
  pillar: 'reliability',
  source: 'well-architected',
  level: 'production',
  docUrl: MULTI_AZ,
  lesson: { lessonId: 'auto-scaling-group', section: 'common-mistakes' },
  evaluate: ({ index }) =>
    perNode(
      'bp.rel.asg-min-capacity',
      index.nodesOfType('auto-scaling-group'),
      (n) => loadBalancersOf(index, n.id).length > 0 && number(n, 'minSize', 1) < 2,
      '{{name}} may scale in to {{min}} instance(s).',
      'With fewer than two instances, losing one instance or one zone stops the service while a replacement boots. Keep a minimum of two, one per zone.',
      (n) => ({ min: number(n, 'minSize', 1) }),
    ),
})

const asgElbHealth = practice({
  id: 'bp.rel.asg-elb-health',
  title: 'A fleet behind a load balancer uses its health checks',
  pillar: 'reliability',
  source: 'security-hub',
  control: 'AutoScaling.1',
  level: 'essentials',
  docUrl: hubUrl('AutoScaling.1'),
  lesson: { lessonId: 'auto-scaling-group', section: 'how-it-works' },
  evaluate: ({ index }) =>
    perNode(
      'bp.rel.asg-elb-health',
      index.nodesOfType('auto-scaling-group'),
      (n) => loadBalancersOf(index, n.id).length > 0 && text(n, 'healthCheckType', 'elb') === 'ec2',
      '{{name}} only replaces instances whose EC2 status check fails.',
      'An instance can pass the EC2 status check while the application on it fails every request. With load balancer health checks the group also replaces instances the load balancer marks unhealthy.',
    ),
})

const rdsMultiAz = practice({
  id: 'bp.rel.rds-multi-az',
  title: 'An RDS database has a Multi-AZ standby',
  pillar: 'reliability',
  source: 'security-hub',
  control: 'RDS.5',
  level: 'production',
  docUrl: hubUrl('RDS.5'),
  lesson: { lessonId: 'rds', section: 'how-it-works' },
  evaluate: ({ index }) =>
    perNode(
      'bp.rel.rds-multi-az',
      index.nodesOfType('rds'),
      (n) => !bool(n, 'multiAz'),
      '{{name}} has no standby in another Availability Zone.',
      'A single-AZ database is down for as long as its zone or its host is. Multi-AZ keeps a synchronous standby in another zone and fails over to it automatically, usually within a minute or two.',
    ),
})

/** A file without the key reads as 1 day, the RDS API default. */
const retentionOf = (n: DesignNode) => number(n, 'backupRetentionDays', 1)

const rdsBackups = practice({
  id: 'bp.rel.rds-backups',
  title: 'An RDS database keeps automated backups for at least seven days',
  pillar: 'reliability',
  source: 'security-hub',
  control: 'RDS.11',
  level: 'essentials',
  docUrl: hubUrl('RDS.11'),
  lesson: { lessonId: 'rds', section: 'how-it-works' },
  evaluate: ({ index }) =>
    perNode(
      'bp.rel.rds-backups',
      index.nodesOfType('rds'),
      (n) => retentionOf(n) < 7,
      '{{name}} keeps automated backups for {{days}} day(s).',
      'Automated backups are what point-in-time restore uses: they let you go back to any second inside the retention period after a bad deploy or a deleted table. 0 turns them off; keep at least 7 days.',
      (n) => ({ days: retentionOf(n) }),
    ),
})

const rdsDeletionProtection = practice({
  id: 'bp.rel.rds-deletion-protection',
  title: 'An RDS database has deletion protection',
  pillar: 'reliability',
  source: 'security-hub',
  control: 'RDS.8',
  level: 'production',
  docUrl: hubUrl('RDS.8'),
  lesson: { lessonId: 'rds', section: 'common-mistakes' },
  evaluate: ({ index }) =>
    perNode(
      'bp.rel.rds-deletion-protection',
      index.nodesOfType('rds'),
      (n) => !bool(n, 'deletionProtection'),
      '{{name}} can be deleted by a single call.',
      'A mistaken console click or an infrastructure-as-code change can delete the database. With deletion protection on, someone has to turn it off first, on purpose.',
    ),
})

const albDeletionProtection = practice({
  id: 'bp.rel.alb-deletion-protection',
  title: 'An Application Load Balancer has deletion protection',
  pillar: 'reliability',
  source: 'security-hub',
  control: 'ELB.6',
  level: 'production',
  docUrl: hubUrl('ELB.6'),
  lesson: { lessonId: 'alb', section: 'common-mistakes' },
  evaluate: ({ index }) =>
    perNode(
      'bp.rel.alb-deletion-protection',
      index.nodesOfType('alb'),
      (n) => !bool(n, 'deletionProtection'),
      '{{name}} can be deleted by a single call.',
      'Deleting the front door takes the whole service offline, and the new load balancer gets a new DNS name. Deletion protection makes that a deliberate two-step action.',
    ),
})

const cacheFailover = practice({
  id: 'bp.rel.cache-failover',
  title: 'A Valkey or Redis cache has a replica to fail over to',
  pillar: 'reliability',
  source: 'security-hub',
  control: 'ElastiCache.3',
  level: 'production',
  docUrl: hubUrl('ElastiCache.3'),
  lesson: { lessonId: 'elasticache', section: 'how-it-works' },
  evaluate: ({ index }) =>
    perNode(
      'bp.rel.cache-failover',
      index.nodesOfType('elasticache'),
      (n) => text(n, 'engine', 'valkey') !== 'memcached' && number(n, 'nodeCount', 1) < 2,
      '{{name}} has a single node and nothing to fail over to.',
      'With one node, a node or zone failure empties the cache and every read falls on the database at once. Add a replica (2 nodes or more): ElastiCache then turns on automatic failover and Multi-AZ.',
    ),
})

const dynamodbPitr = practice({
  id: 'bp.rel.dynamodb-pitr',
  title: 'A DynamoDB table has point-in-time recovery',
  pillar: 'reliability',
  source: 'security-hub',
  control: 'DynamoDB.2',
  level: 'production',
  docUrl: hubUrl('DynamoDB.2'),
  lesson: { lessonId: 'dynamodb', section: 'common-mistakes' },
  evaluate: ({ index }) =>
    perNode(
      'bp.rel.dynamodb-pitr',
      index.nodesOfType('dynamodb'),
      (n) => !bool(n, 'pointInTimeRecovery'),
      '{{name}} cannot be restored to an earlier point in time.',
      'Point-in-time recovery keeps continuous backups for 35 days, so a bad write or a buggy batch job can be undone by restoring the table to the second before it.',
    ),
})

const s3Versioning = practice({
  id: 'bp.rel.s3-versioning',
  title: 'An S3 bucket keeps object versions',
  pillar: 'reliability',
  source: 'security-hub',
  control: 'S3.14',
  level: 'production',
  docUrl: hubUrl('S3.14'),
  lesson: { lessonId: 's3', section: 'common-mistakes' },
  evaluate: ({ index }) =>
    perNode(
      'bp.rel.s3-versioning',
      index.nodesOfType('s3'),
      (n) => !bool(n, 'versioning'),
      '{{name}} keeps only the latest version of each object.',
      'Without versioning, an overwrite or a delete is final. Versioning keeps the previous versions so you can recover from mistakes and from applications that misbehave.',
    ),
})

const COMPUTE_CONSUMERS = new Set(['lambda', 'ec2', 'auto-scaling-group', 'ecs-service'])

const sqsDlq = practice({
  id: 'bp.rel.sqs-dlq',
  title: 'A consumed queue has a dead-letter queue',
  pillar: 'reliability',
  source: 'service-guide',
  level: 'production',
  docUrl: `${DOCS}/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-dead-letter-queues.html`,
  lesson: { lessonId: 'sqs', section: 'common-mistakes' },
  evaluate: ({ index }) =>
    perNode(
      'bp.rel.sqs-dlq',
      index.nodesOfType('sqs'),
      (n) => {
        const out = trafficOutOf(index, n.id)
        if (!out.some((t) => COMPUTE_CONSUMERS.has(t.type))) return false
        if (out.some((t) => t.type === 'sqs')) return false
        // A queue that is itself the dead-letter queue of another is left alone.
        return !trafficInto(index, n.id).some((s) => s.type === 'sqs')
      },
      '{{name}} has consumers but no dead-letter queue.',
      'A message that always fails comes back after every visibility timeout and is retried until it expires, blocking or slowing the rest. A dead-letter queue (draw an edge to another queue) collects it after a few attempts so you can inspect it.',
    ),
})

const sqsVisibility = practice({
  id: 'bp.rel.sqs-visibility',
  title: 'A queue feeding Lambda waits six function timeouts before redelivering',
  pillar: 'reliability',
  source: 'service-guide',
  level: 'essentials',
  docUrl: `${DOCS}/lambda/latest/dg/services-sqs-configure.html`,
  lesson: { lessonId: 'sqs', section: 'common-mistakes' },
  evaluate: ({ index }) =>
    index.nodesOfType('sqs').flatMap((q): Violation[] =>
      trafficOutOf(index, q.id)
        .filter((t) => t.type === 'lambda')
        .flatMap((fn): Violation[] => {
          const visibility = number(q, 'visibilityTimeoutSeconds', 30)
          const timeout = number(fn, 'timeoutSeconds', 3)
          if (visibility >= 6 * timeout) return []
          return [
            {
              nodeIds: [q.id, fn.id],
              what: {
                key: 'bp.rel.sqs-visibility.what',
                fallback:
                  'The visibility timeout of {{queue}} ({{visibility}} s) is under six times the timeout of {{fn}} ({{timeout}} s).',
                params: { queue: nameOf(q), fn: nameOf(fn), visibility, timeout },
              },
              why: {
                key: 'bp.rel.sqs-visibility.why',
                fallback:
                  'Lambda keeps a batch invisible while it retries throttled or failed invocations. If the visibility timeout ends first, SQS hands the same messages out again and they are processed twice. AWS advises at least six times the function timeout.',
              },
            },
          ]
        }),
    ),
})

const replicas = practice({
  id: 'bp.rel.replicas',
  title: 'Container services run at least two copies',
  pillar: 'reliability',
  source: 'service-guide',
  level: 'production',
  docUrl: `${DOCS}/eks/latest/best-practices/application.html`,
  lesson: { lessonId: 'k8s-deployment', section: 'common-mistakes' },
  evaluate: ({ design, index }) => {
    const out: Violation[] = []
    const why = {
      key: 'bp.rel.replicas.why',
      fallback:
        'One copy means every crash, node failure or deployment is downtime. Run at least two, spread over Availability Zones, so one keeps serving while the other is replaced.',
    }
    for (const n of index.nodesOfType('ecs-service')) {
      // With scaling on, the service can scale in to its minimum, like a Deployment to its HPA floor.
      const desired = number(n, 'desiredCount', 2)
      const scales = text(n, 'scalingMetric', 'none') !== 'none'
      const count = scales ? Math.min(desired, number(n, 'minCount', desired)) : desired
      if (count >= 2) continue
      out.push({
        nodeIds: [n.id],
        what: {
          key: 'bp.rel.replicas.what',
          fallback: '{{workload}} runs {{count}} copy.',
          params: { workload: nameOf(n), count },
        },
        why,
      })
    }
    const state = readWorkloadsSafe(design)
    for (const [clusterId, cluster] of Object.entries(state.clusters)) {
      if (!index.node(clusterId)) continue
      for (const d of cluster.deployments) {
        const hpa = cluster.hpas.find(
          (h) => h.targetDeployment === d.name && h.namespace === d.namespace,
        )
        const floor = hpa ? hpa.minReplicas : d.replicas
        if (floor >= 2) continue
        out.push({
          nodeIds: [clusterId],
          discriminator: d.id,
          what: {
            key: 'bp.rel.replicas.what',
            fallback: '{{workload}} runs {{count}} copy.',
            params: { workload: d.name || d.id, count: floor },
          },
          why,
        })
      }
      for (const s of cluster.ecsServices) {
        if (s.desiredCount >= 2) continue
        out.push({
          nodeIds: [clusterId],
          discriminator: s.id,
          what: {
            key: 'bp.rel.replicas.what',
            fallback: '{{workload}} runs {{count}} copy.',
            params: { workload: s.name || s.id, count: s.desiredCount },
          },
          why,
        })
      }
    }
    return out
  },
})

const rules: Rule[] = [
  multiAz,
  singleInstance,
  asgMinCapacity,
  asgElbHealth,
  rdsMultiAz,
  rdsBackups,
  rdsDeletionProtection,
  albDeletionProtection,
  cacheFailover,
  dynamodbPitr,
  s3Versioning,
  sqsDlq,
  sqsVisibility,
  replicas,
]

export default rules
