import type { VariantProps } from 'class-variance-authority'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { type ComponentProps, useEffect, useRef, useState } from 'react'
import { cn } from '../cn'
import { useControllableState } from '../hooks'
import { bareInput, controlVariants } from './controlStyles'
import { useFieldProps } from './Field'

export interface NumberInputProps
  extends Omit<
      ComponentProps<'input'>,
      'size' | 'value' | 'defaultValue' | 'onChange' | 'type' | 'min' | 'max' | 'step'
    >,
    Pick<VariantProps<typeof controlVariants>, 'size'> {
  /** `null` is an empty field. */
  value?: number | null
  defaultValue?: number | null
  onValueChange?: (value: number | null) => void
  min?: number
  max?: number
  step?: number
  /** Unit text after the number (`GB`, `req/s`). */
  unit?: string
  invalid?: boolean
  /** Hide the up/down buttons. */
  hideSteppers?: boolean
  mono?: boolean
}

function clamp(n: number, min?: number, max?: number): number {
  let out = n
  if (min !== undefined) out = Math.max(min, out)
  if (max !== undefined) out = Math.min(max, out)
  return out
}

/** Avoid 0.1 + 0.2 artefacts when stepping. */
function round(n: number, step: number): number {
  const decimals = (String(step).split('.')[1] ?? '').length
  return Number(n.toFixed(Math.min(decimals + 2, 10)))
}

function format(n: number | null): string {
  return n === null ? '' : String(n)
}

/**
 * Numeric field. Arrow keys step (Shift x10), PageUp/PageDown step x10, Home/End jump to min/max.
 * Text is committed on blur or Enter; anything that is not a number reverts.
 */
export function NumberInput({
  value,
  defaultValue = null,
  onValueChange,
  min,
  max,
  step = 1,
  unit,
  size,
  invalid,
  hideSteppers,
  mono = true,
  disabled,
  className,
  onBlur,
  onFocus,
  onKeyDown,
  ...props
}: NumberInputProps) {
  const [num, setNum] = useControllableState<number | null>(value, defaultValue, onValueChange)
  const [text, setText] = useState(format(num))
  // Bumped on blur so the resync effect below runs even when no other state changed.
  const [, bump] = useState(0)
  // Keep the text in sync when the value changes from outside (controlled use, reset).
  useEffect(() => {
    setText(format(num))
  }, [num])

  // When the parent keeps a different value than the one typed, show the real one once focus leaves.
  const focused = useRef(false)
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs after every render on purpose
  useEffect(() => {
    if (!focused.current && text !== format(num)) setText(format(num))
  })

  const field = useFieldProps({
    id: props.id,
    'aria-describedby': props['aria-describedby'],
    'aria-invalid': props['aria-invalid'],
    invalid,
    required: props.required,
  })

  const commit = (raw: string) => {
    const trimmed = raw.trim()
    if (trimmed === '') {
      setNum(null)
      setText('')
      return
    }
    const parsed = Number(trimmed.replace(',', '.'))
    if (!Number.isFinite(parsed)) {
      setText(format(num))
      return
    }
    const next = round(clamp(parsed, min, max), step)
    setNum(next)
    setText(format(next))
  }

  const stepBy = (delta: number) => {
    const typed = text.trim() === '' ? Number.NaN : Number(text.trim().replace(',', '.'))
    const current = Number.isFinite(typed) ? typed : num
    const base = current ?? (min !== undefined ? min - delta : 0)
    const next = round(clamp(base + delta, min, max), step)
    setNum(next)
    setText(format(next))
  }

  return (
    <div
      data-invalid={field.invalid || undefined}
      data-disabled={disabled || undefined}
      className={cn(controlVariants({ size }))}
    >
      <input
        {...props}
        id={field.id}
        type="text"
        inputMode="decimal"
        role="spinbutton"
        autoComplete="off"
        aria-describedby={field['aria-describedby']}
        aria-invalid={field['aria-invalid']}
        aria-valuenow={num ?? undefined}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuetext={num === null ? 'empty' : unit ? `${num} ${unit}` : undefined}
        disabled={disabled}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => {
          focused.current = true
          onFocus?.(e)
        }}
        onBlur={(e) => {
          focused.current = false
          commit(e.target.value)
          bump((n) => n + 1)
          onBlur?.(e)
        }}
        onKeyDown={(e) => {
          onKeyDown?.(e)
          if (e.defaultPrevented) return
          const big = e.shiftKey ? 10 : 1
          switch (e.key) {
            case 'ArrowUp':
              e.preventDefault()
              stepBy(step * big)
              break
            case 'ArrowDown':
              e.preventDefault()
              stepBy(-step * big)
              break
            case 'PageUp':
              e.preventDefault()
              stepBy(step * 10)
              break
            case 'PageDown':
              e.preventDefault()
              stepBy(-step * 10)
              break
            case 'Home':
              if (min !== undefined) {
                e.preventDefault()
                setNum(min)
              }
              break
            case 'End':
              if (max !== undefined) {
                e.preventDefault()
                setNum(max)
              }
              break
            case 'Enter':
              commit(e.currentTarget.value)
              break
          }
        }}
        className={cn(bareInput, mono && 'font-mono tabular-nums', className)}
      />
      {unit ? (
        <span className="shrink-0 text-xs text-fg-muted" aria-hidden>
          {unit}
        </span>
      ) : null}
      {hideSteppers || disabled ? null : (
        <span className="-mr-1 flex shrink-0 flex-col">
          <button
            type="button"
            tabIndex={-1}
            aria-label="Increase"
            onClick={() => stepBy(step)}
            className="flex h-3 w-4 items-center justify-center rounded-xs text-fg-muted hover:bg-surface-hover hover:text-fg"
          >
            <ChevronUp className="size-3" aria-hidden />
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label="Decrease"
            onClick={() => stepBy(-step)}
            className="flex h-3 w-4 items-center justify-center rounded-xs text-fg-muted hover:bg-surface-hover hover:text-fg"
          >
            <ChevronDown className="size-3" aria-hidden />
          </button>
        </span>
      )}
    </div>
  )
}
