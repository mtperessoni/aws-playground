import { describe, expect, it } from 'vitest'
import { createDesign } from '@/core/design/design'
import { readProfile } from '../engine'
import { checkProfile, getField, rangeMessage, setField } from '../profileForm'

describe('REQ-004.1 REQ-004.21 profile validation', () => {
  const base = readProfile(createDesign())

  it('accepts the bounds of the target rate and refuses outside them', () => {
    expect(checkProfile(setField(base, 'targetRps', 1)).ok).toBe(true)
    expect(checkProfile(setField(base, 'targetRps', 10_000_000)).ok).toBe(true)
    const low = checkProfile(setField(base, 'targetRps', 0))
    const high = checkProfile(setField(base, 'targetRps', 10_000_001))
    expect(low.ok).toBe(false)
    expect(high.ok).toBe(false)
    if (!low.ok) expect(low.errors.targetRps).toBe('Enter a value from 1 to 10,000,000 req/s.')
    if (!high.ok) expect(high.errors.targetRps).toContain('10,000,000')
  })

  it('reads and writes nested fields without touching the original', () => {
    const next = setField(base, 'work.cpuMs', 35)
    expect(getField(next, 'work.cpuMs')).toBe(35)
    expect(getField(base, 'work.cpuMs')).toBe(20)
    expect(getField(setField(base, 'spike.lengthS', 5), 'spike.lengthS')).toBe(5)
  })

  it('words the range of each work field', () => {
    const bad = checkProfile(setField(base, 'work.readRatio', 1.5))
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.errors['work.readRatio']).toBe(rangeMessage('work.readRatio'))
    expect(rangeMessage('work.cacheHitRatio')).toBe('Enter a value from 0 to 100 %.')
    expect(rangeMessage('work.payloadKB')).toContain('0.001')
  })

  it('refuses a duration of zero seconds', () => {
    const bad = checkProfile(setField(base, 'durationS', 0))
    expect(bad.ok).toBe(false)
  })
})
