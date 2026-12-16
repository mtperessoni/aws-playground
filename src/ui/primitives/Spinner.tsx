import { cva, type VariantProps } from 'class-variance-authority'
import { LoaderCircle } from 'lucide-react'
import type { ComponentProps } from 'react'
import { cn } from '../cn'

const spinnerVariants = cva('animate-spin text-fg-muted', {
  variants: {
    size: { sm: 'size-3.5', md: 'size-4', lg: 'size-6' },
  },
  defaultVariants: { size: 'md' },
})

export interface SpinnerProps
  extends Omit<ComponentProps<'span'>, 'children'>,
    VariantProps<typeof spinnerVariants> {
  /** Announced to screen readers. Pass `null` when a parent already announces the busy state. */
  label?: string | null
}

/** Indeterminate activity. Stops spinning under `prefers-reduced-motion` (tokens.css). */
export function Spinner({ size, label = 'Loading', className, ...props }: SpinnerProps) {
  const icon = <LoaderCircle className={spinnerVariants({ size })} aria-hidden />
  if (!label) {
    return (
      <span aria-hidden className={cn('inline-flex', className)} {...props}>
        {icon}
      </span>
    )
  }
  return (
    <span role="status" aria-label={label} className={cn('inline-flex', className)} {...props}>
      {icon}
    </span>
  )
}
