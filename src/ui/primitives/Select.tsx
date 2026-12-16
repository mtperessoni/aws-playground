import type { VariantProps } from 'class-variance-authority'
import { Check, ChevronDown } from 'lucide-react'
import { Select as SelectPrimitive } from 'radix-ui'
import type { ReactNode } from 'react'
import { cn } from '../cn'
import { controlVariants } from './controlStyles'
import { useFieldProps } from './Field'

export interface SelectOption {
  value: string
  label: ReactNode
  /** Plain-text name used by screen readers and type-ahead when `label` is not text. */
  textValue?: string
  disabled?: boolean
  /** Options with the same group name are listed under a heading. */
  group?: string
}

export interface SelectProps extends Pick<VariantProps<typeof controlVariants>, 'size'> {
  options: SelectOption[]
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  placeholder?: string
  invalid?: boolean
  disabled?: boolean
  required?: boolean
  name?: string
  id?: string
  'aria-label'?: string
  'aria-describedby'?: string
  className?: string
}

function renderItem(o: SelectOption) {
  return (
    <SelectPrimitive.Item
      key={o.value}
      value={o.value}
      disabled={o.disabled}
      textValue={o.textValue}
      className={cn(
        'relative flex h-8 cursor-default select-none items-center rounded-sm pr-8 pl-2 text-sm text-fg outline-none',
        'data-[highlighted]:bg-surface-hover data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
      )}
    >
      <SelectPrimitive.ItemText>{o.label}</SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator className="absolute right-2 inline-flex">
        <Check className="size-4 text-primary-fg" aria-hidden />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  )
}

/** Pick one of a fixed list. Use `Combobox` when the list is long enough to need search. */
export function Select({
  options,
  placeholder = 'Select…',
  size,
  invalid,
  className,
  disabled,
  required,
  id,
  'aria-label': ariaLabel,
  'aria-describedby': describedBy,
  ...root
}: SelectProps) {
  const field = useFieldProps({ id, 'aria-describedby': describedBy, invalid, required })
  const groups = new Map<string | undefined, SelectOption[]>()
  for (const o of options) groups.set(o.group, [...(groups.get(o.group) ?? []), o])

  return (
    <SelectPrimitive.Root disabled={disabled} required={required} {...root}>
      <SelectPrimitive.Trigger
        id={field.id}
        aria-label={ariaLabel}
        aria-describedby={field['aria-describedby']}
        aria-invalid={field['aria-invalid']}
        aria-required={field['aria-required']}
        data-invalid={field.invalid || undefined}
        data-disabled={disabled || undefined}
        className={cn(
          controlVariants({ size }),
          'focus-ring cursor-pointer justify-between data-[placeholder]:text-fg-subtle',
          className,
        )}
      >
        <span className="truncate">
          <SelectPrimitive.Value placeholder={placeholder} />
        </span>
        <SelectPrimitive.Icon>
          <ChevronDown className="size-4 text-fg-muted" aria-hidden />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={4}
          collisionPadding={8}
          className="z-popover max-h-72 min-w-(--radix-select-trigger-width) overflow-hidden rounded-lg border border-border bg-surface-raised p-1 shadow-lg data-[state=open]:animate-pop-in"
        >
          <SelectPrimitive.Viewport>
            {[...groups.entries()].map(([group, items]) =>
              group ? (
                <SelectPrimitive.Group key={group}>
                  <SelectPrimitive.Label className="px-2 py-1 text-xs font-medium text-fg-muted">
                    {group}
                  </SelectPrimitive.Label>
                  {items.map(renderItem)}
                </SelectPrimitive.Group>
              ) : (
                items.map(renderItem)
              ),
            )}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  )
}
