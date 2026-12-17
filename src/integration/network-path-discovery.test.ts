/**
 * REQ-003.21 with nothing but the bootstrap loaded: the hint must ask for the listener port the
 * run uses even when no code has registered the simulation models yet (the rule does it itself).
 * Kept in its own file so no other test registers the models first.
 */
import '@/core/bootstrap'
import { describe, expect, it } from 'vitest'
import { designBuilder } from '@/core/design/builder'
import { evaluateDesign } from '@/core/rules/engine'
import { getSimModel } from '@/core/sim/registry'
import { EDGE_TYPE } from '@/modules/network/model'

describe('REQ-003.21 the hint without a prior run', () => {
  it('flags an ALB whose group opens port 80 while its listener is on 443', () => {
    const b = designBuilder('port only')
    const region = b.node('region', { name: 'us-east-1' })
    const vpc = b.node('vpc', { parent: region, config: { cidr: '10.0.0.0/16' } })
    const igw = b.node('internet-gateway', { parent: vpc })
    const az = b.node('az', { parent: vpc, config: { zone: 'a' } })
    const sub = b.node('subnet', { parent: az, config: { cidr: '10.0.1.0/24' } })
    const routes = b.node('route-table', {
      parent: vpc,
      config: {
        main: false,
        routes: [
          { destination: 'local', target: 'local' },
          { destination: '0.0.0.0/0', target: igw },
        ],
      },
    })
    b.edge(sub, routes, { type: EDGE_TYPE.association })
    const alb = b.node('alb', {
      parent: vpc,
      name: 'web-alb',
      config: { scheme: 'internet-facing', subnetIds: [sub] },
    })
    const sg = b.node('security-group', {
      parent: vpc,
      config: { inbound: [{ protocol: 'tcp', fromPort: 80, toPort: 80, cidr: '0.0.0.0/0' }] },
    })
    b.edge(alb, sg, { type: EDGE_TYPE.securityGroup })
    const zone = b.node('route53', { name: 'Route 53' })
    b.edge(b.node('clients', {}), zone)
    const edge = b.edge(zone, alb)
    // Nothing registered the models yet: the rule has to.
    expect(getSimModel('alb')).toBeUndefined()
    const hint = evaluateDesign(b.build()).find(
      (f) => f.ruleId === 'svc.conn.network-path' && f.edgeIds.includes(edge),
    )
    expect(hint?.why?.fallback).toContain('port 443')
  })
})
