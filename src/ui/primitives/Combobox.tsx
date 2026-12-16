import type { VariantProps } from 'class-variance-authority'
import { Command } from 'cmdk'
import { Check, ChevronsUpDown } from 'lucide-react'
import { Popover as PopoverPrimitive } from 'radix-ui'
import { type ReactNode, useState } from 'react'
import { cn } from '../cn'
import { useControllableState } from '../hooks'
import { controlVariants } from './controlStyles'
import { useFieldProps } from './Field'

export interface ComboboxOption {
  value: string
  label: string
  description?: ReactNode
  /** Extra words matched by the search (`load balancer` for `alb`). */
  keywords?: string[]
  disabled?: boolean
}

export interface ComboboxProps extends Pick<VariantProps<typeof controlVariants>, 'size'> {
  options: ComboboxOption[]
  value?: string | null
  defaultValue?: string | null
  onValueChange?: (value: string | null) => void
  placeholder?: string
  searchPlaceholder?: string
  emptyText?: string
  invalid?: boolean
  disabled?: boolean
  /** Lets the learner clear the value by choosing the selected option again. */
  clearable?: boolean
  id?: string
  'aria-label'?: string
  'aria-describedby'?: string
  className?: string
}

/** Searchable single select (cmdk in a popover). Use for lists longer than about eight options. */
export function Combobox({
  options,
  value,
  defaultValue = null,
  onValueChange,
  placeholder = 'Select…',
  searchPlaceholder = 'Search…',
  emptyText = 'No results',
  size,
  invalid,
  disabled,
  clearable,
  id,
  'aria-label': ariaLabel,
  'aria-describedby': describedBy,
  className,
}: ComboboxProps) {
  const [open, setOpen] = useState(false)
  const [current, setCurrent] = useControllableState<string | null>(
    value,
    defaultValue,
    onValueChange,
  )
  const field = useFieldProps({ id, 'aria-describedby': describedBy, invalid })
  const selected = options.find((o) => o.value === current)

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-label={ariaLabel}
          id={field.id}
          aria-describedby={field['aria-describedby']}
          aria-invalid={field['aria-invalid']}
          aria-required={field['aria-required']}
          disabled={disabled}
          data-invalid={field.invalid || undefined}
          data-disabled={disabled || undefined}
          className={cn(
            controlVariants({ size }),
            'focus-ring cursor-pointer justify-between text-left',
            !selected && 'text-fg-subtle',
            className,
          )}
        >
          <span className="truncate">{selected ? selected.label : placeholder}</span>
          <ChevronsUpDown className="size-4 shrink-0 text-fg-muted" aria-hidden />
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          sideOffset={4}
          collisionPadding={8}
          className="z-popover w-(--radix-popover-trigger-width) min-w-56 rounded-lg border border-border bg-surface-raised p-0 shadow-lg outline-none data-[state=open]:animate-pop-in"
        >
          <Command
            className="flex flex-col"
            filter={(itemValue, search, keywords) => {
              const hay = `${itemValue} ${(keywords ?? []).join(' ')}`.toLowerCase()
              return hay.includes(search.trim().toLowerCase()) ? 1 : 0
            }}
          >
            <Command.Input
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="h-9 w-full border-b border-border bg-transparent px-3 text-sm text-fg outline-none placeholder:text-fg-subtle"
            />
            <Command.List className="max-h-64 overflow-auto p-1">
              <Command.Empty className="px-3 py-6 text-center text-sm text-fg-muted">
                {emptyText}
              </Command.Empty>
              {options.map((o) => (
                <Command.Item
                  key={o.value}
                  value={o.value}
                  keywords={[o.label, ...(o.keywords ?? [])]}
                  disabled={o.disabled}
                  onSelect={() => {
                    setCurrent(clearable && o.value === current ? null : o.value)
                    setOpen(false)
                  }}
                  className="flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm text-fg data-[disabled=true]:opacity-50 data-[selected=true]:bg-surface-hover"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{o.label}</span>
                    {o.description ? (
                      <span className="block truncate text-xs text-fg-muted">{o.description}</span>
                    ) : null}
                  </span>
                  {o.value === current ? (
                    <Check className="size-4 shrink-0 text-primary-fg" aria-hidden />
                  ) : null}
                </Command.Item>
              ))}
            </Command.List>
          </Command>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  )
}
