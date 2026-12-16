import { cva } from 'class-variance-authority'

/**
 * Shared look of every text-like control (Input, NumberInput, Select trigger, Combobox trigger,
 * Textarea). Keeps heights, borders, focus and invalid state identical across the system.
 */
export const controlVariants = cva(
  [
    'flex w-full items-center gap-2 rounded-md border bg-surface text-fg',
    'transition-colors duration-fast',
    'hover:border-fg-muted',
    'focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-focus',
    'data-[invalid=true]:border-fail-indicator data-[invalid=true]:hover:border-fail-indicator',
    'data-[disabled=true]:cursor-not-allowed data-[disabled=true]:bg-surface-sunken data-[disabled=true]:opacity-60 data-[disabled=true]:hover:border-border-strong',
  ],
  {
    variants: {
      size: {
        sm: 'h-7 px-2 text-xs',
        md: 'h-8 px-2.5 text-sm',
        lg: 'h-10 px-3 text-base',
      },
      tone: {
        default: 'border-border-strong',
      },
    },
    defaultVariants: { size: 'md', tone: 'default' },
  },
)

/** The bare <input> inside a control wrapper. */
export const bareInput =
  'min-w-0 flex-1 bg-transparent text-inherit outline-none placeholder:text-fg-subtle disabled:cursor-not-allowed'
