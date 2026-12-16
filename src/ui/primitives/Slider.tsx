import { Slider as SliderPrimitive } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '../cn'

export interface SliderProps
  extends Omit<ComponentProps<typeof SliderPrimitive.Root>, 'aria-label'> {
  /** Names a single-thumb slider. */
  'aria-label'?: string
  /** Names each thumb of a range slider, in order. */
  thumbLabels?: string[]
}

/** One value (`[40]`) or a range (`[10, 80]`). Arrow keys step, PageUp/PageDown jump, Home/End go to the ends. */
export function Slider({
  className,
  'aria-label': ariaLabel,
  thumbLabels,
  value,
  defaultValue,
  ...props
}: SliderProps) {
  const count = (value ?? defaultValue ?? [0]).length
  return (
    <SliderPrimitive.Root
      value={value}
      defaultValue={defaultValue ?? (value ? undefined : [0])}
      className={cn(
        'relative flex h-5 w-full touch-none select-none items-center data-[disabled]:opacity-50',
        className,
      )}
      {...props}
    >
      <SliderPrimitive.Track className="relative h-1.5 grow overflow-hidden rounded-full bg-surface-active">
        <SliderPrimitive.Range className="absolute h-full bg-primary" />
      </SliderPrimitive.Track>
      {Array.from({ length: count }, (_, i) => (
        <SliderPrimitive.Thumb
          // biome-ignore lint/suspicious/noArrayIndexKey: thumbs are positional
          key={i}
          aria-label={thumbLabels?.[i] ?? ariaLabel}
          className="focus-ring block size-4 rounded-full border-2 border-primary bg-surface shadow-sm transition-shadow duration-fast hover:shadow-md"
        />
      ))}
    </SliderPrimitive.Root>
  )
}
