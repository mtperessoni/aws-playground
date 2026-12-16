import { cva } from 'class-variance-authority'
import { ToggleGroup } from 'radix-ui'
import type { ReactNode } from 'react'
import { cn } from '../cn'
import { useControllableState } from '../hooks'

export interface SegmentedOption<T extends string = string> {
  value: T
  label?: ReactNode
  icon?: ReactNode
  /** Required when there is no text label (icon-only segment). */
  ariaLabel?: string
  disabled?: boolean
}

const item = cva(
  [
    'focus-ring inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-sm font-medium text-fg-muted',
    'transition-colors duration-fast hover:text-fg',
    'data-[state=on]:bg-surface data-[state=on]:text-fg data-[state=on]:shadow-xs',
    'disabled:pointer-events-none disabled:opacity-50',
  ],
  {
    variants: {
      size: {
        sm: 'h-6 px-2 text-xs [&_svg]:size-3.5',
        md: 'h-7 px-3 text-sm [&_svg]:size-4',
      },
    },
    defaultVariants: { size: 'md' },
  },
)

export interface SegmentedControlProps<T extends string = string> {
  options: SegmentedOption<T>[]
  value?: T
  defaultValue?: T
  onValueChange?: (value: T) => void
  size?: 'sm' | 'md'
  /** Names the group for screen readers: "Theme", "Zoom level". */
  'aria-label': string
  className?: string
}

/** Pick exactly one of a few views or modes. Always has a value; cannot be deselected. */
export function SegmentedControl<T extends string = string>({
  options,
  value,
  defaultValue,
  onValueChange,
  size,
  className,
  'aria-label': ariaLabel,
}: SegmentedControlProps<T>) {
  const first = options[0]?.value as T
  const [current, setCurrent] = useControllableState<T>(value, defaultValue ?? first, onValueChange)
  return (
    <ToggleGroup.Root
      type="single"
      value={current}
      onValueChange={(v) => {
        if (v) setCurrent(v as T)
      }}
      aria-label={ariaLabel}
      className={cn(
        'inline-flex items-center gap-0.5 rounded-md border border-border bg-surface-sunken p-0.5',
        className,
      )}
    >
      {options.map((o) => (
        <ToggleGroup.Item
          key={o.value}
          value={o.value}
          disabled={o.disabled}
          aria-label={o.ariaLabel}
          className={item({ size })}
        >
          {o.icon}
          {o.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  )
}
