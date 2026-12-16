import '@/core/bootstrap'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Design } from '@/core/design/schema'
import { explain } from '@/core/i18n'
import { getRule, listRules } from '@/core/rules/registry'
import type { Explanation, Rule } from '@/core/rules/types'
import rules from './rules'
import {
  blocks,
  registerStandIns,
  run,
  type Scene,
  scene,
  stubNetworkFacts,
  warns,
} from './testing'

function text(e: Explanation | undefined): string {
  return e ? explain(e) : ''
}

function rule(id: string): Rule {
  const r = getRule(id)
  if (!r) throw new Error(`no rule ${id}`)
  return r
}

beforeAll(() => {
  registerStandIns()
  stubNetworkFacts()
})

/** An allowed case, plus a refused (block) and/or a warned case, per rule. */
interface Case {
  req: string
  ok: () => Design
  /** The allowed design still carries a warning of this rule. */
  okWarns?: boolean
  bad?: () => Design
  warn?: () => Design
}

/** A second VPC with its own subnet, for cross-VPC cases. */
function secondVpc(s: Scene): string {
  const vpc2 = s.b.node('vpc', { id: 'vpc2', parent: s.region, name: 'vpc-2' })
  const az2 = s.b.node('az', { id: 'az2', parent: vpc2, name: 'us-east-1a' })
  return s.b.node('subnet', {
    id: 'sub2',
    parent: az2,
    name: 'subnet-2',
    config: { cidr: '10.1.1.0/24' },
  })
}

const regional = (type: string): Case => ({
  req: 'REQ-003.8',
  ok: () => {
    const s = scene()
    s.b.node(type, { parent: s.region })
    return s.b.build()
  },
  bad: () => {
    const s = scene()
    s.b.node(type, { parent: s.subA })
    return s.b.build()
  },
})

