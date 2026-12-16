import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  blockSize,
  type Cidr,
  canonicalCidr,
  cidrContains,
  cidrContainsIp,
  cidrOverlaps,
  formatCidr,
  formatIp,
  isRfc1918,
  longestPrefixMatch,
  parseCidr,
  parseIp,
  reservedRangeHit,
  usableAddresses,
} from './cidr'

const ipArb = fc.integer({ min: 0, max: 2 ** 32 - 1 })
const prefixArb = fc.integer({ min: 0, max: 32 })
const cidrArb = fc
  .tuple(ipArb, prefixArb)
  .map(([ip, p]) => parseCidr(`${formatIp(ip)}/${p}`) as Cidr)

describe('cidr parsing', () => {
  it('parses and canonicalises', () => {
    expect(formatCidr(parseCidr('10.0.0.0/16') as Cidr)).toBe('10.0.0.0/16')
    expect(canonicalCidr('100.68.0.18/18')).toBe('100.68.0.0/18')
    expect(canonicalCidr('0.0.0.0/0')).toBe('0.0.0.0/0')
    expect(canonicalCidr('255.255.255.255/32')).toBe('255.255.255.255/32')
  })

  it('rejects malformed input', () => {
    for (const bad of [
      '',
      '10.0.0.0',
      '10.0.0.0/33',
      '10.0.0/16',
      '256.0.0.0/8',
      '10.0.0.0/-1',
      'a.b.c.d/8',
      '10.0.0.0/16/1',
      '01.0.0.0/8',
    ]) {
      expect(parseCidr(bad)).toBeNull()
    }
    expect(parseIp('1.2.3.4')).toBe(16909060)
  })

  it('property: formatting a parsed CIDR and parsing it again is stable', () => {
    fc.assert(
      fc.property(cidrArb, (c) => {
        expect(parseCidr(formatCidr(c))).toEqual(c)
        expect(parseIp(formatIp(c.network))).toBe(c.network)
      }),
    )
  })
})

describe('cidr relations', () => {
  it('property: a block contains itself and everything it contains overlaps it', () => {
    fc.assert(
      fc.property(cidrArb, cidrArb, (a, b) => {
        expect(cidrContains(a, a)).toBe(true)
        if (cidrContains(a, b)) expect(cidrOverlaps(a, b)).toBe(true)
      }),
    )
  })

  it('property: overlap is symmetric and, for CIDR blocks, equals nesting one way or the other', () => {
    fc.assert(
      fc.property(cidrArb, cidrArb, (a, b) => {
        expect(cidrOverlaps(a, b)).toBe(cidrOverlaps(b, a))
        expect(cidrOverlaps(a, b)).toBe(cidrContains(a, b) || cidrContains(b, a))
      }),
    )
  })

  it('property: containment is transitive and an address of a block is in every block that contains it', () => {
    fc.assert(
      fc.property(
        ipArb,
        fc.integer({ min: 0, max: 32 }),
        fc.integer({ min: 0, max: 32 }),
        (ip, p1, p2) => {
          const outer = parseCidr(`${formatIp(ip)}/${Math.min(p1, p2)}`) as Cidr
          const inner = parseCidr(`${formatIp(ip)}/${Math.max(p1, p2)}`) as Cidr
          expect(cidrContains(outer, inner)).toBe(true)
          expect(cidrContainsIp(outer, ip)).toBe(true)
          expect(cidrContainsIp(inner, ip)).toBe(true)
        },
      ),
    )
  })

  it('property: the next block of the same size never overlaps', () => {
    fc.assert(
      fc.property(ipArb, fc.integer({ min: 1, max: 32 }), (ip, p) => {
        const a = parseCidr(`${formatIp(ip)}/${p}`) as Cidr
        if (a.last + a.size <= 2 ** 32 - 1) {
          const next = parseCidr(`${formatIp(a.last + 1)}/${p}`) as Cidr
          expect(cidrOverlaps(a, next)).toBe(false)
        }
      }),
    )
  })
})

describe('REQ-002.11 usable addresses', () => {
  it('shows a /24 as 251 usable and a /28 as 11', () => {
    expect(usableAddresses('10.0.1.0/24')).toBe(251)
    expect(usableAddresses('10.0.1.0/28')).toBe(11)
    expect(usableAddresses('10.0.0.0/16')).toBe(65531)
  })

  it('property: usable addresses are the block size minus 5 and never negative', () => {
    fc.assert(
      fc.property(cidrArb, (c) => {
        expect(usableAddresses(c)).toBe(Math.max(0, blockSize(c.prefix) - 5))
        expect(usableAddresses(c)).toBeGreaterThanOrEqual(0)
      }),
    )
    expect(usableAddresses('not a cidr')).toBe(0)
  })
})

describe('reserved and private ranges', () => {
  it('flags the ranges AWS refuses for a VPC', () => {
    for (const cidr of [
      '0.0.0.0/8',
      '127.0.0.0/16',
      '169.254.1.0/24',
      '224.0.0.0/4',
      '0.0.0.0/0',
    ]) {
      expect(reservedRangeHit(parseCidr(cidr) as Cidr), cidr).toBeDefined()
    }
    for (const cidr of ['10.0.0.0/16', '8.8.0.0/16', '172.17.0.0/16', '100.64.0.0/16']) {
      expect(reservedRangeHit(parseCidr(cidr) as Cidr), cidr).toBeUndefined()
    }
  })

  it('knows RFC 1918', () => {
    expect(isRfc1918(parseCidr('10.1.0.0/16') as Cidr)).toBe(true)
    expect(isRfc1918(parseCidr('172.31.0.0/16') as Cidr)).toBe(true)
    expect(isRfc1918(parseCidr('172.32.0.0/16') as Cidr)).toBe(false)
    expect(isRfc1918(parseCidr('192.168.1.0/24') as Cidr)).toBe(true)
    expect(isRfc1918(parseCidr('8.8.0.0/16') as Cidr)).toBe(false)
    expect(isRfc1918(parseCidr('100.64.0.0/16') as Cidr)).toBe(false)
  })
})

describe('longestPrefixMatch', () => {
  it('picks the most specific block', () => {
    const entries = ['0.0.0.0/0', '10.0.0.0/16', '10.0.1.0/24'].map((t) => ({
      cidr: parseCidr(t) as Cidr,
      t,
    }))
    expect(longestPrefixMatch(entries, parseIp('10.0.1.9') as number)?.t).toBe('10.0.1.0/24')
    expect(longestPrefixMatch(entries, parseIp('10.0.2.9') as number)?.t).toBe('10.0.0.0/16')
    expect(longestPrefixMatch(entries, parseIp('8.8.8.8') as number)?.t).toBe('0.0.0.0/0')
    expect(longestPrefixMatch(entries.slice(1), parseIp('8.8.8.8') as number)).toBeUndefined()
  })
})
