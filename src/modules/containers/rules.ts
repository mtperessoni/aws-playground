import type { Rule, Violation } from '@/core/rules/types'
import { ex, labelOf, nameOf, vpcOf } from '@/modules/services/topology'
import { isContainerId, NETWORK_CONTAINERS } from './ids'
import { AWS } from './kit'
import ecsRules from './rulesEcs'
import eksRules from './rulesEks'
import lbRules from './rulesLb'

/**
 * Rules of the containers module (PRD-007). Ids are `ctr.<area>.<rule>`:
 *  - `ctr.eks.*`: clusters, node groups, Fargate profiles, pod addresses (REQ-007.1 to .3)
 *  - `ctr.lb.*`: load balancers the AWS Load Balancer Controller creates (REQ-007.4)
 *  - `ctr.ecs.*`: ECS clusters and services (REQ-007.5)
 *  - `ctr.conn.*`: what may be drawn to and from these components
 * The connection pairs themselves are in `connections.ts` and judged by the services module's
 * default-deny matrix (docs/adr/0005-connection-matrix.md).
 */

/** An edge needs a listed pair, and capacity components and the network's boxes take no traffic edge. */
const edgePair: Rule = {
  id: 'ctr.conn.pair',
  title: 'Container components connect only to the pairs AWS supports',
  severity: 'block',
  docUrl: `${AWS}/vpc/latest/userguide/how-it-works.html`,
  req: 'REQ-007.4',
  lesson: { lessonId: 'compare-eks-ecs' },
  evaluate({ design, index }) {
    const out: Violation[] = []
    for (const e of design.edges) {
      const a = index.node(e.source)
      const b = index.node(e.target)
      if (!a || !b) continue
      const aMine = isContainerId(a.type)
      const bMine = isContainerId(b.type)
      if (!aMine && !bMine) continue
      // Both ends ours, or one end a Region, AZ, VPC or subnet: no integration exists.
      const bothMine = aMine && bMine
      const toBox =
        (aMine && NETWORK_CONTAINERS.has(b.type)) || (bMine && NETWORK_CONTAINERS.has(a.type))
      if (!bothMine && !toBox) continue
      out.push({
        nodeIds: [a.id, b.id],
        edgeIds: [e.id],
        discriminator: `${a.type}>${b.type}`,
        what: ex(
          'ctr.conn.pair.what',
          '{{from}} ({{fromId}}) cannot connect to {{to}} ({{toId}}): AWS has no integration for this pair.',
          { from: labelOf(a.type), fromId: a.type, to: labelOf(b.type), toId: b.type },
        ),
        why: ex(
          'ctr.conn.pair.why',
          bothMine
            ? 'Node groups and Fargate profiles are capacity, and clusters and services do not call each other through the playground: draw the call from the cluster or the service to the AWS service it uses, or place the node group inside the cluster.'
            : 'A line shows traffic between two components. A Region, Availability Zone, VPC or subnet is a boundary, not a destination: place the component inside it instead.',
        ),
      })
    }
    return out
  },
}

/** A load balancer and the pods or tasks behind it share a VPC (peering aside, which the playground does not route to). */
const sameVpc: Rule = {
  id: 'ctr.conn.same-vpc',
  title: 'A load balancer and its container targets are in one VPC',
  severity: 'warn',
  docUrl: `${AWS}/elasticloadbalancing/latest/application/load-balancer-target-groups.html`,
  req: 'REQ-007.4',
  lesson: { lessonId: 'ecs-service', section: 'common-mistakes' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const e of ctx.design.edges) {
      const a = ctx.index.node(e.source)
      const b = ctx.index.node(e.target)
      if (!a || !b || (a.type !== 'alb' && a.type !== 'nlb')) continue
      if (b.type !== 'eks-cluster' && b.type !== 'ecs-service') continue
      const va = vpcOf(ctx, a)
      const vb = vpcOf(ctx, b)
      if (!va || !vb || va.id === vb.id) continue
      out.push({
        nodeIds: [a.id, b.id],
        edgeIds: [e.id],
        what: ex(
          'ctr.conn.same-vpc.what',
          '{{lb}} is in {{va}} but its targets {{target}} are in {{vb}}.',
          { lb: nameOf(a), va: nameOf(va), target: nameOf(b), vb: nameOf(vb) },
        ),
        why: ex(
          'ctr.conn.same-vpc.why',
          'A load balancer registers targets by instance or by IP address of its own VPC. Targets in another VPC need peering and IP targets, which the playground does not route.',
        ),
      })
    }
    return out
  },
}

const rules: Rule[] = [...eksRules, ...lbRules, ...ecsRules, edgePair, sameVpc]

export default rules
