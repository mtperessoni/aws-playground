import '@/core/bootstrap'
import { beforeAll, describe, expect, it } from 'vitest'
import { getComponent } from '@/core/catalog/registry'
import { designBuilder } from '@/core/design/builder'
import type { Design } from '@/core/design/schema'
import { explain } from '@/core/i18n'
import { evaluateDesign } from '@/core/rules/engine'
import { proposeConnection } from '@/core/rules/proposals'
import { getRule } from '@/core/rules/registry'
import type { Explanation, Rule } from '@/core/rules/types'
import { isMatrixPair } from './connectionRules'
import entries, { allConnectionEntries, allowedTargets, findConnection } from './connections'
import { CLIENTS_ID, SERVICE_IDS } from './ids'
import rules from './rules'
import { blocks, registerStandIns, run, scene, stubNetworkFacts } from './testing'

beforeAll(() => {
  registerStandIns()
  stubNetworkFacts()
})

function text(e: Explanation | undefined): string {
  return e ? explain(e) : ''
}

function rule(id: string): Rule {
  const r = getRule(id)
  if (!r) throw new Error(`no rule ${id}`)
  return r
}

const matrixRules = rules.filter((r) => /^svc\.conn\.from-/.test(r.id))

/** Two root nodes of the given types joined by a traffic edge. */
function pairDesign(from: string, to: string): Design {
  const b = designBuilder('pair')
  const a = b.node(from, { id: 'a' })
  const c = b.node(to, { id: 'c' })
  b.edge(a, c, { id: 'e' })
  return b.build()
}

