import { cva, type VariantProps } from 'class-variance-authority'
import { Slot } from 'radix-ui'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../cn'
import { Spinner } from './Spinner'

export const buttonVariants = cva(
  [
    'focus-ring inline-flex shrink-0 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium',
    'transition-colors duration-fast',
    'disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50',
  ],
  {
    variants: {
      variant: {
        primary: 'bg-primary text-on-primary hover:bg-primary-hover active:bg-primary-active',
        secondary:
          'border border-border-strong bg-surface text-fg hover:bg-surface-hover active:bg-surface-active',
        ghost: 'text-fg hover:bg-surface-hover active:bg-surface-active',
        subtle:
          'bg-primary-subtle text-primary-fg hover:bg-primary-subtle-hover active:bg-primary-subtle-hover',
        danger: 'bg-fail-solid text-on-solid hover:opacity-90 active:opacity-80',
        link: 'h-auto px-0 text-fg-link underline underline-offset-2 hover:no-underline',
      },
      size: {
        sm: 'h-7 px-2.5 text-xs [&_svg]:size-3.5',
        md: 'h-8 px-3 text-sm [&_svg]:size-4',
        lg: 'h-10 px-4 text-base [&_svg]:size-4',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
)

export interface ButtonProps extends ComponentProps<'button'>, VariantProps<typeof buttonVariants> {
  /** Render the child element (for example a link) with button styling. */
  asChild?: boolean
  /** Shows a spinner, sets `aria-busy` and ignores clicks. */
  loading?: boolean
  leadingIcon?: ReactNode
  trailingIcon?: ReactNode
}

export function Button({
  variant,
  size,
  asChild,
  loading,
  leadingIcon,
  trailingIcon,
  className,
  children,
  disabled,
  type = 'button',
  ...props
}: ButtonProps) {
  const classes = cn(buttonVariants({ variant, size }), className)
  if (asChild) {
    return (
      <Slot.Root className={classes} {...props}>
        {children}
      </Slot.Root>
    )
  }
  return (
    <button
      type={type}
      className={classes}
      disabled={disabled}
      aria-busy={loading || undefined}
      {...props}
      onClick={loading ? undefined : props.onClick}
    >
      {loading ? <Spinner size="sm" label={null} className="text-current" /> : leadingIcon}
      {children}
      {!loading && trailingIcon}
    </button>
  )
}
