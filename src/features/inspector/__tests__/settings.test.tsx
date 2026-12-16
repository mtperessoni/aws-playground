import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getComponent } from '@/core/catalog/registry'
import { designBuilder } from '@/core/design/builder'
import type { Design } from '@/core/design/schema'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { useShellStore } from '@/core/shell/shellStore'
import { undo, useDesignStore } from '@/core/store/designStore'
import { SettingsPanel } from '../SettingsPanel'
import { EDIT_IDLE_MS } from '../useDraft'
import { load, networkDesign, nodeOf, undoSteps } from './support'

afterEach(() => {
  vi.useRealTimers()
})

/** Type a number the way a learner does: focus, type, leave the field. */
function typeNumber(el: HTMLElement, value: string) {
  fireEvent.focus(el)
  fireEvent.change(el, { target: { value } })
  fireEvent.blur(el)
}

/** The top-level control with this name (rows of a list repeat names such as "Description"). */
const top = (role: string, name: string) =>
  screen.getAllByRole(role, { name }).find((el) => !el.closest('li, fieldset')) as HTMLElement

const idle = () => act(() => vi.advanceTimersByTime(EDIT_IDLE_MS + 1))

/** A pick from a Radix Select: open it with the keyboard, click the option. */
async function pick(
  user: ReturnType<typeof userEvent.setup>,
  name: string | RegExp,
  option: string,
) {
  const trigger = screen.getByRole('combobox', { name })
  trigger.focus()
  await user.keyboard('{Enter}')
  await user.click(await screen.findByRole('option', { name: option }))
}

function servicesDesign(): Design {
  const b = designBuilder('services')
  const region = b.node('region', { id: 'region', name: 'us-east-1' })
  const vpc = b.node('vpc', { id: 'vpc', parent: region, name: 'app-vpc' })
  const azA = b.node('az', { id: 'az-a', parent: vpc, name: 'us-east-1a', config: { zone: 'a' } })
  const azB = b.node('az', { id: 'az-b', parent: vpc, name: 'us-east-1b', config: { zone: 'b' } })
  b.node('subnet', {
    id: 'sub-a',
    parent: azA,
    name: 'public-a',
    config: { cidr: '10.0.1.0/24' },
  })
  b.node('subnet', {
    id: 'sub-b',
    parent: azB,
    name: 'public-b',
    config: { cidr: '10.0.2.0/24' },
  })
  b.node('alb', { id: 'alb', parent: vpc, name: 'front-alb' })
  b.node('auto-scaling-group', { id: 'asg', parent: vpc, name: 'web-asg' })
  return b.build()
}

