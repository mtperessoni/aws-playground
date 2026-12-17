import '@/core/bootstrap'
import { describe, expect, it } from 'vitest'
import { designBuilder } from '@/core/design/builder'
import type { Finding } from '@/core/rules/types'
import { buildFlowEdges, type EdgeCache, edgeIssues } from './mapping'

function finding(over: Partial<Finding>): Finding {
  return {
    key: over.key ?? Math.random().toString(36),
    ruleId: 'svc.conn.network-path',
    severity: 'warn',
    nodeIds: ['alb', 'zone'],
    edgeIds: ['e1'],
    what: {
      key: 'w',
      fallback: 'Requests from {{from}} are stopped',
      params: { from: 'Route 53' },
    },
    why: { key: 'y', fallback: 'No security group is drawn.' },
    docUrl: 'https://docs.aws.amazon.com/',
    assumed: false,
    ...over,
  }
}

function twoNodes() {
  const b = designBuilder('edge issues')
  const zone = b.node('route53', { id: 'zone' })
  const alb = b.node('alb', { id: 'alb' })
  b.edge(zone, alb, { id: 'e1' })
  return b.build()
}

describe('REQ-003.21 the reason a connection fails, for the canvas', () => {
  it('takes the first finding of each edge, in words, and the node to show', () => {
    const issues = edgeIssues([
      finding({ severity: 'block', what: { key: 'b', fallback: 'Refused' }, nodeIds: ['zone'] }),
      finding({}),
      finding({ severity: 'advice', edgeIds: ['e2'] }),
    ])
    expect(issues.get('e1')).toEqual({
      tone: 'fail',
      text: 'Refused',
      detail: 'No security group is drawn.',
      focusNodeId: 'zone',
    })
    // Best-practice advice is not a problem of the edge.
    expect(issues.has('e2')).toBe(false)
    expect(edgeIssues([finding({})]).get('e1')).toEqual({
      tone: 'warn',
      text: 'Requests from Route 53 are stopped',
      detail: 'No security group is drawn.',
      focusNodeId: 'alb',
    })
  })

  it('puts the issue on the edge, and a blocked hop of a run outranks the finding', () => {
    const design = twoNodes()
    const issues = edgeIssues([finding({})])
    const base = { design, selected: new Set<string>(), validation: new Map(), virtualEdges: [] }
    const cache: EdgeCache = new Map()
    const [plain] = buildFlowEdges({ ...base, overlay: {} }, cache)
    expect(plain?.data?.issue).toBeUndefined()
    const [hinted] = buildFlowEdges({ ...base, overlay: {}, issues }, cache)
    expect(hinted?.data?.issue).toMatchObject({ tone: 'warn', focusNodeId: 'alb' })
    const overlay = {
      e1: { issue: { text: 'Blocked by the security group', detail: 'why', focusNodeId: 'alb' } },
    }
    const [run] = buildFlowEdges({ ...base, overlay, issues }, cache)
    expect(run?.data?.issue).toEqual({
      tone: 'fail',
      text: 'Blocked by the security group',
      detail: 'why',
      focusNodeId: 'alb',
    })
  })

  it('"show me" goes to the node the finding names, else to the edge target', () => {
    const design = twoNodes()
    expect(edgeIssues([finding({ nodeIds: ['zone', 'alb'] })], design).get('e1')?.focusNodeId).toBe(
      'alb',
    )
    expect(
      edgeIssues([finding({ nodeIds: ['zone', 'alb'], focusNodeId: 'zone' })], design).get('e1')
        ?.focusNodeId,
    ).toBe('zone')
  })

  it('drops the issue once the design is fixed (no stale edge from the cache)', () => {
    const design = twoNodes()
    const base = { design, selected: new Set<string>(), validation: new Map(), virtualEdges: [] }
    const cache: EdgeCache = new Map()
    const [before] = buildFlowEdges(
      { ...base, overlay: {}, issues: edgeIssues([finding({})]) },
      cache,
    )
    expect(before?.data?.issue).toBeDefined()
    const [after] = buildFlowEdges({ ...base, overlay: {}, issues: edgeIssues([]) }, cache)
    expect(after?.data?.issue).toBeUndefined()
  })
})
