import { indexDesign } from '@/core/design/design'
import type { Design, DesignNode } from '@/core/design/schema'
import type { RuleContext } from '@/core/rules/types'
import { flag, nameOf, num, selectSubnets, str } from './topology'

/**
 * Where a component that is not drawn inside one subnet actually runs, as a short line for the
 * canvas card. A component that spans subnets (Auto Scaling group, load balancer, VPC-attached
 * Lambda) is drawn on the VPC because it cannot sit inside two boxes at once; without this line a
 * learner reads "the EC2 instances are outside any subnet". The same holds for what a node drawn in
 * one subnet also uses elsewhere: the Multi-AZ standby of RDS, the subnet group of an ElastiCache
 * cluster whose nodes spread over it.
 *
 * The subnets come from `selectSubnets`, so the line shows the automatic choice too when the
 * learner listed none. Returns undefined when there is nothing beyond what the drawing shows.
 */
export function subnetPlacement(ctx: RuleContext, node: DesignNode): string | undefined {
  switch (node.type) {
    case 'auto-scaling-group':
      return spanning(ctx, node, false)
    case 'alb':
    case 'nlb':
      return spanning(ctx, node, str(node.config, 'scheme', 'internet-facing') !== 'internal')
    case 'lambda':
      // Only a function attached to the VPC has network interfaces in its subnets.
      return ctx.index.parent(node.id)?.type === 'vpc' ? spanning(ctx, node, false) : undefined
    case 'rds':
      return rdsStandby(ctx, node)
    case 'elasticache':
      return cacheNodes(ctx, node)
    default:
      return undefined
  }
}

/** `subnetPlacement` for every node of the design that has one, by node id. */
export function subnetPlacements(design: Design): Map<string, string> {
  const ctx: RuleContext = { design, index: indexDesign(design) }
  const out = new Map<string, string>()
  for (const node of design.nodes) {
    const line = subnetPlacement(ctx, node)
    if (line) out.set(node.id, line)
  }
  return out
}

/** Subnet names in a stable, readable order (the automatic choice comes in tree order). */
function names(subnets: DesignNode[]): string {
  return [...new Set(subnets.map(nameOf))].sort((a, b) => a.localeCompare(b)).join(' · ')
}

function spanning(ctx: RuleContext, node: DesignNode, preferPublic: boolean): string | undefined {
  const sel = selectSubnets(ctx, node, { preferPublic })
  return sel.subnets.length > 0 ? `in ${names(sel.subnets)}` : undefined
}

function rdsStandby(ctx: RuleContext, node: DesignNode): string | undefined {
  if (!flag(node.config, 'multiAz')) return undefined
  const standby = ctx.index.node(str(node.config, 'standbySubnetId').trim())
  return standby?.type === 'subnet' ? `standby in ${nameOf(standby)}` : undefined
}

function cacheNodes(ctx: RuleContext, node: DesignNode): string | undefined {
  // One node lives where the card is drawn; more nodes are placed by AWS in subnets of the group
  // (one per zone with Multi-AZ), so the line names the group, not where each node ends up.
  if (num(node.config, 'nodeCount', 1) < 2) return undefined
  const sel = selectSubnets(ctx, node)
  return sel.subnets.length > 1 ? `subnet group: ${names(sel.subnets)}` : undefined
}
