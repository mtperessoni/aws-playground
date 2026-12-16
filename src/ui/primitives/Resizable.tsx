import type { ComponentProps } from 'react'
import { Group, Panel, Separator } from 'react-resizable-panels'
import { cn } from '../cn'

export { useGroupRef, usePanelRef } from 'react-resizable-panels'

/** A row (`orientation="horizontal"`) or column (`"vertical"`) of resizable panels. */
export function ResizablePanelGroup({ className, ...props }: ComponentProps<typeof Group>) {
  return <Group className={cn('size-full', className)} {...props} />
}

/**
 * One panel. Sizes: a number is pixels, a string without a unit is a percentage
 * (`defaultSize="25"`, `minSize={240}`).
 */
export function ResizablePanel({ className, ...props }: ComponentProps<typeof Panel>) {
  return <Panel className={cn('min-h-0 min-w-0', className)} {...props} />
}

export interface ResizableHandleProps extends ComponentProps<typeof Separator> {
  orientation?: 'horizontal' | 'vertical'
}

/**
 * Drag, or focus and use the arrow keys, to resize the neighbours. Keep it a direct child of the
 * group, between two panels. `orientation` is the direction of the GROUP it sits in.
 */
export function ResizableHandle({
  className,
  orientation = 'horizontal',
  ...props
}: ResizableHandleProps) {
  return (
    <Separator
      className={cn(
        'focus-ring relative shrink-0 bg-border transition-colors duration-fast',
        'hover:bg-primary data-[separator=active]:bg-primary data-[separator=hover]:bg-primary',
        orientation === 'horizontal'
          ? 'w-px after:absolute after:inset-y-0 after:-inset-x-1 after:content-[""]'
          : 'h-px after:absolute after:-inset-y-1 after:inset-x-0 after:content-[""]',
        className,
      )}
      {...props}
    />
  )
}
