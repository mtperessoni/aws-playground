import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'

const THEME_KEY = 'aws-playground:theme'
const AUTOSAVE_KEY = 'awsp:v1:autosave'

const TEMPLATES = [
  { id: 'single-ec2', name: 'Single EC2 web server', level: 'Beginner' },
  { id: 'ha-web', name: 'Highly available web app', level: 'Intermediate' },
  { id: 'serverless-api', name: 'Serverless API', level: 'Beginner' },
  { id: 'static-site', name: 'Static website', level: 'Beginner' },
  { id: 'async-worker', name: 'Async worker', level: 'Intermediate' },
]

const gallery = (page: Page) => page.getByRole('dialog', { name: 'Start from a template' })
const card = (page: Page, id: string) => gallery(page).locator(`li[data-template-id="${id}"]`)

async function seriousViolations(page: Page, include: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .include(include)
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

test.describe('template gallery', () => {
  test('REQ-006.1 fresh storage shows the gallery with 5 cards and a blank canvas option', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto('/')
    await expect(gallery(page)).toBeVisible()
    await expect(gallery(page).locator('li[data-template-id]')).toHaveCount(5)
    for (const t of TEMPLATES) await expect(card(page, t.id)).toBeVisible()
    await expect(gallery(page).getByText('Blank canvas', { exact: true })).toBeVisible()
    await expect(
      gallery(page).getByRole('button', { name: 'Start with a blank canvas' }),
    ).toBeVisible()
    expect(errors).toEqual([])
  })

  test('REQ-006.1 stays out of the way when a design is saved', async ({ page }) => {
    await page.addInitScript(
      ([key, name]) => {
        const now = new Date().toISOString()
        const design = {
          id: 'd1',
          name,
          createdAt: now,
          updatedAt: now,
          nodes: [],
          edges: [],
          extensions: {},
        }
        localStorage.setItem(
          key as string,
          JSON.stringify({
            format: 'aws-playground',
            formatVersion: 1,
            appVersion: '0',
            savedAt: now,
            design,
          }),
        )
      },
      [AUTOSAVE_KEY, 'Saved work'],
    )
    await page.goto('/')
    await expect(page.getByRole('banner')).toContainText('AWS Playground')
    await expect(gallery(page)).toHaveCount(0)
  })

  test('REQ-006.1 the Templates button in the file group reopens the gallery', async ({ page }) => {
    await page.goto('/')
    await page.keyboard.press('Escape')
    await expect(gallery(page)).toHaveCount(0)
    await page
      .getByRole('group', { name: 'File' })
      .getByRole('button', { name: 'Templates' })
      .click()
    await expect(gallery(page)).toBeVisible()
  })

  test('REQ-006.2 each card shows its name, level, description and components', async ({
    page,
  }) => {
    await page.goto('/')
    for (const t of TEMPLATES) {
      const c = card(page, t.id)
      await expect(c.getByRole('heading', { name: t.name })).toBeVisible()
      await expect(c.getByText(t.level, { exact: true })).toBeVisible()
      const text = (await c.locator('p').first().textContent()) ?? ''
      expect(text.length).toBeGreaterThan(80)
      await expect(
        c.getByRole('list', { name: 'Uses' }).getByRole('listitem').first(),
      ).toBeVisible()
    }
    const ha = card(page, 'ha-web').getByRole('list', { name: 'Uses' })
    for (const label of [
      'Route 53 hosted zone',
      'Application Load Balancer',
      'Auto Scaling group',
      'ElastiCache cluster',
      'RDS database',
      'NAT gateway',
    ])
      await expect(ha.getByText(label, { exact: true })).toBeVisible()
  })

  test('REQ-006.3 opening a template loads an editable copy named after it', async ({ page }) => {
    await page.goto('/')
    await card(page, 'single-ec2')
      .getByRole('button', { name: 'Open template: Single EC2 web server' })
      .click()
    await expect(gallery(page)).toHaveCount(0)
    await expect(
      page.getByRole('button', { name: /Project name: Single EC2 web server/ }),
    ).toBeVisible()
    // Persisted when the projects feature autosaves; the name above is the check that always applies.
    const autosave = await page.evaluate((key) => localStorage.getItem(key), AUTOSAVE_KEY)
    if (autosave) expect(autosave).toContain('Single EC2 web server')
    // The copy is editable: rename it from the top bar.
    await page.getByRole('button', { name: /Project name:/ }).click()
    const input = page.getByRole('textbox', { name: 'Project name' })
    await input.fill('My web server')
    await input.press('Enter')
    await expect(page.getByRole('button', { name: /Project name: My web server/ })).toBeVisible()
  })

  test('REQ-006.3 asks before replacing unsaved changes', async ({ page }) => {
    await page.goto('/')
    await card(page, 'single-ec2')
      .getByRole('button', { name: /^Open template/ })
      .click()
    await page.getByRole('button', { name: /Project name:/ }).click()
    const input = page.getByRole('textbox', { name: 'Project name' })
    await input.fill('My web server')
    await input.press('Enter')
    await page
      .getByRole('group', { name: 'File' })
      .getByRole('button', { name: 'Templates' })
      .click()
    await card(page, 'serverless-api')
      .getByRole('button', { name: /^Open template/ })
      .click()
    const confirm = page.getByRole('alertdialog', { name: 'Replace your current design?' })
    await expect(confirm).toBeVisible()
    await confirm.getByRole('button', { name: 'Keep my design' }).click()
    // The gallery stays open behind the question; the design is untouched.
    await expect(confirm).toHaveCount(0)
    await expect(gallery(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(gallery(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: /Project name: My web server/ })).toBeVisible()
    await page
      .getByRole('group', { name: 'File' })
      .getByRole('button', { name: 'Templates' })
      .click()
    await card(page, 'serverless-api')
      .getByRole('button', { name: /^Open template/ })
      .click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Replace design' }).click()
    await expect(page.getByRole('button', { name: /Project name: Serverless API/ })).toBeVisible()
  })

  test('REQ-006.6 the single EC2 next step lists the added ALB, ASG, second AZ and RDS with reasons', async ({
    page,
  }) => {
    await page.goto('/')
    const c = card(page, 'single-ec2')
    await c.getByRole('button', { name: 'Next step: Single EC2 web server' }).click()
    const panel = c.getByTestId('next-step')
    await expect(
      panel.getByRole('heading', { name: 'Next step: Highly available web app' }),
    ).toBeVisible()
    for (const [id, label] of [
      ['alb', 'Application Load Balancer'],
      ['auto-scaling-group', 'Auto Scaling group'],
      ['az', 'Availability Zone'],
      ['rds', 'RDS database'],
    ]) {
      const row = panel.locator(`[data-change="added"][data-component="${id}"]`)
      await expect(row).toBeVisible()
      await expect(row).toContainText(label as string)
      expect(((await row.textContent()) ?? '').length).toBeGreaterThan(60)
    }
    await expect(panel.locator('[data-change="added"][data-component="az"]')).toContainText(
      'second Availability Zone',
    )
    await expect(panel.locator('[data-change="removed"][data-component="ec2"]')).toBeVisible()
  })
})

test.describe('guided tour', () => {
  test('REQ-006.4 the HA web tour visits Route 53, ALB, ASG, ElastiCache and RDS in order', async ({
    page,
  }) => {
    await page.goto('/')
    await card(page, 'ha-web')
      .getByRole('button', { name: 'Open with tour: Highly available web app' })
      .click()
    const tour = page.getByRole('complementary', { name: 'Template tour' })
    await expect(tour).toBeVisible()
    const order = [
      'Route 53 hosted zone',
      'Application Load Balancer',
      'Auto Scaling group',
      'ElastiCache cluster',
      'RDS database',
    ]
    for (const [i, name] of order.entries()) {
      await expect(tour.getByText(`Step ${i + 1} of 5`)).toBeVisible()
      await expect(tour.getByRole('heading', { level: 2 })).toContainText(name)
      await expect(tour.getByRole('button', { name: `Read the lesson: ${name}` })).toBeVisible()
      if (i < order.length - 1) await tour.getByRole('button', { name: 'Next' }).click()
    }
    await tour.getByRole('button', { name: 'Finish' }).click()
    await expect(tour.getByRole('heading', { level: 2 })).toContainText('You followed a request')
    await expect(tour.getByTestId('next-step')).toContainText('Next step: Serverless API')
    await tour.getByRole('button', { name: 'Close tour' }).click()
    await expect(tour).toHaveCount(0)
  })

  test('the HA web canvas and tour show the subnets of what is drawn on the VPC', async ({
    page,
  }) => {
    await page.goto('/')
    await card(page, 'ha-web')
      .getByRole('button', { name: 'Open with tour: Highly available web app' })
      .click()
    const placement = (id: string) =>
      page
        .locator(`[data-testid="resource-node"][data-node-id="${id}"]`)
        .getByTestId('node-placement')
    await expect(placement('web-fleet')).toHaveText('in private-a · private-b')
    await expect(placement('alb')).toHaveText('in public-a · public-b')
    await expect(placement('cache')).toHaveText('subnet group: private-a · private-b')
    await expect(placement('db')).toHaveText('standby in private-b')
    // An instance drawn inside its subnet needs no line.
    await expect(page.getByTestId('node-placement')).toHaveCount(4)

    const tour = page.getByRole('complementary', { name: 'Template tour' })
    await expect(tour).toContainText('needs no subnet')
    await tour.getByRole('button', { name: 'Next' }).click()
    await tour.getByRole('button', { name: 'Next' }).click()
    await expect(tour.getByRole('heading', { level: 2 })).toContainText('Auto Scaling group')
    await expect(tour).toContainText('lives in one of those private subnets')
  })

  test('REQ-006.4 the tour works with the keyboard: arrows step, Escape leaves', async ({
    page,
  }) => {
    await page.goto('/')
    await card(page, 'single-ec2')
      .getByRole('button', { name: /^Open with tour/ })
      .click()
    const tour = page.getByRole('complementary', { name: 'Template tour' })
    await expect(tour.getByRole('button', { name: 'Next' })).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(tour.getByText('Step 2 of 4')).toBeVisible()
    await page.keyboard.press('ArrowLeft')
    await expect(tour.getByText('Step 1 of 4')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(tour).toHaveCount(0)
  })

  test('REQ-006.4 the toolbar Tour button restarts the tour of the open template', async ({
    page,
  }) => {
    await page.goto('/')
    const button = page.getByRole('button', { name: 'Take the template tour' })
    await page.keyboard.press('Escape')
    await expect(gallery(page)).toHaveCount(0)
    await expect(button).toBeDisabled()
    await page
      .getByRole('group', { name: 'File' })
      .getByRole('button', { name: 'Templates' })
      .click()
    await card(page, 'serverless-api')
      .getByRole('button', { name: /^Open template/ })
      .click()
    await expect(button).toBeEnabled()
    await button.click()
    await expect(
      page.getByRole('complementary', { name: 'Template tour' }).getByText('Step 1 of 3'),
    ).toBeVisible()
  })
})

for (const theme of ['light', 'dark'] as const) {
  test.describe(`accessibility in the ${theme} theme`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(
        ([key, value]) => localStorage.setItem(key as string, value as string),
        [THEME_KEY, theme],
      )
    })

    test(`REQ-006.2 the gallery has no serious or critical axe violations (${theme})`, async ({
      page,
    }) => {
      await page.goto('/')
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await expect(gallery(page)).toBeVisible()
      // Open the next-step panels so their rows are checked too.
      await card(page, 'single-ec2')
        .getByRole('button', { name: /^Next step/ })
        .click()
      await card(page, 'ha-web')
        .getByRole('button', { name: /^Next step/ })
        .click()
      expect(await seriousViolations(page, '[role="dialog"]')).toEqual([])
    })

    test(`REQ-006.4 the tour card has no serious or critical axe violations (${theme})`, async ({
      page,
    }) => {
      await page.goto('/')
      await card(page, 'ha-web')
        .getByRole('button', { name: /^Open with tour/ })
        .click()
      const tour = page.getByRole('complementary', { name: 'Template tour' })
      await expect(tour).toBeVisible()
      expect(await seriousViolations(page, '[aria-label="Template tour"]')).toEqual([])
      for (let i = 0; i < 5; i++)
        await tour.getByRole('button', { name: i < 4 ? 'Next' : 'Finish' }).click()
      await expect(tour.getByTestId('next-step')).toBeVisible()
      expect(await seriousViolations(page, '[aria-label="Template tour"]')).toEqual([])
    })
  })
}
