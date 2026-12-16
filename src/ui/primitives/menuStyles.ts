/** Shared look of DropdownMenu and ContextMenu so both feel identical. */
export const menuContent =
  'z-popover min-w-44 overflow-hidden rounded-lg border border-border bg-surface-raised p-1 text-fg shadow-lg data-[state=open]:animate-pop-in'

export const menuItem = [
  'relative flex h-8 cursor-default select-none items-center gap-2 rounded-sm px-2 text-sm outline-none',
  'data-[highlighted]:bg-surface-hover data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
  '[&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-fg-muted',
  'data-[variant=danger]:text-fail-fg data-[variant=danger]:[&_svg]:text-fail-fg',
].join(' ')

export const menuLabel = 'px-2 py-1 text-xs font-medium text-fg-muted'
export const menuSeparator = '-mx-1 my-1 h-px bg-border'
export const menuShortcut = 'ml-auto pl-4 text-xs text-fg-muted'
