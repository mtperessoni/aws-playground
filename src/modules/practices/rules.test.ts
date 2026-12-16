import '@/core/bootstrap'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Design, DesignNode } from '@/core/design/schema'
import type { JsonObject } from '@/core/json'
import { evaluateChange, evaluateDesign } from '@/core/rules/engine'
import { bestPracticesOf, withBestPractices } from '@/core/rules/practices'
import { getRule, listRules } from '@/core/rules/registry'
import type { Rule } from '@/core/rules/types'
import { exportDesign } from '@/core/terraform/export'
import containerExamples from '@/modules/containers/examples'
import templates from '@/modules/templates/templates'
import { hubUrl } from './kit'
import rules from './rules'

const LESSON_IDS_FOR_TESTS = new Set(
  readdirSync(join(process.cwd(), 'src/content/lessons/en')).map((f) => f.replace(/\.md$/, '')),
)

const template = (id: string): Design => {
  const t = templates.find((x) => x.id === id)
  if (!t) throw new Error(`no template ${id}`)
  return withBestPractices(t.build(), 'production')
}

const example = (componentId: string): Design => {
  const e = containerExamples.find((x) => x.componentId === componentId)
  if (!e) throw new Error(`no example ${componentId}`)
  return withBestPractices(e.build(), 'production')
}

const node = (d: Design, idOrType: string): DesignNode => {
  const n = d.nodes.find((x) => x.id === idOrType) ?? d.nodes.find((x) => x.type === idOrType)
  if (!n) throw new Error(`no node ${idOrType}`)
  return n
}

/** Patch a node's config in place (designs from `build()` are fresh objects). */
function patch(d: Design, idOrType: string, config: JsonObject): Design {
  const n = node(d, idOrType)
  n.config = { ...n.config, ...config }
  return d
}

function rule(id: string): Rule {
  const r = getRule(id)
  if (!r) throw new Error(`no rule ${id}`)
  return r
}

const fired = (d: Design, id: string) => evaluateDesign(d, [rule(id)])

const workloads = (clusterId: string, cluster: JsonObject): JsonObject => ({
  version: 1,
  clusters: { [clusterId]: { namespaces: ['default'], ...cluster } },
})

interface Case {
  id: string
  /** A design that follows the practice. */
  good: () => Design
  /** The same design, broken in one place. */
  bad: () => Design
}