describe('REQ-001.9 settings panel: what it shows', () => {
  it('REQ-001.9 shows an empty state with nothing selected', () => {
    load(networkDesign())
    render(<SettingsPanel />)
    expect(screen.getByText('Nothing selected')).toBeInTheDocument()
  })

  it('REQ-001.9 shows the component, its summary, a Lesson button and the name field', async () => {
    load(networkDesign(), 'subnet-a')
    render(<SettingsPanel />)
    expect(screen.getByRole('heading', { level: 3, name: 'subnet-a' })).toBeInTheDocument()
    expect(screen.getByText(getComponent('subnet')?.summary ?? '')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('subnet-a')
    await userEvent.setup().click(screen.getByRole('button', { name: /Open the Subnet lesson/ }))
    expect(useShellStore.getState().lesson).toEqual({ lessonId: 'subnet' })
  })

  it('REQ-001.9 summarises a multi-selection and an edge selection', () => {
    load(networkDesign())
    useDesignStore.getState().commit((x) => {
      x.edges.push({ id: 'e1', source: 'subnet-a', target: 'rt', type: 'association', config: {} })
    })
    useSelectionStore.setState({ nodeIds: ['subnet-a', 'rt'], edgeIds: [] })
    const { unmount } = render(<SettingsPanel />)
    expect(screen.getByText('2 components selected')).toBeInTheDocument()
    unmount()

    useSelectionStore.setState({ nodeIds: [], edgeIds: ['e1'] })
    render(<SettingsPanel />)
    expect(screen.getByText('association')).toBeInTheDocument()
    expect(screen.getByText('subnet-a')).toBeInTheDocument()
    expect(screen.getByText('routes')).toBeInTheDocument()
  })

  it('REQ-001.9 honours visibleWhen: a regional NAT gateway has no Elastic IP switch', async () => {
    const b = designBuilder('nat')
    const region = b.node('region', { id: 'region' })
    const vpc = b.node('vpc', { id: 'vpc', parent: region })
    b.node('nat-gateway', { id: 'nat', parent: vpc, name: 'nat', config: { mode: 'regional' } })
    load(b.build(), 'nat')
    render(<SettingsPanel />)
    expect(screen.queryByRole('switch', { name: 'Elastic IP' })).toBeNull()
    expect(screen.getByRole('combobox', { name: 'Availability mode' })).toHaveTextContent(
      'Regional',
    )
  })

  it('REQ-001.9 shows the findings that touch the selected component', () => {
    const d = networkDesign()
    const sg = d.nodes.find((n) => n.id === 'sg')
    if (sg)
      sg.config = {
        ...sg.config,
        inbound: [{ protocol: 'tcp', fromPort: 22, toPort: 22, cidr: '0.0.0.0/0' }],
      }
    load(d, 'sg')
    render(<SettingsPanel />)
    expect(screen.getByText(/lets anyone on the internet reach port 22/)).toBeInTheDocument()
  })
})

describe('REQ-001.9 settings panel: field kinds', () => {
  it('REQ-001.9 text: commits once after idle, and typing is one undo step', () => {
    vi.useFakeTimers()
    load(networkDesign(), 'sg')
    render(<SettingsPanel />)
    const box = top('textbox', 'Description')
    for (const v of ['W', 'We', 'Web', 'Web tier', 'Web tier SG']) {
      fireEvent.change(box, { target: { value: v } })
      act(() => vi.advanceTimersByTime(100))
    }
    expect(nodeOf('sg').config.description).toBe('Managed by AWS Playground')
    expect(undoSteps()).toBe(0)
    idle()
    expect(nodeOf('sg').config.description).toBe('Web tier SG')
    expect(undoSteps()).toBe(1)
    undo()
    expect(nodeOf('sg').config.description).toBe('Managed by AWS Playground')
  })

  it('REQ-001.9 text: Enter and blur apply at once; Escape drops the typed text', () => {
    vi.useFakeTimers()
    load(networkDesign(), 'sg')
    render(<SettingsPanel />)
    const box = top('textbox', 'Description')
    fireEvent.change(box, { target: { value: 'by enter' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(nodeOf('sg').config.description).toBe('by enter')
    fireEvent.change(box, { target: { value: 'by blur' } })
    fireEvent.blur(box)
    expect(nodeOf('sg').config.description).toBe('by blur')
    fireEvent.change(box, { target: { value: 'nope' } })
    fireEvent.keyDown(box, { key: 'Escape' })
    idle()
    expect(box).toHaveValue('by blur')
    expect(nodeOf('sg').config.description).toBe('by blur')
    expect(undoSteps()).toBe(2)
  })

  it('REQ-001.9 name: renames the component, and refuses an empty name', () => {
    vi.useFakeTimers()
    load(networkDesign(), 'sg')
    render(<SettingsPanel />)
    const box = screen.getByRole('textbox', { name: 'Name' })
    fireEvent.change(box, { target: { value: 'edge-sg' } })
    fireEvent.blur(box)
    expect(nodeOf('sg').name).toBe('edge-sg')
    fireEvent.change(box, { target: { value: '  ' } })
    fireEvent.blur(box)
    expect(nodeOf('sg').name).toBe('edge-sg')
    expect(screen.getByText('Give the component a name.')).toBeInTheDocument()
  })

  it('REQ-001.9 switch: toggles and commits at once', async () => {
    load(networkDesign(), 'subnet-a')
    render(<SettingsPanel />)
    await userEvent.setup().click(screen.getByRole('switch', { name: 'Auto-assign public IPv4' }))
    expect(nodeOf('subnet-a').config.autoAssignPublicIp).toBe(true)
    expect(undoSteps()).toBe(1)
  })

  it('REQ-001.9 select: picks an option and commits at once', async () => {
    const b = designBuilder('nat')
    const region = b.node('region', { id: 'region' })
    const vpc = b.node('vpc', { id: 'vpc', parent: region })
    b.node('nat-gateway', { id: 'nat', parent: vpc, name: 'nat' })
    load(b.build(), 'nat')
    render(<SettingsPanel />)
    await pick(userEvent.setup(), 'Availability mode', 'Regional (VPC level)')
    expect(nodeOf('nat').config.mode).toBe('regional')
    expect(screen.queryByRole('switch', { name: 'Elastic IP' })).toBeNull()
  })

  it('REQ-001.9 number: commits a stepped value and shows a schema error on the field', async () => {
    load(servicesDesign(), 'asg')
    render(<SettingsPanel />)
    const min = screen.getByRole('spinbutton', { name: 'Minimum size' })
    typeNumber(min, '9')
    // minSize 9 with desired 2 breaks the schema: not applied, error on the form.
    expect(nodeOf('asg').config.minSize).toBe(1)
    expect(
      await screen.findByText('Desired capacity must be between the minimum and maximum size'),
    ).toBeInTheDocument()

    typeNumber(min, '2')
    expect(nodeOf('asg').config.minSize).toBe(2)
  })

  it('REQ-001.9 cidr: shows the usable addresses and the VPC range while typing', () => {
    load(networkDesign(), 'subnet-a')
    render(<SettingsPanel />)
    const box = screen.getByRole('textbox', { name: 'IPv4 CIDR' })
    expect(box).toHaveValue('10.0.1.0/24')
    expect(screen.getByText(/251 usable addresses/)).toBeInTheDocument()
    expect(screen.getByText(/inside the VPC range 10\.0\.0\.0\/16/)).toBeInTheDocument()
    fireEvent.change(box, { target: { value: '10.0.1.0/28' } })
    expect(screen.getByText(/11 usable addresses/)).toBeInTheDocument()
  })

  it('REQ-001.9 node-refs (several): lists the subnets by name and parent path, and writes ids', async () => {
    load(servicesDesign(), 'alb')
    render(<SettingsPanel />)
    const group = screen.getByRole('group', { name: 'Subnets' })
    expect(within(group).getByRole('checkbox', { name: 'public-a' })).toBeInTheDocument()
    expect(within(group).getByText('us-east-1 / app-vpc / us-east-1a')).toBeInTheDocument()
    expect(within(group).getByText('us-east-1 / app-vpc / us-east-1b')).toBeInTheDocument()

    const user = userEvent.setup()
    // One subnet is one AZ: a load balancer needs two, so the rule refuses the first pick...
    await user.click(within(group).getByRole('checkbox', { name: 'public-a' }))
    expect(nodeOf('alb').config.subnetIds).toEqual([])
    expect(screen.getByRole('alert')).toHaveTextContent('Not applied')
    // ...the pick stays on screen, and the second one completes a valid list.
    expect(within(group).getByRole('checkbox', { name: 'public-a' })).toBeChecked()
    await user.click(within(group).getByRole('checkbox', { name: 'public-b' }))
    expect(nodeOf('alb').config.subnetIds).toEqual(['sub-a', 'sub-b'])
    expect(undoSteps()).toBe(1)
  })

  it('REQ-001.9 node-refs (several): a stored id that is not in the design is shown and removable', async () => {
    const d = servicesDesign()
    const alb = d.nodes.find((n) => n.id === 'alb')
    if (alb) alb.config = { ...alb.config, subnetIds: 'sub-a, gone-1' }
    load(d, 'alb')
    render(<SettingsPanel />)
    const group = screen.getByRole('group', { name: 'Subnets' })
    expect(within(group).getByRole('checkbox', { name: 'public-a' })).toBeChecked()
    const stray = within(group).getByRole('checkbox', { name: 'gone-1 (not found)' })
    await userEvent.setup().click(stray)
    expect(nodeOf('alb').config.subnetIds).toEqual(['sub-a'])
  })

  it('REQ-001.9 node-refs (one): a route target picks a gateway by name', async () => {
    load(networkDesign(), 'rt')
    render(<SettingsPanel />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Add route' }))
    const fresh = screen.getByRole('group', { name: 'New route' })
    fireEvent.change(within(fresh).getByRole('textbox', { name: 'Destination' }), {
      target: { value: '0.0.0.0/0' },
    })
    const target = within(fresh).getByRole('combobox', { name: 'Target' })
    target.focus()
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('option', { name: 'None' })).toBeInTheDocument()
    await user.click(screen.getByRole('option', { name: /igw/ }))
    await user.click(within(fresh).getByRole('button', { name: 'Add' }))
    expect(nodeOf('rt').config.routes).toEqual([
      { destination: 'local', target: 'local' },
      { destination: '0.0.0.0/0', target: 'igw' },
    ])
  })
})

describe('REQ-001.9 settings panel: list fields', () => {
  it('REQ-001.9 list: shows the stored routes, edits one in place and removes another', async () => {
    const d = networkDesign()
    const rt = d.nodes.find((n) => n.id === 'rt')
    if (rt)
      rt.config = {
        ...rt.config,
        routes: [
          { destination: 'local', target: 'local' },
          { destination: '0.0.0.0/0', target: 'igw' },
          { destination: '172.16.0.0/12', target: 'igw' },
        ],
      }
    load(d, 'rt')
    render(<SettingsPanel />)
    const rows = screen.getAllByRole('listitem').filter((li) => li.getAttribute('aria-label'))
    expect(rows.map((r) => r.getAttribute('aria-label'))).toEqual(['Route 1', 'Route 2', 'Route 3'])

    const second = screen.getByRole('listitem', { name: 'Route 2' })
    const dest = within(second).getByRole('textbox', { name: 'Destination' })
    fireEvent.change(dest, { target: { value: '192.168.0.0/16' } })
    fireEvent.blur(dest)
    expect((nodeOf('rt').config.routes as { destination: string }[])[1]?.destination).toBe(
      '192.168.0.0/16',
    )

    await userEvent.setup().click(screen.getByRole('button', { name: 'Remove Route 3' }))
    expect(nodeOf('rt').config.routes).toEqual([
      { destination: 'local', target: 'local' },
      { destination: '192.168.0.0/16', target: 'igw' },
    ])
  })

  it('REQ-001.9 list: reorders rows, one undo step each', async () => {
    const d = networkDesign()
    const rt = d.nodes.find((n) => n.id === 'rt')
    if (rt)
      rt.config = {
        ...rt.config,
        routes: [
          { destination: 'local', target: 'local' },
          { destination: '0.0.0.0/0', target: 'igw' },
        ],
      }
    load(d, 'rt')
    render(<SettingsPanel />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Move Route 2 up' }))
    expect(nodeOf('rt').config.routes).toEqual([
      { destination: '0.0.0.0/0', target: 'igw' },
      { destination: 'local', target: 'local' },
    ])
    expect(undoSteps()).toBe(1)
    expect(screen.getByRole('button', { name: 'Move Route 1 up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Route 2 down' })).toBeDisabled()
  })

  it('REQ-001.9 list: the local route cannot be removed and the rule says why', async () => {
    load(networkDesign(), 'rt')
    render(<SettingsPanel />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Remove Route 1' }))
    expect(nodeOf('rt').config.routes).toEqual([{ destination: 'local', target: 'local' }])
    expect(undoSteps()).toBe(0)
    expect(screen.getByRole('alert')).toHaveTextContent('Not applied')
    expect(screen.getByRole('alert')).toHaveTextContent(/local route/i)
  })

  it('REQ-001.9 list: adds a security group rule from a form, with the ports only for TCP and UDP', async () => {
    load(networkDesign(), 'sg')
    render(<SettingsPanel />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Add inbound rule' }))
    const fresh = screen.getByRole('group', { name: 'New inbound rule' })
    expect(within(fresh).getByRole('spinbutton', { name: 'From port' })).toBeInTheDocument()

    typeNumber(within(fresh).getByRole('spinbutton', { name: 'From port' }), '443')
    typeNumber(within(fresh).getByRole('spinbutton', { name: 'To port' }), '443')
    fireEvent.change(within(fresh).getByRole('textbox', { name: 'Source CIDR' }), {
      target: { value: '10.0.0.0/16' },
    })
    await user.click(within(fresh).getByRole('button', { name: 'Add' }))
    expect(nodeOf('sg').config.inbound).toEqual([
      { protocol: 'tcp', fromPort: 443, toPort: 443, cidr: '10.0.0.0/16' },
    ])
    expect(undoSteps()).toBe(1)
    expect(screen.queryByRole('group', { name: 'New inbound rule' })).toBeNull()
    expect(screen.getByRole('listitem', { name: 'Inbound rule 1' })).toBeInTheDocument()
  })

  it('REQ-001.9 list: an "All traffic" rule has no port inputs and is stored with the full port range', async () => {
    load(networkDesign(), 'sg')
    render(<SettingsPanel />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Add inbound rule' }))
    const fresh = screen.getByRole('group', { name: 'New inbound rule' })
    const protocol = within(fresh).getByRole('combobox', { name: 'Protocol' })
    protocol.focus()
    await user.keyboard('{Enter}')
    await user.click(await screen.findByRole('option', { name: 'All traffic' }))
    expect(within(fresh).queryByRole('spinbutton', { name: 'From port' })).toBeNull()
    fireEvent.change(within(fresh).getByRole('textbox', { name: 'Source CIDR' }), {
      target: { value: '10.0.0.0/16' },
    })
    await user.click(within(fresh).getByRole('button', { name: 'Add' }))
    expect(nodeOf('sg').config.inbound).toEqual([
      { protocol: 'all', fromPort: 0, toPort: 65535, cidr: '10.0.0.0/16' },
    ])
    expect(undoSteps()).toBe(1)
  })

  it('REQ-001.9 list: a message about a row does not follow another row after a reorder', async () => {
    const d = networkDesign()
    const rt = d.nodes.find((n) => n.id === 'rt')
    if (rt)
      rt.config = {
        ...rt.config,
        routes: [
          { destination: 'local', target: 'local' },
          { destination: '10.9.0.0/16', target: 'igw' },
        ],
      }
    load(d, 'rt')
    render(<SettingsPanel />)
    const row = screen.getByRole('listitem', { name: 'Route 2' })
    const dest = within(row).getByRole('textbox', { name: 'Destination' })
    fireEvent.change(dest, { target: { value: 'not-a-cidr' } })
    fireEvent.blur(dest)
    expect(within(row).getByRole('alert')).toHaveTextContent('Not applied')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Move Route 2 up' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('REQ-001.9 list: a rule with both a CIDR and a group is refused and not stored', async () => {
    load(networkDesign(), 'sg')
    render(<SettingsPanel />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Add inbound rule' }))
    const fresh = screen.getByRole('group', { name: 'New inbound rule' })
    fireEvent.change(within(fresh).getByRole('textbox', { name: 'Source CIDR' }), {
      target: { value: '10.0.0.0/16' },
    })
    const sgPick = within(fresh).getByRole('combobox', { name: 'Source security group' })
    sgPick.focus()
    await user.keyboard('{Enter}')
    await user.click(await screen.findByRole('option', { name: /db-sg/ }))
    await user.click(within(fresh).getByRole('button', { name: 'Add' }))
    expect(nodeOf('sg').config.inbound).toEqual([])
    expect(screen.getByRole('alert')).toHaveTextContent('Not applied')
    expect(screen.getByRole('group', { name: 'New inbound rule' })).toBeInTheDocument()
  })

  it('REQ-001.9 list: an open SSH rule is committed with a warning, and listed in the findings', async () => {
    load(networkDesign(), 'sg')
    render(<SettingsPanel />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Add inbound rule' }))
    const fresh = screen.getByRole('group', { name: 'New inbound rule' })
    for (const name of ['From port', 'To port'])
      typeNumber(within(fresh).getByRole('spinbutton', { name }), '22')
    fireEvent.change(within(fresh).getByRole('textbox', { name: 'Source CIDR' }), {
      target: { value: '0.0.0.0/0' },
    })
    await user.click(within(fresh).getByRole('button', { name: 'Add' }))
    expect(nodeOf('sg').config.inbound).toHaveLength(1)
    expect(screen.getAllByText(/lets anyone on the internet reach port 22/).length).toBeGreaterThan(
      0,
    )
    expect(screen.getByText('Applied, with a warning.')).toBeInTheDocument()
  })
})

describe('REQ-001.9 settings panel: the rules refuse what AWS refuses', () => {
  it('REQ-001.9 refuses a subnet CIDR outside the VPC CIDR with the rule, why and a lesson link, and does not commit', async () => {
    vi.useFakeTimers()
    load(networkDesign(), 'subnet-a')
    render(<SettingsPanel />)
    const box = screen.getByRole('textbox', { name: 'IPv4 CIDR' })
    fireEvent.change(box, { target: { value: '192.168.0.0/24' } })
    fireEvent.blur(box)
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Not applied')
    expect(alert).toHaveTextContent(
      'Subnet subnet-a (192.168.0.0/24) is not inside the VPC CIDR 10.0.0.0/16.',
    )
    expect(alert).toHaveTextContent('A subnet is a slice of its VPC address space')
    expect(within(alert).getByRole('link', { name: /AWS documentation/ })).toHaveAttribute(
      'href',
      expect.stringContaining('docs.aws.amazon.com'),
    )
    // The learner's text stays so they can fix it; the design is untouched.
    expect(box).toHaveValue('192.168.0.0/24')
    expect(nodeOf('subnet-a').config.cidr).toBe('10.0.1.0/24')
    expect(undoSteps()).toBe(0)
    vi.useRealTimers()

    await userEvent.setup().click(within(alert).getByRole('button', { name: 'Open lesson' }))
    expect(useShellStore.getState().lesson).toMatchObject({ lessonId: 'subnet' })
  })

  it('REQ-001.9 a refused value is dropped by Escape and a valid one then commits', () => {
    vi.useFakeTimers()
    load(networkDesign(), 'subnet-a')
    render(<SettingsPanel />)
    const box = screen.getByRole('textbox', { name: 'IPv4 CIDR' })
    fireEvent.change(box, { target: { value: '192.168.0.0/24' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(screen.queryByRole('alert')).not.toBeNull()
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(box).toHaveValue('10.0.1.0/24')
    fireEvent.change(box, { target: { value: '10.0.9.0/24' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(nodeOf('subnet-a').config.cidr).toBe('10.0.9.0/24')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('REQ-001.9 a warning is committed and shown: a VPC range outside RFC 1918', () => {
    vi.useFakeTimers()
    const b = designBuilder('lone')
    const region = b.node('region', { id: 'region' })
    b.node('vpc', { id: 'vpc', parent: region, name: 'lone-vpc' })
    load(b.build(), 'vpc')
    render(<SettingsPanel />)
    const box = screen.getByRole('textbox', { name: 'IPv4 CIDR' })
    fireEvent.change(box, { target: { value: '172.17.0.0/16' } })
    fireEvent.blur(box)
    expect(nodeOf('vpc').config.cidr).toBe('172.17.0.0/16')
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('Applied, with a warning.')
    expect(status.querySelector('[data-severity="warn"]')).not.toBeNull()
  })

  it('REQ-001.9 a stale edit never overwrites newer work: the live design is read at apply time', () => {
    vi.useFakeTimers()
    load(networkDesign(), 'sg')
    render(<SettingsPanel />)
    const box = top('textbox', 'Description')
    fireEvent.change(box, { target: { value: 'typed' } })
    // Something else renames the node before the idle timer fires.
    act(() =>
      useDesignStore.getState().commit((d) => {
        const n = d.nodes.find((x) => x.id === 'sg')
        if (n) n.name = 'renamed elsewhere'
      }),
    )
    idle()
    expect(nodeOf('sg').name).toBe('renamed elsewhere')
    expect(nodeOf('sg').config.description).toBe('typed')
  })

  it('REQ-001.9 leaving the panel flushes a typed value instead of losing it', () => {
    vi.useFakeTimers()
    load(networkDesign(), 'sg')
    const { unmount } = render(<SettingsPanel />)
    fireEvent.change(top('textbox', 'Description'), {
      target: { value: 'kept' },
    })
    unmount()
    expect(nodeOf('sg').config.description).toBe('kept')
  })
})

describe('REQ-001.9 modules adopt the list and node-refs field kinds', () => {
  it('REQ-001.9 route tables and security groups declare list fields; services declare node-refs', () => {
    const kinds = (id: string) =>
      Object.fromEntries((getComponent(id)?.settings ?? []).map((f) => [f.key, f.kind]))
    expect(kinds('route-table')).toMatchObject({ routes: 'list' })
    expect(kinds('security-group')).toMatchObject({ inbound: 'list', outbound: 'list' })
    expect(kinds('alb')).toMatchObject({ subnetIds: 'node-refs' })
    expect(kinds('lambda')).toMatchObject({ subnetIds: 'node-refs', securityGroupIds: 'node-refs' })
    expect(kinds('rds')).toMatchObject({ standbySubnetId: 'node-refs' })
  })
})
