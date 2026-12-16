import AxeBuilder from '@axe-core/playwright'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { openApp } from './helpers'

const THEME_KEY = 'aws-playground:theme'

async function start(page: Page, theme: 'light' | 'dark' = 'light') {
  await page.addInitScript(
    ([key, value]) => localStorage.setItem(key as string, value as string),
    [THEME_KEY, theme],
  )
  await openApp(page)
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
}

const panel = (page: Page) => page.getByTestId('lessons-panel')

/** Help > Lessons opens the panel on the index. */
async function openIndex(page: Page) {
  await page.getByRole('group', { name: 'Help' }).getByRole('button', { name: 'Lessons' }).click()
  await expect(panel(page).getByRole('searchbox', { name: 'Search lessons' })).toBeVisible()
}

async function openFromIndex(page: Page, id: string, title: string) {
  await panel(page).locator(`[data-lesson-id="${id}"]`).first().click()
  await expect(panel(page).getByRole('heading', { level: 2, name: title })).toBeVisible()
}

interface Pt {
  x: number
  y: number
}

const node = (page: Page, type: string) =>
  page.locator(
    `[data-testid="resource-node"][data-type="${type}"], [data-testid="container-node"][data-type="${type}"]`,
  )

async function box(l: Locator) {
  const b = await l.boundingBox()
  if (!b) throw new Error('element has no box')
  return b
}

const at = (
  b: { x: number; y: number; width: number; height: number },
  fx: number,
  fy: number,
): Pt => ({
  x: b.x + b.width * fx,
  y: b.y + b.height * fy,
})

/** Press on a palette item, drag to a point and release there, as a learner does. */
async function dragFromPalette(page: Page, id: string, to: Pt) {
  const item = page.locator(`[data-component="${id}"]`)
  await item.scrollIntoViewIfNeeded()
  const b = await box(item)
  await page.mouse.move(b.x + 30, b.y + b.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + 60, b.y + b.height / 2, { steps: 3 })
  await page.mouse.move(to.x, to.y, { steps: 10 })
  await page.mouse.up()
}

async function seriousViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    // The inspector's problems chip (not this feature) has a label that omits its visible text
    // (label-content-name-mismatch); reported to its owner, excluded so this spec checks the lessons UI.
    .exclude(
      '[data-testid="problems-chip"], button[aria-label^="No problems"], button[aria-label^="Problems:"]',
    )
    .analyze()
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({
      id: v.id,
      impact: v.impact,
      nodes: v.nodes
        .slice(0, 5)
        .map((n) => `${n.target.join(' ')} :: ${n.failureSummary?.split('\n')[1] ?? ''}`),
    }))
}

