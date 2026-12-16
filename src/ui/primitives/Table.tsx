import type { ComponentProps } from 'react'
import { cn } from '../cn'

export interface TableProps extends ComponentProps<'table'> {
  /** Class for the scroll wrapper. */
  wrapperClassName?: string
}

/** Semantic data table. Always give it a `<TableCaption>` (can be `sr-only`) or an `aria-label`. */
export function Table({ className, wrapperClassName, ...props }: TableProps) {
  return (
    <div className={cn('w-full overflow-auto rounded-lg border border-border', wrapperClassName)}>
      <table
        className={cn('w-full caption-bottom border-collapse text-sm', className)}
        {...props}
      />
    </div>
  )
}

export function TableCaption({ className, ...props }: ComponentProps<'caption'>) {
  return <caption className={cn('p-2 text-xs text-fg-muted', className)} {...props} />
}

export function TableHeader({ className, ...props }: ComponentProps<'thead'>) {
  return <thead className={cn('bg-surface-sunken', className)} {...props} />
}

export function TableBody({ className, ...props }: ComponentProps<'tbody'>) {
  return <tbody className={cn('[&_tr:last-child]:border-0', className)} {...props} />
}

export function TableRow({ className, ...props }: ComponentProps<'tr'>) {
  return (
    <tr
      className={cn(
        'border-b border-border transition-colors duration-fast hover:bg-surface-hover aria-selected:bg-primary-subtle',
        className,
      )}
      {...props}
    />
  )
}

export function TableHead({ className, ...props }: ComponentProps<'th'>) {
  return (
    <th
      scope="col"
      className={cn(
        'h-9 px-3 text-left text-xs font-semibold uppercase tracking-wide text-fg-muted',
        className,
      )}
      {...props}
    />
  )
}

export function TableCell({ className, ...props }: ComponentProps<'td'>) {
  return <td className={cn('px-3 py-2 align-middle text-fg', className)} {...props} />
}
