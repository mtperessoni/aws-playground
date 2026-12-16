import type { VariantProps } from 'class-variance-authority'
import { Search, X } from 'lucide-react'
import { type ComponentProps, type ReactNode, useRef, useState } from 'react'
import { cn } from '../cn'
import { bareInput, controlVariants } from './controlStyles'
import { useFieldProps } from './Field'

export interface InputProps
  extends Omit<ComponentProps<'input'>, 'size' | 'prefix'>,
    Pick<VariantProps<typeof controlVariants>, 'size'> {
  invalid?: boolean
  /** Decoration before the text (icon or short text such as `https://`). */
  leading?: ReactNode
  /** Decoration after the text (icon, unit, button). */
  trailing?: ReactNode
  /** Use the monospace face: CIDRs, ids, ARNs. */
  mono?: boolean
  wrapperClassName?: string
}

/** Single-line text. Inside a `<Field>` it takes its id, description and invalid state from it. */
export function Input({
  size,
  invalid,
  leading,
  trailing,
  mono,
  className,
  wrapperClassName,
  disabled,
  ...props
}: InputProps) {
  const field = useFieldProps({
    id: props.id,
    'aria-describedby': props['aria-describedby'],
    'aria-invalid': props['aria-invalid'],
    invalid,
    required: props.required,
  })
  return (
    <div
      data-invalid={field.invalid || undefined}
      data-disabled={disabled || undefined}
      className={cn(controlVariants({ size }), wrapperClassName)}
    >
      {leading ? <span className="flex shrink-0 items-center text-fg-muted">{leading}</span> : null}
      <input
        {...props}
        id={field.id}
        aria-describedby={field['aria-describedby']}
        aria-invalid={field['aria-invalid']}
        aria-required={field['aria-required']}
        disabled={disabled}
        className={cn(bareInput, mono && 'font-mono', className)}
      />
      {trailing ? (
        <span className="flex shrink-0 items-center text-fg-muted">{trailing}</span>
      ) : null}
    </div>
  )
}

export interface TextareaProps extends ComponentProps<'textarea'> {
  invalid?: boolean
  mono?: boolean
}

export function Textarea({
  invalid,
  mono,
  className,
  disabled,
  rows = 3,
  ...props
}: TextareaProps) {
  const field = useFieldProps({
    id: props.id,
    'aria-describedby': props['aria-describedby'],
    'aria-invalid': props['aria-invalid'],
    invalid,
    required: props.required,
  })
  return (
    <textarea
      {...props}
      rows={rows}
      id={field.id}
      aria-describedby={field['aria-describedby']}
      aria-invalid={field['aria-invalid']}
      aria-required={field['aria-required']}
      disabled={disabled}
      data-invalid={field.invalid || undefined}
      data-disabled={disabled || undefined}
      className={cn(
        controlVariants({ size: null }),
        'h-auto min-h-16 resize-y items-start px-2.5 py-1.5 text-sm outline-none placeholder:text-fg-subtle',
        'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus',
        mono && 'font-mono',
        className,
      )}
    />
  )
}

export interface SearchInputProps extends Omit<InputProps, 'type' | 'leading' | 'trailing'> {
  /** Called when the clear button or Esc empties the field. */
  onClear?: () => void
  clearLabel?: string
}

/** Search box with a leading icon, a clear button and Esc-to-clear. */
export function SearchInput({
  onClear,
  clearLabel = 'Clear search',
  onKeyDown,
  value,
  defaultValue,
  onChange,
  className,
  ...props
}: SearchInputProps) {
  const ref = useRef<HTMLInputElement>(null)
  const [text, setText] = useState(String(defaultValue ?? ''))
  const current = value !== undefined ? String(value) : text

  const clear = () => {
    const el = ref.current
    if (!el) return
    // Fire a real input event so controlled and uncontrolled usage both see the change.
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(el, '')
    el.dispatchEvent(new Event('input', { bubbles: true }))
    onClear?.()
    el.focus()
  }

  return (
    <Input
      {...props}
      ref={ref}
      type="search"
      value={value}
      defaultValue={defaultValue}
      onChange={(e) => {
        setText(e.target.value)
        onChange?.(e)
      }}
      leading={<Search className="size-4" aria-hidden />}
      trailing={
        current.length > 0 ? (
          <button
            type="button"
            aria-label={clearLabel}
            onClick={clear}
            className="focus-ring -mr-1 inline-flex size-5 items-center justify-center rounded-sm text-fg-muted hover:bg-surface-hover hover:text-fg"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        ) : null
      }
      onKeyDown={(e) => {
        onKeyDown?.(e)
        if (e.key === 'Escape' && !e.defaultPrevented && e.currentTarget.value) {
          e.preventDefault()
          e.stopPropagation()
          clear()
        }
      }}
      className={cn('[&::-webkit-search-cancel-button]:hidden', className)}
    />
  )
}
