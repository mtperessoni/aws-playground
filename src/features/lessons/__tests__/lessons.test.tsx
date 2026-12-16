import '@/ui/__tests__/helpers'
import '@/core/i18n'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { designBuilder } from '@/core/design/builder'
import { createDesign } from '@/core/design/design'
import { i18n } from '@/core/i18n'
import { createLessonLibrary } from '@/core/lessons'
import { closeLesson, openLesson, useShellStore } from '@/core/shell/shellStore'
import { useDesignStore } from '@/core/store/designStore'
import contributions from '../contributions'
import { type Example, LessonDataProvider } from '../data'
import { useLessonHistory } from '../history'
import { LessonLink } from '../LessonLink'
import { LessonsPanel } from '../LessonsPanel'

const fixtureFiles = import.meta.glob<string>('/src/core/lessons/__fixtures__/lessons/*/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
})
/** English fixtures plus the stub pt-BR translation of `sample-gateway`. */
const fixtureLessons = createLessonLibrary(fixtureFiles)

const examples: Example[] = [
  {
    componentId: 'alb',
    title: 'An ALB across two AZs',
    build: () => designBuilder('ALB across two AZs').build(),
  },
]

const scroll = vi.spyOn(Element.prototype, 'scrollIntoView')

function renderPanel(data?: Parameters<typeof LessonDataProvider>[0]['value']) {
  return render(
    <LessonDataProvider value={{ examples, ...data }}>
      <LessonsPanel />
    </LessonDataProvider>,
  )
}

/** Open a lesson from outside the panel, the way a refusal or an info button does. */
function open(ref: Parameters<typeof openLesson>[0]) {
  act(() => openLesson(ref))
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
  useShellStore.setState({ openPanels: { right: 'lessons' }, dialogs: {}, lesson: null })
  useLessonHistory.getState().reset()
  useDesignStore.getState().load(createDesign())
  scroll.mockClear()
})
afterEach(async () => {
  await i18n.changeLanguage('en')
})

describe('contributions', () => {
  it('REQ-005.1 plugs a right-region lessons panel and a help toolbar item', () => {
    expect(contributions.panels?.[0]).toMatchObject({ id: 'lessons', region: 'right' })
    expect(contributions.toolbar?.[0]).toMatchObject({ group: 'help' })
  })
})

describe('REQ-005.1 the panel shows the lesson the shell points at', () => {
  it('shows the index until a lesson is opened, then the lesson, then the index again', () => {
    renderPanel()
    expect(screen.getByRole('searchbox', { name: 'Search lessons' })).toBeInTheDocument()
    open({ lessonId: 'nat-gateway' })
    expect(screen.getByRole('heading', { level: 2, name: 'NAT gateway' })).toBeInTheDocument()
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
    act(() => closeLesson())
    expect(screen.getByRole('searchbox', { name: 'Search lessons' })).toBeInTheDocument()
  })

  it('REQ-005.2 renders all nine sections of a component lesson and a nav entry for each', () => {
    renderPanel()
    open({ lessonId: 'nat-gateway' })
    const nav = screen.getByRole('navigation', { name: 'Lesson sections' })
    const names = within(nav)
      .getAllByRole('button')
      .map((b) => b.textContent)
    expect(names).toEqual([
      'What it is',
      'How it works',
      'When to use',
      'When not to use',
      'Compared with',
      'Limits and quotas',
      'Cost model',
      'Common mistakes',
      'Sources',
    ])
    expect(document.querySelectorAll('section[data-section]')).toHaveLength(9)
  })

  it('shows a way back to the index for an id that has no lesson', async () => {
    renderPanel()
    open({ lessonId: 'no-such-lesson' })
    expect(screen.getByText('Lesson not found')).toBeInTheDocument()
    await userEvent.click(screen.getAllByRole('button', { name: 'All lessons' })[0] as HTMLElement)
    expect(useShellStore.getState().lesson).toBeNull()
  })

  it('renders tables, lists, code and inline code from the block AST', () => {
    renderPanel({ lessons: fixtureLessons })
    open({ lessonId: 'sample-gateway' })
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(screen.getAllByRole('columnheader').map((c) => c.textContent)).toEqual([
      'Option',
      'Strength',
      'Weakness',
    ])
    expect(screen.getByText('10.0.0.0/16').tagName).toBe('CODE')
    expect(screen.getAllByRole('list').length).toBeGreaterThan(1)
    expect(screen.getByRole('heading', { level: 4, name: 'A sub-heading' })).toBeInTheDocument()
  })

  it('opens external links in a new tab with rel noopener noreferrer and a marker', () => {
    renderPanel({ lessons: fixtureLessons })
    open({ lessonId: 'sample-gateway' })
    const link = screen.getByRole('link', { name: /the VPC guide/ })
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(within(link).getByText('(opens in a new tab)')).toBeInTheDocument()
  })
})