test.describe('lessons panel', () => {
  test('REQ-005.1 index groups all lessons; opening NAT gateway shows its nine sections', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await start(page)
    await openIndex(page)
    await expect(panel(page).getByRole('heading', { name: 'Comparisons' })).toBeVisible()
    // REQ-005.4: the six required comparisons are listed (more may exist).
    for (const id of [
      'compare-alb-nlb-api-gateway',
      'compare-rds-dynamodb',
      'compare-nat-gateway-vpc-endpoint',
      'compare-ec2-lambda',
      'compare-sqs-direct-call',
      'compare-cloudfront-origin',
    ])
      await expect(panel(page).locator(`[data-lesson-id="${id}"]`)).toBeVisible()

    await panel(page).getByRole('searchbox', { name: 'Search lessons' }).fill('nat')
    await openFromIndex(page, 'nat-gateway', 'NAT gateway')
    const nav = panel(page).getByRole('navigation', { name: 'Lesson sections' })
    await expect(nav.getByRole('button')).toHaveText([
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
    await expect(panel(page).locator('section[data-section]')).toHaveCount(9)
    // The app (and its top bar) is still there: the lesson opened beside it.
    await expect(page.getByRole('banner')).toContainText('AWS Playground')
    expect(errors).toEqual([])
  })

  test('REQ-005.5 the lesson shows where the component sits', async ({ page }) => {
    await start(page)
    await openIndex(page)
    await openFromIndex(page, 'nat-gateway', 'NAT gateway')
    await expect(
      panel(page).getByRole('img', { name: /NAT gateway\. Lives in a subnet/ }),
    ).toBeVisible()
    await panel(page).getByRole('button', { name: 'All lessons' }).click()
    await openFromIndex(page, 'rds', 'Amazon RDS')
    const diagram = panel(page).getByTestId('lesson-diagram')
    await expect(diagram).toHaveAttribute('data-diagram', 'multi-az')
    await expect(diagram.getByRole('img')).toHaveAccessibleName(
      /DB subnet group: us-east-1a, us-east-1b/,
    )
  })

  test('REQ-005.6 a section can be picked from the navigation and is highlighted in view', async ({
    page,
  }) => {
    await start(page)
    await openIndex(page)
    await openFromIndex(page, 'nat-gateway', 'NAT gateway')
    await panel(page).getByRole('button', { name: 'Common mistakes' }).click()
    const section = panel(page).locator('[data-section="common-mistakes"]')
    await expect(section).toHaveAttribute('data-highlighted', 'true')
    await expect(section.getByRole('heading', { name: /Common mistakes/ })).toBeInViewport()
    // Only the panel scrolled: the top bar and the panel tabs are where they were.
    await expect(page.getByRole('banner')).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole('tab', { name: 'Lessons' })).toBeInViewport({ ratio: 0.9 })
  })

  test('REQ-005.1 the info action on a palette item opens its lesson and the canvas stays', async ({
    page,
  }) => {
    await start(page)
    await page.getByRole('button', { name: 'About NAT gateway' }).click()
    await expect(panel(page).getByRole('heading', { level: 2, name: 'NAT gateway' })).toBeVisible()
    await expect(page.getByTestId('canvas')).toBeVisible()
    await expect(page.getByTestId('palette')).toBeVisible()
  })

  test('REQ-005.6 a refused EC2-on-VPC drop links to the EC2 lesson section that explains it', async ({
    page,
  }) => {
    await start(page)
    const canvas = await box(page.getByTestId('canvas'))
    await dragFromPalette(page, 'region', at(canvas, 0.5, 0.5))
    await expect(node(page, 'region')).toHaveCount(1)
    const region = await box(node(page, 'region'))
    await dragFromPalette(page, 'vpc', at(region, 0.5, 0.45))
    await expect(node(page, 'vpc')).toHaveCount(1)
    const vpc = await box(node(page, 'vpc'))
    await dragFromPalette(page, 'ec2', { x: vpc.x + vpc.width * 0.5, y: vpc.y + vpc.height - 18 })
    const notice = page.getByTestId('canvas-notice')
    await expect(notice).toContainText('must be launched in a subnet')
    await expect(node(page, 'ec2')).toHaveCount(0)
    await notice.getByRole('button', { name: 'Open lesson' }).click()

    await expect(panel(page).getByRole('heading', { level: 2, name: 'EC2 instance' })).toBeVisible()
    // The rule (svc.ec2.in-subnet) names the section that explains it.
    const section = panel(page).locator('[data-section="common-mistakes"]')
    await expect(section).toHaveAttribute('data-highlighted', 'true')
    await expect(section.getByText('Linked section')).toBeVisible()
    await expect(section.getByRole('heading', { name: /Common mistakes/ })).toBeInViewport()
    // Only the panel scrolled: the top bar and the panel tabs are where they were.
    await expect(page.getByRole('banner')).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole('tab', { name: 'Lessons' })).toBeInViewport({ ratio: 0.9 })
  })

  test('REQ-005.8 hovering CIDR shows its definition and the AWS page', async ({ page }) => {
    await start(page)
    await openIndex(page)
    await openFromIndex(page, 'vpc', 'VPC')
    const term = panel(page).getByRole('button', { name: 'CIDR', exact: true }).first()
    await term.scrollIntoViewIfNeeded()
    await term.hover()
    const popover = page.getByRole('dialog').filter({ hasText: 'Classless Inter-Domain Routing' })
    await expect(popover).toBeVisible()
    await expect(popover.getByRole('link', { name: /AWS documentation/ })).toHaveAttribute(
      'href',
      /docs\.aws\.amazon\.com/,
    )
  })

  test('back and forward move through the lessons opened in the panel', async ({ page }) => {
    await start(page)
    await openIndex(page)
    await openFromIndex(page, 'vpc', 'VPC')
    await panel(page).getByRole('button', { name: 'All lessons' }).click()
    await openFromIndex(page, 'subnet', 'Subnet')
    await panel(page).getByRole('button', { name: 'Back', exact: true }).click()
    await panel(page).getByRole('button', { name: 'Back', exact: true }).click()
    await expect(panel(page).getByRole('heading', { level: 2, name: 'VPC' })).toBeVisible()
    await panel(page).getByRole('button', { name: 'Forward', exact: true }).click()
    await panel(page).getByRole('button', { name: 'Forward', exact: true }).click()
    await expect(panel(page).getByRole('heading', { level: 2, name: 'Subnet' })).toBeVisible()
  })

  test('REQ-005.7 Try it on ALB loads the example, and asks first when work is unsaved', async ({
    page,
  }) => {
    await start(page)
    await openIndex(page)
    await openFromIndex(page, 'alb', 'Application Load Balancer')
    // Unsaved work: rename the project, then try the example.
    await page.getByRole('button', { name: /Project name:/ }).click()
    const input = page.getByRole('textbox', { name: 'Project name' })
    await input.fill('My own work')
    await input.press('Enter')
    await expect(page.getByRole('button', { name: /Project name: My own work/ })).toBeVisible()

    await panel(page).getByRole('button', { name: 'Try it' }).click()
    const dialog = page.getByRole('alertdialog', { name: 'Replace the current design?' })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('button', { name: /Project name: My own work/ })).toBeVisible()

    await panel(page).getByRole('button', { name: 'Try it' }).click()
    await page
      .getByRole('alertdialog', { name: 'Replace the current design?' })
      .getByRole('button', { name: 'Load example' })
      .click()
    await expect(
      page.getByRole('button', { name: /Project name: ALB across two AZs/ }),
    ).toBeVisible()
    // The example is a valid design: an ALB over two Availability Zones and no problems.
    await expect(node(page, 'alb')).toHaveCount(1)
    await expect(node(page, 'az')).toHaveCount(2)
    await expect(page.getByRole('button', { name: 'No problems' })).toBeVisible()

    // Nothing unsaved now, so a second click loads it straight away.
    await panel(page).getByRole('button', { name: 'Try it' }).click()
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
  })

  test('a component without an example has no Try it button', async ({ page }) => {
    await start(page)
    await openIndex(page)
    await openFromIndex(page, 'clients', 'Clients (users on the internet)')
    await expect(panel(page).getByRole('button', { name: 'Try it' })).toHaveCount(0)
  })
})