const cases: Record<string, Case> = {
  'svc.ec2.in-subnet': {
    req: 'REQ-003.3',
    ok: () => {
      const s = scene()
      s.b.node('ec2', { parent: s.subA })
      return s.b.build()
    },
    bad: () => {
      const s = scene()
      s.b.node('ec2', { parent: s.vpc })
      return s.b.build()
    },
  },
  'svc.asg.in-vpc': {
    req: 'REQ-003.3',
    ok: () => {
      const s = scene()
      s.b.node('auto-scaling-group', { parent: s.vpc })
      return s.b.build()
    },
    bad: () => {
      const s = scene()
      s.b.node('auto-scaling-group', { parent: s.subA })
      return s.b.build()
    },
  },
  'svc.asg.subnets': {
    req: 'REQ-003.3',
    ok: () => {
      const s = scene()
      s.b.node('auto-scaling-group', { parent: s.vpc, config: { subnetIds: [s.subA, s.subB] } })
      return s.b.build()
    },
    bad: () => {
      const s = scene()
      const sub2 = secondVpc(s)
      s.b.node('auto-scaling-group', { parent: s.vpc, config: { subnetIds: [s.subA, sub2] } })
      return s.b.build()
    },
  },
  'svc.alb.in-vpc': {
    req: 'REQ-003.4',
    ok: () => {
      const s = scene()
      s.b.node('alb', { parent: s.vpc, config: { scheme: 'internal' } })
      return s.b.build()
    },
    bad: () => {
      const s = scene()
      s.b.node('alb', { parent: s.subA, config: { scheme: 'internal' } })
      return s.b.build()
    },
  },
  'svc.alb.two-azs': {
    req: 'REQ-003.4',
    ok: () => {
      const s = scene()
      s.b.node('alb', {
        parent: s.vpc,
        config: { scheme: 'internal', subnetIds: [s.subA, s.subB] },
      })
      return s.b.build()
    },
    bad: () => {
      const s = scene()
      s.b.node('alb', { parent: s.vpc, config: { scheme: 'internal', subnetIds: [s.subA] } })
      return s.b.build()
    },
  },
  'svc.alb.internet-gateway': {
    req: 'REQ-003.4',
    ok: () => {
      const s = scene({ igw: true })
      s.b.node('alb', { parent: s.vpc, config: { scheme: 'internet-facing' } })
      return s.b.build()
    },
    bad: () => {
      const s = scene()
      s.b.node('alb', { parent: s.vpc, config: { scheme: 'internet-facing' } })
      return s.b.build()
    },
  },
  'svc.alb.public-subnets': {
    req: 'REQ-003.4',
    ok: () => {
      const s = scene({ publicA: true, publicB: true, igw: true })
      s.b.node('alb', { parent: s.vpc, config: { scheme: 'internet-facing' } })
      return s.b.build()
    },
    warn: () => {
      const s = scene({ igw: true })
      s.b.node('alb', { parent: s.vpc, config: { scheme: 'internet-facing' } })
      return s.b.build()
    },
  },
  'svc.alb.subnet-size': {
    req: 'REQ-003.17',
    ok: () => {
      const s = scene()
      s.b.node('alb', { parent: s.vpc, config: { scheme: 'internal' } })
      return s.b.build()
    },
    bad: () => {
      // A /28 has 11 usable addresses; seven instances leave 4 free.
      const s = scene({ cidrA: '10.0.1.0/28' })
      for (let i = 0; i < 7; i++) s.b.node('ec2', { id: `i${i}`, parent: s.subA })
      s.b.node('alb', {
        parent: s.vpc,
        config: { scheme: 'internal', subnetIds: [s.subA, s.subB] },
      })
      return s.b.build()
    },
    warn: () => {
      const s = scene({ cidrA: '10.0.1.0/28' })
      s.b.node('alb', {
        parent: s.vpc,
        config: { scheme: 'internal', subnetIds: [s.subA, s.subB] },
      })
      return s.b.build()
    },
  },
  'svc.nlb.in-vpc': {
    req: 'REQ-003.5',
    ok: () => {
      const s = scene()
      s.b.node('nlb', { parent: s.vpc, config: { scheme: 'internal' } })
      return s.b.build()
    },
    bad: () => {
      const s = scene()
      s.b.node('nlb', { parent: s.region, config: { scheme: 'internal' } })
      return s.b.build()
    },
  },
  'svc.nlb.subnets': {
    req: 'REQ-003.5',
    ok: () => {
      const s = scene()
      s.b.node('nlb', { parent: s.vpc, config: { scheme: 'internal', subnetIds: [s.subA] } })
      return s.b.build()
    },
    bad: () => {
      const s = scene()
      s.b.node('nlb', { parent: s.vpc, config: { scheme: 'internal', subnetIds: ['nope'] } })
      return s.b.build()
    },
  },
  'svc.rds.in-subnet': {
    req: 'REQ-003.6',
    ok: () => {
      const s = scene()
      s.b.node('rds', { parent: s.subA })
      return s.b.build()
    },
    bad: () => {
      const s = scene()
      s.b.node('rds', { parent: s.vpc })
      return s.b.build()
    },
  },
  'svc.rds.subnet-group': {
    req: 'REQ-003.6',
    ok: () => {
      const s = scene()
      s.b.node('rds', { parent: s.subA, config: { subnetIds: [s.subA, s.subB] } })
      return s.b.build()
    },
    bad: () => {
      const s = scene()
      s.b.node('rds', { parent: s.subA, config: { subnetIds: [s.subA] } })
      return s.b.build()
    },
  },
  'svc.rds.standby-az': {
    req: 'REQ-003.18',
    ok: () => {
      const s = scene()
      s.b.node('rds', {
        parent: s.subA,
        config: { multiAz: true, subnetIds: [s.subA, s.subB], standbySubnetId: s.subB },
      })
      return s.b.build()
    },
    bad: () => {
      const s = scene()
      const subA2 = s.b.node('subnet', {
        id: 'subA2',
        parent: s.azA,
        name: 'subnet-a2',
        config: { cidr: '10.0.3.0/24' },
      })
      s.b.node('rds', {
        parent: s.subA,
        config: { multiAz: true, subnetIds: [s.subA, subA2, s.subB], standbySubnetId: subA2 },
      })
      return s.b.build()
    },
  },
  'svc.rds.public-access': {
    req: 'REQ-003.19',
    ok: () => {
      const s = scene({ publicA: true, publicB: true, igw: true })
      s.b.node('rds', {
        parent: s.subA,
        config: { publiclyAccessible: true, subnetIds: [s.subA, s.subB] },
      })
      return s.b.build()
    },
    okWarns: true,
    bad: () => {
      const s = scene({ publicA: true, publicB: false, igw: true })
      s.b.node('rds', {
        parent: s.subA,
        config: { publiclyAccessible: true, subnetIds: [s.subA, s.subB] },
      })
      return s.b.build()
    },
  },
  'svc.elasticache.in-subnet': {
    req: 'REQ-003.7',
    ok: () => {
      const s = scene()
      s.b.node('elasticache', { parent: s.subA })
      return s.b.build()
    },
    bad: () => {
      const s = scene()
      s.b.node('elasticache', { parent: s.region })
      return s.b.build()
    },
  },
  'svc.elasticache.subnet-group': {
    req: 'REQ-003.7',
    ok: () => {
      const s = scene()
      s.b.node('elasticache', { parent: s.subA, config: { subnetIds: [s.subA, s.subB] } })
      return s.b.build()
    },
    bad: () => {
      const s = scene()
      const sub2 = secondVpc(s)
      s.b.node('elasticache', { parent: s.subA, config: { subnetIds: [s.subA, sub2] } })
      return s.b.build()
    },
  },
  'svc.s3.regional': regional('s3'),
  'svc.dynamodb.regional': regional('dynamodb'),
  'svc.sqs.regional': regional('sqs'),
  'svc.api-gateway.regional': regional('api-gateway'),
  'svc.lambda.placement': {
    req: 'REQ-003.9',
    ok: () => {
      const s = scene()
      s.b.node('lambda', { parent: s.region })
      return s.b.build()
    },
    bad: () => {
      const s = scene()
      s.b.node('lambda', { parent: s.subA })
      return s.b.build()
    },
  },
  'svc.lambda.vpc-config': {
    req: 'REQ-003.9',
    ok: () => {
      const s = scene()
      const sg = s.b.node('security-group', { id: 'sg1', parent: s.vpc })
      s.b.node('lambda', { parent: s.vpc, config: { subnetIds: [s.subA], securityGroupIds: [sg] } })
      return s.b.build()
    },
    bad: () => {
      const s = scene({ noSubnets: true })
      s.b.node('lambda', { parent: s.vpc })
      return s.b.build()
    },
  },
  'svc.cloudfront.global': {
    req: 'REQ-003.10',
    ok: () => {
      const s = scene()
      s.b.node('cloudfront')
      return s.b.build()
    },
    bad: () => {
      const s = scene()
      s.b.node('cloudfront', { parent: s.region })
      return s.b.build()
    },
  },
  'svc.route53.global': {
    req: 'REQ-003.10',
    ok: () => {
      const s = scene()
      s.b.node('route53')
      return s.b.build()
    },
    bad: () => {
      const s = scene()
      s.b.node('route53', { parent: s.region })
      return s.b.build()
    },
  },
}

