import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { designBuilder } from '@/core/design/builder'
import { isPublicSubnet } from '@/core/reachability'
import { evaluateDesign } from '@/core/rules/engine'
import { undo } from '@/core/store/designStore'
import { SettingsPanel } from '../SettingsPanel'
import { design, load, undoSteps } from './support'

function vpcWithSubnet() {
  const b = designBuilder('wiring')
  const region = b.node('region', { id: 'region' })
  const vpc = b.node('vpc', { id: 'vpc', parent: region, name: 'app-vpc' })
  const az = b.node('az', { id: 'az-a', parent: vpc, config: { zone: 'a' } })
  const sub = b.node('subnet', { id: 'sub', parent: az, name: 'web-subnet' })
  b.node('ec2', { id: 'vm', parent: sub, name: 'vm' })
  return b.build()
}

describe('REQ-001 suggest wiring (PRD-001 decision log)', () => {
  it('REQ-001.9 offers "Suggest wiring" for a subnet and a VPC, and not for other components', () => {
    load(vpcWithSubnet(), 'sub')
    const { unmount } = render(<SettingsPanel />)
    expect(screen.getByRole('button', { name: 'Suggest wiring' })).toBeInTheDocument()
    unmount()
    load(vpcWithSubnet(), 'vpc')
    const second = render(<SettingsPanel />)
    expect(screen.getByRole('button', { name: 'Suggest wiring' })).toBeInTheDocument()
    second.unmount()
    load(vpcWithSubnet(), 'vm')
    render(<SettingsPanel />)
    expect(screen.queryByRole('button', { name: 'Suggest wiring' })).toBeNull()
  })

  it('REQ-001.9 previews the steps, applies them as ONE undo step, and the subnet becomes public', async () => {
    load(vpcWithSubnet(), 'sub')
    render(<SettingsPanel />)
    const user = userEvent.setup()
    expect(isPublicSubnet(design(), 'sub')).toBe(false)

    await user.click(screen.getByRole('button', { name: 'Suggest wiring' }))
    const preview = screen.getByTestId('wiring-preview')
    expect(preview.querySelectorAll('li').length).toBeGreaterThan(0)
    expect(undoSteps()).toBe(0)

    await user.click(screen.getByRole('button', { name: 'Apply' }))
    expect(undoSteps()).toBe(1)
    expect(isPublicSubnet(design(), 'sub')).toBe(true)
    expect(design().nodes.some((n) => n.type === 'route-table')).toBe(true)
    expect(evaluateDesign(design()).filter((f) => f.severity === 'block')).toEqual([])

    undo()
    expect(isPublicSubnet(design(), 'sub')).toBe(false)
    expect(design().nodes.some((n) => n.type === 'route-table')).toBe(false)
  })

  it('REQ-001.9 suggesting twice finds nothing left to add', async () => {
    load(vpcWithSubnet(), 'sub')
    render(<SettingsPanel />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Suggest wiring' }))
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    await user.click(screen.getByRole('button', { name: 'Suggest wiring' }))
    expect(screen.getByTestId('wiring-preview')).toHaveTextContent('Nothing to add')
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled()
    expect(undoSteps()).toBe(1)
  })

  it('REQ-001.9 an isolated goal leaves the subnet private', async () => {
    load(vpcWithSubnet(), 'sub')
    render(<SettingsPanel />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('radio', { name: 'Isolated' }))
    await user.click(screen.getByRole('button', { name: 'Suggest wiring' }))
    await user.click(screen.getByRole('button', { name: 'Apply' }))
    expect(isPublicSubnet(design(), 'sub')).toBe(false)
    expect(design().nodes.some((n) => n.type === 'internet-gateway')).toBe(false)
    expect(undoSteps()).toBe(1)
  })
})