for (const theme of ['light', 'dark'] as const) {
  test(`REQ-005.1 the lessons panel has no serious or critical axe violations (${theme})`, async ({
    page,
  }) => {
    await start(page, theme)
    await openIndex(page)
    expect(await seriousViolations(page)).toEqual([])

    await openFromIndex(page, 'nat-gateway', 'NAT gateway')
    expect(await seriousViolations(page)).toEqual([])

    await panel(page).getByRole('button', { name: 'All lessons' }).click()
    await openFromIndex(page, 'alb', 'Application Load Balancer')
    await panel(page).getByRole('button', { name: 'Try it' }).waitFor()
    const term = panel(page).getByRole('button', { name: 'VPC', exact: true }).first()
    await term.scrollIntoViewIfNeeded()
    await term.hover()
    await expect(page.getByRole('dialog').filter({ hasText: 'VPC' }).first()).toBeVisible()
    expect(await seriousViolations(page)).toEqual([])

    await page.mouse.move(0, 0)
    await panel(page).getByRole('button', { name: 'All lessons' }).click()
    await openFromIndex(page, 'rds', 'Amazon RDS')
    expect(await seriousViolations(page)).toEqual([])

    await panel(page).getByRole('button', { name: 'All lessons' }).click()
    await openFromIndex(page, 'compare-alb-nlb-api-gateway', 'ALB vs NLB vs API Gateway')
    expect(await seriousViolations(page)).toEqual([])
  })
}
