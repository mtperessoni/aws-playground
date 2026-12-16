import { z } from 'zod'
import type { Design } from '../design/schema'
import type { JsonObject } from '../json'

/** REQ-004.21: the work one request makes. */
export const WorkProfileSchema = z.object({
  /** Share of requests that read (the rest write), 0..1. */
  readRatio: z.number().min(0).max(1).default(0.8),
  /** Request/response payload in KiB. */
  payloadKB: z.number().min(0.001).max(10_240).default(2),
  /** CPU time one request needs on a vCPU, in milliseconds. */
  cpuMs: z.number().min(0.01).max(60_000).default(20),
  /** Database queries one request makes. */
  dbQueries: z.number().min(0).max(100).default(1),
  /** Time one query holds a database connection and a database vCPU, in milliseconds. */
  dbQueryMs: z.number().min(0.01).max(60_000).default(5),
  /** Share of reads a cache answers, 0..1. A cache node's own `hitRatio` setting wins. */
  cacheHitRatio: z.number().min(0).max(1).default(0.8),
})

export const LOAD_SHAPES = ['constant', 'ramp', 'spike'] as const
export type LoadShape = (typeof LOAD_SHAPES)[number]

export const MIN_RPS = 1
export const MAX_RPS = 10_000_000

/** REQ-004.1: target req/s (1 to 10,000,000), shape and duration. */
export const LoadProfileSchema = z.object({
  shape: z.enum(LOAD_SHAPES).default('constant'),
  /** The peak (ramp, spike) or the steady (constant) request rate. */
  targetRps: z.number().int().min(MIN_RPS).max(MAX_RPS).default(1000),
  /** Simulated run length in seconds. */
  durationS: z.number().int().min(1).max(3600).default(600),
  /** Ramp: seconds to climb from 0 to the target, then hold. */
  rampS: z.number().min(0).max(3600).default(60),
  spike: z
    .object({
      /** Rate outside the spike, as a share of the target. */
      baseFraction: z.number().min(0).max(1).default(0.1),
      startS: z.number().min(0).max(3600).default(10),
      lengthS: z.number().min(1).max(3600).default(30),
    })
    .prefault({}),
  work: WorkProfileSchema.prefault({}),
})

export type WorkProfile = z.infer<typeof WorkProfileSchema>
export type LoadProfile = z.infer<typeof LoadProfileSchema>
export type LoadProfileInput = z.input<typeof LoadProfileSchema>

export function parseLoadProfile(input: unknown): LoadProfile {
  return LoadProfileSchema.parse(input ?? {})
}

export function safeParseLoadProfile(input: unknown) {
  return LoadProfileSchema.safeParse(input ?? {})
}

/** Offered request rate at simulated time `t` (seconds). */
export function rateAt(profile: LoadProfile, t: number): number {
  switch (profile.shape) {
    case 'constant':
      return profile.targetRps
    case 'ramp':
      return profile.rampS > 0
        ? profile.targetRps * Math.min(1, Math.max(0, t / profile.rampS))
        : profile.targetRps
    case 'spike': {
      const { startS, lengthS, baseFraction } = profile.spike
      return t >= startS && t < startS + lengthS
        ? profile.targetRps
        : profile.targetRps * baseFraction
    }
  }
}

/** Mean offered rate over `[t0, t1]` seconds: exact for every shape, so no spike or ramp edge is lost to the tick grid. */
export function meanRate(profile: LoadProfile, t0: number, t1: number): number {
  const dt = t1 - t0
  if (dt <= 0) return rateAt(profile, t0)
  const target = profile.targetRps
  switch (profile.shape) {
    case 'constant':
      return target
    case 'ramp': {
      if (profile.rampS <= 0) return target
      // integral of target * clamp(t / rampS, 0, 1)
      const area = (t: number) => {
        const x = Math.max(0, t)
        return x <= profile.rampS
          ? (target * x * x) / (2 * profile.rampS)
          : (target * profile.rampS) / 2 + target * (x - profile.rampS)
      }
      return (area(t1) - area(t0)) / dt
    }
    case 'spike': {
      const { startS, lengthS, baseFraction } = profile.spike
      const overlap = Math.max(0, Math.min(t1, startS + lengthS) - Math.max(t0, startS))
      return (target * overlap + target * baseFraction * (dt - overlap)) / dt
    }
  }
}

/** The key under `design.extensions` where this module keeps its data. */
export const SIMULATION_EXTENSION = 'simulation'

/** Reads the learner's load profile from the design; `undefined` when none is stored or it is invalid. */
export function getLoadProfile(design: Design): LoadProfile | undefined {
  const ext = design.extensions[SIMULATION_EXTENSION]
  if (!ext || typeof ext !== 'object' || Array.isArray(ext)) return undefined
  const parsed = LoadProfileSchema.safeParse((ext as JsonObject).profile)
  return parsed.success ? parsed.data : undefined
}

/** Returns a copy of the design with the profile stored (REQ-004.1, .21). Other extension data is kept. */
export function withLoadProfile(design: Design, profile: LoadProfileInput): Design {
  const parsed = LoadProfileSchema.parse(profile)
  const previous = design.extensions[SIMULATION_EXTENSION]
  const base: JsonObject =
    previous && typeof previous === 'object' && !Array.isArray(previous) ? previous : {}
  return {
    ...design,
    extensions: {
      ...design.extensions,
      [SIMULATION_EXTENSION]: { ...base, profile: parsed as unknown as JsonObject },
    },
  }
}
