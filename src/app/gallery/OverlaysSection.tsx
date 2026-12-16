import { Copy, Download, Info, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import {
  Button,
  type CommandItemDef,
  CommandPalette,
  ConfirmDialog,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  Dialog,
  DialogClose,
  DialogContent,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  Field,
  IconButton,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Sheet,
  SheetClose,
  SheetContent,
  SheetTrigger,
  Tooltip,
  toast,
} from '@/ui'
import { Demo, Item, Section } from './parts'

function DialogsDemo() {
  const [confirm, setConfirm] = useState(false)
  const [palette, setPalette] = useState(false)
  const commands: CommandItemDef[] = [
    {
      id: 'save',
      label: 'Save design',
      group: 'File',
      icon: <Download />,
      shortcut: 'Ctrl+S',
      onSelect: () => toast.success('Saved'),
    },
    {
      id: 'dup',
      label: 'Duplicate selection',
      group: 'Edit',
      icon: <Copy />,
      shortcut: 'Ctrl+D',
      onSelect: () => toast.info('Duplicated'),
    },
    {
      id: 'rename',
      label: 'Rename project',
      group: 'Edit',
      icon: <Pencil />,
      keywords: ['title'],
      onSelect: () => toast('Renamed'),
    },
  ]
  return (
    <Demo
      title="Dialog, ConfirmDialog, Sheet, CommandPalette"
      note="Focus moves in, is trapped, Esc closes and focus returns to the trigger. Dialogs are always named (title is required)."
    >
      <Dialog>
        <DialogTrigger asChild>
          <Button>Open dialog</Button>
        </DialogTrigger>
        <DialogContent
          title="Create a subnet"
          description="A subnet lives in one Availability Zone."
          footer={
            <>
              <DialogClose asChild>
                <Button variant="secondary">Cancel</Button>
              </DialogClose>
              <DialogClose asChild>
                <Button variant="primary">Create</Button>
              </DialogClose>
            </>
          }
        >
          <Field label="CIDR block" help="Must sit inside the VPC range.">
            <Input mono defaultValue="10.0.1.0/24" />
          </Field>
        </DialogContent>
      </Dialog>

      <Button variant="secondary" onClick={() => setConfirm(true)} leadingIcon={<Trash2 />}>
        Delete subnet…
      </Button>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Delete subnet web-a?"
        description="This also removes everything inside it."
        confirmLabel="Delete"
        tone="danger"
        onConfirm={() => toast.success('Deleted')}
      >
        <ul className="list-disc pl-5 text-fg-muted">
          <li>1 EC2 instance (web-1)</li>
          <li>2 connections</li>
        </ul>
      </ConfirmDialog>

      <Sheet>
        <SheetTrigger asChild>
          <Button variant="secondary">Open side sheet</Button>
        </SheetTrigger>
        <SheetContent
          title="NAT gateway"
          description="Lesson preview"
          footer={
            <SheetClose asChild>
              <Button variant="secondary">Close</Button>
            </SheetClose>
          }
        >
          <p className="text-sm text-fg-muted">
            A side drawer holds secondary tasks such as a long lesson, without leaving the canvas.
          </p>
        </SheetContent>
      </Sheet>

      <Button variant="secondary" onClick={() => setPalette(true)}>
        Open command palette
      </Button>
      <CommandPalette open={palette} onOpenChange={setPalette} items={commands} />
    </Demo>
  )
}

function MenusDemo() {
  const [grid, setGrid] = useState(true)
  const [layout, setLayout] = useState('tidy')
  return (
    <Demo title="Tooltip, Popover, DropdownMenu, ContextMenu">
      <Item label="Tooltip (hover or focus)">
        <Tooltip content="Explains the control" shortcut="Ctrl+I">
          <Button variant="secondary">Hover me</Button>
        </Tooltip>
      </Item>
      <Item label="Popover">
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="secondary">Open popover</Button>
          </PopoverTrigger>
          <PopoverContent aria-label="Quick settings">
            <Field label="Instance name">
              <Input defaultValue="web-1" />
            </Field>
          </PopoverContent>
        </Popover>
      </Item>
      <Item label="DropdownMenu">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary">View options</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuLabel>Canvas</DropdownMenuLabel>
            <DropdownMenuCheckboxItem checked={grid} onCheckedChange={setGrid}>
              Show grid
            </DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup value={layout} onValueChange={setLayout}>
              <DropdownMenuRadioItem value="tidy">Tidy layout</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="free">Free layout</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Export as</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuItem>PNG</DropdownMenuItem>
                <DropdownMenuItem>JSON</DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuItem icon={<Trash2 />} danger shortcut="Del">
              Clear canvas
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </Item>
      <Item label="ContextMenu (right-click or Shift+F10)">
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <button
              // A button so the keyboard can focus it and open the menu (Shift+F10 or the Menu key).
              type="button"
              className="focus-ring flex h-20 w-56 items-center justify-center rounded-md border border-dashed border-border-strong text-sm text-fg-muted"
            >
              Right-click here
            </button>
          </ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuItem icon={<Info />}>Open lesson</ContextMenuItem>
            <ContextMenuItem icon={<Copy />} shortcut="Ctrl+D">
              Duplicate
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem icon={<Trash2 />} danger shortcut="Del">
              Delete
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
      </Item>
      <Item label="Toast">
        <span className="flex gap-2">
          <Button
            variant="secondary"
            onClick={() => toast.success('Design saved', { description: 'prod-vpc.json' })}
          >
            Success
          </Button>
          <Button
            variant="secondary"
            onClick={() => toast.warning('Subnet has no route to a NAT gateway')}
          >
            Warning
          </Button>
          <Button
            variant="secondary"
            onClick={() =>
              toast.error('Could not open file', {
                action: { label: 'Retry', onClick: () => undefined },
              })
            }
          >
            Error with action
          </Button>
          <IconButton
            label="Info toast"
            icon={<Info />}
            variant="secondary"
            onClick={() => toast.info('Press Ctrl+K for commands')}
          />
        </span>
      </Item>
    </Demo>
  )
}

export function OverlaysSection() {
  return (
    <Section
      id="overlays"
      title="Overlays and menus"
      description="Dialogs, drawers, popovers, menus, tooltips and toasts. All are portalled above the page, close with Esc and return focus to where they came from."
    >
      <DialogsDemo />
      <MenusDemo />
    </Section>
  )
}
