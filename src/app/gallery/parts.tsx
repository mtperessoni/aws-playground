import type { ReactNode } from 'react'
import { cn } from '@/ui'

export interface SectionDef {
  id: string
  title: string
  description: string
  render: () => ReactNode
}

/** A top-level gallery section (an `h2`). */
export function Section({
  id,
  title,
  description,
  children,
}: {
  id: string
  title: string
  description: string
  children: ReactNode
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-20 border-b border-border py-8 last:border-b-0"
    >
      <h2 id={`${id}-title`} className="text-2xl font-semibold leading-8">
        {title}
      </h2>
      <p className="mt-1 max-w-3xl text-sm text-fg-muted">{description}</p>
      <div className="mt-6 flex flex-col gap-8">{children}</div>
    </section>
  )
}

/** A titled group of examples (an `h3`). */
export function Demo({
  title,
  note,
  children,
  className,
}: {
  title: string
  note?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <div className="flex flex-col gap-3" data-demo={title}>
      <div>
        <h3 className="text-lg font-semibold leading-6">{title}</h3>
        {note ? <p className="mt-0.5 max-w-3xl text-sm text-fg-muted">{note}</p> : null}
      </div>
      <div className={cn('flex flex-wrap items-start gap-4', className)}>{children}</div>
    </div>
  )
}

/** A small caption under or above one example. */
export function Caption({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn('text-xs text-fg-muted', className)}>{children}</p>
}

/** One example with its label. */
export function Item({
  label,
  children,
  className,
}: {
  label: string
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-start gap-1.5', className)}>
      <Caption>{label}</Caption>
      {children}
    </div>
  )
}
