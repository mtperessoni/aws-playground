/**
 * Test support for the observability module (not discovered by bootstrap: the file name is not a
 * convention). Builds on the network module's `baseNetwork`: a VPC with a public subnet (ALB, NAT
 * gateway `nat-a`) and a private subnet `priv-a` holding the instance `web`, routed through the NAT
 * gateway.
 */
import '@/core/bootstrap'
import type { Design } from '@/core/design/schema'
import type { JsonObject } from '@/core/json'
import { evaluateDesign } from '@/core/rules/engine'
import type { Finding } from '@/core/rules/types'
import { addEdge, addNode, baseNetwork, edit, setConfig } from '@/modules/network/testkit'

export { addEdge, addNode, baseNetwork, edit, setConfig }

/** The private subnet's route table loses its default route: no way out. */
export function withoutNat(d: Design): Design {
  return edit(d, (x) =>
    setConfig(x, 'rt-private', { routes: [{ destination: 'local', target: 'local' }] }),
  )
}

/** Attach an agent of `type` to a host with an edge; optionally also a backend. */
export function withAgent(
  d: Design,
  type: string,
  hostId = 'web',
  config: JsonObject = {},
  opts: { id?: string; parent?: string | null; backend?: JsonObject | false } = {},
): Design {
  const id = opts.id ?? 'agent'
  return edit(d, (x) => {
    addNode(x, id, type, opts.parent === undefined ? 'priv-a' : opts.parent, config)
    addEdge(x, `e-${id}-host`, id, hostId, 'traffic')
    if (opts.backend) {
      addNode(x, `backend-${id}`, 'backend', null, opts.backend)
      addEdge(x, `e-${id}-backend`, id, `backend-${id}`, 'traffic')
    }
  })
}

/** An interface endpoint in the private subnet whose security group lets the VPC in on 443. */
export function withInterfaceEndpoint(d: Design, service: string, id = `vpce-${service}`): Design {
  return edit(d, (x) => {
    if (!x.nodes.some((n) => n.id === 'sg-endpoints'))
      addNode(x, 'sg-endpoints', 'security-group', 'vpc', {
        inbound: [{ protocol: 'tcp', fromPort: 443, toPort: 443, cidr: '10.0.0.0/16' }],
        outbound: [],
      })
    addNode(x, id, 'vpc-endpoint', 'priv-a', { type: 'interface', service, privateDns: true })
    addEdge(x, `e-${id}-sg`, id, 'sg-endpoints', 'security-group')
  })
}

export function findings(d: Design, ruleIdPrefix: string): Finding[] {
  return evaluateDesign(d).filter((f) => f.ruleId.startsWith(ruleIdPrefix))
}
