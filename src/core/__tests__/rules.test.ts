import { beforeEach, describe, expect, it } from 'vitest'
import { clearComponents, registerComponents } from '../catalog/registry'
import { evaluateChange, evaluateDesign } from '../rules/engine'
import { proposePlacement } from '../rules/proposals'
import { clearRules, registerRules } from '../rules/registry'
import { ec2InSubnet, sampleDesign, testComponents } from './fixtures'

beforeEach(() => {
  clearComponents()
  clearRules()
  registerComponents(testComponents)
  registerRules([ec2InSubnet])
})

describe('rules engine', () => {
  it('finds nothing in a valid design', () => expect(evaluateDesign(sampleDesign())).toEqual([]))

  it('refuses a placement that introduces a blocking finding, with the explanation', () => {
    const verdict = proposePlacement(sampleDesign(), { type: 'ec2', parentId: 'v' })
    expect(verdict.allowed).toBe(false)
    expect(verdict.blocking[0]?.what.fallback).toBe('EC2 must be launched in a subnet')
    expect(verdict.blocking[0]?.docUrl).toMatch(/^https:\/\/docs\.aws\.amazon\.com\//)
  })

  it('allows a valid placement', () => {
    expect(proposePlacement(sampleDesign(), { type: 'ec2', parentId: 's' }).allowed).toBe(true)
  })

  it('does not refuse edits to a design that already has violations, only new ones', () => {
    const bad = sampleDesign()
    bad.nodes[3] = { ...bad.nodes[3]!, parentId: 'v' }
    const renamed = {
      ...bad,
      nodes: bad.nodes.map((n) => (n.id === 'i' ? { ...n, name: 'web' } : n)),
    }
    expect(evaluateDesign(bad)).toHaveLength(1)
    expect(evaluateChange(bad, renamed).allowed).toBe(true)
  })

  it('reports findings a change resolves', () => {
    const bad = sampleDesign()
    bad.nodes[3] = { ...bad.nodes[3]!, parentId: 'v' }
    expect(evaluateChange(bad, sampleDesign()).resolved).toHaveLength(1)
  })
})
