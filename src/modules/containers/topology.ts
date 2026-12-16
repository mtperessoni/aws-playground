import type { DesignNode } from '@/core/design/schema'
import { isPublicSubnet } from '@/core/reachability'
import type { RuleContext } from '@/core/rules/types'
import {
  azOf,
  type SubnetSelection,
  selectSubnets,
  str,
  usableAddresses,
  usedAddresses,
} from '@/modules/services/topology'

/**
 * What an empty `subnetIds` means:
 *  - `all`: every subnet of the VPC (the EKS control plane may use public and private ones);
 *  - `private-first`: the private subnets, or every subnet when the VPC has none, so that dropping a
 *    node group in a VPC with public subnets only is legal and then warned about;
 *  - `private-only`: the private subnets (Fargate pods run nowhere else): none means none.
 */
export type AutoSubnets = 'all' | 'private-first' | 'private-only'

/** Resolve the subnets of a component that lists them (see `selectSubnets` for the contract). */
export function pickSubnets(
  ctx: RuleContext,
  node: DesignNode,
  auto: AutoSubnets,
): SubnetSelection {
  const sel = selectSubnets(ctx, node)
  if (sel.explicit) return sel
  const ordered = [...sel.subnets].sort((a, b) => {
    const za = azOf(ctx, a)?.id ?? ''
    const zb = azOf(ctx, b)?.id ?? ''
    return za === zb ? a.id.localeCompare(b.id) : za.localeCompare(zb)
  })
  if (auto === 'all') return { ...sel, subnets: ordered }
  const priv = ordered.filter((s) => !isPublicSubnet(ctx.design, s.id))
  const subnets = auto === 'private-only' ? priv : priv.length > 0 ? priv : ordered
  return { ...sel, subnets }
}

/**
 * Free addresses of a subnet before any container workload: the block size minus the 5 AWS keeps
 * and what the services module already counts (instances, Auto Scaling groups, VPC Lambdas,
 * cache nodes). An unreadable CIDR counts as unlimited: the network module reports it.
 */
export function baseFreeAddresses(ctx: RuleContext, subnet: DesignNode): number {
  const usable = usableAddresses(str(subnet.config, 'cidr'))
  if (usable === undefined) return Number.POSITIVE_INFINITY
  return usable - usedAddresses(ctx, subnet)
}

export function subnetCidr(subnet: DesignNode): string {
  return str(subnet.config, 'cidr')
}
