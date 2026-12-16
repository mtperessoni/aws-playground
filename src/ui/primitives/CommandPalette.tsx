import { Command } from 'cmdk'
import { Search } from 'lucide-react'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { Fragment, type ReactNode } from 'react'
import { Kbd } from './Kbd'

export interface CommandItemDef {
  id: string
  label: string
  /** Heading the item is listed under. */
  group?: string
  icon?: ReactNode
  /** Shortcut hint, e.g. `Ctrl+S`. */
  shortcut?: string
  /** Extra search words. */
  keywords?: string[]
  disabled?: boolean
  onSelect: () => void
}

export interface CommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  items: CommandItemDef[]
  placeholder?: string
  emptyText?: string
  /** Accessible name of the dialog. */
  title?: string
}

/** Search-and-run list of commands (Ctrl+K). Arrow keys move, Enter runs, Esc closes. */
export function CommandPalette({
  open,
  onOpenChange,
  items,
  placeholder = 'Type a command or search…',
  emptyText = 'No matching command',
  title = 'Command palette',
}: CommandPaletteProps) {
  const groups = new Map<string | undefined, CommandItemDef[]>()
  for (const item of items) groups.set(item.group, [...(groups.get(item.group) ?? []), item])

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-modal bg-scrim data-[state=open]:animate-fade-in" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed top-[18vh] left-1/2 z-modal w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-surface-raised text-fg shadow-overlay outline-none data-[state=open]:animate-pop-in"
        >
          <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
          <Command label={title} loop>
            <div className="flex items-center gap-2 border-b border-border px-3">
              <Search className="size-4 shrink-0 text-fg-muted" aria-hidden />
              <Command.Input
                placeholder={placeholder}
                aria-label={placeholder}
                className="h-11 flex-1 bg-transparent text-base text-fg outline-none placeholder:text-fg-subtle"
              />
              <Kbd>Esc</Kbd>
            </div>
            <Command.List className="max-h-80 overflow-auto p-1.5">
              <Command.Empty className="px-3 py-8 text-center text-sm text-fg-muted">
                {emptyText}
              </Command.Empty>
              {[...groups.entries()].map(([group, list]) => (
                <Fragment key={group ?? '_'}>
                  <Command.Group
                    heading={group}
                    className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-fg-muted"
                  >
                    {list.map((item) => (
                      <Command.Item
                        key={item.id}
                        value={item.id}
                        keywords={[item.label, ...(item.keywords ?? [])]}
                        disabled={item.disabled}
                        onSelect={() => {
                          onOpenChange(false)
                          item.onSelect()
                        }}
                        className="flex h-9 cursor-default items-center gap-2 rounded-md px-2 text-sm data-[disabled=true]:opacity-50 data-[selected=true]:bg-surface-hover [&_svg]:size-4 [&_svg]:text-fg-muted"
                      >
                        {item.icon}
                        <span className="flex-1 truncate">{item.label}</span>
                        {item.shortcut ? <Kbd>{item.shortcut}</Kbd> : null}
                      </Command.Item>
                    ))}
                  </Command.Group>
                </Fragment>
              ))}
            </Command.List>
          </Command>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
