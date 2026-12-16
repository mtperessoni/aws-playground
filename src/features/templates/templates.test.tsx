import '@/ui/__tests__/helpers'
import '@/modules/templates/testkit'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { createDesign } from '@/core/design/design'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { useShellStore } from '@/core/shell/shellStore'
import { projectStorage } from '@/core/storage/projectStorage'
import { useDesignStore } from '@/core/store/designStore'
import { TEMPLATE_EXTENSION_KEY } from '@/modules/templates/types'
import { TooltipProvider } from '@/ui'
import { isFirstVisit, TEMPLATES_DIALOG, templateOfDesign, useOpenRequest } from './actions'
import contributions from './contributions'
import { listTemplates } from './registry'
import { resetFirstVisitOffer, TemplatesOverlay } from './TemplatesOverlay'
import { useTourStore } from './tourStore'

function reset() {
  localStorage.clear()
  useDesignStore.getState().load(createDesign())
  useSelectionStore.getState().clear()
  useSelectionStore.getState().focus(null)
  useTourStore.getState().exit()
  useOpenRequest.getState().cancel()
  useShellStore.setState({ dialogs: {}, lesson: null, openPanels: {} })
  resetFirstVisitOffer()
}

function mount() {
  return render(
    <TooltipProvider>
      <TemplatesOverlay />
    </TooltipProvider>,
  )
}

function openGallery() {
  act(() => useShellStore.getState().openDialog(TEMPLATES_DIALOG))
}

beforeEach(reset)

describe('the gallery (REQ-006.1, REQ-006.2)', () => {
  it('REQ-006.1 shows five template cards and a blank canvas option', async () => {
    mount()
    openGallery()
    const dialog = await screen.findByRole('dialog', { name: 'Start from a template' })
    const list = within(dialog).getByRole('list', { name: 'Starter templates' })
    expect(list.querySelectorAll(':scope > li[data-template-id]')).toHaveLength(5)
    expect(within(dialog).getByRole('button', { name: 'Start with a blank canvas' })).toBeVisible()
    expect(within(dialog).getByText('Blank canvas')).toBeVisible()
  })

  it('REQ-006.2 each card shows its name, level, description and components', async () => {
    mount()
    openGallery()
    const dialog = await screen.findByRole('dialog')
    for (const template of listTemplates()) {
      const card = dialog.querySelector(`[data-template-id="${template.id}"]`) as HTMLElement
      expect(card, template.id).not.toBeNull()
      const c = within(card)
      expect(c.getByRole('heading', { name: template.name })).toBeVisible()
      expect(c.getByText(template.level === 'beginner' ? 'Beginner' : 'Intermediate')).toBeVisible()
      expect(c.getByText(template.description)).toBeVisible()
      const used = c.getByRole('list', { name: 'Uses' })
      expect(within(used).getAllByRole('listitem')).toHaveLength(template.componentsUsed.length)
    }
    const ha = dialog.querySelector('[data-template-id="ha-web"]') as HTMLElement
    for (const label of [
      'Route 53 hosted zone',
      'Application Load Balancer',
      'Auto Scaling group',
      'ElastiCache cluster',
      'RDS database',
    ])
      expect(within(ha).getByText(label)).toBeVisible()
  })

  it('REQ-006.1 opens by itself on a first visit and stays closed when something is saved', async () => {
    expect(isFirstVisit()).toBe(true)
    const first = mount()
    expect(await screen.findByRole('dialog', { name: 'Start from a template' })).toBeVisible()
    first.unmount()

    reset()
    projectStorage.saveAutosave(createDesign('Saved work'))
    expect(isFirstVisit()).toBe(false)
    mount()
    expect(screen.queryByRole('dialog')).toBeNull()

    reset()
    projectStorage.save(createDesign('In the library'))
    expect(isFirstVisit()).toBe(false)
    useDesignStore.getState().commit((d) => {
      d.name = 'Edited'
    })
    expect(isFirstVisit()).toBe(false)
  })

  it('contributes a Templates button in the file group and the overlay', () => {
    expect(contributions.toolbar?.find((t) => t.id === 'templates-open')?.group).toBe('file')
    expect(contributions.overlays?.map((o) => o.id)).toContain('templates')
  })
})

