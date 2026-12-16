/**
 * Cross-module check, meant to run once the modules are merged: every "Try it" example of every
 * module builds a design with zero blocking findings and uses only registered components.
 *
 * It is skipped while the network module (`vpc`) is not registered, because the services examples
 * stand on its Region, VPC, AZ and subnet components.
 */
import '@/core/bootstrap'
import { describe, expect, it } from 'vitest'
import { getComponent } from '@/core/catalog/registry'
import type { Design } from '@/core/design/schema'
import { evaluateDesign } from '@/core/rules/engine'

interface ExampleLike {
  componentId: string
  title: string
  build(): Design
}

const files = import.meta.glob<{ default: ExampleLike[] }>('/src/modules/*/examples.ts', {
  eager: true,
})

const all = Object.entries(files).flatMap(([path, m]) =>
  m.default.map((example) => ({ path, example })),
)

describe.skipIf(!getComponent('vpc'))('Try it examples of every module', () => {
  it('finds at least one examples.ts', () => {
    expect(all.length).toBeGreaterThan(0)
  })

  it.each(all.map((x) => [`${x.path} :: ${x.example.componentId}`, x.example] as const))(
    '%s builds a valid design',
    (_name, example) => {
      const design = example.build()
      for (const node of design.nodes)
        expect(getComponent(node.type), `${node.type} is registered`).toBeDefined()
      const blocking = evaluateDesign(design).filter((f) => f.severity === 'block')
      expect(
        blocking.map((f) => `${f.ruleId}: ${f.what.fallback}`),
        `blocking findings in "${example.title}"`,
      ).toEqual([])
    },
  )
})
