import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Design } from '@/core/design/schema'
import { bestPracticesOf } from '@/core/rules/practices'
import { registerContributions } from '@/core/shell/registry'
import { useDesignStore } from '@/core/store/designStore'
import templates from '@/modules/templates/templates'
import contributions from '../contributions'
import { SettingsPanel } from '../SettingsPanel'
import { ProblemsChip, ViolationsPanel } from '../ViolationsPanel'
import { design, load, undoSteps } from './support'

/**
 * The HA web template with its database left single-AZ and its load balancer on plain HTTP (its
 * security group opens port 80 to match, so the requests still get through: REQ-003.21).
 */
function haWebWithGaps(): Design {
  const d = templates.find((t) => t.id === 'ha-web')?.build() as Design
  for (const n of d.nodes) {
    if (n.id === 'db') n.config = { ...n.config, multiAz: false, standbySubnetId: '' }
    if (n.id === 'alb') n.config = { ...n.config, listenerProtocol: 'HTTP', listenerPort: 80 }
    if (n.id === 'sg-alb')
      n.config = {
        ...n.config,
        inbound: [{ protocol: 'tcp', fromPort: 80, toPort: 80, cidr: '0.0.0.0/0' }],
      }
  }
  return d
}

beforeEach(() => {
  registerContributions([contributions])
})

async function openPractices() {
  const user = userEvent.setup()
  await user.click(screen.getByRole('radio', { name: /^Best practices/ }))
  return user
}

describe('best practices in the problems panel', () => {
  it('lists advice in its own tab, grouped by pillar, with the source and the level', async () => {
    load(haWebWithGaps())
    render(<ViolationsPanel />)
    // Advice is not a problem: the problem tabs stay empty for this valid design.
    expect(screen.getByText('No problems')).toBeInTheDocument()
    await openPractices()

    const reliability = screen.getByRole('list', { name: 'Reliability best practices' })
    expect(
      within(reliability).getByText(/has no standby in another Availability Zone/),
    ).toBeInTheDocument()
    expect(within(reliability).getByText('Security Hub RDS.5')).toBeInTheDocument()

    const security = screen.getByRole('list', { name: 'Security best practices' })
    const https = within(security)
      .getAllByRole('listitem')
      .find((li) => li.textContent?.includes('over plain HTTP')) as HTMLElement
    expect(https).toHaveAttribute('data-severity', 'advice')
    expect(within(https).getByText('Security Hub ELB.1')).toBeInTheDocument()
    expect(within(https).getByText('Essentials')).toBeInTheDocument()

    const summary = screen.getByRole('list', { name: 'Best practices by pillar' })
    expect(within(summary).getByText('Reliability: 1')).toBeInTheDocument()
    expect(within(summary).getByText('Security: 1')).toBeInTheDocument()
    expect(within(summary).getByText('Cost optimization: 0')).toBeInTheDocument()
  })

  it('switches level in one undo step, saved in the design, and the list follows', async () => {
    load(haWebWithGaps())
    render(<ViolationsPanel />)
    const user = await openPractices()
    const steps = undoSteps()

    await user.click(screen.getByRole('radio', { name: 'Essentials' }))
    expect(bestPracticesOf(design())).toBe('essentials')
    expect(undoSteps()).toBe(steps + 1)
    expect(screen.queryByText(/has no standby in another Availability Zone/)).toBeNull()
    expect(screen.getByText(/over plain HTTP/)).toBeInTheDocument()
    expect(screen.getByTestId('practices-level-help')).toHaveTextContent(/What matters at any size/)

    await user.click(screen.getByRole('radio', { name: 'Off' }))
    expect(bestPracticesOf(design())).toBe('off')
    expect(screen.getByText(/Best-practice advice is off for this design/)).toBeInTheDocument()

    act(() => useDesignStore.temporal.getState().undo())
    expect(bestPracticesOf(design())).toBe('essentials')
  })

  it('says so when the design follows every practice of its level', async () => {
    load(templates.find((t) => t.id === 'ha-web')?.build() as Design)
    render(<ViolationsPanel />)
    await openPractices()
    expect(screen.getByText(/follows every best practice of its level/)).toBeInTheDocument()
  })

  it('keeps advice out of the toolbar problem count', () => {
    load(haWebWithGaps())
    render(<ProblemsChip />)
    expect(screen.getByRole('button', { name: 'No problems' })).toBeInTheDocument()
  })

  it('shows the advice of the selected component in its settings', () => {
    load(haWebWithGaps(), 'db')
    render(<SettingsPanel />)
    const section = screen.getByRole('region', { name: 'Best practices for this component' })
    expect(
      within(section).getByText(/has no standby in another Availability Zone/),
    ).toBeInTheDocument()
  })
})
