import '@/core/bootstrap'
import { beforeAll, describe, expect, it } from 'vitest'
import { getComponent } from '@/core/catalog/registry'
import { checkIntegrity } from '@/core/design/design'
import { evaluateDesign } from '@/core/rules/engine'
import examples from './examples'
import { SERVICE_IDS } from './ids'
import rules from './rules'
import { registerStandIns, stubNetworkFacts } from './testing'

beforeAll(() => {
  registerStandIns()
  stubNetworkFacts()
})

describe('"Try it" examples', () => {
  it('has at least one example for every service', () => {
    for (const id of SERVICE_IDS)
      expect(
        examples.some((e) => e.componentId === id),
        id,
      ).toBe(true)
  })

  describe.each(examples.map((e) => [e.componentId, e] as const))('%s', (_id, example) => {
    it('builds a structurally sound design that uses its own component', () => {
      const design = example.build()
      expect(checkIntegrity(design)).toEqual([])
      expect(design.nodes.some((n) => n.type === example.componentId)).toBe(true)
      expect(example.title.length).toBeGreaterThan(10)
    })

    it('only uses registered components', () => {
      for (const n of example.build().nodes) expect(getComponent(n.type), n.type).toBeDefined()
    })

    it('has no blocking finding under the services rules', () => {
      const found = evaluateDesign(example.build(), rules)
      expect(found.filter((f) => f.severity === 'block').map((f) => f.key)).toEqual([])
    })
  })
})
