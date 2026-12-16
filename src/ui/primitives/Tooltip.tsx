import { Tooltip as TooltipPrimitive } from 'radix-ui'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../cn'
import { Kbd } from './Kbd'

export const TooltipProvider = TooltipPrimitive.Provider

export interface TooltipProps {
  /** What the tooltip says. Keep it short; it is a label, not documentation. */
  content: ReactNode
  /** Keyboard shortcut shown next to the text, e.g. `Ctrl+S`. */
  shortcut?: string
  side?: ComponentProps<typeof TooltipPrimitive.Content>['side']
  align?: ComponentProps<typeof TooltipPrimitive.Content>['align']
  delayDuration?: number
  /** Controlled open state (rarely needed). */
  open?: boolean
  children: ReactNode
  className?: string
}

/**
 * Wrap exactly one focusable element. Opens on hover and on keyboard focus; Esc closes it.
 * It repeats a label, so never put information in a tooltip that is not available elsewhere.
 */
export function Tooltip({
  content,
  shortcut,
  side = 'top',
  align = 'center',
  delayDuration = 400,
  open,
  children,
  className,
}: TooltipProps) {
  return (
    <TooltipPrimitive.Provider delayDuration={delayDuration} skipDelayDuration={200}>
      <TooltipPrimitive.Root open={open}>
        <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            side={side}
            align={align}
            sideOffset={6}
            collisionPadding={8}
            className={cn(
              'z-tooltip flex max-w-72 items-center gap-2 rounded-md bg-surface-inverse px-2 py-1 text-xs text-fg-inverse shadow-md',
              'data-[state=delayed-open]:animate-fade-in data-[state=instant-open]:animate-fade-in',
              className,
            )}
          >
            {content}
            {shortcut ? <Kbd inverse>{shortcut}</Kbd> : null}
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  )
}
