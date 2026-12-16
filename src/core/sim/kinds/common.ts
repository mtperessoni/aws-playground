import type { Explanation } from '../../rules/types'
import type { Latency, LimitInfo } from '../types'

/**
 * An `Explanation` with the English fallback inline (`explain()` renders it through i18n). The
 * fallback has its `{{params}}` filled in, so code that reads it directly gets a finished sentence.
 */
export function ex(
  key: string,
  fallback: string,
  params?: Record<string, string | number | boolean>,
): Explanation {
  if (!params) return { key, fallback }
  const text = fallback.replace(/\{\{(\w+)\}\}/g, (m, name: string) =>
    name in params ? String(params[name]) : m,
  )
  return { key, fallback: text, params }
}

/** A latency with no spread: every request takes `ms`. */
export function fixedLatency(ms: number): Latency {
  return { mean: ms, p50: ms, p95: ms, p99: ms }
}

/** Build a `LimitInfo` from plain strings. */
export function limit(
  id: string,
  label: string,
  metricLabel: string,
  what: string,
  why: string,
  constantId?: string,
): LimitInfo {
  return {
    label,
    metricLabel,
    what: ex(`sim.limit.${id}.what`, what),
    why: ex(`sim.limit.${id}.why`, why),
    constantId,
  }
}

export function num(config: Record<string, unknown>, key: string, fallback: number): number {
  const v = config[key]
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

export function str<T extends string>(
  config: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
  fallback: T,
): T {
  const v = config[key]
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback
}

export function bool(config: Record<string, unknown>, key: string, fallback: boolean): boolean {
  const v = config[key]
  return typeof v === 'boolean' ? v : fallback
}
