import './helpers'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import {
  Button,
  Checkbox,
  Combobox,
  Field,
  IconButton,
  Input,
  NumberInput,
  RadioGroup,
  RadioItem,
  SearchInput,
  SegmentedControl,
  Select,
  Slider,
  Switch,
  Textarea,
} from '@/ui'

function Controlled() {
  const [v, setV] = useState('a')
  return (
    <>
      <Input aria-label="controlled" value={v} onChange={(e) => setV(e.target.value)} />
      <output>{v}</output>
    </>
  )
}

describe('Button and IconButton', () => {
  it('runs onClick, and ignores it while loading', async () => {
    const user = userEvent.setup()
    const onClick = vi.fn()
    const { rerender } = render(<Button onClick={onClick}>Save</Button>)
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(onClick).toHaveBeenCalledTimes(1)
    rerender(
      <Button onClick={onClick} loading>
        Save
      </Button>,
    )
    const busy = screen.getByRole('button', { name: 'Save' })
    expect(busy).toHaveAttribute('aria-busy', 'true')
    await user.click(busy)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('activates with Enter and Space', async () => {
    const user = userEvent.setup()
    const onClick = vi.fn()
    render(<Button onClick={onClick}>Go</Button>)
    await user.tab()
    await user.keyboard('{Enter}')
    await user.keyboard(' ')
    expect(onClick).toHaveBeenCalledTimes(2)
  })

  it('renders as its child with asChild', () => {
    render(
      <Button asChild>
        <a href="#/x">Docs</a>
      </Button>,
    )
    expect(screen.getByRole('link', { name: 'Docs' })).toHaveAttribute('href', '#/x')
  })

  it('IconButton is named by its label', () => {
    render(<IconButton label="Delete" icon={<span />} tooltip={false} />)
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument()
  })
})

describe('Field, Input, Textarea', () => {
  it('wires label, help and error to the control', () => {
    render(
      <Field label="CIDR" help="Between /16 and /28" error="Out of range">
        <Input />
      </Field>,
    )
    const input = screen.getByLabelText('CIDR')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    const described = input.getAttribute('aria-describedby') ?? ''
    expect(described.split(' ')).toHaveLength(2)
    expect(document.getElementById(described.split(' ')[0] ?? '')).toHaveTextContent('Between')
    expect(screen.getByRole('alert')).toHaveTextContent('Out of range')
  })

  it('works uncontrolled and controlled', async () => {
    const user = userEvent.setup()
    render(
      <>
        <Input aria-label="free" defaultValue="x" />
        <Controlled />
      </>,
    )
    await user.type(screen.getByLabelText('free'), 'yz')
    expect(screen.getByLabelText('free')).toHaveValue('xyz')
    await user.type(screen.getByLabelText('controlled'), 'bc')
    expect(screen.getByText('abc', { selector: 'output' })).toBeInTheDocument()
    expect(screen.getByLabelText('controlled')).toHaveValue('abc')
  })

  it('marks a required Field control as required', () => {
    render(
      <>
        <Field label="Name" required>
          <Input />
        </Field>
        <Field label="Region" required>
          <Select options={[{ value: 'a', label: 'A' }]} />
        </Field>
      </>,
    )
    expect(screen.getByLabelText(/Name/)).toHaveAttribute('aria-required', 'true')
    expect(screen.getByRole('combobox', { name: /Region/ })).toHaveAttribute(
      'aria-required',
      'true',
    )
  })

  it('Textarea is invalid inside an error Field', () => {
    render(
      <Field label="Notes" error="Too long">
        <Textarea />
      </Field>,
    )
    expect(screen.getByLabelText('Notes')).toHaveAttribute('aria-invalid', 'true')
  })

  it('SearchInput clears with the button and with Escape', async () => {
    const user = userEvent.setup()
    const onClear = vi.fn()
    render(<SearchInput aria-label="Search" defaultValue="load" onClear={onClear} />)
    const box = screen.getByLabelText('Search')
    await user.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(box).toHaveValue('')
    expect(onClear).toHaveBeenCalledTimes(1)
    await user.type(box, 'abc')
    await user.keyboard('{Escape}')
    expect(box).toHaveValue('')
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull()
  })
})

describe('NumberInput', () => {
  it('exposes a spinbutton and steps with the arrow keys, clamped to min and max', async () => {
    const user = userEvent.setup()
    const onValueChange = vi.fn()
    render(
      <NumberInput
        aria-label="Count"
        defaultValue={2}
        min={1}
        max={4}
        onValueChange={onValueChange}
      />,
    )
    const box = screen.getByRole('spinbutton', { name: 'Count' })
    expect(box).toHaveAttribute('aria-valuenow', '2')
    expect(box).toHaveAttribute('aria-valuemin', '1')
    await user.click(box)
    await user.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}')
    expect(box).toHaveValue('4')
    await user.keyboard('{ArrowDown}')
    expect(box).toHaveValue('3')
    await user.keyboard('{Home}')
    expect(box).toHaveValue('1')
    await user.keyboard('{End}')
    expect(box).toHaveValue('4')
    expect(onValueChange).toHaveBeenLastCalledWith(4)
  })

  it('commits typed text on blur, clamps it and reverts garbage', async () => {
    const user = userEvent.setup()
    render(<NumberInput aria-label="Size" defaultValue={10} min={0} max={100} />)
    const box = screen.getByRole('spinbutton', { name: 'Size' })
    await user.clear(box)
    await user.type(box, '500')
    await user.tab()
    expect(box).toHaveValue('100')
    await user.clear(box)
    await user.type(box, 'abc')
    await user.tab()
    expect(box).toHaveValue('100')
  })

  it('steps from the text that was typed but not committed yet', async () => {
    const user = userEvent.setup()
    render(<NumberInput aria-label="n" defaultValue={2} min={0} max={100} />)
    const box = screen.getByRole('spinbutton')
    await user.clear(box)
    await user.type(box, '50')
    await user.keyboard('{ArrowUp}')
    expect(box).toHaveValue('51')
  })

  it('shows the parent value again when the parent rejects the change', async () => {
    const user = userEvent.setup()
    render(<NumberInput aria-label="n" value={5} onValueChange={() => undefined} />)
    const box = screen.getByRole('spinbutton')
    await user.clear(box)
    await user.type(box, '9')
    await user.tab()
    expect(box).toHaveValue('5')
  })

  it('follows a controlled value', () => {
    const { rerender } = render(<NumberInput aria-label="n" value={5} />)
    expect(screen.getByRole('spinbutton')).toHaveValue('5')
    rerender(<NumberInput aria-label="n" value={9} />)
    expect(screen.getByRole('spinbutton')).toHaveValue('9')
  })

  it('stepper buttons change the value', async () => {
    const user = userEvent.setup()
    render(<NumberInput aria-label="n" defaultValue={1} step={5} />)
    await user.click(screen.getByRole('button', { name: 'Increase' }))
    expect(screen.getByRole('spinbutton')).toHaveValue('6')
  })
})

describe('Checkbox, Switch, RadioGroup, SegmentedControl, Slider', () => {
  it('Checkbox toggles with Space and reports the mixed state', async () => {
    const user = userEvent.setup()
    const onCheckedChange = vi.fn()
    render(<Checkbox label="DNS" onCheckedChange={onCheckedChange} />)
    await user.tab()
    await user.keyboard(' ')
    expect(onCheckedChange).toHaveBeenCalledWith(true)
    expect(screen.getByRole('checkbox', { name: 'DNS' })).toBeChecked()
    render(<Checkbox label="Mixed" checked="indeterminate" />)
    expect(screen.getByRole('checkbox', { name: 'Mixed' })).toHaveAttribute('aria-checked', 'mixed')
  })

  it('Switch is a switch role and toggles on click and Space', async () => {
    const user = userEvent.setup()
    render(<Switch label="Multi-AZ" />)
    const sw = screen.getByRole('switch', { name: 'Multi-AZ' })
    expect(sw).not.toBeChecked()
    await user.click(sw)
    expect(sw).toBeChecked()
    await user.keyboard(' ')
    expect(sw).not.toBeChecked()
  })

  it('RadioGroup moves with the arrow keys', async () => {
    const user = userEvent.setup()
    const onValueChange = vi.fn()
    render(
      <RadioGroup aria-label="Tenancy" defaultValue="a" onValueChange={onValueChange}>
        <RadioItem value="a" label="Shared" />
        <RadioItem value="b" label="Dedicated" />
      </RadioGroup>,
    )
    await user.tab()
    expect(screen.getByRole('radio', { name: 'Shared' })).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    expect(screen.getByRole('radio', { name: 'Dedicated' })).toHaveFocus()
    await user.keyboard(' ')
    expect(onValueChange).toHaveBeenCalledWith('b')
    expect(screen.getByRole('radio', { name: 'Dedicated' })).toBeChecked()
  })

  it('SegmentedControl keeps a value and cannot be deselected', async () => {
    const user = userEvent.setup()
    const onValueChange = vi.fn()
    render(
      <SegmentedControl
        aria-label="Zoom"
        defaultValue="fit"
        onValueChange={onValueChange}
        options={[
          { value: 'fit', label: 'Fit' },
          { value: '100', label: '100 %' },
        ]}
      />,
    )
    expect(screen.getByRole('radiogroup', { name: 'Zoom' })).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: '100 %' }))
    expect(onValueChange).toHaveBeenLastCalledWith('100')
    await user.click(screen.getByRole('radio', { name: '100 %' }))
    expect(screen.getByRole('radio', { name: '100 %' })).toBeChecked()
    expect(onValueChange).toHaveBeenCalledTimes(1)
  })

  it('Slider exposes a named thumb that moves with the keyboard', async () => {
    const user = userEvent.setup()
    const onValueChange = vi.fn()
    render(
      <Slider
        aria-label="Load"
        defaultValue={[10]}
        max={100}
        step={5}
        onValueChange={onValueChange}
      />,
    )
    const thumb = screen.getByRole('slider', { name: 'Load' })
    thumb.focus()
    await user.keyboard('{ArrowRight}')
    expect(onValueChange).toHaveBeenLastCalledWith([15])
    expect(thumb).toHaveAttribute('aria-valuenow', '15')
  })
})

