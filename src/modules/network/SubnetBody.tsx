import type { JsonObject } from '@/core/json'
import { canonicalCidr, usableAddresses } from './cidr'

/**
 * Body of a subnet node: its CIDR and the addresses it can hand out (block size minus the five AWS
 * reserves, REQ-002.11). Public or private is a fact derived from routes and is drawn by the canvas
 * from `isPublicSubnet`, never from this config.
 */
export function SubnetBody({ config }: { nodeId: string; config: JsonObject }) {
  const text = typeof config.cidr === 'string' ? config.cidr : ''
  const cidr = canonicalCidr(text)
  if (!cidr) return <span data-testid="subnet-usable">Invalid CIDR</span>
  return (
    <span data-testid="subnet-usable">
      {cidr} · {usableAddresses(cidr).toLocaleString('en-US')} usable
    </span>
  )
}
