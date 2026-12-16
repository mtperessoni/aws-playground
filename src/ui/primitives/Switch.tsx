import { cva, type VariantProps } from 'class-variance-authority'
import { Switch as SwitchPrimitive } from 'radix-ui'
import { type ComponentProps, type ReactNode, useId } from 'react'
import { cn } from '../cn'
import { Label } from './Field'

const track = cva(
  [
    'focus-ring peer inline-flex shrink-0 cursor-pointer items-center rounded-full border border-transparent',
    'transition-colors duration-fast',
    'bg-border-strong data-[state=checked]:bg-primary',
    'disabled:cursor-not-allowed disabled:opacity-50',
  ],
  {
    variants: { size: { sm: 'h-4 w-7', md: 'h-5 w-9' } },
    defaultVariants: { size: 'md' },
  },
)
const thumb = cva(
  'pointer-events-none block rounded-full bg-surface shadow-sm transition-transform duration-fast',
  {
    variants: {
      size: {
        sm: 'size-3 translate-x-0.5 data-[state=checked]:translate-x-3.5',
        md: 'size-4 translate-x-0.5 data-[state=checked]:translate-x-4.5',
      },
    },
    defaultVariants: { size: 'md' },
  },
)

export interface SwitchProps
  extends Omit<ComponentProps<typeof SwitchPrimitive.Root>, 'children'>,
    VariantProps<typeof track> {
  label?: ReactNode
  description?: ReactNode
}

/** On/off setting that applies immediately. Use Checkbox when the choice is submitted later. */
export function Switch({ label, description, size, className, id, ...props }: SwitchProps) {
  const auto = useId()
  const sid = id ?? auto
  const control = (
    <SwitchPrimitive.Root
      id={sid}
      aria-describedby={description ? `${sid}-desc` : undefined}
      className={cn(track({ size }), className)}
      {...props}
    >
      <SwitchPrimitive.Thumb className={thumb({ size })} />
    </SwitchPrimitive.Root>
  )
  if (!label) return control
  return (
    <div className="flex items-start gap-2.5">
      {control}
      <div className="flex flex-col">
        <Label htmlFor={sid} className="cursor-pointer">
          {label}
        </Label>
        {description ? (
          <span id={`${sid}-desc`} className="text-xs text-fg-muted">
            {description}
          </span>
        ) : null}
      </div>
    </div>
  )
}
