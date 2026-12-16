import { RadioGroup as RadioGroupPrimitive } from 'radix-ui'
import { type ComponentProps, type ReactNode, useId } from 'react'
import { cn } from '../cn'
import { Label } from './Field'

export function RadioGroup({
  className,
  ...props
}: ComponentProps<typeof RadioGroupPrimitive.Root>) {
  return <RadioGroupPrimitive.Root className={cn('flex flex-col gap-2', className)} {...props} />
}

export interface RadioItemProps
  extends Omit<ComponentProps<typeof RadioGroupPrimitive.Item>, 'children'> {
  label: ReactNode
  description?: ReactNode
}

/** One choice of a `RadioGroup`. Give the group an `aria-label` or `aria-labelledby`. */
export function RadioItem({ label, description, className, id, ...props }: RadioItemProps) {
  const auto = useId()
  const rid = id ?? auto
  return (
    <div className="flex items-start gap-2">
      <RadioGroupPrimitive.Item
        id={rid}
        aria-describedby={description ? `${rid}-desc` : undefined}
        className={cn(
          'focus-ring mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full border border-border-strong bg-surface',
          'transition-colors duration-fast hover:border-fg-muted data-[state=checked]:border-primary',
          'disabled:cursor-not-allowed disabled:opacity-50',
          className,
        )}
        {...props}
      >
        <RadioGroupPrimitive.Indicator className="block size-2 rounded-full bg-primary" />
      </RadioGroupPrimitive.Item>
      <div className="flex flex-col">
        <Label htmlFor={rid} className="cursor-pointer">
          {label}
        </Label>
        {description ? (
          <span id={`${rid}-desc`} className="text-xs text-fg-muted">
            {description}
          </span>
        ) : null}
      </div>
    </div>
  )
}