describe('REQ-005.6 deep links to a section', () => {
  it('scrolls to the linked section and highlights it', async () => {
    renderPanel()
    open({ lessonId: 'nat-gateway', section: 'common-mistakes' })
    const section = document.querySelector('[data-section="common-mistakes"]')
    expect(section).toHaveAttribute('data-highlighted', 'true')
    expect(document.querySelectorAll('[data-highlighted="true"]')).toHaveLength(1)
    expect(within(section as HTMLElement).getByText('Linked section')).toBeInTheDocument()
    await waitFor(() => expect(scroll.mock.contexts).toContain(section))
    expect(screen.getByRole('button', { name: 'Common mistakes' })).toHaveAttribute(
      'aria-current',
      'location',
    )
  })

  it('moves the highlight when a section is picked from the navigation', async () => {
    renderPanel()
    open({ lessonId: 'nat-gateway', section: 'common-mistakes' })
    scroll.mockClear()
    await userEvent.click(screen.getByRole('button', { name: 'Cost model' }))
    const cost = document.querySelector('[data-section="cost-model"]')
    expect(cost).toHaveAttribute('data-highlighted', 'true')
    expect(document.querySelector('[data-section="common-mistakes"]')).not.toHaveAttribute(
      'data-highlighted',
    )
    expect(scroll.mock.contexts).toContain(cost)
    // The current section is said in words too, not by colour alone.
    expect(within(cost as HTMLElement).getByText('Current section')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cost model' })).toHaveClass(
      'aria-[current=location]:underline',
    )
  })

  it('scrolls again when the same section is opened again', async () => {
    renderPanel()
    open({ lessonId: 'nat-gateway', section: 'sources' })
    await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1))
    scroll.mockClear()
    open({ lessonId: 'nat-gateway', section: 'sources' })
    await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1))
  })

  it('waits for the panel to be on screen before it scrolls', async () => {
    useShellStore.setState({ openPanels: { right: 'settings' } })
    renderPanel()
    act(() => useShellStore.setState({ lesson: { lessonId: 'nat-gateway', section: 'sources' } }))
    await new Promise((r) => setTimeout(r, 60))
    expect(scroll).not.toHaveBeenCalled()
    act(() => useShellStore.setState({ openPanels: { right: 'lessons' } }))
    await waitFor(() =>
      expect(scroll.mock.contexts).toContain(document.querySelector('[data-section="sources"]')),
    )
  })

  it('links related lessons and lesson: links in the text', async () => {
    renderPanel()
    open({ lessonId: 'nat-gateway' })
    const related = screen.getByRole('heading', { name: 'Related lessons' }).parentElement
    await userEvent.click(within(related as HTMLElement).getByRole('button', { name: 'Subnet' }))
    expect(useShellStore.getState().lesson).toEqual({ lessonId: 'subnet' })
    expect(screen.getByRole('heading', { level: 2, name: 'Subnet' })).toBeInTheDocument()
  })

  it('LessonLink opens a lesson at a section through the shell', async () => {
    render(
      <LessonLink lessonId="ec2" section="common-mistakes">
        read the mistakes
      </LessonLink>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'read the mistakes' }))
    expect(useShellStore.getState().lesson).toEqual({
      lessonId: 'ec2',
      section: 'common-mistakes',
    })
  })
})

