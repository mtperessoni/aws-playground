import { describe, expect, it } from 'vitest'
import { absolutePosition, checkIntegrity, indexDesign } from '../design/design'
import { node, sampleDesign } from './fixtures'

describe('design index', () => {
  it('answers parent, ancestor and descendant questions', () => {
    const idx = indexDesign(sampleDesign())
    expect(idx.parent('i')?.id).toBe('s')
    expect(idx.ancestorOfType('i', 'vpc')?.id).toBe('v')
    expect(
      idx
        .descendants('v')
        .map((n) => n.id)
        .sort(),
    ).toEqual(['i', 's'])
    expect(idx.nodesOfType('subnet')).toHaveLength(1)
  })
  it('memoises per design identity', () => {
    const d = sampleDesign()
    expect(indexDesign(d)).toBe(indexDesign(d))
  })
  it('sums parent offsets into an absolute position', () => {
    expect(absolutePosition(sampleDesign(), 'i')).toEqual({ x: 40, y: 40 })
  })
})

describe('integrity', () => {
  it('accepts a sound design', () => expect(checkIntegrity(sampleDesign())).toEqual([]))
  it('reports duplicate ids, missing parents, cycles and dangling edges', () => {
    const d = sampleDesign()
    d.nodes.push(
      node('i', 'ec2', 's'),
      node('x', 'ec2', 'ghost'),
      node('a', 'vpc', 'b'),
      node('b', 'vpc', 'a'),
    )
    d.edges.push({ id: 'e', source: 'i', target: 'nope', type: 'traffic', config: {} })
    const codes = checkIntegrity(d).map((i) => i.code)
    expect(codes).toEqual(
      expect.arrayContaining([
        'duplicate-node-id',
        'missing-parent',
        'parent-cycle',
        'dangling-edge',
      ]),
    )
  })
})
