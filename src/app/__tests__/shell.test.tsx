import '@/ui/__tests__/helpers'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Contributions } from '@/core/shell/contributions'
import { registerContributions } from '@/core/shell/registry'
import { openLesson, useShellStore } from '@/core/shell/shellStore'
import { useDesignStore } from '@/core/store/designStore'
import { assertUniqueContributions, collectContributions } from '../discover'
import { parseRoute } from '../route'
import { Shell } from '../Shell'

const Boom = () => {
  throw new Error('kaboom')
}

const fake: Contributions = {
  canvas: () => <div>FAKE CANVAS</div>,
  panels: [
    {
      id: 'palette',
      region: 'left',
      title: 'Palette',
      order: 1,
      defaultOpen: true,
      component: () => <p>palette body</p>,
    },
    {
      id: 'settings',
      region: 'right',
      title: 'Settings',
      order: 1,
      defaultOpen: true,
      component: () => <p>settings body</p>,
    },
    {
      id: 'lessons',
      region: 'right',
      title: 'Lessons',
      order: 2,
      component: () => <p>lessons body</p>,
    },
    {
      id: 'problems',
      region: 'bottom',
      title: 'Problems',
      order: 1,
      component: () => <p>problems body</p>,
    },
  ],
  toolbar: [
    {
      id: 'save',
      group: 'file',
      order: 2,
      component: () => <button type="button">Save it</button>,
    },
    {
      id: 'open',
      group: 'file',
      order: 1,
      component: () => <button type="button">Open it</button>,
    },
    {
      id: 'undo',
      group: 'edit',
      order: 1,
      component: () => <button type="button">Undo it</button>,
    },
  ],
  overlays: [{ id: 'templates', component: () => <div data-testid="overlay-templates" /> }],
}

function reset(list: Contributions[]) {
  registerContributions(list)
  useShellStore.setState({ openPanels: {}, dialogs: {}, lesson: null })
}

beforeEach(() => reset([fake]))

