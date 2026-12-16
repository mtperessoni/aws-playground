import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Design } from '@/core/design/schema'
import { evaluateDesign } from '@/core/rules/engine'
import { registerContributions } from '@/core/shell/registry'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { useShellStore } from '@/core/shell/shellStore'
import { useDesignStore } from '@/core/store/designStore'
import contributions from '../contributions'
import { SettingsAutoOpen } from '../SettingsAutoOpen'
import { ProblemsChip, ViolationsPanel } from '../ViolationsPanel'
import { load, networkDesign } from './support'

/** A file opened with a blocking violation (a subnet outside its VPC) and a warning (SSH open to the world). */
function brokenDesign(): Design {
  const d = networkDesign()
  const subnet = d.nodes.find((n) => n.id === 'subnet-a')
  if (subnet) subnet.config = { ...subnet.config, cidr: '192.168.7.0/24' }
  const sg = d.nodes.find((n) => n.id === 'sg')
  if (sg)
    sg.config = {
      ...sg.config,
      inbound: [{ protocol: 'tcp', fromPort: 22, toPort: 22, cidr: '0.0.0.0/0' }],
    }
  return d
}

beforeEach(() => {
  registerContributions([contributions])
})

describe('REQ-001.10 violations panel', () => {
  it('REQ-001.10 lists every violation, blocking ones first, each with what and a severity', () => {
    const d = brokenDesign()
    load(d)
    const expected = evaluateDesign(d)
    expect(expected.some((f) => f.severity === 'block')).toBe(true)
    expect(expected.some((f) => f.severity === 'warn')).toBe(true)

    render(<ViolationsPanel />)
    const items = within(screen.getByRole('list', { name: 'Problems' })).getAllByRole('listitem')
    expect(items).toHaveLength(expected.length)
    const order = items.map((li) => li.getAttribute('data-severity'))
    expect(order).toEqual([...order].sort((a, b) => (a === 'block' ? -1 : b === 'block' ? 1 : 0)))
    expect(order[0]).toBe('block')
    expect(
      screen.getByText('Subnet subnet-a (192.168.7.0/24) is not inside the VPC CIDR 10.0.0.0/16.'),
    ).toBeInTheDocument()
    expect(screen.getByText(/lets anyone on the internet reach port 22/)).toBeInTheDocument()
  })

  it('REQ-001.10 clicking an item selects the node and asks the canvas to focus it', async () => {
    load(brokenDesign())
    render(<ViolationsPanel />)
    const row = screen.getByRole('button', { name: /is not inside the VPC CIDR/ })
    await userEvent.setup().click(row)
    const sel = useSelectionStore.getState()
    expect(sel.focusNodeId).toBe('subnet-a')
    expect(sel.nodeIds).toEqual(['subnet-a'])
  })

  it('REQ-001.10 an item discloses why, the AWS doc and a lesson that opens through the shell', async () => {
    load(brokenDesign())
    render(<ViolationsPanel />)
    const user = userEvent.setup()
    const item = screen
      .getAllByRole('listitem')
      .find((li) => li.textContent?.includes('is not inside the VPC CIDR')) as HTMLElement
    await user.click(within(item).getByRole('button', { name: 'Show explanation' }))
    expect(
      within(item).getByText(/A subnet is a slice of its VPC address space/),
    ).toBeInTheDocument()
    expect(within(item).getByRole('link', { name: /AWS documentation/ })).toHaveAttribute(
      'href',
      expect.stringContaining('docs.aws.amazon.com'),
    )
    await user.click(within(item).getByRole('button', { name: 'Open lesson' }))
    expect(useShellStore.getState().lesson).toMatchObject({ lessonId: 'subnet' })
  })

  it('REQ-001.10 filters by severity and says when a filter is empty', async () => {
    load(brokenDesign())
    render(<ViolationsPanel />)
    const user = userEvent.setup()
    const all = screen.getAllByRole('listitem').length
    await user.click(screen.getByRole('radio', { name: /^Warnings/ }))
    const warnings = screen.getAllByRole('listitem')
    expect(warnings.length).toBeLessThan(all)
    for (const li of warnings) expect(li).toHaveAttribute('data-severity', 'warn')
    await user.click(screen.getByRole('radio', { name: /^Blocking/ }))
    for (const li of screen.getAllByRole('listitem'))
      expect(li).toHaveAttribute('data-severity', 'block')
  })

  it('REQ-001.10 shows "No problems" for a clean design and updates live when one appears', () => {
    load(networkDesign())
    render(<ViolationsPanel />)
    expect(screen.getByText('No problems')).toBeInTheDocument()
    act(() =>
      useDesignStore.getState().commit((d) => {
        const n = d.nodes.find((x) => x.id === 'subnet-a')
        if (n) n.config = { ...n.config, cidr: '192.168.7.0/24' }
      }),
    )
    expect(screen.queryByText('No problems')).toBeNull()
    expect(screen.getByRole('button', { name: /is not inside the VPC CIDR/ })).toBeInTheDocument()
  })

  it('REQ-001.10 marks the item of the selected node', () => {
    load(brokenDesign(), 'subnet-a')
    render(<ViolationsPanel />)
    const row = screen.getByRole('button', { name: /is not inside the VPC CIDR/ })
    expect(row).toHaveAttribute('aria-current', 'true')
  })
})

describe('REQ-001.10 problems count in the toolbar', () => {
  it('REQ-001.10 counts blocking violations and warnings, and opens the problems panel', async () => {
    load(brokenDesign())
    const found = evaluateDesign(useDesignStore.getState().design)
    const block = found.filter((f) => f.severity === 'block').length
    const warn = found.length - block
    render(<ProblemsChip />)
    const chip = screen.getByRole('button', {
      name: `Problems: ${block} blocking, ${warn} warnings`,
    })
    await userEvent.setup().click(chip)
    expect(useShellStore.getState().openPanels.bottom).toBe('problems')
  })

  it('REQ-001.10 says "No problems" when the design is clean', () => {
    load(networkDesign())
    render(<ProblemsChip />)
    expect(screen.getByRole('button', { name: 'No problems' })).toBeInTheDocument()
  })
})

describe('REQ-001.9 the inspector plugs into the shell', () => {
  it('REQ-001.9 contributes the settings, problems and reachability panels and a toolbar count', () => {
    const panels = Object.fromEntries((contributions.panels ?? []).map((p) => [p.id, p.region]))
    expect(panels).toEqual({ settings: 'right', problems: 'bottom', reachability: 'bottom' })
    expect(contributions.toolbar?.map((t) => [t.id, t.group])).toEqual([['problems-count', 'view']])
  })

  it('REQ-001.9 opens the settings panel when exactly one component is selected', () => {
    load(networkDesign())
    render(<SettingsAutoOpen />)
    expect(useShellStore.getState().openPanels.right).toBeUndefined()
    act(() => useSelectionStore.getState().select({ nodeIds: ['subnet-a', 'rt'] }))
    expect(useShellStore.getState().openPanels.right).toBeUndefined()
    act(() => useSelectionStore.getState().select({ nodeIds: ['subnet-a'] }))
    expect(useShellStore.getState().openPanels.right).toBe('settings')
  })
})
