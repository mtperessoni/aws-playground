import { cva, type VariantProps } from 'class-variance-authority'
import { Progress as ProgressPrimitive } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '../cn'

export type Status = 'ok' | 'warn' | 'fail'

const track = cva('relative w-full overflow-hidden rounded-full bg-surface-active', {
  variants: { size: { sm: 'h-1', md: 'h-1.5', lg: 'h-2.5' } },
  defaultVariants: { size: 'md' },
})

const fill = cva('h-full rounded-full transition-[width] duration-slow ease-standard', {
  variants: {
    tone: {
      brand: 'bg-primary',
      ok: 'bg-ok-indicator',
      warn: 'bg-warn-indicator',
      fail: 'bg-fail-indicator',
    },
  },
  defaultVariants: { tone: 'brand' },
})

export interface ProgressProps
  extends Omit<ComponentProps<typeof ProgressPrimitive.Root>, 'aria-label'>,
    VariantProps<typeof track>,
    VariantProps<typeof fill> {
  /** Names what is progressing, e.g. "Import". Required. */
  'aria-label': string
}

/** Progress of a task. `value={null}` is indeterminate. For capacity use `Meter` instead. */
export function Progress({
  value = null,
  max = 100,
  size,
  tone,
  className,
  ...props
}: ProgressProps) {
  const pct = value === null ? null : Math.min(100, Math.max(0, (value / max) * 100))
  return (
    <ProgressPrimitive.Root
      value={value}
      max={max}
      className={cn(track({ size }), className)}
      {...props}
    >
      <ProgressPrimitive.Indicator
        className={cn(fill({ tone }), pct === null && 'w-1/3 animate-pulse')}
        style={pct === null ? undefined : { width: `${pct}%` }}
      />
    </ProgressPrimitive.Root>
  )
}

export interface MeterThresholds {
  /** Fraction of `max` from which the meter warns. Default 0.7. */
  warnAt?: number
  /** Fraction of `max` from which the meter fails. Default 0.9. */
  failAt?: number
}

/** ok below `warnAt`, warn from `warnAt`, fail from `failAt` (fractions of `max`). */
export function meterStatus(
  value: number,
  max = 1,
  { warnAt = 0.7, failAt = 0.9 }: MeterThresholds = {},
): Status {
  const f = max === 0 ? 0 : value / max
  if (f >= failAt) return 'fail'
  if (f >= warnAt) return 'warn'
  return 'ok'
}

export interface MeterProps
  extends Omit<ComponentProps<'div'>, 'role'>,
    MeterThresholds,
    VariantProps<typeof track> {
  value: number
  min?: number
  max?: number
  /** Names what is measured, e.g. "CPU utilisation". Required. */
  'aria-label': string
  /** Text alternative for the number, e.g. "82 % of capacity". */
  valueText?: string
  /** Force a status instead of deriving it from the thresholds. */
  status?: Status
}

/** A gauge for a measured amount (utilisation, quota use). Its colour comes from `warnAt`/`failAt`. */
export function Meter({
  value,
  min = 0,
  max = 1,
  warnAt,
  failAt,
  size,
  status,
  valueText,
  className,
  ...props
}: MeterProps) {
  const range = max - min
  const pct = range === 0 ? 0 : Math.min(100, Math.max(0, ((value - min) / range) * 100))
  const s = status ?? meterStatus((value - min) / (range || 1), 1, { warnAt, failAt })
  return (
    // biome-ignore lint/a11y/useSemanticElements: the native <meter> cannot be styled consistently across browsers
    <div
      role="meter"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={valueText}
      data-status={s}
      className={cn(track({ size }), className)}
      {...props}
    >
      <div className={fill({ tone: s })} style={{ width: `${pct}%` }} />
    </div>
  )
}
