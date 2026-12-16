import { indexDesign } from '@/core/design/design'
import type { Design } from '@/core/design/schema'
import type { JsonObject } from '@/core/json'
import { type Cidr, cidrOverlaps, formatCidr, parseCidr } from './cidr'
import { NET, str, ZONE_OPTIONS } from './config'
import { cidrOf, subnetsOfVpc, vpcOf } from './model'

/**
 * Config for a component the learner is about to drop (`PlacementProposal.config`).
 *
 * The palette drops a component with its `defaultConfig`, but a few settings depend on what is
 * already in the VPC: a second subnet with the default CIDR would overlap the first, a second AZ
 * box with the default zone would repeat it. The canvas should call this for the dropped type and
 * pass the result as `config`; an empty object means "the default is fine".
 */
export function suggestedConfig(design: Design, type: string, parentId: string | null): JsonObject {
  const index = indexDesign(design)
  if (type === NET.subnet) {
    const az = parentId ? index.node(parentId) : undefined
    const vpc = az ? vpcOf(index, az.id) : undefined
    const vpcCidr = cidrOf(vpc)
    if (!vpc || !vpcCidr) return {}
    const taken = subnetsOfVpc(index, vpc.id).flatMap((s) => {
      const c = cidrOf(s)
      return c ? [c] : []
    })
    for (let prefix = Math.max(24, vpcCidr.prefix); prefix <= 28; prefix++) {
      const size = 2 ** (32 - prefix)
      for (
        let n = vpcCidr.network, i = 0;
        n + size - 1 <= vpcCidr.last && i < 4096;
        n += size, i++
      ) {
        const block: Cidr = { network: n, prefix, last: n + size - 1, size }
        if (!taken.some((t) => cidrOverlaps(t, block))) return { cidr: formatCidr(block) }
      }
    }
    return {}
  }
  if (type === NET.az) {
    const used = new Set(
      index.children(parentId).flatMap((n) => (n.type === NET.az ? [str(n, 'zone')] : [])),
    )
    const free = ZONE_OPTIONS.find((z) => !used.has(z.value))
    return free ? { zone: free.value } : {}
  }
  if (type === NET.vpc) {
    const others = index.nodesOfType(NET.vpc).flatMap((v) => {
      const c = cidrOf(v)
      return c ? [c] : []
    })
    for (let second = 0; second < 256; second++) {
      const block = parseCidr(`10.${second}.0.0/16`) as Cidr
      if (!others.some((o) => cidrOverlaps(o, block))) return { cidr: formatCidr(block) }
    }
  }
  return {}
}
