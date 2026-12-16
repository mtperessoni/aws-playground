import type { ComponentProps } from 'react'
import { cn } from '../cn'

export interface KbdProps extends ComponentProps<'kbd'> {
  /** Use on an inverse surface (tooltips). */
  inverse?: boolean
}

/** A keyboard key or shortcut: `<Kbd>Ctrl+K</Kbd>`. */
export function Kbd({ inverse, className, ...props }: KbdProps) {
  return (
    <kbd
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-sm border px-1 font-mono text-xs leading-none',
        inverse
          ? 'border-fg-inverse/30 bg-fg-inverse/10 text-fg-inverse'
          : 'border-border-strong bg-surface-sunken text-fg-muted',
        className,
      )}
      {...props}
    />
  )
}
