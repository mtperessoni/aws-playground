import '@/core/bootstrap'
import { describe, expect, it } from 'vitest'
import { getComponent } from '@/core/catalog/registry'
import { checkIntegrity } from '@/core/design/design'
import { evaluateDesign } from '@/core/rules/engine'
import examples from './examples'
import { CONTAINER_IDS } from './ids'

describe('"Try it" examples', () => {
  it('has an example for every container component', () => {
    for (const id of CONTAINER_IDS)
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

    it('has no finding at all under every registered rule', () => {
      const found = evaluateDesign(example.build())
      expect(found.map((f) => `${f.ruleId}: ${f.what.fallback}`)).toEqual([])
    })
  })
})
