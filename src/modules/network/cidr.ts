/**
 * IPv4 CIDR maths (PRD-002). Addresses are unsigned 32-bit numbers held in plain `number`s, never
 * in signed bitwise form, so /0 and addresses above 127.255.255.255 behave.
 */

export interface Cidr {
  /** First address of the block (host bits cleared: AWS stores the canonical form). */
  network: number
  prefix: number
  /** Last address of the block. */
  last: number
  /** Number of addresses in the block (2^(32 - prefix)). */
  size: number
}

const OCTET = /^(0|[1-9]\d{0,2})$/

export function parseIp(text: string): number | null {
  const parts = text.trim().split('.')
  if (parts.length !== 4) return null
  let value = 0
  for (const part of parts) {
    if (!OCTET.test(part)) return null
    const n = Number(part)
    if (n > 255) return null
    value = value * 256 + n
  }
  return value
}

export function formatIp(value: number): string {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255].join('.')
}

/** Parse `a.b.c.d/n`. Host bits are cleared (AWS canonicalises `100.68.0.18/18` to `100.68.0.0/18`). */
export function parseCidr(text: string): Cidr | null {
  const [ipText, prefixText, ...rest] = text.trim().split('/')
  if (rest.length > 0 || ipText === undefined || prefixText === undefined) return null
  if (!/^\d{1,2}$/.test(prefixText)) return null
  const prefix = Number(prefixText)
  if (prefix > 32) return null
  const ip = parseIp(ipText)
  if (ip === null) return null
  const size = 2 ** (32 - prefix)
  const network = Math.floor(ip / size) * size
  return { network, prefix, last: network + size - 1, size }
}

export function formatCidr(c: Cidr): string {
  return `${formatIp(c.network)}/${c.prefix}`
}

/** The canonical text of a CIDR, or `null` when it is not valid. */
export function canonicalCidr(text: string): string | null {
  const c = parseCidr(text)
  return c ? formatCidr(c) : null
}

/** True when `inner` lies entirely inside `outer` (a block contains itself). */
export function cidrContains(outer: Cidr, inner: Cidr): boolean {
  return inner.network >= outer.network && inner.last <= outer.last
}

export function cidrOverlaps(a: Cidr, b: Cidr): boolean {
  return a.network <= b.last && b.network <= a.last
}

export function cidrContainsIp(c: Cidr, ip: number): boolean {
  return ip >= c.network && ip <= c.last
}

/** Addresses in a block of this prefix length (2^(32 - prefix)). */
export function blockSize(prefix: number): number {
  return 2 ** (32 - prefix)
}

/**
 * Addresses a subnet can hand out: AWS reserves the first four and the last one, so the block size
 * minus 5 (REQ-002.11). Never negative.
 */
export function usableAddresses(cidr: Cidr | string): number {
  const c = typeof cidr === 'string' ? parseCidr(cidr) : cidr
  return c ? Math.max(0, c.size - 5) : 0
}

/** Ranges AWS refuses for a VPC (vpc-cidr-blocks, "Considerations"). */
export const RESERVED_VPC_RANGES = [
  { cidr: '0.0.0.0/8', label: 'the "this network" range' },
  { cidr: '127.0.0.0/8', label: 'the internal host loopback range' },
  { cidr: '169.254.0.0/16', label: 'the link-local range' },
  { cidr: '224.0.0.0/4', label: 'the multicast range' },
] as const

/** The RFC 1918 private ranges AWS recommends for a VPC. */
export const RFC1918_RANGES = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'] as const

export function isRfc1918(c: Cidr): boolean {
  return RFC1918_RANGES.some((r) => cidrContains(parseCidr(r) as Cidr, c))
}

/** The reserved range a VPC CIDR falls inside or overlaps, if any. */
export function reservedRangeHit(c: Cidr): (typeof RESERVED_VPC_RANGES)[number] | undefined {
  return RESERVED_VPC_RANGES.find((r) => cidrOverlaps(parseCidr(r.cidr) as Cidr, c))
}

/** Allowed prefix lengths for a VPC or subnet IPv4 CIDR (/16 to /28). */
export const MIN_PREFIX = 16
export const MAX_PREFIX = 28

/**
 * Longest-prefix match of an address against `{ cidr }` entries: the most specific block that
 * contains the address, or `undefined`.
 */
export function longestPrefixMatch<T extends { cidr: Cidr }>(
  entries: readonly T[],
  ip: number,
): T | undefined {
  let best: T | undefined
  for (const e of entries) {
    if (!cidrContainsIp(e.cidr, ip)) continue
    if (!best || e.cidr.prefix > best.cidr.prefix) best = e
  }
  return best
}
