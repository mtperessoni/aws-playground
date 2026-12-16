import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../cn'
import { buttonVariants } from './Button'
import { Spinner } from './Spinner'
import { Tooltip } from './Tooltip'

const iconButtonSize = cva('', {
  variants: {
    size: {
      sm: 'size-7 px-0 [&_svg]:size-3.5',
      md: 'size-8 px-0 [&_svg]:size-4',
      lg: 'size-10 px-0 [&_svg]:size-5',
    },
  },
  defaultVariants: { size: 'md' },
})

export interface IconButtonProps
  extends Omit<ComponentProps<'button'>, 'aria-label' | 'children'>,
    Omit<VariantProps<typeof buttonVariants>, 'size'>,
    VariantProps<typeof iconButtonSize> {
  /** Accessible name. Required: an icon alone says nothing to a screen reader. */
  label: string
  icon: ReactNode
  /** Show the label as a tooltip (default). Turn off when a parent already shows one. */
  tooltip?: boolean
  shortcut?: string
  loading?: boolean
}

export function IconButton({
  label,
  icon,
  tooltip = true,
  shortcut,
  variant = 'ghost',
  size,
  loading,
  className,
  type = 'button',
  ...props
}: IconButtonProps) {
  const button = (
    <button
      type={type}
      aria-label={label}
      aria-busy={loading || undefined}
      className={cn(buttonVariants({ variant, size: null }), iconButtonSize({ size }), className)}
      {...props}
    >
      {loading ? <Spinner size="sm" label={null} className="text-current" /> : icon}
    </button>
  )
  if (!tooltip) return button
  return (
    <Tooltip content={label} shortcut={shortcut}>
      {button}
    </Tooltip>
  )
}
