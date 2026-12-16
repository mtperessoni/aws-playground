import { Check, Minus } from 'lucide-react'
import { Checkbox as CheckboxPrimitive } from 'radix-ui'
import { type ComponentProps, type ReactNode, useId } from 'react'
import { cn } from '../cn'
import { Label } from './Field'

export interface CheckboxProps
  extends Omit<ComponentProps<typeof CheckboxPrimitive.Root>, 'children'> {
  label?: ReactNode
  description?: ReactNode
  invalid?: boolean
}

/** Boolean choice with a visible label. `checked="indeterminate"` shows the mixed state. */
export function Checkbox({
  label,
  description,
  invalid,
  className,
  id,
  'aria-describedby': describedBy,
  ...props
}: CheckboxProps) {
  const auto = useId()
  const cid = id ?? auto
  const descId = `${cid}-desc`
  const box = (
    <CheckboxPrimitive.Root
      id={cid}
      aria-describedby={
        [describedBy, description ? descId : undefined].filter(Boolean).join(' ') || undefined
      }
      aria-invalid={invalid || undefined}
      className={cn(
        'focus-ring group mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-xs border border-border-strong bg-surface text-on-primary',
        'transition-colors duration-fast hover:border-fg-muted',
        'data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary',
        'disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-fail-indicator',
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator>
        <Check
          className="hidden size-3 group-data-[state=checked]:block"
          strokeWidth={3}
          aria-hidden
        />
        <Minus
          className="hidden size-3 group-data-[state=indeterminate]:block"
          strokeWidth={3}
          aria-hidden
        />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
  if (!label) return box
  return (
    <div className="flex items-start gap-2">
      {box}
      <div className="flex flex-col">
        <Label htmlFor={cid} className="cursor-pointer">
          {label}
        </Label>
        {description ? (
          <span id={descId} className="text-xs text-fg-muted">
            {description}
          </span>
        ) : null}
      </div>
    </div>
  )
}