describe('REQ-005.8 glossary terms', () => {
  it('shows the definition and the AWS page on hover', async () => {
    const user = userEvent.setup()
    renderPanel({ lessons: fixtureLessons })
    open({ lessonId: 'sample-gateway' })
    const term = screen.getByRole('button', { name: 'CIDR' })
    expect(term).toHaveClass('underline', 'decoration-dotted')
    expect(screen.queryByText(/Classless Inter-Domain Routing/)).not.toBeInTheDocument()
    await user.hover(term)
    expect(await screen.findByText(/Classless Inter-Domain Routing/)).toBeInTheDocument()
    const doc = screen.getByRole('link', { name: /AWS documentation/ })
    expect(doc).toHaveAttribute('href', expect.stringContaining('https://docs.aws.amazon.com/'))
    expect(doc).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('opens from the keyboard and closes with Escape', async () => {
    const user = userEvent.setup()
    renderPanel({ lessons: fixtureLessons })
    open({ lessonId: 'sample-gateway' })
    screen.getByRole('button', { name: 'CIDR' }).focus()
    await user.keyboard('{Enter}')
    expect(await screen.findByText(/Classless Inter-Domain Routing/)).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() =>
      expect(screen.queryByText(/Classless Inter-Domain Routing/)).not.toBeInTheDocument(),
    )
  })

  it('keeps a hovered popover open when it is clicked, even after the pointer leaves', async () => {
    const user = userEvent.setup()
    renderPanel({ lessons: fixtureLessons })
    open({ lessonId: 'sample-gateway' })
    const term = screen.getByRole('button', { name: 'CIDR' })
    await user.hover(term)
    await user.click(term)
    await user.unhover(term)
    await new Promise((r) => setTimeout(r, 250))
    expect(screen.getByText(/Classless Inter-Domain Routing/)).toBeInTheDocument()
  })

  it('closes a popover that was only hovered once the pointer leaves', async () => {
    const user = userEvent.setup()
    renderPanel({ lessons: fixtureLessons })
    open({ lessonId: 'sample-gateway' })
    const term = screen.getByRole('button', { name: 'CIDR' })
    await user.hover(term)
    expect(await screen.findByText(/Classless Inter-Domain Routing/)).toBeInTheDocument()
    await user.unhover(term)
    await waitFor(() =>
      expect(screen.queryByText(/Classless Inter-Domain Routing/)).not.toBeInTheDocument(),
    )
  })

  it('Enter on a popover that hover opened moves focus into it, and it has a name', async () => {
    const user = userEvent.setup()
    renderPanel({ lessons: fixtureLessons })
    open({ lessonId: 'sample-gateway' })
    const term = screen.getByRole('button', { name: 'CIDR' })
    await user.hover(term)
    await screen.findByText(/Classless Inter-Domain Routing/)
    term.focus()
    await user.keyboard('{Enter}')
    const doc = screen.getByRole('link', { name: /AWS documentation/ })
    await waitFor(() => expect(doc).toHaveFocus())
    expect(screen.getByRole('dialog', { name: 'Glossary: CIDR' })).toBeInTheDocument()
  })

  it('leaves a glossary term inside a link as plain text, and routes #anchor links to the section', async () => {
    const raw = [
      '---',
      'id: linky',
      'title: Linky',
      'kind: component',
      'scope: region',
      'summary: A lesson with a term in a link.',
      '---',
      '## What it is',
      'See [the {{CIDR}} guide](https://docs.aws.amazon.com/vpc/latest/userguide/x.html) or [jump](#cost-model).',
      '## Cost model',
      'Free.',
    ].join('\n')
    const library = createLessonLibrary({ '/src/content/lessons/en/linky.md': raw })
    renderPanel({ lessons: library })
    open({ lessonId: 'linky' })
    const link = screen.getByRole('link', { name: /the CIDR guide/ })
    expect(within(link).queryByRole('button')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'jump' }))
    expect(document.querySelector('[data-section="cost-model"]')).toHaveAttribute(
      'data-highlighted',
      'true',
    )
  })
})

