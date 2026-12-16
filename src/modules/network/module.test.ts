import { describe, expect, it } from 'vitest'
import '@/core/bootstrap'
import {
  clearComponents,
  getComponent,
  listComponents,
  registerComponents,
} from '@/core/catalog/registry'
import { designBuilder } from '@/core/design/builder'
import { canReach, isPublicSubnet } from '@/core/reachability'
import { evaluateDesign } from '@/core/rules/engine'
import { listRules } from '@/core/rules/registry'
import components from './components'
import { NETWORK_IDS } from './config'
import examples from './examples'
import rules from './rules'
import { registerNetwork } from './testkit'

const IDS = [
  'region',
  'az',
  'vpc',
  'subnet',
  'route-table',
  'internet-gateway',
  'nat-gateway',
  'security-group',
  'vpc-endpoint',
  'vpc-peering',
]

describe('the network module plugs into the app', () => {
  it('registers all ten components through core/bootstrap, once each', () => {
    expect([...NETWORK_IDS].sort()).toEqual([...IDS].sort())
    for (const id of IDS) {
      expect(
        listComponents().filter((c) => c.id === id),
        id,
      ).toHaveLength(1)
      expect(getComponent(id)?.category, id).toBe('network')
    }
    expect(new Set(components.map((c) => c.id)).size).toBe(components.length)
  })

  it('registers its rules through core/bootstrap with unique ids', () => {
    const ids = listRules().map((r) => r.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const r of rules) expect(ids).toContain(r.id)
  })

  it('registers the real reachability facts through core/bootstrap', () => {
    const d = designBuilder('t').build()
    expect(canReach(d, 'a', 'b').reachable).toBe(false)
    expect(canReach(d, 'a', 'b').blockedAt?.note?.key).toBe('net.reach.missing')
    expect(isPublicSubnet(d, 'nope')).toBe(false)
  })

  it('every component has the fields the catalog needs', () => {
    for (const c of components) {
      expect(c.label.length, c.id).toBeGreaterThan(2)
      expect(c.summary.length, c.id).toBeGreaterThan(20)
      expect(c.aliases.length, c.id).toBeGreaterThan(0)
      expect(c.icon, c.id).toBe(c.id)
      expect(c.id, c.id).toMatch(/^[a-z]+(-[a-z]+)*$/)
      expect(c.configSchema.safeParse(c.defaultConfig).success, c.id).toBe(true)
      expect(c.defaultSize.width, c.id).toBeGreaterThan(0)
      for (const f of c.settings) expect(f.key in c.defaultConfig, `${c.id}.${f.key}`).toBe(true)
    }
    expect(
      components
        .filter((c) => c.container)
        .map((c) => c.id)
        .sort(),
    ).toEqual(['az', 'region', 'subnet', 'vpc'])
  })

  it('rejects config of the wrong shape and accepts extra keys', () => {
    const vpc = getComponent('vpc')
    expect(
      vpc?.configSchema.safeParse({ cidr: 5, enableDnsSupport: true, enableDnsHostnames: true })
        .success,
    ).toBe(false)
    expect(
      vpc?.configSchema.safeParse({
        cidr: '10.0.0.0/16',
        enableDnsSupport: true,
        enableDnsHostnames: true,
        extra: 1,
      }).success,
    ).toBe(true)
    expect(
      getComponent('nat-gateway')?.configSchema.safeParse({ mode: 'global', elasticIp: true })
        .success,
    ).toBe(false)
  })

  it('the palette finds components by alias', () => {
    registerNetwork()
    clearComponents()
    registerComponents(components)
    expect(
      listComponents()
        .filter((c) => c.aliases.includes('igw'))
        .map((c) => c.id),
    ).toEqual(['internet-gateway'])
  })
})

describe('examples: one minimal valid design per component', () => {
  it('has an example for each of the ten components', () => {
    expect(examples.map((e) => e.componentId).sort()).toEqual([...IDS].sort())
    for (const e of examples) expect(e.title.length, e.componentId).toBeGreaterThan(5)
  })

  it.each(examples.map((e) => [e.componentId, e] as const))(
    '%s builds a design with no findings that contains the component',
    (id, example) => {
      registerNetwork()
      const d = example.build()
      expect(d.nodes.some((n) => n.type === id)).toBe(true)
      expect(evaluateDesign(d)).toEqual([])
      for (const n of d.nodes)
        expect(n.size !== undefined || !getComponent(n.type)?.container).toBe(true)
    },
  )
})
