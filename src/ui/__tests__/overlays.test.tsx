import './helpers'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Badge,
  Button,
  Callout,
  CommandPalette,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Meter,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Progress,
  SeverityBadge,
  Sheet,
  SheetContent,
  SheetTrigger,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
} from '@/ui'

function DialogDemo({ onClose }: { onClose?: () => void }) {
  return (
    <Dialog onOpenChange={(o) => !o && onClose?.()}>
      <DialogTrigger asChild>
        <Button>Open</Button>
      </DialogTrigger>
      <DialogContent title="Create subnet" description="Pick a CIDR">
        <input aria-label="CIDR" />
      </DialogContent>
    </Dialog>
  )
}

describe('Dialog', () => {
  it('is named, moves focus in, closes on Escape and returns focus to the trigger', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<DialogDemo onClose={onClose} />)
    const trigger = screen.getByRole('button', { name: 'Open' })
    await user.click(trigger)
    const dialog = await screen.findByRole('dialog', { name: 'Create subnet' })
    expect(dialog).toHaveAccessibleDescription('Pick a CIDR')
    expect(dialog.contains(document.activeElement)).toBe(true)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onClose).toHaveBeenCalled()
    expect(trigger).toHaveFocus()
  })

  it('closes with the close button', async () => {
    const user = userEvent.setup()
    render(<DialogDemo />)
    await user.click(screen.getByRole('button', { name: 'Open' }))
    await user.click(await screen.findByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('ConfirmDialog', () => {
  it('is an alertdialog, focuses Cancel first, and confirms or cancels', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    const onOpenChange = vi.fn()
    const { rerender } = render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="Delete subnet?"
        description="Removes 2 things"
        confirmLabel="Delete"
        tone="danger"
        onConfirm={onConfirm}
      />,
    )
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete subnet?' })
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
    rerender(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="Delete subnet?"
        onConfirm={onConfirm}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})

describe('Sheet', () => {
  it('opens as a named dialog and closes on Escape', async () => {
    const user = userEvent.setup()
    render(
      <Sheet>
        <SheetTrigger asChild>
          <Button>Lesson</Button>
        </SheetTrigger>
        <SheetContent title="NAT gateway">body</SheetContent>
      </Sheet>,
    )
    await user.click(screen.getByRole('button', { name: 'Lesson' }))
    expect(await screen.findByRole('dialog', { name: 'NAT gateway' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('Popover, Tooltip, DropdownMenu', () => {
  it('Popover toggles and closes on Escape', async () => {
    const user = userEvent.setup()
    render(
      <Popover>
        <PopoverTrigger asChild>
          <Button>Settings</Button>
        </PopoverTrigger>
        <PopoverContent>Quick settings</PopoverContent>
      </Popover>,
    )
    await user.click(screen.getByRole('button', { name: 'Settings' }))
    expect(await screen.findByText('Quick settings')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByText('Quick settings')).toBeNull()
  })

  it('Tooltip opens on keyboard focus and describes the trigger', async () => {
    const user = userEvent.setup()
    render(
      <Tooltip content="Save design" delayDuration={0}>
        <Button>Save</Button>
      </Tooltip>,
    )
    await user.tab()
    const tip = await screen.findByRole('tooltip')
    expect(tip).toHaveTextContent('Save design')
    expect(screen.getByRole('button', { name: 'Save' })).toHaveAccessibleDescription('Save design')
  })

  it('DropdownMenu opens with the keyboard, navigates with arrows and runs an item', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    render(
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button>Menu</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>First</DropdownMenuItem>
          <DropdownMenuItem onSelect={onSelect}>Second</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    )
    await user.tab()
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('menu')).toBeInTheDocument()
    await user.keyboard('{ArrowDown}{Enter}')
    expect(onSelect).toHaveBeenCalledTimes(1)
  })
})

describe('Tabs and Accordion', () => {
  it('Tabs follow arrow keys and show the matching panel', async () => {
    const user = userEvent.setup()
    render(
      <Tabs defaultValue="a">
        <TabsList aria-label="Views">
          <TabsTrigger value="a">One</TabsTrigger>
          <TabsTrigger value="b">Two</TabsTrigger>
        </TabsList>
        <TabsContent value="a">Panel A</TabsContent>
        <TabsContent value="b">Panel B</TabsContent>
      </Tabs>,
    )
    expect(screen.getByRole('tab', { name: 'One' })).toHaveAttribute('aria-selected', 'true')
    await user.tab()
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'Two' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Panel B')
  })

  it('Accordion toggles with Enter and reports aria-expanded', async () => {
    const user = userEvent.setup()
    render(
      <Accordion type="single" collapsible>
        <AccordionItem value="x">
          <AccordionTrigger>Limits</AccordionTrigger>
          <AccordionContent>Quota text</AccordionContent>
        </AccordionItem>
      </Accordion>,
    )
    const trigger = screen.getByRole('button', { name: 'Limits' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await user.tab()
    await user.keyboard('{Enter}')
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
  })
})

function PaletteDemo({ onSelect }: { onSelect: () => void }) {
  const [open, setOpen] = useState(true)
  return (
    <CommandPalette
      open={open}
      onOpenChange={setOpen}
      items={[
        { id: 'save', label: 'Save design', group: 'File', onSelect: () => undefined },
        {
          id: 'dup',
          label: 'Duplicate selection',
          group: 'Edit',
          keywords: ['copy'],
          onSelect,
        },
      ]}
    />
  )
}

describe('CommandPalette', () => {
  it('filters, runs the highlighted command with Enter and closes', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    render(<PaletteDemo onSelect={onSelect} />)
    const input = await screen.findByPlaceholderText('Type a command or search…')
    await user.type(input, 'copy')
    expect(screen.queryByText('Save design')).toBeNull()
    await user.keyboard('{Enter}')
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('Feedback components', () => {
  it('Callout announces blocking messages as alerts and notes as status', () => {
    render(
      <>
        <Callout tone="block" title="Blocked">
          EC2 needs a subnet
        </Callout>
        <Callout tone="info">FYI</Callout>
      </>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Blocked')
    expect(screen.getByRole('status')).toHaveTextContent('FYI')
  })

  it('SeverityBadge always carries a word as well as colour', () => {
    render(
      <>
        <SeverityBadge severity="block" />
        <SeverityBadge severity="warn" />
        <SeverityBadge severity="info" />
      </>,
    )
    expect(screen.getByText('Blocked')).toBeInTheDocument()
    expect(screen.getByText('Warning')).toBeInTheDocument()
    expect(screen.getByText('Info')).toBeInTheDocument()
  })

  it('Meter exposes value and derives ok / warn / fail from thresholds', () => {
    render(
      <>
        <Meter aria-label="a" value={0.4} />
        <Meter aria-label="b" value={0.75} />
        <Meter aria-label="c" value={0.95} />
        <Meter aria-label="d" value={0.5} warnAt={0.4} failAt={0.6} />
      </>,
    )
    expect(screen.getByRole('meter', { name: 'a' })).toHaveAttribute('data-status', 'ok')
    expect(screen.getByRole('meter', { name: 'b' })).toHaveAttribute('data-status', 'warn')
    expect(screen.getByRole('meter', { name: 'c' })).toHaveAttribute('data-status', 'fail')
    expect(screen.getByRole('meter', { name: 'd' })).toHaveAttribute('data-status', 'warn')
    expect(screen.getByRole('meter', { name: 'a' })).toHaveAttribute('aria-valuenow', '0.4')
  })

  it('Progress is a named progressbar', () => {
    render(<Progress aria-label="Import" value={30} />)
    expect(screen.getByRole('progressbar', { name: 'Import' })).toHaveAttribute(
      'aria-valuenow',
      '30',
    )
  })

  it('EmptyState and Badge render their content', () => {
    render(
      <>
        <EmptyState
          title="Nothing here"
          description="Add something"
          action={<Button>Add</Button>}
        />
        <Badge tone="ok">Healthy</Badge>
      </>,
    )
    expect(screen.getByText('Nothing here')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument()
    expect(screen.getByText('Healthy')).toBeInTheDocument()
  })
})
