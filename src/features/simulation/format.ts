/** Number and time formatting for the simulation UI (English, fixed locale so tests are stable). */

const INT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })

/** `1234567` -> `1,234,567`. */
export function formatInt(n: number): string {
  return Number.isFinite(n) ? INT.format(Math.round(n)) : '-'
}

const TIERS: [div: number, suffix: string][] = [
  [1, ''],
  [1e3, 'K'],
  [1e6, 'M'],
  [1e9, 'G'],
  [1e12, 'T'],
]

function trim(n: number, digits: number): string {
  return Number(n.toFixed(digits)).toString()
}

/** Three significant digits at most: 123.4 -> 123, 12.34 -> 12.3, 1.234 -> 1.23. */
function significant(v: number): string {
  const abs = Math.abs(v)
  return trim(v, abs >= 100 ? 0 : abs >= 10 ? 1 : 2)
}

/**
 * `1500` -> `1.5 K`, `1000000` -> `1 M`, `999` -> `999`. The value is rounded first and the suffix
 * chosen after, so 999,999 reads `1 M` and never `1000 K`.
 */
export function formatCompact(n: number): string {
  if (!Number.isFinite(n)) return '-'
  if (n === 0) return '0'
  const abs = Math.abs(n)
  let tier = 0
  while (tier < TIERS.length - 1 && abs >= (TIERS[tier + 1] as [number, string])[0]) tier++
  let text = significant(n / (TIERS[tier] as [number, string])[0])
  if (Math.abs(Number(text)) >= 1000 && tier < TIERS.length - 1) {
    tier++
    text = significant(n / (TIERS[tier] as [number, string])[0])
  }
  const suffix = (TIERS[tier] as [number, string])[1]
  return suffix ? `${text} ${suffix}` : text
}

/** A request rate: `1000000` -> `1 M req/s`. */
export function formatRps(n: number): string {
  return `${formatCompact(n)} req/s`
}

/** A count of requests: `1234567` -> `1.23 M`. */
export function formatCount(n: number): string {
  return formatCompact(n)
}

/** Milliseconds: `0.4` -> `0.4 ms`, `1500` -> `1.5 s`, `90000` -> `1.5 min`. */
export function formatMs(ms: number): string {
  if (!Number.isFinite(ms)) return '-'
  if (ms >= 60_000) return `${trim(ms / 60_000, 1)} min`
  if (ms >= 1000) return `${trim(ms / 1000, 2)} s`
  if (ms >= 100) return `${trim(ms, 0)} ms`
  if (ms >= 10) return `${trim(ms, 1)} ms`
  return `${trim(ms, 2)} ms`
}

/** A share: `0.823` -> `82 %`; below one percent keeps a decimal. */
export function formatPercent(fraction: number): string {
  if (!Number.isFinite(fraction)) return '-'
  const pct = fraction * 100
  if (pct > 0 && pct < 1) return `${trim(pct, 2)} %`
  if (pct < 10) return `${trim(pct, 1)} %`
  return `${Math.round(pct)} %`
}

/** Simulated seconds as a clock: `75` -> `1:15`, `3725` -> `1:02:05`. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds + 1e-9))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const two = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`
}

/** Plain-words duration for a sentence: `75` -> `1 min 15 s`. */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60)
  const rest = s % 60
  return rest === 0 ? `${m} min` : `${m} min ${rest} s`
}

/** Value of a constant for the assumptions table. */
export function formatConstant(value: number | string | boolean, unit?: string): string {
  const text =
    typeof value === 'number'
      ? Math.abs(value) >= 10_000
        ? formatInt(value)
        : String(Number(value.toPrecision(6)))
      : String(value)
  return unit ? `${text} ${unit}` : text
}
