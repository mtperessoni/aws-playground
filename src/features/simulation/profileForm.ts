import { type LoadProfile, MAX_RPS, MIN_RPS, safeParseLoadProfile } from './engine'
import { t } from './i18n'

/** Every number field of the load form, by its path in the profile. */
export type FieldPath =
  | 'targetRps'
  | 'durationS'
  | 'rampS'
  | 'spike.baseFraction'
  | 'spike.startS'
  | 'spike.lengthS'
  | 'work.readRatio'
  | 'work.payloadKB'
  | 'work.cpuMs'
  | 'work.dbQueries'
  | 'work.dbQueryMs'
  | 'work.cacheHitRatio'

interface Range {
  min: number
  max: number
  unit: string
  integer?: boolean
}

/** The ranges of the profile schema (`core/sim/profile.ts`), kept here to word the messages. */
export const RANGES: Record<FieldPath, Range> = {
  targetRps: { min: MIN_RPS, max: MAX_RPS, unit: 'req/s', integer: true },
  durationS: { min: 1, max: 3600, unit: 's', integer: true },
  rampS: { min: 0, max: 3600, unit: 's' },
  'spike.baseFraction': { min: 0, max: 100, unit: '%' },
  'spike.startS': { min: 0, max: 3600, unit: 's' },
  'spike.lengthS': { min: 1, max: 3600, unit: 's' },
  'work.readRatio': { min: 0, max: 100, unit: '%' },
  'work.payloadKB': { min: 0.001, max: 10_240, unit: 'KiB' },
  'work.cpuMs': { min: 0.01, max: 60_000, unit: 'ms' },
  'work.dbQueries': { min: 0, max: 100, unit: 'queries' },
  'work.dbQueryMs': { min: 0.01, max: 60_000, unit: 'ms' },
  'work.cacheHitRatio': { min: 0, max: 100, unit: '%' },
}

export type FieldErrors = Partial<Record<FieldPath, string>>

export function rangeMessage(path: FieldPath): string {
  const r = RANGES[path]
  return t('sim.validation.range', {
    min: r.min.toLocaleString('en-US', { maximumFractionDigits: 3 }),
    max: r.max.toLocaleString('en-US', { maximumFractionDigits: 3 }),
    unit: r.unit,
  })
}

/** Read a value of the profile by its path (`work.cpuMs`). */
export function getField(profile: LoadProfile, path: FieldPath): number {
  const parts = path.split('.') as string[]
  let v: unknown = profile
  for (const p of parts) v = (v as Record<string, unknown>)[p]
  return v as number
}

/** A copy of the profile with one number changed. */
export function setField(profile: LoadProfile, path: FieldPath, value: number): LoadProfile {
  const next = structuredClone(profile) as unknown as Record<string, unknown>
  const parts = path.split('.')
  let target = next
  for (const p of parts.slice(0, -1)) target = target[p] as Record<string, unknown>
  target[parts[parts.length - 1] as string] = value
  return next as unknown as LoadProfile
}

export type ProfileCheck = { ok: true; profile: LoadProfile } | { ok: false; errors: FieldErrors }

/** Validate with the engine's own schema (REQ-004.1) and word each problem for the learner. */
export function checkProfile(input: unknown): ProfileCheck {
  const parsed = safeParseLoadProfile(input)
  if (parsed.success) return { ok: true, profile: parsed.data }
  const errors: FieldErrors = {}
  for (const issue of parsed.error.issues) {
    const path = issue.path.join('.') as FieldPath
    if (!(path in RANGES) || errors[path]) continue
    const r = RANGES[path]
    errors[path] =
      r.integer && issue.code === 'invalid_type' ? t('sim.validation.integer') : rangeMessage(path)
  }
  return { ok: false, errors }
}

/** Whole-number fields: the schema wants an integer, so say so when a fraction is typed. */
export function integerProblem(path: FieldPath, value: number): string | undefined {
  return RANGES[path].integer && !Number.isInteger(value) ? t('sim.validation.integer') : undefined
}