const CASES: Case[] = [
  {
    id: 'bp.sec.data-in-public-subnet',
    good: () => template('ha-web'),
    bad: () => {
      const d = template('ha-web')
      node(d, 'db').parentId = 'public-a'
      return d
    },
  },
  {
    id: 'bp.sec.sg-open-ports',
    good: () => template('ha-web'),
    bad: () =>
      patch(template('ha-web'), 'sg-app', {
        inbound: [{ protocol: 'tcp', fromPort: 8080, toPort: 8080, cidr: '0.0.0.0/0' }],
      }),
  },
  {
    id: 'bp.sec.alb-https',
    good: () => template('ha-web'),
    bad: () => patch(template('ha-web'), 'alb', { listenerProtocol: 'HTTP', listenerPort: 80 }),
  },
  {
    id: 'bp.sec.cloudfront-https',
    good: () => template('static-site'),
    bad: () => patch(template('static-site'), 'cdn', { viewerProtocolPolicy: 'allow-all' }),
  },
  {
    id: 'bp.sec.app-public-ip',
    good: () => template('ha-web'),
    bad: () => patch(template('ha-web'), 'web-fleet', { associatePublicIp: true }),
  },
  {
    id: 'bp.sec.ecs-public-ip',
    good: () => example('ecs-service'),
    bad: () => patch(example('ecs-service'), 'ecs-service', { assignPublicIp: true }),
  },
  {
    id: 'bp.sec.ebs-encryption',
    good: () => template('ha-web'),
    bad: () => patch(template('ha-web'), 'web-fleet', { ebsEncrypted: false }),
  },
  {
    id: 'bp.sec.eks-public-endpoint',
    good: () => patch(example('eks-cluster'), 'eks-cluster', { privateEndpointOnly: true }),
    bad: () => example('eks-cluster'),
  },
  {
    id: 'bp.sec.alb-invalid-headers',
    good: () => template('ha-web'),
    bad: () => patch(template('ha-web'), 'alb', { dropInvalidHeaders: false }),
  },
  {
    id: 'bp.sec.s3-website',
    good: () => template('static-site'),
    bad: () => patch(template('static-site'), 'site-bucket', { staticWebsite: true }),
  },
  {
    id: 'bp.sec.image-tag',
    good: () => {
      const d = example('eks-cluster')
      const id = node(d, 'eks-cluster').id
      d.extensions.workloads = workloads(id, {
        deployments: [{ id: 'd1', name: 'web', image: 'nginx:1.27', labels: { app: 'web' } }],
      })
      return d
    },
    bad: () => {
      const d = example('eks-cluster')
      const id = node(d, 'eks-cluster').id
      d.extensions.workloads = workloads(id, {
        deployments: [{ id: 'd1', name: 'web', image: 'nginx:latest', labels: { app: 'web' } }],
      })
      return d
    },
  },
  {
    id: 'bp.rel.multi-az',
    good: () => template('ha-web'),
    bad: () => patch(template('ha-web'), 'web-fleet', { subnetIds: ['private-a'] }),
  },
  {
    id: 'bp.rel.single-instance',
    good: () => template('ha-web'),
    bad: () => template('single-ec2'),
  },
  {
    id: 'bp.rel.asg-min-capacity',
    good: () => template('ha-web'),
    bad: () => patch(template('ha-web'), 'web-fleet', { minSize: 1 }),
  },
  {
    id: 'bp.rel.asg-elb-health',
    good: () => template('ha-web'),
    bad: () => patch(template('ha-web'), 'web-fleet', { healthCheckType: 'ec2' }),
  },
  {
    id: 'bp.rel.rds-multi-az',
    good: () => template('ha-web'),
    bad: () => patch(template('ha-web'), 'db', { multiAz: false, standbySubnetId: '' }),
  },
  {
    id: 'bp.rel.rds-backups',
    good: () => template('ha-web'),
    bad: () => patch(template('ha-web'), 'db', { backupRetentionDays: 0 }),
  },
  {
    id: 'bp.rel.rds-deletion-protection',
    good: () => template('ha-web'),
    bad: () => patch(template('ha-web'), 'db', { deletionProtection: false }),
  },
  {
    id: 'bp.rel.alb-deletion-protection',
    good: () => template('ha-web'),
    bad: () => patch(template('ha-web'), 'alb', { deletionProtection: false }),
  },
  {
    id: 'bp.rel.cache-failover',
    good: () => template('ha-web'),
    bad: () => patch(template('ha-web'), 'cache', { nodeCount: 1 }),
  },
  {
    id: 'bp.rel.dynamodb-pitr',
    good: () => template('serverless-api'),
    bad: () => patch(template('serverless-api'), 'orders', { pointInTimeRecovery: false }),
  },
  {
    id: 'bp.rel.s3-versioning',
    good: () => template('static-site'),
    bad: () => patch(template('static-site'), 'site-bucket', { versioning: false }),
  },
  {
    id: 'bp.rel.sqs-dlq',
    good: () => template('async-worker'),
    bad: () => {
      const d = template('async-worker')
      d.edges = d.edges.filter((e) => e.id !== 'e-jobs-dlq')
      return d
    },
  },
  {
    id: 'bp.rel.sqs-visibility',
    good: () => template('async-worker'),
    bad: () => patch(template('async-worker'), 'jobs', { visibilityTimeoutSeconds: 60 }),
  },
  {
    id: 'bp.rel.replicas',
    good: () => patch(example('ecs-service'), 'ecs-service', { minCount: 2 }),
    bad: () => patch(example('ecs-service'), 'ecs-service', { desiredCount: 1 }),
  },
  {
    id: 'bp.cost.gateway-endpoint',
    good: () => template('ha-web'),
    bad: () => {
      const d = template('ha-web')
      d.nodes.push({ ...node(template('serverless-api'), 'orders'), parentId: 'region' })
      d.edges.push({
        id: 'e-fleet-orders',
        source: 'web-fleet',
        target: 'orders',
        type: 'traffic',
        config: {},
      })
      return d
    },
  },
  {
    id: 'bp.perf.cdn-for-website',
    good: () => template('static-site'),
    bad: () => {
      const d = template('static-site')
      d.edges = d.edges
        .filter((e) => e.id !== 'e-cdn-bucket')
        .map((e) => (e.id === 'e-dns-cdn' ? { ...e, target: 'site-bucket' } : e))
      return d
    },
  },
  {
    id: 'bp.sus.lambda-arm64',
    good: () => template('serverless-api'),
    bad: () => patch(template('serverless-api'), 'lambda', { architecture: 'x86_64' }),
  },
  {
    id: 'bp.sus.graviton-instances',
    good: () => template('ha-web'),
    bad: () => patch(template('ha-web'), 'web-fleet', { instanceType: 't3.micro' }),
  },
  {
    id: 'bp.ops.host-telemetry',
    good: () => template('ha-web'),
    bad: () => {
      const d = template('ha-web')
      d.edges = d.edges.filter((e) => e.id !== 'e-agent-fleet')
      return d
    },
  },
  {
    id: 'bp.ops.alb-access-logs',
    good: () => template('ha-web'),
    bad: () => patch(template('ha-web'), 'alb', { accessLogsBucketId: '' }),
  },
  {
    id: 'bp.ops.s3-access-logs',
    good: () => template('static-site'),
    bad: () => patch(template('static-site'), 'site-bucket', { accessLogsBucketId: '' }),
  },
]

