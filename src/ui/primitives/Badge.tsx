import { cva, type VariantProps } from 'class-variance-authority'
import { Info, Lightbulb, OctagonX, TriangleAlert } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../cn'

export const badgeVariants = cva(
  'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border font-medium leading-none [&_svg]:size-3',
  {
    variants: {
      tone: {
        neutral: 'border-border bg-surface-sunken text-fg-muted',
        brand: 'border-primary-border bg-primary-subtle text-primary-fg',
        ok: 'border-ok-border bg-ok-subtle text-ok-fg',
        warn: 'border-warn-border bg-warn-subtle text-warn-fg',
        fail: 'border-fail-border bg-fail-subtle text-fail-fg',
        info: 'border-info-border bg-info-subtle text-info-fg',
        outline: 'border-border-strong bg-transparent text-fg',
      },
      size: {
        sm: 'h-5 px-2 text-xs',
        md: 'h-6 px-2.5 text-xs',
      },
    },
    defaultVariants: { tone: 'neutral', size: 'sm' },
  },
)

export interface BadgeProps extends ComponentProps<'span'>, VariantProps<typeof badgeVariants> {
  icon?: ReactNode
}

/** A short status or label. Never colour alone: pair the tone with text (and an icon for status). */
export function Badge({ tone, size, icon, className, children, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ tone, size }), className)} {...props}>
      {icon}
      {children}
    </span>
  )
}

/** Rule severities (`advice` is a best practice) plus `info` for notes that are not rule results. */
export type SeverityLevel = 'block' | 'warn' | 'advice' | 'info'

const SEVERITY = {
  block: { tone: 'fail', label: 'Blocked', Icon: OctagonX },
  warn: { tone: 'warn', label: 'Warning', Icon: TriangleAlert },
  advice: { tone: 'brand', label: 'Best practice', Icon: Lightbulb },
  info: { tone: 'info', label: 'Info', Icon: Info },
} as const

export interface SeverityBadgeProps extends Omit<BadgeProps, 'tone' | 'icon'> {
  severity: SeverityLevel
  /** Override the default text (`Blocked`, `Warning`, `Best practice`, `Info`). */
  label?: string
}

/**
 * Rule severity: `block` = AWS rejects it, `warn` = AWS allows it but advises against,
 * `advice` = an AWS best practice not followed yet, `info` = a note.
 */
export function SeverityBadge({ severity, label, children, ...props }: SeverityBadgeProps) {
  const { tone, label: defaultLabel, Icon } = SEVERITY[severity]
  return (
    <Badge tone={tone} icon={<Icon aria-hidden />} data-severity={severity} {...props}>
      {children ?? label ?? defaultLabel}
    </Badge>
  )
}
