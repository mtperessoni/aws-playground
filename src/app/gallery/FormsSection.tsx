import { Download, Plus, Save, Settings, Trash2 } from 'lucide-react'
import { useState } from 'react'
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
import { Demo, Item, Section } from './parts'

const REGIONS = [
  { value: 'us-east-1', label: 'US East (N. Virginia)', description: 'us-east-1' },
  { value: 'us-west-2', label: 'US West (Oregon)', description: 'us-west-2' },
  { value: 'eu-west-1', label: 'Europe (Ireland)', description: 'eu-west-1' },
  { value: 'eu-central-1', label: 'Europe (Frankfurt)', description: 'eu-central-1' },
  { value: 'sa-east-1', label: 'South America (Sao Paulo)', description: 'sa-east-1' },
  { value: 'ap-southeast-1', label: 'Asia Pacific (Singapore)', description: 'ap-southeast-1' },
]

const INSTANCE_TYPES = [
  { value: 't3.micro', label: 't3.micro', group: 'General purpose' },
  { value: 't3.small', label: 't3.small', group: 'General purpose' },
  { value: 'm6i.large', label: 'm6i.large', group: 'General purpose' },
  { value: 'c6i.large', label: 'c6i.large', group: 'Compute optimised' },
  { value: 'r6i.large', label: 'r6i.large', group: 'Memory optimised', disabled: true },
]

function ButtonsDemo() {
  return (
    <>
      <Demo
        title="Button"
        note="One primary action per view. Secondary is the default. Danger only for destructive actions, behind a ConfirmDialog."
      >
        {(['primary', 'secondary', 'subtle', 'ghost', 'danger', 'link'] as const).map((variant) => (
          <Item key={variant} label={variant}>
            <Button variant={variant}>Label</Button>
          </Item>
        ))}
      </Demo>
      <Demo title="Button sizes and states">
        <Item label="sm">
          <Button size="sm" variant="primary">
            Small
          </Button>
        </Item>
        <Item label="md (default)">
          <Button variant="primary">Medium</Button>
        </Item>
        <Item label="lg">
          <Button size="lg" variant="primary">
            Large
          </Button>
        </Item>
        <Item label="leading icon">
          <Button leadingIcon={<Save />}>Save</Button>
        </Item>
        <Item label="trailing icon">
          <Button variant="secondary" trailingIcon={<Download />}>
            Export
          </Button>
        </Item>
        <Item label="loading">
          <Button variant="primary" loading>
            Saving
          </Button>
        </Item>
        <Item label="disabled">
          <Button variant="primary" disabled>
            Disabled
          </Button>
        </Item>
        <Item label="as link (asChild)">
          <Button asChild variant="secondary">
            <a href="#/design-system">Link styled as button</a>
          </Button>
        </Item>
      </Demo>
      <Demo
        title="IconButton"
        note="Needs a label (its accessible name and tooltip). Use for toolbars and row actions only."
      >
        <Item label="ghost (default)">
          <IconButton label="Settings" icon={<Settings />} shortcut="Ctrl+," />
        </Item>
        <Item label="secondary">
          <IconButton label="Add component" icon={<Plus />} variant="secondary" />
        </Item>
        <Item label="primary">
          <IconButton label="Save design" icon={<Save />} variant="primary" />
        </Item>
        <Item label="danger">
          <IconButton label="Delete" icon={<Trash2 />} variant="danger" />
        </Item>
        <Item label="sm / lg">
          <span className="flex items-center gap-2">
            <IconButton label="Small action" icon={<Plus />} size="sm" variant="secondary" />
            <IconButton label="Large action" icon={<Plus />} size="lg" variant="secondary" />
          </span>
        </Item>
        <Item label="disabled">
          <IconButton label="Unavailable" icon={<Trash2 />} disabled variant="secondary" />
        </Item>
      </Demo>
    </>
  )
}

