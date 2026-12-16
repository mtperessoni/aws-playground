import { cva } from 'class-variance-authority'
import { CircleCheck, Info, OctagonX, TriangleAlert } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../cn'

const callout = cva('flex gap-3 rounded-lg border p-3 text-sm', {
  variants: {
    tone: {
      info: 'border-info-border bg-info-subtle text-info-fg',
      warn: 'border-warn-border bg-warn-subtle text-warn-fg',
      block: 'border-fail-border bg-fail-subtle text-fail-fg',
      success: 'border-ok-border bg-ok-subtle text-ok-fg',
    },
  },
  defaultVariants: { tone: 'info' },
})

const ICON = {
  info: Info,
  warn: TriangleAlert,
  block: OctagonX,
  success: CircleCheck,
} as const

export interface CalloutProps extends Omit<ComponentProps<'div'>, 'title'> {
  tone?: keyof typeof ICON
  title?: ReactNode
  /** A button or link offered with the message. */
  action?: ReactNode
}

/**
 * An inline message. `block` and `warn` are announced as alerts, `info` and `success` as status.
 * The icon and the title carry the meaning, so it never relies on colour alone.
 */
export function Callout({
  tone = 'info',
  title,
  action,
  className,
  children,
  ...props
}: CalloutProps) {
  const Icon = ICON[tone]
  return (
    <div
      role={tone === 'block' || tone === 'warn' ? 'alert' : 'status'}
      data-tone={tone}
      className={cn(callout({ tone }), className)}
      {...props}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold leading-5">{title}</p> : null}
        {children ? <div className={cn('leading-5', title && 'mt-0.5')}>{children}</div> : null}
        {action ? <div className="mt-2">{action}</div> : null}
      </div>
    </div>
  )
}