describe('REQ-003.1 the connection matrix is default-deny', () => {
  it('lists only known component ids, with a docs.aws.amazon.com URL and no duplicate pair', () => {
    const known = new Set<string>([...SERVICE_IDS, CLIENTS_ID])
    const seen = new Set<string>()
    for (const e of entries) {
      expect(known.has(e.from), `${e.from} is a known id`).toBe(true)
      expect(known.has(e.to), `${e.to} is a known id`).toBe(true)
      expect(e.docUrl).toMatch(/^https:\/\/docs\.aws\.amazon\.com\/[\w./#-]+$/)
      expect(e.summary.length).toBeGreaterThan(15)
      expect(['source', 'target', 'managed']).toContain(e.initiator)
      const key = `${e.from}>${e.to}`
      expect(seen.has(key), `duplicate pair ${key}`).toBe(false)
      seen.add(key)
    }
    expect(allConnectionEntries().length).toBeGreaterThanOrEqual(entries.length)
  })

  it('lists exactly these pairs: a change to the matrix is a deliberate change to this list', () => {
    const pinned: Record<string, string> = {
      alb: 'auto-scaling-group ec2 lambda',
      'api-gateway': 'alb dynamodb ec2 lambda nlb s3 sqs',
      'auto-scaling-group':
        'alb api-gateway auto-scaling-group dynamodb ec2 elasticache lambda nlb rds s3 sqs',
      clients: 'alb api-gateway cloudfront ec2 lambda nlb route53 s3',
      cloudfront: 'alb api-gateway ec2 lambda nlb s3',
      dynamodb: 'dynamodb lambda',
      ec2: 'alb api-gateway auto-scaling-group dynamodb ec2 elasticache lambda nlb rds s3 sqs',
      lambda: 'alb api-gateway auto-scaling-group dynamodb ec2 elasticache lambda nlb rds s3 sqs',
      nlb: 'alb auto-scaling-group ec2',
      rds: 'rds',
      route53: 'alb api-gateway cloudfront nlb s3',
      s3: 'lambda s3 sqs',
      sqs: 'auto-scaling-group ec2 lambda sqs',
    }
    const actual: Record<string, string> = {}
    for (const e of entries) {
      const targets = [...(actual[e.from]?.split(' ') ?? []), e.to].sort()
      actual[e.from] = targets.join(' ')
    }
    expect(actual).toEqual(pinned)
  })

  it('has one matrix rule per service, one for clients and one catch-all', () => {
    expect(matrixRules.map((r) => r.id).sort()).toEqual(
      [...SERVICE_IDS, CLIENTS_ID, 'other'].map((id) => `svc.conn.from-${id}`).sort(),
    )
  })

  describe('generated over every ordered pair of service ids', () => {
    const pairs = SERVICE_IDS.flatMap((from) => SERVICE_IDS.map((to) => [from, to] as const))

    it('covers all 169 ordered pairs', () => {
      expect(pairs).toHaveLength(SERVICE_IDS.length ** 2)
    })

    it.each(pairs)(
      '%s -> %s is accepted with its doc URL, or refused naming the pair',
      (from, to) => {
        const found = evaluateDesign(pairDesign(from, to), matrixRules)
        const entry = findConnection(from, to)
        if (entry) {
          expect(found, `${from} -> ${to} is listed`).toEqual([])
          expect(entry.docUrl).toMatch(/^https:\/\/docs\.aws\.amazon\.com\//)
          expect(allowedTargets(from)).toContain(to)
        } else {
          expect(found, `${from} -> ${to} is not listed`).toHaveLength(1)
          const [f] = found
          expect(f?.severity).toBe('block')
          expect(f?.ruleId).toBe(`svc.conn.from-${from}`)
          expect(f?.what.params).toMatchObject({ fromId: from, toId: to })
          const sentence = text(f?.what)
          expect(sentence).toContain(`(${from})`)
          expect(sentence).toContain(`(${to})`)
          expect(sentence).toContain(getComponent(from)?.label)
          expect(sentence).toContain(getComponent(to)?.label)
          expect(text(f?.why).length).toBeGreaterThan(40)
          expect(f?.docUrl).toMatch(/^https:\/\/docs\.aws\.amazon\.com\//)
        }
      },
    )
  })

  it('refuses the pairs learners try most, with a specific reason', () => {
    const cases: [string, string, string][] = [
      ['s3', 'rds', 'Lambda function or an application'],
      ['alb', 's3', 'CloudFront in front of the bucket'],
      ['nlb', 'lambda', 'do not support Lambda targets'],
      ['sqs', 'rds', 'consumers'],
      ['route53', 'rds', 'CNAME'],
    ]
    for (const [from, to, reason] of cases) {
      const [f] = evaluateDesign(pairDesign(from, to), matrixRules)
      expect(text(f?.why), `${from} -> ${to}`).toContain(reason)
    }
  })

  it('points at the opposite direction when that one is supported', () => {
    const [f] = evaluateDesign(pairDesign('ec2', 'clients'), [rule('svc.conn.from-ec2')])
    expect(text(f?.why)).toContain('opposite direction')
    const [g] = evaluateDesign(pairDesign('elasticache', 'ec2'), [
      rule('svc.conn.from-elasticache'),
    ])
    expect(text(g?.why)).toContain('does not open connections')
  })

  it('refuses an edge from a component to itself', () => {
    const b = designBuilder('self')
    const a = b.node('ec2', { id: 'a' })
    b.edge(a, a, { id: 'e' })
    const found = evaluateDesign(b.build(), matrixRules)
    expect(found).toHaveLength(1)
    expect(text(found[0]?.what)).toContain('itself')
  })

  it('refuses a traffic edge between a service and a container, and judges unknown sources', () => {
    expect(isMatrixPair('alb', 'vpc')).toBe(true)
    expect(evaluateDesign(pairDesign('alb', 'vpc'), matrixRules)).toHaveLength(1)
    expect(evaluateDesign(pairDesign('eks-cluster', 'ec2'), matrixRules)[0]?.ruleId).toBe(
      'svc.conn.from-other',
    )
  })

  it('leaves edges that touch network configuration components to the network module', () => {
    expect(isMatrixPair('security-group', 'ec2')).toBe(false)
    expect(isMatrixPair('vpc-endpoint', 's3')).toBe(false)
    expect(isMatrixPair('vpc', 'subnet')).toBe(false)
    expect(isMatrixPair('clients', 'vpc')).toBe(true)
    expect(evaluateDesign(pairDesign('security-group', 'ec2'), matrixRules)).toEqual([])
    const b = designBuilder('assoc')
    const a = b.node('s3', { id: 'a' })
    const c = b.node('rds', { id: 'c' })
    b.edge(a, c, { id: 'e', type: 'association' })
    // Any edge type is judged: a different type does not let s3 -> rds through.
    expect(evaluateDesign(b.build(), matrixRules)).toHaveLength(1)
  })

  it('refuses through the canvas "what if" helper and names the pair (REQ-001.5)', () => {
    const d = pairDesign('s3', 'rds')
    const without = { ...d, edges: [] }
    const verdict = proposeConnection(without, { source: 'a', target: 'c' })
    expect(verdict.allowed).toBe(false)
    expect(text(verdict.blocking[0]?.what)).toContain('(s3)')
    const ok = proposeConnection(
      { ...pairDesign('alb', 'ec2'), edges: [] },
      { source: 'a', target: 'c' },
    )
    expect(ok.allowed).toBe(true)
  })
})

describe('REQ-003.11 load balancer targets', () => {
  const refused = (from: string, to: string) =>
    evaluateDesign(pairDesign(from, to), [rule(`svc.conn.from-${from}`)])

  it('REQ-003.11: ALB -> S3 is refused', () => expect(refused('alb', 's3')).toHaveLength(1))
  it('REQ-003.11: ALB accepts EC2, Auto Scaling groups and Lambda as targets', () => {
    for (const t of ['ec2', 'auto-scaling-group', 'lambda']) expect(refused('alb', t)).toEqual([])
  })
  it('REQ-003.11: NLB -> ALB is accepted; NLB -> Lambda and ALB -> NLB are refused', () => {
    expect(refused('nlb', 'alb')).toEqual([])
    expect(refused('nlb', 'lambda')).toHaveLength(1)
    expect(refused('alb', 'nlb')).toHaveLength(1)
  })
})

describe('REQ-003.16 SQS producers and consumers', () => {
  const refused = (from: string, to: string) =>
    evaluateDesign(pairDesign(from, to), [rule(`svc.conn.from-${from}`)])

  it('REQ-003.16: SQS -> RDS is refused, SQS -> Lambda and S3 -> SQS are accepted', () => {
    expect(refused('sqs', 'rds')).toHaveLength(1)
    expect(refused('sqs', 'lambda')).toEqual([])
    expect(refused('s3', 'sqs')).toEqual([])
  })
  it('REQ-003.16: compute and API Gateway produce; polling compute consumes', () => {
    for (const p of ['ec2', 'auto-scaling-group', 'lambda', 'api-gateway'])
      expect(refused(p, 'sqs')).toEqual([])
    for (const c of ['ec2', 'auto-scaling-group']) expect(refused('sqs', c)).toEqual([])
    expect(refused('rds', 'sqs')).toHaveLength(1)
  })
})

describe('REQ-003.20 API Gateway integrations', () => {
  it('REQ-003.20: API Gateway -> SQS, DynamoDB, S3 and Lambda are accepted', () => {
    for (const t of ['sqs', 'dynamodb', 's3', 'lambda'])
      expect(
        evaluateDesign(pairDesign('api-gateway', t), [rule('svc.conn.from-api-gateway')]),
      ).toEqual([])
  })
  it('REQ-003.20: API Gateway -> RDS and ElastiCache are refused', () => {
    for (const t of ['rds', 'elasticache'])
      expect(
        evaluateDesign(pairDesign('api-gateway', t), [rule('svc.conn.from-api-gateway')]),
      ).toHaveLength(1)
  })
})

/** Each condition rule: an allowed and a refused design. */
interface Case {
  req: string
  ok: () => Design
  bad: () => Design
}

const cases: Record<string, Case> = {
  'svc.conn.vpc-link': {
    req: 'REQ-003.12',
    ok: () => {
      const s = scene()
      const api = s.b.node('api-gateway', {
        id: 'api',
        parent: s.region,
        config: { vpcLink: true },
      })
      const alb = s.b.node('alb', { id: 'alb', parent: s.vpc, config: { scheme: 'internal' } })
      s.b.edge(api, alb)
      return s.b.build()
    },
    bad: () => {
      const s = scene()
      const api = s.b.node('api-gateway', { id: 'api', parent: s.region })
      const alb = s.b.node('alb', { id: 'alb', parent: s.vpc, config: { scheme: 'internal' } })
      s.b.edge(api, alb)
      return s.b.build()
    },
  },
  'svc.conn.cloudfront-vpc-origin': {
    req: 'REQ-003.14',
    ok: () => {
      const s = scene({ igw: true })
      const cdn = s.b.node('cloudfront', { id: 'cdn', config: { vpcOrigin: true } })
      const alb = s.b.node('alb', { id: 'alb', parent: s.vpc, config: { scheme: 'internal' } })
      s.b.edge(cdn, alb)
      return s.b.build()
    },
    bad: () => {
      const s = scene({ igw: true })
      const cdn = s.b.node('cloudfront', { id: 'cdn' })
      const alb = s.b.node('alb', { id: 'alb', parent: s.vpc, config: { scheme: 'internal' } })
      s.b.edge(cdn, alb)
      return s.b.build()
    },
  },
  'svc.conn.route53-alias-target': {
    req: 'REQ-003.15',
    ok: () => {
      const s = scene()
      const zone = s.b.node('route53', { id: 'zone' })
      const api = s.b.node('api-gateway', {
        id: 'api',
        parent: s.region,
        config: { customDomain: 'api.example.com' },
      })
      s.b.edge(zone, api)
      return s.b.build()
    },
    bad: () => {
      const s = scene()
      const zone = s.b.node('route53', { id: 'zone' })
      const api = s.b.node('api-gateway', { id: 'api', parent: s.region })
      s.b.edge(zone, api)
      return s.b.build()
    },
  },
  'svc.conn.public-entry': {
    req: 'REQ-003.1',
    ok: () => {
      const s = scene({ igw: true })
      const users = s.b.node('clients', { id: 'users' })
      const alb = s.b.node('alb', {
        id: 'alb',
        parent: s.vpc,
        config: { scheme: 'internet-facing' },
      })
      s.b.edge(users, alb)
      return s.b.build()
    },
    bad: () => {
      const s = scene()
      const users = s.b.node('clients', { id: 'users' })
      const alb = s.b.node('alb', { id: 'alb', parent: s.vpc, config: { scheme: 'internal' } })
      s.b.edge(users, alb)
      return s.b.build()
    },
  },
  'svc.conn.api-gateway-service-integration': {
    req: 'REQ-003.20',
    ok: () => {
      const s = scene()
      const api = s.b.node('api-gateway', {
        id: 'api',
        parent: s.region,
        config: { apiType: 'rest' },
      })
      const table = s.b.node('dynamodb', { id: 'table', parent: s.region })
      s.b.edge(api, table)
      return s.b.build()
    },
    bad: () => {
      const s = scene()
      const api = s.b.node('api-gateway', {
        id: 'api',
        parent: s.region,
        config: { apiType: 'http' },
      })
      const table = s.b.node('dynamodb', { id: 'table', parent: s.region })
      s.b.edge(api, table)
      return s.b.build()
    },
  },
  'svc.conn.egress-private-subnet': {
    req: 'REQ-003.13',
    ok: () => {
      const s = scene()
      s.b.node('nat-gateway', { id: 'nat', parent: s.vpc })
      const app = s.b.node('ec2', { id: 'app', parent: s.subA })
      const bucket = s.b.node('s3', { id: 'bucket', parent: s.region })
      s.b.edge(app, bucket)
      return s.b.build()
    },
    bad: () => {
      const s = scene()
      const app = s.b.node('ec2', { id: 'app', parent: s.subA })
      const bucket = s.b.node('s3', { id: 'bucket', parent: s.region })
      s.b.edge(app, bucket)
      return s.b.build()
    },
  },
  'svc.conn.egress-vpc-lambda': {
    req: 'REQ-003.13',
    ok: () => {
      const s = scene()
      s.b.node('vpc-endpoint', { id: 'ep', parent: s.vpc, config: { service: 'dynamodb' } })
      const fn = s.b.node('lambda', { id: 'fn', parent: s.vpc })
      const table = s.b.node('dynamodb', { id: 'table', parent: s.region })
      s.b.edge(fn, table)
      return s.b.build()
    },
    bad: () => {
      const s = scene()
      const fn = s.b.node('lambda', { id: 'fn', parent: s.vpc })
      const table = s.b.node('dynamodb', { id: 'table', parent: s.region })
      s.b.edge(fn, table)
      return s.b.build()
    },
  },
}

describe('conditions on listed pairs: an allowed and a refused case per rule', () => {
  it('has a case for every condition rule that refuses', () => {
    // `svc.conn.network-path` only warns and needs the real network module: it is covered by
    // src/integration/network-path.test.ts.
    const conditionIds = rules
      .filter(
        (r) =>
          r.id.startsWith('svc.conn.') &&
          !r.id.startsWith('svc.conn.from-') &&
          r.severity === 'block',
      )
      .map((r) => r.id)
    expect(conditionIds.sort()).toEqual(Object.keys(cases).sort())
  })

  for (const [id, c] of Object.entries(cases)) {
    describe(`${c.req} ${id}`, () => {
      it(`${c.req}: allows the valid design`, () => {
        expect(run(c.ok(), rule(id))).toEqual([])
      })
      it(`${c.req}: refuses the invalid design, with what, why and the doc URL`, () => {
        const found = blocks(run(c.bad(), rule(id)))
        expect(found.length).toBeGreaterThan(0)
        expect(text(found[0]?.what).length).toBeGreaterThan(20)
        expect(text(found[0]?.why).length).toBeGreaterThan(40)
        expect(found[0]?.docUrl).toMatch(/^https:\/\/docs\.aws\.amazon\.com\//)
      })
    })
  }
})

describe('REQ-003.12 API Gateway private integrations', () => {
  it('REQ-003.12: REST API -> internal ALB without a VPC link is refused; with the link it is accepted', () => {
    const c = cases['svc.conn.vpc-link'] as Case
    expect(blocks(run(c.bad(), rule('svc.conn.vpc-link')))).toHaveLength(1)
    expect(run(c.ok(), rule('svc.conn.vpc-link'))).toEqual([])
  })

  it('REQ-003.12: an internet-facing ALB is a public HTTP endpoint: no VPC link needed', () => {
    const s = scene()
    const api = s.b.node('api-gateway', {
      id: 'api',
      parent: s.region,
      config: { apiType: 'http' },
    })
    const alb = s.b.node('alb', { id: 'alb', parent: s.vpc, config: { scheme: 'internet-facing' } })
    s.b.edge(api, alb)
    expect(run(s.b.build(), rule('svc.conn.vpc-link'))).toEqual([])
  })

  it('REQ-003.12: an instance in a private subnet is not a valid private integration, even with a VPC link', () => {
    const s = scene()
    const api = s.b.node('api-gateway', { id: 'api', parent: s.region, config: { vpcLink: true } })
    const web = s.b.node('ec2', { id: 'web', parent: s.subA })
    s.b.edge(api, web)
    expect(blocks(run(s.b.build(), rule('svc.conn.vpc-link')))).toHaveLength(1)
    const pub = scene({ publicA: true })
    const api2 = pub.b.node('api-gateway', { id: 'api', parent: pub.region })
    const web2 = pub.b.node('ec2', {
      id: 'web',
      parent: pub.subA,
      config: { associatePublicIp: true },
    })
    pub.b.edge(api2, web2)
    expect(run(pub.b.build(), rule('svc.conn.vpc-link'))).toEqual([])
  })
})

describe('REQ-003.14 CloudFront origins', () => {
  it('REQ-003.14: S3 and a public ALB are accepted without a VPC origin', () => {
    const s = scene({ publicA: true, publicB: true, igw: true })
    const cdn = s.b.node('cloudfront', { id: 'cdn' })
    const bucket = s.b.node('s3', { id: 'bucket', parent: s.region })
    const alb = s.b.node('alb', { id: 'alb', parent: s.vpc, config: { scheme: 'internet-facing' } })
    s.b.edge(cdn, bucket)
    s.b.edge(cdn, alb)
    const d = s.b.build()
    expect(run(d, rule('svc.conn.cloudfront-vpc-origin'))).toEqual([])
    expect(evaluateDesign(d, [rule('svc.conn.from-cloudfront')])).toEqual([])
  })

  it('REQ-003.14: CloudFront -> private ALB without a VPC origin is refused', () => {
    const c = cases['svc.conn.cloudfront-vpc-origin'] as Case
    const [f] = blocks(run(c.bad(), rule('svc.conn.cloudfront-vpc-origin')))
    expect(text(f?.what)).toContain('without a VPC origin')
  })

  it('REQ-003.14: a VPC origin in a VPC without an internet gateway is refused', () => {
    const s = scene()
    const cdn = s.b.node('cloudfront', { id: 'cdn', config: { vpcOrigin: true } })
    const web = s.b.node('ec2', { id: 'web', parent: s.subA })
    s.b.edge(cdn, web)
    const [f] = blocks(run(s.b.build(), rule('svc.conn.cloudfront-vpc-origin')))
    expect(text(f?.what)).toContain('no internet gateway')
  })

  it('REQ-003.14: CloudFront -> RDS is refused', () => {
    expect(
      evaluateDesign(pairDesign('cloudfront', 'rds'), [rule('svc.conn.from-cloudfront')]),
    ).toHaveLength(1)
  })
})

describe('REQ-003.15 Route 53 alias targets', () => {
  it('REQ-003.15: alias -> RDS is refused, alias -> API Gateway custom domain is accepted', () => {
    expect(
      evaluateDesign(pairDesign('route53', 'rds'), [rule('svc.conn.from-route53')]),
    ).toHaveLength(1)
    const c = cases['svc.conn.route53-alias-target'] as Case
    expect(evaluateDesign(c.ok(), [rule('svc.conn.from-route53')])).toEqual([])
    expect(run(c.ok(), rule('svc.conn.route53-alias-target'))).toEqual([])
  })

  it('REQ-003.15: an alias to a bucket needs static website hosting', () => {
    const s = scene()
    const zone = s.b.node('route53', { id: 'zone' })
    const bucket = s.b.node('s3', { id: 'bucket', parent: s.region })
    s.b.edge(zone, bucket)
    expect(blocks(run(s.b.build(), rule('svc.conn.route53-alias-target')))).toHaveLength(1)
    const ok = scene()
    const z2 = ok.b.node('route53', { id: 'zone' })
    const b2 = ok.b.node('s3', { id: 'bucket', parent: ok.region, config: { staticWebsite: true } })
    ok.b.edge(z2, b2)
    expect(run(ok.b.build(), rule('svc.conn.route53-alias-target'))).toEqual([])
  })

  it('REQ-003.15: ALB, NLB and CloudFront are alias targets; EC2 and Lambda are not', () => {
    for (const t of ['alb', 'nlb', 'cloudfront'])
      expect(evaluateDesign(pairDesign('route53', t), [rule('svc.conn.from-route53')])).toEqual([])
    for (const t of ['ec2', 'lambda', 'dynamodb'])
      expect(
        evaluateDesign(pairDesign('route53', t), [rule('svc.conn.from-route53')]),
      ).toHaveLength(1)
  })
})

describe('REQ-003.13 private components need a NAT gateway or a VPC endpoint', () => {
  it('REQ-003.13: private EC2 -> S3 with no NAT and no endpoint is refused, naming both options', () => {
    const c = cases['svc.conn.egress-private-subnet'] as Case
    const [f] = blocks(run(c.bad(), rule('svc.conn.egress-private-subnet')))
    expect(text(f?.what)).toContain('NAT gateway or a VPC endpoint')
    expect(text(f?.why)).toContain('gateway endpoint')
    expect(text(f?.why)).toContain('route table: no route')
    expect(f?.nodeIds).toEqual(['app', 'bucket'])
  })

  it('REQ-003.13: a gateway endpoint for the service is enough', () => {
    const s = scene()
    s.b.node('vpc-endpoint', { id: 'ep', parent: s.vpc, config: { service: 's3' } })
    const app = s.b.node('ec2', { id: 'app', parent: s.subA })
    const bucket = s.b.node('s3', { id: 'bucket', parent: s.region })
    s.b.edge(app, bucket)
    expect(run(s.b.build(), rule('svc.conn.egress-private-subnet'))).toEqual([])
  })

  it('REQ-003.13: a component in a public subnet is not judged', () => {
    const s = scene({ publicA: true })
    const app = s.b.node('ec2', {
      id: 'app',
      parent: s.subA,
      config: { associatePublicIp: true },
    })
    const bucket = s.b.node('s3', { id: 'bucket', parent: s.region })
    s.b.edge(app, bucket)
    expect(run(s.b.build(), rule('svc.conn.egress-private-subnet'))).toEqual([])
    // Without a public IPv4 address a public subnet gives no path either.
    const bare = scene({ publicA: true })
    const app2 = bare.b.node('ec2', { id: 'app', parent: bare.subA })
    const bucket2 = bare.b.node('s3', { id: 'bucket', parent: bare.region })
    bare.b.edge(app2, bucket2)
    expect(blocks(run(bare.b.build(), rule('svc.conn.egress-private-subnet')))).toHaveLength(1)
  })

  it('REQ-003.13: a queue consumer polls the queue, so the consumer is the caller', () => {
    const s = scene()
    const queue = s.b.node('sqs', { id: 'q', parent: s.region })
    const worker = s.b.node('ec2', { id: 'worker', parent: s.subA })
    s.b.edge(queue, worker)
    const [f] = blocks(run(s.b.build(), rule('svc.conn.egress-private-subnet')))
    expect(f?.nodeIds).toEqual(['worker', 'q'])
  })

  it('REQ-003.13: VPC Lambda consuming SQS through an event source mapping is accepted', () => {
    const s = scene()
    const queue = s.b.node('sqs', { id: 'q', parent: s.region })
    const fn = s.b.node('lambda', { id: 'fn', parent: s.vpc })
    s.b.edge(queue, fn)
    const d = s.b.build()
    expect(run(d, rule('svc.conn.egress-vpc-lambda'))).toEqual([])
    expect(evaluateDesign(d, [rule('svc.conn.from-sqs')])).toEqual([])
  })

  it('REQ-003.13: VPC Lambda -> DynamoDB without a path is refused; a region-level Lambda is not judged', () => {
    const c = cases['svc.conn.egress-vpc-lambda'] as Case
    expect(blocks(run(c.bad(), rule('svc.conn.egress-vpc-lambda')))).toHaveLength(1)
    const s = scene()
    const fn = s.b.node('lambda', { id: 'fn', parent: s.region })
    const table = s.b.node('dynamodb', { id: 'table', parent: s.region })
    s.b.edge(fn, table)
    expect(run(s.b.build(), rule('svc.conn.egress-vpc-lambda'))).toEqual([])
  })
})

describe('REQ-003.1 internet clients reach only what is exposed', () => {
  it('REQ-003.1: clients reach an instance only with a public subnet and a public IPv4 address', () => {
    const build = (publicSubnet: boolean, publicIp: boolean) => {
      const s = scene({ publicA: publicSubnet })
      const users = s.b.node('clients', { id: 'users' })
      const web = s.b.node('ec2', {
        id: 'web',
        parent: s.subA,
        config: { associatePublicIp: publicIp },
      })
      s.b.edge(users, web)
      return s.b.build()
    }
    const r = rule('svc.conn.public-entry')
    expect(run(build(true, true), r)).toEqual([])
    expect(blocks(run(build(true, false), r))).toHaveLength(1)
    expect(blocks(run(build(false, true), r))).toHaveLength(1)
  })

  it('REQ-003.1: clients cannot resolve a private hosted zone', () => {
    const s = scene()
    const users = s.b.node('clients', { id: 'users' })
    const zone = s.b.node('route53', { id: 'zone', config: { zoneType: 'private' } })
    s.b.edge(users, zone)
    const [f] = blocks(run(s.b.build(), rule('svc.conn.public-entry')))
    expect(text(f?.what)).toContain('private hosted zone')
  })

  it('REQ-003.1: clients are judged against containers too', () => {
    expect(evaluateDesign(pairDesign('clients', 'vpc'), matrixRules)).toHaveLength(1)
  })
})