function TextDemo() {
  const [cidr, setCidr] = useState('10.0.0.0/16')
  const [count, setCount] = useState<number | null>(2)
  const [query, setQuery] = useState('')
  return (
    <>
      <Demo
        title="Field + Input"
        note="Field wires the label, hint and error to the control (id, aria-describedby, aria-invalid). Always use it for form controls."
      >
        <div className="grid w-full max-w-4xl grid-cols-1 gap-5 md:grid-cols-2">
          <Field label="Name" help="Shown on the canvas and in the saved file.">
            <Input placeholder="my-vpc" defaultValue="prod-vpc" />
          </Field>
          <Field
            label="VPC CIDR"
            help="Between /16 and /28."
            error={cidr.endsWith('/8') ? 'AWS allows /16 to /28 for a VPC.' : undefined}
          >
            <Input mono value={cidr} onChange={(e) => setCidr(e.target.value)} />
          </Field>
          <Field label="Description" required>
            <Input placeholder="What this is for" />
          </Field>
          <Field label="Invalid example" error="This value is not allowed.">
            <Input defaultValue="10.0.0.0/8" mono />
          </Field>
          <Field label="Disabled">
            <Input disabled defaultValue="Locked by a rule" />
          </Field>
          <Field label="With adornments">
            <Input leading="https://" trailing=".amazonaws.com" defaultValue="s3" />
          </Field>
          <Field label="Small">
            <Input size="sm" defaultValue="28 px high" />
          </Field>
          <Field label="Large">
            <Input size="lg" defaultValue="40 px high" />
          </Field>
        </div>
      </Demo>
      <Demo
        title="NumberInput"
        note="Arrow keys step (Shift x10), PageUp/PageDown x10, Home/End go to min/max. Commits on blur or Enter."
      >
        <Field label="Instance count" help="1 to 20.">
          <NumberInput value={count} onValueChange={setCount} min={1} max={20} />
        </Field>
        <Field label="Storage">
          <NumberInput defaultValue={100} min={8} max={16384} step={8} unit="GiB" />
        </Field>
        <Field label="Throughput">
          <NumberInput defaultValue={1500} min={0} unit="req/s" size="lg" />
        </Field>
        <Field label="Invalid">
          <NumberInput defaultValue={0} min={0} invalid />
        </Field>
      </Demo>
      <Demo title="Textarea and SearchInput">
        <Field label="Notes" help="Saved with the design." className="w-80">
          <Textarea placeholder="Why this design…" />
        </Field>
        <Field label="Search components" className="w-80">
          <SearchInput
            placeholder="Search by name or alias"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onClear={() => setQuery('')}
          />
        </Field>
      </Demo>
    </>
  )
}

function ChoiceDemo() {
  const [region, setRegion] = useState<string | null>('us-east-1')
  const [zoom, setZoom] = useState('fit')
  const [range, setRange] = useState([20, 80])
  const [load, setLoad] = useState([40])
  const [all, setAll] = useState<boolean | 'indeterminate'>('indeterminate')
  return (
    <>
      <Demo
        title="Select and Combobox"
        note="Select for a short fixed list (up to about eight). Combobox when the learner needs to search."
      >
        <Field label="Instance type" className="w-64">
          <Select options={INSTANCE_TYPES} defaultValue="t3.micro" />
        </Field>
        <Field label="Region (Combobox)" help="Type to filter." className="w-72">
          <Combobox options={REGIONS} value={region} onValueChange={setRegion} clearable />
        </Field>
        <Field label="Invalid select" error="Pick a value." className="w-64">
          <Select options={INSTANCE_TYPES} placeholder="Choose…" />
        </Field>
        <Field label="Disabled" className="w-64">
          <Select options={INSTANCE_TYPES} disabled defaultValue="t3.small" />
        </Field>
      </Demo>
      <Demo title="Checkbox, Switch, RadioGroup">
        <div className="flex flex-col gap-3">
          <Checkbox
            label="Enable DNS hostnames"
            description="Instances get a public DNS name."
            defaultChecked
          />
          <Checkbox label="Unchecked" />
          <Checkbox label="Select all (mixed)" checked={all} onCheckedChange={setAll} />
          <Checkbox label="Disabled" disabled />
          <Checkbox label="Invalid" invalid />
        </div>
        <div className="flex flex-col gap-3">
          <Switch label="Multi-AZ" description="Standby replica in another AZ." defaultChecked />
          <Switch label="Auto scaling" />
          <Switch label="Disabled" disabled />
          <Switch size="sm" label="Small switch" defaultChecked />
        </div>
        <RadioGroup aria-label="Tenancy" defaultValue="default">
          <RadioItem value="default" label="Shared (default)" description="Lowest cost." />
          <RadioItem value="dedicated" label="Dedicated" description="Single tenant hardware." />
          <RadioItem value="host" label="Dedicated host" disabled />
        </RadioGroup>
      </Demo>
      <Demo title="SegmentedControl and Slider">
        <Item label="SegmentedControl (text)">
          <SegmentedControl
            aria-label="Zoom mode"
            value={zoom}
            onValueChange={setZoom}
            options={[
              { value: 'fit', label: 'Fit' },
              { value: '100', label: '100 %' },
              { value: '50', label: '50 %' },
            ]}
          />
        </Item>
        <Item label="Slider (single)">
          <div className="w-64">
            <Slider aria-label="Load" value={load} onValueChange={setLoad} max={100} step={5} />
            <p className="mt-1 text-xs text-fg-muted">Load: {load[0]} %</p>
          </div>
        </Item>
        <Item label="Slider (range)">
          <div className="w-64">
            <Slider
              thumbLabels={['Minimum', 'Maximum']}
              value={range}
              onValueChange={setRange}
              max={100}
            />
            <p className="mt-1 text-xs text-fg-muted">
              {range[0]} to {range[1]}
            </p>
          </div>
        </Item>
        <Item label="Slider (disabled)">
          <div className="w-64">
            <Slider aria-label="Disabled slider" defaultValue={[30]} disabled />
          </div>
        </Item>
      </Demo>
    </>
  )
}

export function FormsSection() {
  return (
    <Section
      id="forms"
      title="Buttons and form controls"
      description="Every control supports keyboard use, a visible focus ring and an accessible name. Controls work controlled (value + onChange) and uncontrolled (defaultValue)."
    >
      <ButtonsDemo />
      <TextDemo />
      <ChoiceDemo />
    </Section>
  )
}
