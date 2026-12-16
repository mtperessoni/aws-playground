import type { ComponentProps } from 'react'
import { cn } from '../cn'

export interface CardProps extends ComponentProps<'div'> {
  /** Hover feedback for a card that is itself clickable (put a real button or link inside it). */
  interactive?: boolean
  /** Raised cards cast a shadow; flat cards only have a border. */
  flat?: boolean
}

export function Card({ interactive, flat, className, ...props }: CardProps) {
  return (
    <div
      className={cn(
        'rounded-lg border border-border bg-surface-raised text-fg',
        !flat && 'shadow-sm',
        interactive &&
          'transition-colors duration-fast hover:border-border-strong hover:bg-surface-hover',
        className,
      )}
      {...props}
    />
  )
}

export function CardHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex flex-col gap-0.5 p-4 pb-2', className)} {...props} />
}

export function CardTitle({ className, ...props }: ComponentProps<'h3'>) {
  return <h3 className={cn('text-lg font-semibold leading-6', className)} {...props} />
}

export function CardDescription({ className, ...props }: ComponentProps<'p'>) {
  return <p className={cn('text-sm text-fg-muted', className)} {...props} />
}

export function CardContent({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('p-4 pt-2', className)} {...props} />
}

export function CardFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn('flex items-center gap-2 border-t border-border p-3', className)}
      {...props}
    />
  )
}
