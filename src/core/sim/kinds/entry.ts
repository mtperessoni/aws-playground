import { isPublicSubnet } from '../../reachability'
import type { EntryVerdict, ModelContext } from '../types'
import { ex } from './common'

/** Route 53, CloudFront, API Gateway: the internet reaches them by definition. */
export function alwaysEntry(): EntryVerdict {
  return { ok: true }
}

/**
 * A load balancer is an entry point only when internet-facing (REQ-004.2).
 * `schemeKey` is the config key holding `internet-facing` or `internal`.
 */
export function internetFacingEntry(ctx: ModelContext, schemeKey = 'scheme'): EntryVerdict {
  const scheme = ctx.config[schemeKey]
  if (scheme === 'internet-facing') return { ok: true }
  const name = ctx.node.name || ctx.node.id
  return {
    ok: false,
    missing: ex(
      'sim.entry.internal-lb',
      '{{name}} is an internal load balancer; set it to internet-facing and place it in public subnets',
      { name },
    ),
  }
}

/**
 * An instance is an entry point only with a public IP in a public subnet (a subnet whose route
 * table sends 0.0.0.0/0 to an internet gateway, per `isPublicSubnet`).
 * `publicIpKey` is the config key holding the boolean.
 */
export function publicInstanceEntry(ctx: ModelContext, publicIpKey = 'publicIp'): EntryVerdict {
  const name = ctx.node.name || ctx.node.id
  if (ctx.config[publicIpKey] !== true) {
    return {
      ok: false,
      missing: ex('sim.entry.no-public-ip', '{{name}} has no public IP address', { name }),
    }
  }
  const subnet = ctx.index.ancestorOfType(ctx.node.id, 'subnet')
  if (!subnet) {
    return {
      ok: false,
      missing: ex('sim.entry.no-subnet', '{{name}} is not placed in a subnet', { name }),
    }
  }
  if (!isPublicSubnet(ctx.design, subnet.id)) {
    return {
      ok: false,
      missing: ex(
        'sim.entry.private-subnet',
        '{{name}} is in a private subnet ({{subnet}}) with no route to an internet gateway',
        { name, subnet: subnet.name || subnet.id },
      ),
    }
  }
  return { ok: true }
}