describe('history inside the panel', () => {
  it('goes back and forward through the lessons opened, and drops forward entries on a new one', async () => {
    const user = userEvent.setup()
    renderPanel()
    const back = () => screen.getByRole('button', { name: 'Back' })
    const forward = () => screen.getByRole('button', { name: 'Forward' })
    expect(back()).toBeDisabled()
    expect(forward()).toBeDisabled()

    open({ lessonId: 'nat-gateway' })
    open({ lessonId: 'vpc' })
    open({ lessonId: 'vpc' }) // the same lesson again is not a new entry
    expect(screen.getByRole('heading', { level: 2, name: 'VPC' })).toBeInTheDocument()
    await user.click(back())
    expect(screen.getByRole('heading', { level: 2, name: 'NAT gateway' })).toBeInTheDocument()
    expect(useShellStore.getState().lesson).toEqual({ lessonId: 'nat-gateway' })
    expect(forward()).toBeEnabled()
    await user.click(forward())
    expect(screen.getByRole('heading', { level: 2, name: 'VPC' })).toBeInTheDocument()

    await user.click(back())
    open({ lessonId: 'subnet' })
    expect(forward()).toBeDisabled()
    await user.click(back())
    expect(screen.getByRole('heading', { level: 2, name: 'NAT gateway' })).toBeInTheDocument()
  })

  it('treats the index as a place to go back to', async () => {
    const user = userEvent.setup()
    renderPanel()
    open({ lessonId: 'ec2' })
    await user.click(screen.getAllByRole('button', { name: 'All lessons' })[0] as HTMLElement)
    expect(screen.getByRole('searchbox')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByRole('heading', { level: 2, name: 'EC2 instance' })).toBeInTheDocument()
  })
})

describe('index and search', () => {
  it('groups every lesson by category and lists the comparison lessons', () => {
    renderPanel()
    const groups = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
    expect(groups).toEqual(
      expect.arrayContaining(['Network', 'Compute', 'Data', 'Messaging', 'Edge', 'Comparisons']),
    )
    const comparisons = screen.getByRole('heading', { name: 'Comparisons' }).parentElement
    const ids = within(comparisons as HTMLElement)
      .getAllByRole('button')
      .map((b) => b.getAttribute('data-lesson-id'))
    // REQ-005.4: the six required comparisons are all there (more may be added).
    expect(ids).toEqual(
      expect.arrayContaining([
        'compare-alb-nlb-api-gateway',
        'compare-rds-dynamodb',
        'compare-nat-gateway-vpc-endpoint',
        'compare-ec2-lambda',
        'compare-sqs-direct-call',
        'compare-cloudfront-origin',
      ]),
    )
  })

  it('filters by title or summary and says so when nothing matches', async () => {
    const user = userEvent.setup()
    renderPanel()
    await user.type(screen.getByRole('searchbox'), 'nat gateway')
    expect(screen.getAllByRole('button', { name: /NAT gateway/ }).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: /^Lambda/ })).not.toBeInTheDocument()
    await user.clear(screen.getByRole('searchbox'))
    await user.type(screen.getByRole('searchbox'), 'zzzz-nothing')
    expect(screen.getByText(/No lesson matches/)).toBeInTheDocument()
  })

  it('opens a lesson from its row', async () => {
    renderPanel()
    await userEvent.click(document.querySelector('[data-lesson-id="nat-gateway"]') as HTMLElement)
    expect(useShellStore.getState().lesson).toEqual({ lessonId: 'nat-gateway' })
  })
})