const placementRules = rules.filter((r) => !r.id.startsWith('svc.conn.'))

describe('REQ-003.2 every rule cites its AWS doc page', () => {
  it('registers every rule with a unique id through the bootstrap', () => {
    const ids = rules.map((r) => r.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const rule of rules) expect(getRule(rule.id)).toBe(rule)
    expect(listRules().length).toBeGreaterThanOrEqual(rules.length)
  })

  it.each(rules.map((r) => [r.id, r] as const))('%s has a docs.aws.amazon.com URL', (_id, rule) => {
    expect(rule.docUrl).toMatch(/^https:\/\/docs\.aws\.amazon\.com\/[\w./#-]+$/)
    expect(rule.assumed).toBeFalsy()
    expect(rule.req).toMatch(/^REQ-003\.\d+$/)
    expect(rule.lesson?.lessonId).toBeTruthy()
  })

  it('shows the explanation with the URL: a finding carries what, why and docUrl', () => {
    const s = scene()
    s.b.node('s3', { parent: s.subA })
    const [finding] = run(s.b.build(), rule('svc.s3.regional'))
    expect(text(finding?.what)).toContain('S3 bucket')
    expect(finding?.why?.fallback.length).toBeGreaterThan(20)
    expect(finding?.docUrl).toMatch(/^https:\/\/docs\.aws\.amazon\.com\//)
  })
})

describe('placement rules: every rule has an allowed and a refused or warned case', () => {
  it('has a case for every placement rule and no stray case', () => {
    expect(placementRules.map((r) => r.id).sort()).toEqual(Object.keys(cases).sort())
  })

  const byReq = new Map<string, string[]>()
  for (const [id, c] of Object.entries(cases)) byReq.set(c.req, [...(byReq.get(c.req) ?? []), id])

  for (const [req, ids] of [...byReq].sort()) {
    describe(req, () => {
      for (const id of ids) {
        const rule = rules.find((r) => r.id === id)
        const c = cases[id] as Case
        it(`${id} allows the valid design`, () => {
          const found = run(c.ok(), rule as Rule)
          expect(blocks(found)).toEqual([])
          if (c.okWarns) expect(warns(found).length).toBeGreaterThan(0)
          else expect(found).toEqual([])
        })
        if (c.bad)
          it(`${id} refuses the invalid design with a reason`, () => {
            const found = blocks(run(c.bad?.() as Design, rule as Rule))
            expect(found.length).toBeGreaterThan(0)
            for (const f of found) {
              expect(f.ruleId).toBe(id)
              expect(f.what.fallback.length).toBeGreaterThan(10)
              expect(f.why?.fallback.length).toBeGreaterThan(10)
              expect(f.docUrl).toBe(rule?.docUrl)
            }
          })
        if (c.warn)
          it(`${id} warns on the discouraged design without refusing it`, () => {
            const found = run(c.warn?.() as Design, rule as Rule)
            expect(warns(found).length).toBeGreaterThan(0)
            expect(blocks(found)).toEqual([])
          })
      }
    })
  }
})

describe('REQ-003.3 details', () => {
  it('REQ-003.3: EC2 on a VPC is refused; in a subnet it is accepted', () => {
    const s = scene()
    s.b.node('ec2', { id: 'bad', parent: s.vpc })
    s.b.node('ec2', { id: 'good', parent: s.subA })
    const found = run(s.b.build(), rule('svc.ec2.in-subnet'))
    expect(found.map((f) => f.nodeIds[0])).toEqual(['bad'])
  })

  it('REQ-003.3: an Auto Scaling group over subnets of two VPCs is refused, naming the foreign subnet', () => {
    const s = scene()
    const sub2 = secondVpc(s)
    s.b.node('auto-scaling-group', { parent: s.vpc, config: { subnetIds: [s.subA, sub2] } })
    const [f] = blocks(run(s.b.build(), rule('svc.asg.subnets')))
    expect(text(f?.what)).toContain('subnet-2')
    expect(text(f?.what)).toContain('more than one VPC')
  })

  it('REQ-003.3: subnet ids typed as comma separated text work like an array', () => {
    const s = scene()
    s.b.node('auto-scaling-group', { parent: s.vpc, config: { subnetIds: 'subA, subB' } })
    expect(run(s.b.build(), rule('svc.asg.subnets'))).toEqual([])
  })
})

describe('REQ-003.4 details', () => {
  it('REQ-003.4: with no explicit subnets an internet-facing ALB picks the public subnets', () => {
    const s = scene({ publicA: true, publicB: true, igw: true })
    s.b.node('alb', { parent: s.vpc })
    const d = s.b.build()
    expect(run(d, rule('svc.alb.two-azs'))).toEqual([])
    expect(run(d, rule('svc.alb.public-subnets'))).toEqual([])
  })

  it('REQ-003.4: an ALB in a VPC with subnets in one AZ only is refused', () => {
    const s = scene({ noSubnets: true })
    s.b.node('subnet', { id: 'only', parent: s.azA, config: { cidr: '10.0.9.0/24' } })
    s.b.node('alb', { parent: s.vpc, config: { scheme: 'internal' } })
    const [f] = blocks(run(s.b.build(), rule('svc.alb.two-azs')))
    expect(text(f?.what)).toContain('at least two')
  })

  it('REQ-003.4: an internet gateway linked to the VPC by an edge or config.vpcId counts', () => {
    const viaEdge = scene()
    const g1 = viaEdge.b.node('internet-gateway', { id: 'g1', parent: viaEdge.region })
    viaEdge.b.edge(g1, viaEdge.vpc)
    viaEdge.b.node('alb', { parent: viaEdge.vpc })
    expect(run(viaEdge.b.build(), rule('svc.alb.internet-gateway'))).toEqual([])
    const viaConfig = scene()
    viaConfig.b.node('internet-gateway', {
      id: 'g2',
      parent: viaConfig.region,
      config: { vpcId: 'vpc' },
    })
    viaConfig.b.node('alb', { parent: viaConfig.vpc })
    expect(run(viaConfig.b.build(), rule('svc.alb.internet-gateway'))).toEqual([])
  })
})

describe('REQ-003.4 selection and stable findings', () => {
  it('REQ-003.4: public subnets in one AZ only still give an ALB two AZs (warned, not refused)', () => {
    const s = scene({ publicA: true, publicB: false, igw: true })
    s.b.node('alb', { parent: s.vpc, config: { scheme: 'internet-facing' } })
    const d = s.b.build()
    expect(run(d, rule('svc.alb.two-azs'))).toEqual([])
    expect(warns(run(d, rule('svc.alb.public-subnets')))).toHaveLength(1)
  })

  it('a finding keeps its key when another subnet joins the automatic selection (engine contract)', () => {
    const before = scene({ noSubnets: true })
    before.b.node('subnet', { id: 'only', parent: before.azA, config: { cidr: '10.0.9.0/24' } })
    before.b.node('alb', { id: 'alb1', parent: before.vpc, config: { scheme: 'internal' } })
    const after = scene({ noSubnets: true })
    after.b.node('subnet', { id: 'only', parent: after.azA, config: { cidr: '10.0.9.0/24' } })
    after.b.node('subnet', { id: 'second', parent: after.azA, config: { cidr: '10.0.8.0/24' } })
    after.b.node('alb', { id: 'alb1', parent: after.vpc, config: { scheme: 'internal' } })
    const keys = (d: Design) => run(d, rule('svc.alb.two-azs')).map((f) => f.key)
    expect(keys(before.b.build())).toHaveLength(1)
    expect(keys(after.b.build())).toEqual(keys(before.b.build()))
  })
})

describe('REQ-003.17 details', () => {
  it('REQ-003.17: an ALB in a /28 with 4 free addresses is refused', () => {
    const c = cases['svc.alb.subnet-size'] as Case
    const [f] = blocks(run(c.bad?.() as Design, rule('svc.alb.subnet-size')))
    expect(text(f?.what)).toContain('4 free')
  })

  it('REQ-003.17: the Auto Scaling share counts against a subnet', () => {
    const s = scene({ cidrA: '10.0.1.0/28' })
    s.b.node('auto-scaling-group', {
      parent: s.vpc,
      config: { subnetIds: [s.subA], desiredCapacity: 6, maxSize: 6 },
    })
    s.b.node('alb', { parent: s.vpc, config: { scheme: 'internal', subnetIds: [s.subA, s.subB] } })
    expect(blocks(run(s.b.build(), rule('svc.alb.subnet-size')))).toHaveLength(1)
  })
})

describe('REQ-003.6, REQ-003.18 and REQ-003.19 details', () => {
  it('REQ-003.6: a subnet group in one AZ is refused', () => {
    const c = cases['svc.rds.subnet-group'] as Case
    const [f] = blocks(run(c.bad?.() as Design, rule('svc.rds.subnet-group')))
    expect(text(f?.what)).toContain('at least two')
  })

  it('REQ-003.18: a standby in the primary AZ is refused, in another AZ it is accepted', () => {
    const c = cases['svc.rds.standby-az'] as Case
    const [f] = blocks(run(c.bad?.() as Design, rule('svc.rds.standby-az')))
    expect(text(f?.what)).toContain('same Availability Zone')
    expect(run(c.ok(), rule('svc.rds.standby-az'))).toEqual([])
  })

  it('REQ-003.19: public access with one private subnet is refused; all public warns that it is exposed', () => {
    const c = cases['svc.rds.public-access'] as Case
    const refused = run(c.bad?.() as Design, rule('svc.rds.public-access'))
    expect(blocks(refused)).toHaveLength(1)
    const accepted = run(c.ok(), rule('svc.rds.public-access'))
    expect(blocks(accepted)).toEqual([])
    expect(text(warns(accepted)[0]?.what)).toContain('exposed')
  })
})

describe('REQ-003.8, REQ-003.9 and REQ-003.10 details', () => {
  it('REQ-003.8: S3 dropped in a subnet is refused', () => {
    const c = cases['svc.s3.regional'] as Case
    const [f] = blocks(run(c.bad?.() as Design, rule('svc.s3.regional')))
    expect(text(f?.what)).toMatch(/^An S3 bucket lives in a Region, not in .*"subnet-a".$/)
  })

  it('REQ-003.8: a bucket at the canvas root is refused as well', () => {
    const s = scene()
    s.b.node('s3')
    expect(blocks(run(s.b.build(), rule('svc.s3.regional')))).toHaveLength(1)
  })

  it('REQ-003.9: a Lambda function attached to a VPC without a subnet is refused', () => {
    const c = cases['svc.lambda.vpc-config'] as Case
    const [f] = blocks(run(c.bad?.() as Design, rule('svc.lambda.vpc-config')))
    expect(text(f?.what)).toContain('no subnet')
  })

  it('REQ-003.9: a security group of another VPC is refused', () => {
    const s = scene()
    secondVpc(s)
    const sg = s.b.node('security-group', { id: 'sgx', parent: 'vpc2' })
    s.b.node('lambda', { parent: s.vpc, config: { securityGroupIds: [sg] } })
    const [f] = blocks(run(s.b.build(), rule('svc.lambda.vpc-config')))
    expect(text(f?.what)).toContain('not a security group')
  })

  it('REQ-003.10: CloudFront in a Region is refused', () => {
    const c = cases['svc.cloudfront.global'] as Case
    const [f] = blocks(run(c.bad?.() as Design, rule('svc.cloudfront.global')))
    expect(text(f?.what)).toContain('outside every Region')
  })
})
