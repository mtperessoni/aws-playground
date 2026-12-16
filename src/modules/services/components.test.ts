import '@/core/bootstrap'
import { describe, expect, it } from 'vitest'
import { getComponent, searchComponents } from '@/core/catalog/registry'
import components, { defaultConfigOf } from './components'
import { SERVICE_IDS } from './ids'
import {
  getInstanceType,
  INSTANCE_TYPE_DOC_URLS,
  INSTANCE_TYPES,
  maxPrivateIpv4,
} from './instanceTypes'

describe('services module registration (bootstrap discovery)', () => {
  it('registers the 13 services with unique ids', () => {
    expect(components.map((c) => c.id).sort()).toEqual([...SERVICE_IDS].sort())
    expect(new Set(components.map((c) => c.id)).size).toBe(components.length)
    for (const id of SERVICE_IDS) expect(getComponent(id), id).toBeDefined()
  })

  it('uses kebab-case ids, categories of the palette, icon key = id and the skeleton phase', () => {
    for (const c of components) {
      expect(c.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      expect(['compute', 'data', 'messaging', 'edge']).toContain(c.category)
      expect(c.icon).toBe(c.id)
      expect(c.phase).toBe('skeleton')
      expect(c.container).toBe(false)
      expect(c.summary.length).toBeGreaterThan(20)
      expect(c.aliases.length).toBeGreaterThan(0)
    }
  })

  it('finds services by the aliases learners use (REQ-001.1)', () => {
    const find = (q: string) => searchComponents(q).map((c) => c.id)
    expect(find('load balancer')).toEqual(expect.arrayContaining(['alb', 'nlb']))
    expect(find('load balancer')).not.toContain('ec2')
    expect(find('queue')).toContain('sqs')
    expect(find('bucket')).toContain('s3')
    expect(find('dns')).toContain('route53')
    expect(find('cdn')).toContain('cloudfront')
    expect(find('function')).toContain('lambda')
  })
})

describe('component config contract', () => {
  for (const c of components) {
    describe(c.id, () => {
      it('has a default config that its schema accepts', () => {
        expect(c.configSchema.safeParse(c.defaultConfig).success).toBe(true)
        expect(defaultConfigOf(c.id)).toEqual(c.defaultConfig)
      })

      it('shows a form field for settings that exist in the config, with its default among the options', () => {
        for (const field of c.settings) {
          expect(Object.keys(c.defaultConfig), `${c.id}.${field.key}`).toContain(field.key)
          if (field.kind === 'select')
            expect(field.options.map((o) => o.value)).toContain(c.defaultConfig[field.key])
        }
      })

      it('rejects a value outside its schema', () => {
        const bad = { ...c.defaultConfig, [Object.keys(c.defaultConfig)[0] as string]: { nope: 1 } }
        expect(c.configSchema.safeParse(bad).success).toBe(false)
      })
    })
  }

  it('Auto Scaling group: desired capacity must sit between minimum and maximum', () => {
    const schema = (getComponent('auto-scaling-group') as (typeof components)[number]).configSchema
    const base = defaultConfigOf('auto-scaling-group')
    expect(schema.safeParse({ ...base, minSize: 3, desiredCapacity: 2 }).success).toBe(false)
    expect(schema.safeParse({ ...base, maxSize: 1, desiredCapacity: 2 }).success).toBe(false)
    expect(schema.safeParse({ ...base, minSize: 2, desiredCapacity: 2, maxSize: 2 }).success).toBe(
      true,
    )
  })

  it('subnet lists accept an array of ids or comma separated text, and keep unknown keys', () => {
    const schema = (getComponent('alb') as (typeof components)[number]).configSchema
    const base = defaultConfigOf('alb')
    expect(schema.safeParse({ ...base, subnetIds: ['a', 'b'] }).success).toBe(true)
    expect(schema.safeParse({ ...base, subnetIds: 'a, b' }).success).toBe(true)
    expect(schema.safeParse({ ...base, futureKey: 1 }).success).toBe(true)
  })

  it('load balancers default to internet-facing and the NLB cross-zone setting to off', () => {
    expect(defaultConfigOf('alb').scheme).toBe('internet-facing')
    expect(defaultConfigOf('nlb').crossZone).toBe(false)
  })
})

describe('EC2 instance type table', () => {
  it('has unique types, all with a docs.aws.amazon.com URL', () => {
    expect(new Set(INSTANCE_TYPES.map((t) => t.type)).size).toBe(INSTANCE_TYPES.length)
    for (const t of INSTANCE_TYPES) {
      expect(t.docUrl).toMatch(/^https:\/\/docs\.aws\.amazon\.com\//)
      expect(t.type).toBe(`${t.family}.${t.size}`)
      expect(t.vcpu).toBeGreaterThan(0)
      expect(t.memoryGiB).toBeGreaterThan(0)
      expect(t.burstGbps).toBeGreaterThanOrEqual(t.baselineGbps)
      expect(t.maxEnis).toBeGreaterThanOrEqual(2)
      expect(t.ipv4PerEni).toBeGreaterThanOrEqual(2)
    }
    for (const url of Object.values(INSTANCE_TYPE_DOC_URLS))
      expect(url).toMatch(/^https:\/\/docs\.aws\.amazon\.com\//)
  })

  it('matches rows read from the AWS Instance Types guide (2026-12-16)', () => {
    expect(getInstanceType('t3.micro')).toMatchObject({
      vcpu: 2,
      memoryGiB: 1,
      baselineGbps: 0.064,
      burstGbps: 5,
      maxEnis: 2,
      ipv4PerEni: 2,
      arch: 'x86_64',
    })
    expect(getInstanceType('m5.large')).toMatchObject({
      vcpu: 2,
      memoryGiB: 8,
      maxEnis: 3,
      ipv4PerEni: 10,
    })
    expect(getInstanceType('m7g.4xlarge')).toMatchObject({
      vcpu: 16,
      memoryGiB: 64,
      maxEnis: 8,
      ipv4PerEni: 30,
      arch: 'arm64',
    })
    expect(getInstanceType('r6i.xlarge')).toMatchObject({ vcpu: 4, memoryGiB: 32 })
    expect(maxPrivateIpv4(getInstanceType('t3.micro') as never)).toBe(4)
  })

  it('offers every table row in the EC2 and Auto Scaling forms', () => {
    for (const id of ['ec2', 'auto-scaling-group']) {
      const field = getComponent(id)?.settings.find((s) => s.key === 'instanceType')
      expect(field?.kind).toBe('select')
      if (field?.kind === 'select') expect(field.options).toHaveLength(INSTANCE_TYPES.length)
      expect(getInstanceType(String(defaultConfigOf(id).instanceType))).toBeDefined()
    }
  })
})
