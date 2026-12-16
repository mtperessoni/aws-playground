import { cva, type VariantProps } from 'class-variance-authority'
import { Tabs as TabsPrimitive } from 'radix-ui'
import { type ComponentProps, createContext, useContext } from 'react'
import { cn } from '../cn'

type Variant = 'line' | 'pill'
const VariantContext = createContext<Variant>('line')

export function Tabs({ className, ...props }: ComponentProps<typeof TabsPrimitive.Root>) {
  return <TabsPrimitive.Root className={cn('flex min-h-0 flex-col', className)} {...props} />
}

const list = cva('flex shrink-0 items-center', {
  variants: {
    variant: {
      line: 'gap-1 border-b border-border',
      pill: 'gap-0.5 rounded-md border border-border bg-surface-sunken p-0.5 self-start',
    },
  },
  defaultVariants: { variant: 'line' },
})

export interface TabsListProps
  extends ComponentProps<typeof TabsPrimitive.List>,
    VariantProps<typeof list> {}

/** `variant="line"` for panel tabs, `"pill"` for a compact switch between views. Needs an `aria-label`. */
export function TabsList({ className, variant = 'line', ...props }: TabsListProps) {
  return (
    <VariantContext.Provider value={variant ?? 'line'}>
      <TabsPrimitive.List className={cn(list({ variant }), className)} {...props} />
    </VariantContext.Provider>
  )
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  const variant = useContext(VariantContext)
  return (
    <TabsPrimitive.Trigger
      className={cn(
        'focus-ring inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-medium text-fg-muted transition-colors duration-fast hover:text-fg',
        'disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4',
        variant === 'line' &&
          '-mb-px h-9 border-b-2 border-transparent px-3 data-[state=active]:border-primary data-[state=active]:text-fg',
        variant === 'pill' &&
          'h-7 rounded-sm px-3 data-[state=active]:bg-surface data-[state=active]:text-fg data-[state=active]:shadow-xs',
        className,
      )}
      {...props}
    />
  )
}

export function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      className={cn('focus-ring min-h-0 flex-1 outline-none', className)}
      {...props}
    />
  )
}
