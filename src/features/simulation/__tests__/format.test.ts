import { describe, expect, it } from 'vitest'
import {
  formatClock,
  formatCompact,
  formatConstant,
  formatDuration,
  formatInt,
  formatMs,
  formatPercent,
  formatRps,
} from '../format'

describe('REQ-004.1 number formatting', () => {
  it('writes millions and thousands in short form', () => {
    expect(formatCompact(1_000_000)).toBe('1 M')
    expect(formatCompact(10_000_000)).toBe('10 M')
    expect(formatCompact(1_500)).toBe('1.5 K')
    expect(formatCompact(1_234_567)).toBe('1.23 M')
    expect(formatCompact(250_000)).toBe('250 K')
    expect(formatCompact(999)).toBe('999')
    expect(formatCompact(0)).toBe('0')
    expect(formatCompact(2.5)).toBe('2.5')
    expect(formatRps(1_000_000)).toBe('1 M req/s')
  })

  it('REQ-004.1 rounds before it picks the suffix, at every boundary', () => {
    expect(formatCompact(999)).toBe('999')
    expect(formatCompact(1_000)).toBe('1 K')
    expect(formatCompact(999_499)).toBe('999 K')
    expect(formatCompact(999_500)).toBe('1 M')
    expect(formatCompact(999_999)).toBe('1 M')
    expect(formatCompact(1_000_000)).toBe('1 M')
    expect(formatCompact(9_999_999)).toBe('10 M')
    expect(formatCompact(10_000_000)).toBe('10 M')
    expect(formatCompact(999_999_999)).toBe('1 G')
    expect(formatCompact(999.5)).toBe('1 K')
    expect(formatCompact(-999_999)).toBe('-1 M')
    expect(formatRps(999_999)).toBe('1 M req/s')
  })

  it('groups digits of whole numbers and survives non-finite values', () => {
    expect(formatInt(1_234_567)).toBe('1,234,567')
    expect(formatInt(Number.NaN)).toBe('-')
    expect(formatCompact(Number.POSITIVE_INFINITY)).toBe('-')
  })

  it('formats latencies from microseconds-scale to minutes', () => {
    expect(formatMs(0.4)).toBe('0.4 ms')
    expect(formatMs(25)).toBe('25 ms')
    expect(formatMs(150)).toBe('150 ms')
    expect(formatMs(1_500)).toBe('1.5 s')
    expect(formatMs(30_000)).toBe('30 s')
    expect(formatMs(90_000)).toBe('1.5 min')
  })

  it('formats shares', () => {
    expect(formatPercent(0.823)).toBe('82 %')
    expect(formatPercent(1)).toBe('100 %')
    expect(formatPercent(0.05)).toBe('5 %')
    expect(formatPercent(0.004)).toBe('0.4 %')
    expect(formatPercent(0)).toBe('0 %')
  })

  it('formats the simulation clock and durations', () => {
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(75)).toBe('1:15')
    expect(formatClock(3725)).toBe('1:02:05')
    expect(formatDuration(45)).toBe('45 s')
    expect(formatDuration(600)).toBe('10 min')
    expect(formatDuration(75)).toBe('1 min 15 s')
  })

  it('formats constants with their unit', () => {
    expect(formatConstant(10_000, 'req/s')).toBe('10,000 req/s')
    expect(formatConstant(0.7)).toBe('0.7')
    expect(formatConstant('standard')).toBe('standard')
    expect(formatConstant(true)).toBe('true')
  })
})
