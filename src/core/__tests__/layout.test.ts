import { beforeEach, describe, expect, it } from 'vitest'
import { clearComponents, registerComponents } from '../catalog/registry'
import { designBuilder } from '../design/builder'
import { checkIntegrity } from '../design/design'
import { testComponents } from './fixtures'

beforeEach(() => {
  clearComponents()
  registerComponents(testComponents)
})

describe('designBuilder + autoLayout', () => {
  it('builds a structurally valid design whose children sit inside their containers', () => {
    const b = designBuilder('t')
    const r = b.node('region', { id: 'r' })
    const v = b.node('vpc', { id: 'v', parent: r })
    const s1 = b.node('subnet', { id: 's1', parent: v })
    const s2 = b.node('subnet', { id: 's2', parent: v })
    b.node('ec2', { id: 'i', parent: s1 })
    b.edge(s1, s2)
    const d = b.build()
    expect(checkIntegrity(d)).toEqual([])
    const get = (id: string) => d.nodes.find((n) => n.id === id)!
    for (const kid of d.nodes.filter((n) => n.parentId)) {
      const parent = get(kid.parentId!)
      const size = kid.size ?? { width: 160, height: 72 }
      expect(kid.position.x).toBeGreaterThanOrEqual(0)
      expect(kid.position.y).toBeGreaterThanOrEqual(0)
      expect(kid.position.x + size.width).toBeLessThanOrEqual(parent.size!.width)
      expect(kid.position.y + size.height).toBeLessThanOrEqual(parent.size!.height)
    }
  })
  it('does not overlap siblings', () => {
    const b = designBuilder('t')
    const v = b.node('vpc', { id: 'v' })
    for (let i = 0; i < 4; i++) b.node('subnet', { parent: v })
    const subs = b.build().nodes.filter((n) => n.type === 'subnet')
    for (const a of subs)
      for (const c of subs) {
        if (a === c) continue
        const overlapX =
          a.position.x < c.position.x + c.size!.width && c.position.x < a.position.x + a.size!.width
        const overlapY =
          a.position.y < c.position.y + c.size!.height &&
          c.position.y < a.position.y + a.size!.height
        expect(overlapX && overlapY).toBe(false)
      }
  })
})
