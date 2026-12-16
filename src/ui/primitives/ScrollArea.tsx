import { ScrollArea as ScrollAreaPrimitive } from 'radix-ui'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../cn'

export interface ScrollAreaProps extends ComponentProps<typeof ScrollAreaPrimitive.Root> {
  /**
   * Make the scrolling region keyboard-focusable (arrow keys scroll it). Turn it on for a region
   * that has no focusable content; give it an `aria-label` through `viewportLabel`.
   */
  focusable?: boolean
  viewportLabel?: string
  horizontal?: boolean
  children?: ReactNode
}

function Bar({ orientation }: { orientation: 'vertical' | 'horizontal' }) {
  return (
    <ScrollAreaPrimitive.Scrollbar
      orientation={orientation}
      className={cn(
        'flex touch-none select-none p-0.5 transition-colors duration-fast',
        orientation === 'vertical' ? 'h-full w-2.5' : 'h-2.5 flex-col',
      )}
    >
      <ScrollAreaPrimitive.Thumb className="relative flex-1 rounded-full bg-border-strong" />
    </ScrollAreaPrimitive.Scrollbar>
  )
}

/** Styled scrollbars over a native scroll container. Give it a bounded height or flex parent. */
export function ScrollArea({
  className,
  children,
  focusable,
  viewportLabel,
  horizontal,
  ...props
}: ScrollAreaProps) {
  return (
    <ScrollAreaPrimitive.Root className={cn('relative overflow-hidden', className)} {...props}>
      <ScrollAreaPrimitive.Viewport
        tabIndex={focusable ? 0 : undefined}
        role={focusable ? 'region' : undefined}
        aria-label={focusable ? viewportLabel : undefined}
        className="focus-ring size-full rounded-[inherit]"
      >
        {children}
      </ScrollAreaPrimitive.Viewport>
      <Bar orientation="vertical" />
      {horizontal ? <Bar orientation="horizontal" /> : null}
      <ScrollAreaPrimitive.Corner />
    </ScrollAreaPrimitive.Root>
  )
}