describe('opening a template (REQ-006.3)', () => {
  it('REQ-006.3 loads an editable copy with a new design id and the template name', async () => {
    const user = userEvent.setup()
    const before = useDesignStore.getState().design.id
    mount()
    openGallery()
    await user.click(
      await screen.findByRole('button', { name: 'Open template: Single EC2 web server' }),
    )
    const { design, dirty } = useDesignStore.getState()
    expect(design.id).not.toBe(before)
    expect(design.name).toBe('Single EC2 web server')
    expect(design.nodes.some((n) => n.type === 'ec2')).toBe(true)
    expect(design.extensions[TEMPLATE_EXTENSION_KEY]).toEqual({ id: 'single-ec2' })
    expect(templateOfDesign(design)?.id).toBe('single-ec2')
    expect(dirty).toBe(false)
    expect(useShellStore.getState().dialogs[TEMPLATES_DIALOG]).toBe(false)
    // Two copies of one template never share an id.
    openGallery()
    await user.click(
      await screen.findByRole('button', { name: 'Open template: Single EC2 web server' }),
    )
    expect(useDesignStore.getState().design.id).not.toBe(design.id)
    // The copy is editable: the store takes a change.
    useDesignStore.getState().commit((d) => {
      d.nodes = d.nodes.filter((n) => n.type !== 'ec2')
    })
    expect(useDesignStore.getState().design.nodes.some((n) => n.type === 'ec2')).toBe(false)
  })

  it('REQ-006.3 the blank canvas option starts an empty design', async () => {
    const user = userEvent.setup()
    useDesignStore.getState().load(listTemplates()[0]?.build() ?? createDesign())
    mount()
    openGallery()
    await user.click(await screen.findByRole('button', { name: 'Start with a blank canvas' }))
    expect(useDesignStore.getState().design.nodes).toEqual([])
    expect(useShellStore.getState().dialogs[TEMPLATES_DIALOG]).toBe(false)
  })

  it('REQ-006.3 asks before it replaces unsaved changes, and keeps them on Cancel', async () => {
    const user = userEvent.setup()
    mount()
    useDesignStore.getState().commit((d) => {
      d.name = 'My own work'
    })
    expect(useDesignStore.getState().dirty).toBe(true)
    openGallery()
    await user.click(await screen.findByRole('button', { name: 'Open template: Serverless API' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Replace your current design?' })
    expect(within(confirm).getByText(/Serverless API/)).toBeVisible()
    expect(useDesignStore.getState().design.name).toBe('My own work')
    await user.click(within(confirm).getByRole('button', { name: 'Keep my design' }))
    expect(useDesignStore.getState().design.name).toBe('My own work')
    expect(useOpenRequest.getState().pending).toBeNull()
  })

  it('REQ-006.3 replaces the design after the learner confirms', async () => {
    const user = userEvent.setup()
    mount()
    useDesignStore.getState().commit((d) => {
      d.name = 'My own work'
    })
    openGallery()
    await user.click(await screen.findByRole('button', { name: 'Open template: Serverless API' }))
    const confirm = await screen.findByRole('alertdialog')
    await user.click(within(confirm).getByRole('button', { name: 'Replace design' }))
    expect(useDesignStore.getState().design.name).toBe('Serverless API')
    expect(useDesignStore.getState().dirty).toBe(false)
    expect(useOpenRequest.getState().pending).toBeNull()
  })
})

describe('the guided tour (REQ-006.4)', () => {
  async function startHaTour() {
    const user = userEvent.setup()
    mount()
    openGallery()
    await user.click(
      await screen.findByRole('button', { name: 'Open with tour: Highly available web app' }),
    )
    return user
  }

  it('REQ-006.4 starts on the first step and highlights its node', async () => {
    await startHaTour()
    const card = await screen.findByRole('complementary', { name: 'Template tour' })
    expect(within(card).getByText('Step 1 of 5')).toBeVisible()
    expect(within(card).getByRole('heading', { name: /Route 53 hosted zone/ })).toBeVisible()
    expect(useSelectionStore.getState().focusNodeId).toBe('dns')
    expect(useSelectionStore.getState().nodeIds).toEqual(['dns'])
  })

  it('REQ-006.4 visits Route 53, ALB, ASG, ElastiCache and RDS in order, with one sentence each', async () => {
    const user = await startHaTour()
    const card = await screen.findByRole('complementary', { name: 'Template tour' })
    const expected = [
      ['dns', /Route 53 hosted zone/],
      ['alb', /Application Load Balancer/],
      ['web-fleet', /Auto Scaling group/],
      ['cache', /ElastiCache cluster/],
      ['db', /RDS database/],
    ] as const
    const ha = listTemplates().find((t) => t.id === 'ha-web')
    for (const [i, [nodeId, heading]] of expected.entries()) {
      expect(within(card).getByText(`Step ${i + 1} of 5`)).toBeVisible()
      expect(within(card).getByRole('heading', { name: heading })).toBeVisible()
      expect(within(card).getByText(ha?.tour[i]?.why ?? 'missing')).toBeVisible()
      expect(useSelectionStore.getState().focusNodeId).toBe(nodeId)
      if (i < expected.length - 1)
        await user.click(within(card).getByRole('button', { name: 'Next' }))
    }
    expect(within(card).getByRole('button', { name: 'Finish' })).toBeVisible()
  })

  it('REQ-006.4 goes back, and Back is disabled on the first step', async () => {
    const user = await startHaTour()
    const card = await screen.findByRole('complementary', { name: 'Template tour' })
    expect(within(card).getByRole('button', { name: 'Back' })).toBeDisabled()
    await user.click(within(card).getByRole('button', { name: 'Next' }))
    expect(useSelectionStore.getState().focusNodeId).toBe('alb')
    await user.click(within(card).getByRole('button', { name: 'Back' }))
    expect(useSelectionStore.getState().focusNodeId).toBe('dns')
  })

  it('REQ-006.4 is keyboard accessible: arrows step, Escape exits, focus stays on a button', async () => {
    const user = await startHaTour()
    const card = await screen.findByRole('complementary', { name: 'Template tour' })
    expect(within(card).getByRole('button', { name: 'Next' })).toHaveFocus()
    await user.keyboard('{ArrowRight}')
    expect(within(card).getByText('Step 2 of 5')).toBeVisible()
    await user.keyboard('{ArrowRight}')
    expect(useSelectionStore.getState().focusNodeId).toBe('web-fleet')
    await user.keyboard('{ArrowLeft}')
    expect(useSelectionStore.getState().focusNodeId).toBe('alb')
    expect(document.activeElement?.tagName).toBe('BUTTON')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('complementary', { name: 'Template tour' })).toBeNull()
    expect(useSelectionStore.getState().focusNodeId).toBeNull()
    expect(useTourStore.getState().templateId).toBeNull()
  })

  it('REQ-006.4 the lesson link opens the lesson of the component on show', async () => {
    const user = await startHaTour()
    const card = await screen.findByRole('complementary', { name: 'Template tour' })
    await user.click(
      within(card).getByRole('button', { name: /Read the lesson: Route 53 hosted zone/ }),
    )
    expect(useShellStore.getState().lesson).toEqual({
      lessonId: 'route53',
      section: 'how-it-works',
    })
  })

  it('REQ-006.4 Exit tour ends it and clears the highlight', async () => {
    const user = await startHaTour()
    const card = await screen.findByRole('complementary', { name: 'Template tour' })
    await user.click(within(card).getByRole('button', { name: 'Exit tour' }))
    expect(screen.queryByRole('complementary', { name: 'Template tour' })).toBeNull()
    expect(useSelectionStore.getState().focusNodeId).toBeNull()
  })

  it('REQ-006.4 the tour ends when another design replaces the copy', async () => {
    await startHaTour()
    await screen.findByRole('complementary', { name: 'Template tour' })
    act(() => useDesignStore.getState().load(createDesign('Something else')))
    expect(screen.queryByRole('complementary', { name: 'Template tour' })).toBeNull()
    expect(useTourStore.getState().templateId).toBeNull()
  })
})

describe('next step (REQ-006.6)', () => {
  it('REQ-006.6 the single EC2 card lists the added ALB, ASG, second AZ and RDS with reasons', async () => {
    const user = userEvent.setup()
    mount()
    openGallery()
    const dialog = await screen.findByRole('dialog')
    const card = dialog.querySelector('[data-template-id="single-ec2"]') as HTMLElement
    const toggle = within(card).getByRole('button', { name: 'Next step: Single EC2 web server' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const panel = within(card).getByTestId('next-step')
    expect(
      within(panel).getByRole('heading', { name: 'Next step: Highly available web app' }),
    ).toBeVisible()
    for (const id of ['alb', 'auto-scaling-group', 'az', 'rds']) {
      const row = panel.querySelector(
        `[data-change="added"][data-component="${id}"]`,
      ) as HTMLElement
      expect(row, id).not.toBeNull()
      expect(row.textContent?.length ?? 0).toBeGreaterThan(40)
    }
    expect(panel.querySelector('[data-change="added"][data-component="az"]')?.textContent).toMatch(
      /second Availability Zone/,
    )
    expect(panel.querySelector('[data-change="removed"][data-component="ec2"]')).not.toBeNull()
    // The last template has no next step.
    expect(
      within(dialog.querySelector('[data-template-id="async-worker"]') as HTMLElement).queryByRole(
        'button',
        {
          name: /Next step/,
        },
      ),
    ).toBeNull()
  })

  it('REQ-006.6 the next step opens the next template', async () => {
    const user = userEvent.setup()
    mount()
    openGallery()
    const dialog = await screen.findByRole('dialog')
    const card = dialog.querySelector('[data-template-id="single-ec2"]') as HTMLElement
    await user.click(within(card).getByRole('button', { name: 'Next step: Single EC2 web server' }))
    await user.click(within(card).getByRole('button', { name: 'Open Highly available web app' }))
    expect(useDesignStore.getState().design.name).toBe('Highly available web app')
  })

  it('REQ-006.6 the end of the tour shows what changes in the next step and opens it', async () => {
    const user = userEvent.setup()
    mount()
    openGallery()
    await user.click(
      await screen.findByRole('button', { name: 'Open with tour: Single EC2 web server' }),
    )
    const card = await screen.findByRole('complementary', { name: 'Template tour' })
    const steps = listTemplates().find((t) => t.id === 'single-ec2')?.tour.length ?? 0
    for (let i = 0; i < steps - 1; i++)
      await user.click(within(card).getByRole('button', { name: 'Next' }))
    await user.click(within(card).getByRole('button', { name: 'Finish' }))
    expect(
      within(card).getByRole('heading', { name: /You followed a request through Single EC2/ }),
    ).toBeVisible()
    const panel = within(card).getByTestId('next-step')
    expect(panel.querySelector('[data-change="added"][data-component="alb"]')).not.toBeNull()
    expect(within(card).getByRole('button', { name: 'Close tour' })).toHaveFocus()
    await user.click(within(panel).getByRole('button', { name: 'Open Highly available web app' }))
    expect(useDesignStore.getState().design.name).toBe('Highly available web app')
    // The tour of the new template starts at its first step.
    const next = await screen.findByRole('complementary', { name: 'Template tour' })
    expect(within(next).getByText('Step 1 of 5')).toBeVisible()
  })
})