describe('Shell composition', () => {
  it('renders the canvas, contributed toolbar groups in order, and always-mounted overlays', () => {
    render(<Shell />)
    expect(screen.getByText('FAKE CANVAS')).toBeInTheDocument()
    const file = screen.getByRole('group', { name: 'File' })
    expect(
      within(file)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Open it', 'Save it'])
    expect(
      within(screen.getByRole('group', { name: 'Edit' })).getByText('Undo it'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Run' })).toBeNull()
    expect(screen.getByTestId('overlay-templates')).toBeInTheDocument()
  })

  it('opens the defaultOpen panel of each region and keeps the others collapsed in a rail', () => {
    render(<Shell />)
    expect(screen.getByText('palette body')).toBeInTheDocument()
    expect(screen.getByText('settings body')).toBeInTheDocument()
    expect(screen.queryByText('problems body')).toBeNull()
    expect(
      screen.getByRole('navigation', { name: 'Bottom panels (collapsed)' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Settings' })).toHaveAttribute('aria-selected', 'true')
  })

  it('switches panels with tabs and expands a collapsed region from its rail', async () => {
    const user = userEvent.setup()
    render(<Shell />)
    await user.click(screen.getByRole('tab', { name: 'Lessons' }))
    expect(useShellStore.getState().openPanels.right).toBe('lessons')
    expect(screen.getByText('lessons body')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Problems' }))
    expect(screen.getByText('problems body')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Collapse bottom panel' }))
    expect(screen.queryByText('problems body')).toBeNull()
  })

  it('collapsing a region leaves a rail button that reopens it', async () => {
    const user = userEvent.setup()
    render(<Shell />)
    await user.click(screen.getByRole('button', { name: 'Collapse left panel' }))
    expect(screen.queryByText('palette body')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Open Palette' }))
    expect(screen.getByText('palette body')).toBeInTheDocument()
  })

  it('openPanel(id) from anywhere finds the panel in its own region', () => {
    render(<Shell />)
    act(() => useShellStore.getState().openPanel('problems'))
    expect(useShellStore.getState().openPanels.bottom).toBe('problems')
    // The right region, where a region-less openPanel() lands first, keeps what it showed.
    expect(useShellStore.getState().openPanels.right).toBe('settings')
    expect(screen.getByText('settings body')).toBeInTheDocument()
    expect(screen.getByText('problems body')).toBeInTheDocument()
  })

  it('forgets panel ids that this source does not register (state left by another shell)', () => {
    useShellStore.setState({ openPanels: { left: 'demo-palette', right: 'demo-settings' } })
    render(<Shell />)
    expect(useShellStore.getState().openPanels.left).toBe('palette')
    expect(useShellStore.getState().openPanels.right).toBe('settings')
  })

  it('an explicit close stays closed', () => {
    useShellStore.setState({ openPanels: { left: null } })
    render(<Shell />)
    expect(screen.queryByText('palette body')).toBeNull()
    expect(screen.getByRole('button', { name: 'Open Palette' })).toBeInTheDocument()
  })

  it('moves focus to the rail button after collapsing and to the tab after expanding', async () => {
    const user = userEvent.setup()
    render(<Shell />)
    await user.click(screen.getByRole('button', { name: 'Collapse left panel' }))
    expect(screen.getByRole('button', { name: 'Open Palette' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Open Palette' }))
    expect(screen.getByRole('tab', { name: 'Palette' })).toHaveFocus()
  })

  it('openLesson opens the lessons panel on the right', () => {
    render(<Shell />)
    act(() => openLesson({ lessonId: 'vpc' }))
    expect(screen.getByRole('tab', { name: 'Lessons' })).toHaveAttribute('aria-selected', 'true')
  })

  it('shows an empty state and no regions when no feature contributes anything', () => {
    reset([])
    render(<Shell />)
    expect(screen.getByText('No canvas yet')).toBeInTheDocument()
    expect(screen.queryByRole('tab')).toBeNull()
    expect(screen.getByRole('banner')).toBeInTheDocument()
  })

  it('a crashing contribution does not take the shell down', () => {
    reset([
      {
        canvas: () => <div>still here</div>,
        panels: [
          {
            id: 'bad',
            region: 'right',
            title: 'Bad',
            order: 1,
            defaultOpen: true,
            component: Boom,
          },
        ],
      },
    ])
    const spy = console.error
    console.error = () => undefined
    render(<Shell />)
    console.error = spy
    expect(screen.getByText('still here')).toBeInTheDocument()
    expect(screen.getByText(/The Bad panel failed to load/)).toBeInTheDocument()
  })

  it('opens the command palette with Ctrl+K', async () => {
    const user = userEvent.setup()
    render(<Shell />)
    await user.keyboard('{Control>}k{/Control}')
    expect(await screen.findByRole('dialog', { name: 'Command palette' })).toBeInTheDocument()
    expect(screen.getByText('Open Problems')).toBeInTheDocument()
  })
})

describe('Project name', () => {
  beforeEach(() => useDesignStore.getState().rename('Untitled design'))

  it('renames the design with Enter and cancels with Escape', async () => {
    const user = userEvent.setup()
    render(<Shell />)
    await user.click(screen.getByRole('button', { name: /Project name: Untitled design/ }))
    const input = screen.getByRole('textbox', { name: 'Project name' })
    await user.clear(input)
    await user.type(input, 'Prod VPC{Enter}')
    expect(useDesignStore.getState().design.name).toBe('Prod VPC')
    await user.click(screen.getByRole('button', { name: /Project name: Prod VPC/ }))
    await user.type(screen.getByRole('textbox', { name: 'Project name' }), ' draft{Escape}')
    expect(useDesignStore.getState().design.name).toBe('Prod VPC')
  })
})

describe('discovery and routing', () => {
  it('collects contributions in path order and works with zero features', () => {
    expect(collectContributions({})).toEqual([])
    const a: Contributions = { panels: [] }
    const b: Contributions = { toolbar: [] }
    expect(
      collectContributions({
        '/src/features/b/contributions.tsx': { default: b },
        '/src/features/a/contributions.tsx': { default: a },
      }),
    ).toEqual([a, b])
  })

  it('rejects duplicate ids and two canvases', () => {
    const panel = { id: 'p', region: 'left' as const, title: 'P', order: 1, component: () => null }
    expect(() =>
      assertUniqueContributions([
        ['/a', { panels: [panel] }],
        ['/b', { panels: [panel] }],
      ]),
    ).toThrow(/Duplicate panel id "p"/)
    expect(() =>
      assertUniqueContributions([
        ['/a', { canvas: () => null }],
        ['/b', { canvas: () => null }],
      ]),
    ).toThrow(/canvas/)
  })

  it('parses the hash route', () => {
    expect(parseRoute('')).toBe('app')
    expect(parseRoute('#/')).toBe('app')
    expect(parseRoute('#/design-system')).toBe('design-system')
    expect(parseRoute('#/design-system?x=1')).toBe('design-system')
    expect(parseRoute('#/nope')).toBe('app')
  })
})
