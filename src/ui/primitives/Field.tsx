import { Label as LabelPrimitive } from 'radix-ui'
import { type ComponentProps, createContext, type ReactNode, useContext, useId } from 'react'
import { cn } from '../cn'

interface FieldContextValue {
  id: string
  helpId: string
  errorId: string
  invalid: boolean
  required: boolean
  hasHelp: boolean
}

const FieldContext = createContext<FieldContextValue | null>(null)

/** What a control inside a `<Field>` needs: id, aria-describedby, aria-invalid, aria-required. */
export function useFieldProps(own: {
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean | 'true' | 'false' | 'grammar' | 'spelling'
  invalid?: boolean
  required?: boolean
}) {
  const ctx = useContext(FieldContext)
  const describedBy =
    [
      own['aria-describedby'],
      ctx?.hasHelp ? ctx.helpId : undefined,
      ctx?.invalid ? ctx.errorId : undefined,
    ]
      .filter(Boolean)
      .join(' ') || undefined
  const invalid =
    own.invalid ?? (own['aria-invalid'] ? own['aria-invalid'] !== 'false' : ctx?.invalid)
  return {
    id: own.id ?? ctx?.id,
    'aria-describedby': describedBy,
    'aria-invalid': invalid ? true : undefined,
    'aria-required': (own.required ?? ctx?.required) ? true : undefined,
    invalid: Boolean(invalid),
  }
}

export function Label({ className, ...props }: ComponentProps<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root
      className={cn('select-none text-sm font-medium leading-5 text-fg', className)}
      {...props}
    />
  )
}

export interface FieldProps {
  label: ReactNode
  /** Short hint under the control. */
  help?: ReactNode
  /** Error text. When set the control is marked invalid and the message is announced. */
  error?: ReactNode
  required?: boolean
  /** Visually hide the label (it stays for screen readers). */
  hideLabel?: boolean
  className?: string
  /** One control: Input, NumberInput, Textarea, Select, Combobox, SearchInput. */
  children: ReactNode
}

/** Label + control + help + error, wired with ids and ARIA so features never do it by hand. */
export function Field({
  label,
  help,
  error,
  required,
  hideLabel,
  className,
  children,
}: FieldProps) {
  const id = useId()
  const value: FieldContextValue = {
    id,
    helpId: `${id}-help`,
    errorId: `${id}-error`,
    invalid: Boolean(error),
    required: Boolean(required),
    hasHelp: Boolean(help),
  }
  return (
    <FieldContext.Provider value={value}>
      <div className={cn('flex flex-col gap-1.5', className)}>
        <Label htmlFor={id} className={hideLabel ? 'sr-only' : undefined}>
          {label}
          {required ? (
            <span aria-hidden className="ml-0.5 text-fail-fg">
              *
            </span>
          ) : null}
        </Label>
        {children}
        {help ? (
          <p id={value.helpId} className="text-xs text-fg-muted">
            {help}
          </p>
        ) : null}
        {error ? (
          <p id={value.errorId} role="alert" className="text-xs font-medium text-fail-fg">
            {error}
          </p>
        ) : null}
      </div>
    </FieldContext.Provider>
  )
}
