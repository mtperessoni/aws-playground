import '@/core/bootstrap'
import { describe, expect, it } from 'vitest'
import { getComponent, searchComponents } from '@/core/catalog/registry'
import components, { defaultConfigOf } from './components'
import { CONTAINER_IDS, CTR } from './ids'

describe('containers module registration (bootstrap discovery)', () => {
  it('registers the five components with unique ids', () => {
    expect(components.map((c) => c.id).sort()).toEqual([...CONTAINER_IDS].sort())
    for (const id of CONTAINER_IDS) expect(getComponent(id), id).toBeDefined()
  })

  it('uses kebab-case ids, the containers category, icon key = id and the next phase', () => {
    for (const c of components) {
      expect(c.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      expect(c.category).toBe('containers')
      expect(c.icon).toBe(c.id)
      expect(c.phase).toBe('next')
      expect(c.summary.length).toBeGreaterThan(20)
      expect(c.aliases.length).toBeGreaterThan(0)
    }
  })

  it('draws the two clusters as containers and the rest as nodes', () => {
    expect(getComponent(CTR.eksCluster)?.container).toBe(true)
    expect(getComponent(CTR.ecsCluster)?.container).toBe(true)
    for (const id of [CTR.nodeGroup, CTR.fargateProfile, CTR.ecsService])
      expect(getComponent(id)?.container, id).toBe(false)
  })

  it('finds the components by the words learners use', () => {
    const find = (q: string) => searchComponents(q).map((c) => c.id)
    expect(find('kubernetes')).toContain('eks-cluster')
    expect(find('fargate')).toContain('fargate-profile')
    expect(find('node group')).toContain('eks-node-group')
    expect(find('ecs')).toEqual(expect.arrayContaining(['ecs-cluster', 'ecs-service']))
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

      it('rejects a value outside its schema and keeps unknown keys', () => {
        const bad = { ...c.defaultConfig, [Object.keys(c.defaultConfig)[0] as string]: { nope: 1 } }
        expect(c.configSchema.safeParse(bad).success).toBe(false)
        expect(c.configSchema.safeParse({ ...c.defaultConfig, futureKey: 1 }).success).toBe(true)
      })
    })
  }

  it('node group sizes: desired size sits between minimum and maximum', () => {
    const schema = getComponent(CTR.nodeGroup)?.configSchema
    const base = defaultConfigOf(CTR.nodeGroup)
    expect(schema?.safeParse({ ...base, minSize: 3, desiredSize: 2 }).success).toBe(false)
    expect(schema?.safeParse({ ...base, maxSize: 1, desiredSize: 2 }).success).toBe(false)
    expect(schema?.safeParse({ ...base, minSize: 2, desiredSize: 2, maxSize: 2 }).success).toBe(
      true,
    )
  })

  it('ECS service: with scaling on the desired count sits between minimum and maximum', () => {
    const schema = getComponent(CTR.ecsService)?.configSchema
    const base = defaultConfigOf(CTR.ecsService)
    expect(schema?.safeParse({ ...base, desiredCount: 20 }).success).toBe(false)
    expect(schema?.safeParse({ ...base, desiredCount: 20, scalingMetric: 'none' }).success).toBe(
      true,
    )
  })

  it('ECS cluster: desired instances sit between minimum and maximum', () => {
    const schema = getComponent(CTR.ecsCluster)?.configSchema
    const base = defaultConfigOf(CTR.ecsCluster)
    expect(schema?.safeParse({ ...base, ec2DesiredSize: 9 }).success).toBe(false)
  })

  it('subnet lists accept an array of ids or comma separated text', () => {
    for (const id of [
      CTR.eksCluster,
      CTR.nodeGroup,
      CTR.fargateProfile,
      CTR.ecsCluster,
      CTR.ecsService,
    ]) {
      const schema = getComponent(id)?.configSchema
      const base = defaultConfigOf(id)
      expect(schema?.safeParse({ ...base, subnetIds: ['a', 'b'] }).success, id).toBe(true)
      expect(schema?.safeParse({ ...base, subnetIds: 'a, b' }).success, id).toBe(true)
    }
  })

  it('defaults: Fargate service, awsvpc, controller on, nodes On-Demand m5.large', () => {
    expect(defaultConfigOf(CTR.ecsService)).toMatchObject({
      launchType: 'FARGATE',
      networkMode: 'awsvpc',
    })
    expect(defaultConfigOf(CTR.eksCluster).loadBalancerController).toBe(true)
    expect(defaultConfigOf(CTR.nodeGroup)).toMatchObject({
      instanceType: 'm5.large',
      capacityType: 'on-demand',
    })
  })
})