describe('Select and Combobox', () => {
  const options = [
    { value: 'a', label: 'Alpha' },
    { value: 'b', label: 'Beta' },
    { value: 'c', label: 'Gamma' },
  ]

  it('Select opens with the keyboard and picks an option', async () => {
    const user = userEvent.setup()
    const onValueChange = vi.fn()
    render(
      <Field label="Letter">
        <Select options={options} onValueChange={onValueChange} />
      </Field>,
    )
    const trigger = screen.getByRole('combobox', { name: 'Letter' })
    trigger.focus()
    await user.keyboard('{Enter}')
    await user.click(await screen.findByRole('option', { name: 'Beta' }))
    expect(onValueChange).toHaveBeenCalledWith('b')
    expect(trigger).toHaveTextContent('Beta')
  })

  it('Combobox filters by text and keywords, and selects with Enter', async () => {
    const user = userEvent.setup()
    const onValueChange = vi.fn()
    render(
      <Combobox
        aria-label="Letter"
        onValueChange={onValueChange}
        options={[...options, { value: 'd', label: 'Delta', keywords: ['fourth'] }]}
      />,
    )
    const trigger = screen.getByRole('combobox', { name: 'Letter' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await user.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    await user.type(await screen.findByPlaceholderText('Search…'), 'fourth')
    expect(screen.queryByText('Alpha')).toBeNull()
    await user.keyboard('{Enter}')
    expect(onValueChange).toHaveBeenCalledWith('d')
    expect(trigger).toHaveTextContent('Delta')
  })
})
