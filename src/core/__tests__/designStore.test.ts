import { beforeEach, describe, expect, it } from 'vitest'
import { createDesign } from '../design/design'
import { HISTORY_LIMIT, redo, undo, useDesignStore } from '../store/designStore'
import { node } from './fixtures'

beforeEach(() => useDesignStore.getState().load(createDesign()))

describe('design store', () => {
  it('turns each commit into one undo step and tracks dirty', () => {
    const s = useDesignStore.getState()
    expect(s.dirty).toBe(false)
    s.commit((d) => void d.nodes.push(node('a', 'ec2')))
    expect(useDesignStore.getState().dirty).toBe(true)
    undo()
    expect(useDesignStore.getState().design.nodes).toHaveLength(0)
    redo()
    expect(useDesignStore.getState().design.nodes).toHaveLength(1)
  })

  it('undoes 100 actions back to the initial state (REQ-001.8)', () => {
    expect(HISTORY_LIMIT).toBeGreaterThanOrEqual(100)
    const initial = useDesignStore.getState().design
    for (let i = 0; i < 100; i++) {
      useDesignStore.getState().commit((d) => void d.nodes.push(node(`n${i}`, 'ec2')))
    }
    expect(useDesignStore.getState().design.nodes).toHaveLength(100)
    for (let i = 0; i < 100; i++) undo()
    expect(useDesignStore.getState().design.nodes).toEqual(initial.nodes)
  })

  it('loading a design clears history', () => {
    useDesignStore.getState().commit((d) => void d.nodes.push(node('a', 'ec2')))
    useDesignStore.getState().load(createDesign('Other'))
    undo()
    expect(useDesignStore.getState().design.name).toBe('Other')
  })

  it('ignores a commit that changes nothing', () => {
    useDesignStore.getState().commit(() => {})
    expect(useDesignStore.getState().dirty).toBe(false)
  })
})