describe('REQ-005.5 where it sits', () => {
  it('draws a DB subnet group across two Availability Zones for RDS', () => {
    renderPanel()
    open({ lessonId: 'rds' })
    const diagram = screen.getByTestId('lesson-diagram')
    expect(diagram).toHaveAttribute('data-diagram', 'multi-az')
    expect(
      within(diagram).getByRole('img', { name: /DB subnet group: us-east-1a, us-east-1b/ }),
    ).toBeInTheDocument()
    expect(diagram.textContent).toContain('us-east-1a')
    expect(diagram.textContent).toContain('us-east-1b')
    expect(diagram.textContent).toContain('DB subnet group')
  })

  it('uses the design-system diagram for the scope of the lesson', () => {
    renderPanel()
    open({ lessonId: 'nat-gateway' })
    expect(screen.getByTestId('lesson-diagram')).toHaveAttribute('data-diagram', 'subnet')
    expect(screen.getByRole('img', { name: /NAT gateway\. Lives in a subnet/ })).toBeInTheDocument()
    open({ lessonId: 'dynamodb' })
    expect(
      screen.getByRole('img', { name: /Lives in a Region, outside any VPC/ }),
    ).toBeInTheDocument()
  })

  it('draws no diagram for a comparison', () => {
    renderPanel()
    open({ lessonId: 'compare-rds-dynamodb' })
    expect(screen.queryByTestId('lesson-diagram')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try it' })).not.toBeInTheDocument()
  })
})

describe('REQ-005.7 Try it', () => {
  it('loads the example for the component into the design store', async () => {
    renderPanel()
    open({ lessonId: 'alb' })
    await userEvent.click(screen.getByRole('button', { name: 'Try it' }))
    expect(useDesignStore.getState().design.name).toBe('ALB across two AZs')
    expect(useDesignStore.getState().dirty).toBe(false)
  })

  it('hides the button for a component without an example', () => {
    renderPanel()
    open({ lessonId: 'nat-gateway' })
    expect(screen.queryByRole('button', { name: 'Try it' })).not.toBeInTheDocument()
  })

  it('asks before it replaces unsaved work, and keeps the design when cancelled', async () => {
    const user = userEvent.setup()
    renderPanel()
    act(() => useDesignStore.getState().rename('My work'))
    expect(useDesignStore.getState().dirty).toBe(true)
    open({ lessonId: 'alb' })
    await user.click(screen.getByRole('button', { name: 'Try it' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Replace the current design?' })
    expect(useDesignStore.getState().design.name).toBe('My work')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(useDesignStore.getState().design.name).toBe('My work')

    await user.click(screen.getByRole('button', { name: 'Try it' }))
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Load example' }),
    )
    expect(useDesignStore.getState().design.name).toBe('ALB across two AZs')
    expect(useDesignStore.getState().dirty).toBe(false)
  })
})

describe('REQ-005.9 language', () => {
  it('shows the translated lesson, its headings and the stub pt-BR text', async () => {
    renderPanel({ lessons: fixtureLessons })
    await act(() => i18n.changeLanguage('pt-BR'))
    open({ lessonId: 'sample-gateway', section: 'how-it-works' })
    expect(
      screen.getByRole('heading', { level: 2, name: 'Gateway de exemplo' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Uma lição de teste em português.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 3, name: /Como funciona/ })).toBeInTheDocument()
    expect(screen.getByText(/Funciona\./)).toBeInTheDocument()
    expect(screen.queryByText('Not translated yet')).not.toBeInTheDocument()
    // The slug a rule links to is the English one, so the deep link still lands.
    expect(document.querySelector('[data-section="how-it-works"]')).toHaveAttribute(
      'data-highlighted',
      'true',
    )
  })

  it('falls back to English, and says so, for a lesson that is not translated', async () => {
    renderPanel({ lessons: fixtureLessons })
    await act(() => i18n.changeLanguage('pt-BR'))
    open({ lessonId: 'sample-peering' })
    expect(screen.getByRole('heading', { level: 2, name: 'Sample peering' })).toBeInTheDocument()
    expect(screen.getByText('Not translated yet')).toBeInTheDocument()
  })

  it('re-renders when the language changes while a lesson is open', async () => {
    renderPanel({ lessons: fixtureLessons })
    open({ lessonId: 'sample-gateway' })
    expect(screen.getByRole('heading', { level: 2, name: 'Sample gateway' })).toBeInTheDocument()
    await act(() => i18n.changeLanguage('pt-BR'))
    expect(
      screen.getByRole('heading', { level: 2, name: 'Gateway de exemplo' }),
    ).toBeInTheDocument()
  })
})
