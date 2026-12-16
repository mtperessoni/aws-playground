import type { ComponentProps } from 'react'
import { cn } from '../cn'

/** Placeholder block while content loads. Hidden from assistive tech; announce loading elsewhere. */
export function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      aria-hidden
      className={cn('animate-pulse rounded-md bg-surface-active', className)}
      {...props}
    />
  )
}
