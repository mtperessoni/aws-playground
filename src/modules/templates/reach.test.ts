import { describe, expect, it } from 'vitest'
import { canReach } from '@/modules/network/reachability'
import { isAgentId } from '@/modules/observability/ids'
import { allTemplates } from './testkit'

/**
 * Beyond the rule set: the wiring a template draws has to work as a network. Every traffic edge
 * between the internet and a VPC resource, or between two VPC resources, must be reachable on the
 * port its config names, through the route tables and security groups the template contains.
 */
describe('REQ-006.3 the network of every template carries its traffic edges', () => {
  it.each(allTemplates.map((t) => [t.id, t] as const))('%s', (_id, t) => {
    const design = t.build()
    const byId = new Map(design.nodes.map((n) => [n.id, n]))
    const inVpc = (id: string) => {
      let n = byId.get(id)
      while (n) {
        if (n.type === 'vpc') return true
        n = n.parentId ? byId.get(n.parentId) : undefined
      }
      return false
    }
    const problems: string[] = []
    let checked = 0
    for (const e of design.edges) {
      if (e.type !== 'traffic') continue
      const from = byId.get(e.source)
      const to = byId.get(e.target)
      if (!from || !to) continue
      // An agent's "installed on" edge says where it runs; it is not a network path.
      if (isAgentId(from.type)) continue
      if (!inVpc(to.id) || (from.type !== 'clients' && !inVpc(from.id))) continue
      const port = typeof e.config.port === 'number' ? e.config.port : undefined
      const result = canReach(design, from.id, to.id, port ? { port, protocol: 'tcp' } : undefined)
      checked++
      if (!result.reachable)
        problems.push(
          `${from.name} -> ${to.name}${port ? `:${port}` : ''}: ${result.blockedAt?.note?.fallback}`,
        )
    }
    expect(problems).toEqual([])
    // Only the templates with a VPC have edges to check: the others are serverless or global.
    expect(checked).toBe({ 'single-ec2': 1, 'ha-web': 3 }[t.id] ?? 0)
  })
})

describe('REQ-006.3 the reachability check can fail', () => {
  it('a security group that drops the port makes the single EC2 edge unreachable', () => {
    const design = structuredClone(allTemplates[0]?.build() ?? ({} as never))
    const sg = design.nodes.find((n) => n.id === 'sg-web')
    if (sg) sg.config = { ...sg.config, inbound: [] }
    expect(canReach(design, 'users', 'web', { port: 443, protocol: 'tcp' }).reachable).toBe(false)
  })
})