describe('best practices: registration', () => {
  it('registers every rule as advice with a pillar, a source, a level, an AWS doc and a lesson', () => {
    const registered = new Set(listRules().map((r) => r.id))
    for (const r of rules) {
      expect(registered.has(r.id), r.id).toBe(true)
      expect(r.id, r.id).toMatch(/^bp\.(sec|rel|perf|cost|sus|ops)\.[a-z0-9-]+$/)
      expect(r.severity, r.id).toBe('advice')
      expect(r.pillar, r.id).toBeDefined()
      expect(r.source, r.id).toBeDefined()
      expect(r.level, r.id).toMatch(/^(essentials|production)$/)
      expect(r.docUrl, r.id).toMatch(/^https:\/\/docs\.aws\.amazon\.com\//)
      expect(LESSON_IDS_FOR_TESTS.has(r.lesson?.lessonId ?? ''), `${r.id} lesson`).toBe(true)
    }
  })

  it('names the Security Hub control of every rule that cites one, and links to it', () => {
    for (const r of rules) {
      if (r.source !== 'security-hub') {
        expect(r.control, r.id).toBeUndefined()
        continue
      }
      expect(r.control, r.id).toMatch(/^[A-Za-z0-9]+\.\d+$/)
      expect(r.docUrl, r.id).toBe(hubUrl(r.control ?? ''))
    }
  })

  it('has a firing and a passing case for every rule', () => {
    expect(CASES.map((c) => c.id).sort()).toEqual(rules.map((r) => r.id).sort())
  })
})

describe.each(CASES.map((c) => [c.id, c] as const))('%s', (id, c) => {
  it('is silent when the design follows the practice', () => {
    expect(fired(c.good(), id).map((f) => f.what.fallback)).toEqual([])
  })

  it('advises when the design breaks it, with a what and a why', () => {
    const found = fired(c.bad(), id)
    expect(found.length).toBeGreaterThan(0)
    for (const f of found) {
      expect(f.severity).toBe('advice')
      expect(f.what.fallback.length).toBeGreaterThan(10)
      expect(f.why?.fallback.length ?? 0).toBeGreaterThan(20)
      expect(f.pillar).toBe(rule(id).pillar)
      expect(f.level).toBe(rule(id).level)
    }
  })
})

describe('best practices: details the cases do not cover', () => {
  it('reads a file without the new keys as AWS does when nothing is set', () => {
    const d = template('ha-web')
    const db = node(d, 'db')
    const { backupRetentionDays: _b, ...rest } = db.config
    db.config = rest
    expect(fired(d, 'bp.rel.rds-backups')[0]?.what.params).toMatchObject({ days: 1 })
    const fleet = node(d, 'web-fleet')
    const { ebsEncrypted: _e, ...fleetRest } = fleet.config
    fleet.config = fleetRest
    expect(fired(d, 'bp.sec.ebs-encryption')).toHaveLength(1)
  })

  it('leaves SSH and RDP to the network warning, and 443 open to the internet alone', () => {
    const d = patch(template('ha-web'), 'sg-app', {
      inbound: [
        { protocol: 'tcp', fromPort: 22, toPort: 22, cidr: '0.0.0.0/0' },
        { protocol: 'tcp', fromPort: 443, toPort: 443, cidr: '0.0.0.0/0' },
      ],
    })
    expect(fired(d, 'bp.sec.sg-open-ports')).toEqual([])
    const all = patch(template('ha-web'), 'sg-app', {
      inbound: [{ protocol: 'all', fromPort: 0, toPort: 0, cidr: '0.0.0.0/0' }],
    })
    expect(fired(all, 'bp.sec.sg-open-ports')[0]?.what.params).toMatchObject({
      ports: 'every port',
    })
  })

  it('counts a Deployment at the floor of its autoscaler', () => {
    const d = example('eks-cluster')
    const id = node(d, 'eks-cluster').id
    d.extensions.workloads = workloads(id, {
      deployments: [
        { id: 'd1', name: 'web', image: 'nginx:1.27', replicas: 1, labels: { a: 'b' } },
      ],
      hpas: [{ id: 'h1', name: 'web', targetDeployment: 'web', minReplicas: 2, maxReplicas: 6 }],
    })
    expect(fired(d, 'bp.rel.replicas')).toEqual([])
    const lone = example('eks-cluster')
    const lid = node(lone, 'eks-cluster').id
    lone.extensions.workloads = workloads(lid, {
      deployments: [
        { id: 'd1', name: 'web', image: 'nginx:1.27', replicas: 1, labels: { a: 'b' } },
      ],
    })
    expect(fired(lone, 'bp.rel.replicas')).toHaveLength(1)
  })

  it('counts an ECS service at the floor of its scaling', () => {
    const d = patch(example('ecs-service'), 'ecs-service', { desiredCount: 2, minCount: 1 })
    expect(fired(d, 'bp.rel.replicas')).toHaveLength(1)
    patch(d, 'ecs-service', { scalingMetric: 'none' })
    expect(fired(d, 'bp.rel.replicas')).toEqual([])
  })

  it('flags a database whose subnet group or standby uses a public subnet', () => {
    const group = patch(template('ha-web'), 'db', { subnetIds: ['private-a', 'public-b'] })
    expect(fired(group, 'bp.sec.data-in-public-subnet')).toHaveLength(1)
    const standby = patch(template('ha-web'), 'db', { standbySubnetId: 'public-b' })
    expect(fired(standby, 'bp.sec.data-in-public-subnet')).toHaveLength(1)
    patch(standby, 'db', { multiAz: false })
    expect(fired(standby, 'bp.sec.data-in-public-subnet')).toEqual([])
    const privateOnly = patch(template('ha-web'), 'db', {
      subnetIds: ['private-a', 'private-b'],
      standbySubnetId: 'private-b',
    })
    expect(fired(privateOnly, 'bp.sec.data-in-public-subnet')).toEqual([])
  })

  it('does not count an agent "installed on" edge as traffic', () => {
    const d = template('ha-web')
    expect(fired(d, 'bp.rel.single-instance')).toEqual([])
  })

  it('leaves log buckets out of the access log advice and flags a bucket logging into itself', () => {
    const d = template('static-site')
    expect(fired(d, 'bp.ops.s3-access-logs')).toEqual([])
    patch(d, 'site-bucket', { accessLogsBucketId: 'site-bucket' })
    // The bucket logs into itself, and the old log bucket now receives nothing: both are flagged.
    expect(fired(d, 'bp.ops.s3-access-logs').map((f) => f.nodeIds)).toEqual([
      ['site-bucket'],
      ['site-logs'],
    ])
  })

  it('ignores memcached, which has no replicas, in the failover advice', () => {
    const d = patch(template('ha-web'), 'cache', { engine: 'memcached', nodeCount: 1 })
    expect(fired(d, 'bp.rel.cache-failover')).toEqual([])
  })

  it('accepts a gateway endpoint as the fix for NAT traffic to DynamoDB', () => {
    const d = CASES.find((c) => c.id === 'bp.cost.gateway-endpoint')?.bad() as Design
    d.nodes.push({
      id: 'ddb-endpoint',
      type: 'vpc-endpoint',
      parentId: 'vpc',
      position: { x: 0, y: 0 },
      name: 'dynamodb',
      config: { type: 'gateway', service: 'dynamodb', privateDns: false },
    })
    expect(fired(d, 'bp.cost.gateway-endpoint')).toEqual([])
  })
})

describe('best practices: levels', () => {
  const broken = () => {
    const d = template('ha-web')
    patch(d, 'web-fleet', { subnetIds: ['private-a'] })
    patch(d, 'alb', { listenerProtocol: 'HTTP', listenerPort: 80 })
    patch(d, 'sg-app', {
      inbound: [{ protocol: 'tcp', fromPort: 22, toPort: 22, cidr: '0.0.0.0/0' }],
    })
    return d
  }
  const ids = (d: Design) => new Set(evaluateDesign(d).map((f) => f.ruleId))

  it('reads production when the design says nothing', () => {
    const t = templates.find((x) => x.id === 'ha-web')?.build() as Design
    expect(bestPracticesOf(t)).toBe('production')
    expect(bestPracticesOf({ ...t, extensions: { bestPractices: { level: 'bogus' } } })).toBe(
      'production',
    )
  })

  it('production shows every practice, essentials only the essential ones, off none', () => {
    const prod = ids(withBestPractices(broken(), 'production'))
    expect(prod.has('bp.rel.multi-az')).toBe(true)
    expect(prod.has('bp.sec.alb-https')).toBe(true)
    const ess = ids(withBestPractices(broken(), 'essentials'))
    expect(ess.has('bp.rel.multi-az')).toBe(false)
    expect(ess.has('bp.sec.alb-https')).toBe(true)
    const off = ids(withBestPractices(broken(), 'off'))
    expect([...off].filter((id) => id.startsWith('bp.'))).toEqual([])
  })

  it('never changes AWS rules: block and warn findings are the same at every level', () => {
    const aws = (level: 'production' | 'essentials' | 'off') =>
      evaluateDesign(withBestPractices(broken(), level))
        .filter((f) => f.severity !== 'advice')
        .map((f) => f.key)
    const prod = aws('production')
    expect(prod.some((k) => k.startsWith('net.sg.open-admin'))).toBe(true)
    expect(aws('essentials')).toEqual(prod)
    expect(aws('off')).toEqual(prod)
  })

  it('sorts advice after blocks and warnings', () => {
    const order = evaluateDesign(broken()).map((f) => f.severity)
    const rank = { block: 0, warn: 1, advice: 2 }
    expect(order).toEqual([...order].sort((a, b) => rank[a] - rank[b]))
  })

  it('never refuses a change and never reports advice as a change warning', () => {
    const before = template('ha-web')
    const after = patch(template('ha-web'), 'db', { multiAz: false, standbySubnetId: '' })
    const verdict = evaluateChange(before, after)
    expect(verdict.allowed).toBe(true)
    expect(verdict.added.map((f) => f.ruleId)).toContain('bp.rel.rds-multi-az')
    expect(verdict.warnings).toEqual([])
  })

  it('never stops a Terraform export and is not an export warning', () => {
    const result = exportDesign(broken())
    expect(result.ok).toBe(true)
    expect(result.warnings.every((f) => f.severity === 'warn')).toBe(true)
    expect(result.warnings.some((f) => f.ruleId.startsWith('bp.'))).toBe(false)
  })
})
