import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'
import { openApp } from './helpers'

const THEME_KEY = 'aws-playground:theme'

const gallery = (page: Page) => page.getByRole('dialog', { name: 'Start from a template' })
const resourceNode = (page: Page, type: string) =>
  page.locator(`[data-testid="resource-node"][data-type="${type}"]`)
const loadPanel = (page: Page) => page.getByTestId('load-panel')
const clock = (page: Page) => page.getByRole('timer', { name: 'Simulation clock' })

/** Fresh profile: the first-visit gallery is open, pick a template from it. */
async function openTemplate(page: Page, id: string, name: string) {
  await page.goto('/')
  await expect(gallery(page)).toBeVisible()
  await gallery(page)
    .locator(`li[data-template-id="${id}"]`)
    .getByRole('button', { name: `Open template: ${name}` })
    .click()
  await expect(gallery(page)).toHaveCount(0)
  await expect(resourceNode(page, 'ec2').first()).toBeVisible()
}

async function showLoadPanel(page: Page) {
  const tab = page.getByRole('tab', { name: 'Load' })
  await tab.click()
  await expect(loadPanel(page)).toBeVisible()
}

async function setRate(page: Page, rate: string) {
  const input = loadPanel(page).getByRole('spinbutton', { name: 'Target request rate' })
  await input.fill(rate)
  await input.press('Tab')
}

async function run(page: Page) {
  await page
    .getByRole('group', { name: 'Run' })
    .getByRole('button', { name: 'Run', exact: true })
    .click()
}

async function violations(page: Page, include: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .include(include)
    .analyze()
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({
      id: v.id,
      nodes: v.nodes
        .slice(0, 4)
        .map((n) => `${n.target.join(' ')} :: ${n.failureSummary?.split('\n')[1] ?? ''}`),
    }))
}

test.describe('load panel', () => {
  test('REQ-004.1 the Load tab holds the profile form and validates the rate', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await openApp(page)
    await showLoadPanel(page)
    const rate = loadPanel(page).getByRole('spinbutton', { name: 'Target request rate' })
    await expect(rate).toHaveValue('1000')
    await setRate(page, '10000001')
    await expect(loadPanel(page).getByRole('alert')).toContainText(
      'Enter a value from 1 to 10,000,000 req/s.',
    )
    await expect(rate).toHaveAttribute('aria-invalid', 'true')
    await setRate(page, '2500000')
    await expect(loadPanel(page).getByRole('alert')).toHaveCount(0)
    await expect(loadPanel(page)).toContainText('That is 2.5 M req/s')
    for (const shape of ['Ramp', 'Spike', 'Constant']) {
      await loadPanel(page)
        .getByRole('radiogroup', { name: 'Shape' })
        .getByRole('radio', { name: shape })
        .click()
    }
    await loadPanel(page).getByRole('spinbutton', { name: 'CPU time' }).fill('35')
    await loadPanel(page).getByRole('spinbutton', { name: 'CPU time' }).press('Tab')
    await loadPanel(page).getByRole('button', { name: 'Saved run configuration' }).click()
    await expect(page.getByTestId('run-config')).toContainText('"targetRps": 2500000')
    await expect(page.getByTestId('run-config')).toContainText('"cpuMs": 35')
    expect(errors).toEqual([])
  })

  test('REQ-004.1 the run group offers Run, Pause, Step, Stop and a speed', async ({ page }) => {
    await openApp(page)
    const group = page.getByRole('group', { name: 'Run' })
    for (const name of ['Run', 'Resume', 'Step one tick', 'Stop'])
      await expect(group.getByRole('button', { name, exact: true })).toBeVisible()
    await expect(group.getByRole('combobox', { name: 'Playback speed' })).toBeVisible()
    await expect(group.getByRole('button', { name: 'Step one tick' })).toBeDisabled()
  })

  for (const theme of ['light', 'dark'] as const) {
    test(`REQ-004.1 the load panel has no serious axe violations (${theme})`, async ({ page }) => {
      await page.addInitScript(
        ([key, value]) => localStorage.setItem(key as string, value as string),
        [THEME_KEY, theme],
      )
      await openApp(page)
      await showLoadPanel(page)
      expect(await violations(page, '[data-testid="load-panel"]')).toEqual([])
    })
  }
})

test.describe('the golden run on the real canvas', () => {
  test('REQ-004.11 REQ-004.13 1M req/s at a single EC2: the report names it and the canvas shows it', async ({
    page,
  }) => {
    await openTemplate(page, 'single-ec2', 'Single EC2 web server')
    await showLoadPanel(page)
    await loadPanel(page).getByRole('button', { name: 'Set the target to 1 M req/s' }).click()
    await expect(loadPanel(page)).toContainText('That is 1 M req/s')
    await run(page)

    // REQ-004.11: the node wears a status in words while the run plays.
    await expect(resourceNode(page, 'ec2').first()).toContainText(/Timing out|% CPU|Failing/, {
      timeout: 20_000,
    })
    await expect(resourceNode(page, 'ec2').first()).toHaveAttribute('data-run', /fail|warn/)

    // REQ-004.13: first-failure report.
    const results = page.getByRole('region', { name: 'Bottom panel' })
    await results.getByRole('tab', { name: 'First failure' }).click()
    const card = results.getByTestId('first-failure')
    await expect(card.getByRole('heading', { name: 'web-server' })).toBeVisible()
    await expect(card).toContainText('CPU at 100 %')
    await expect(card).toContainText('timed out')
    await expect(card).toContainText(/Failed first at 0:0\d/)
    await expect(card.getByRole('button', { name: 'Open lesson' })).toBeVisible()
    await card.getByRole('button', { name: 'Show on canvas' }).click()

    // REQ-004.12: the charts render with data, and have a table alternative.
    await results.getByRole('tab', { name: 'Charts' }).click()
    for (const chart of ['throughput', 'latency', 'errors', 'utilisation'])
      await expect(results.locator(`[data-chart="${chart}"] svg.recharts-surface`)).toBeVisible()
    await results.getByRole('radio', { name: 'Data tables' }).click()
    await expect(results.getByRole('table', { name: /Latency, \d+ rows/ })).toBeVisible()
    await results.getByRole('radio', { name: 'Charts' }).click()

    // Stop clears the overlay.
    await page.getByRole('group', { name: 'Run' }).getByRole('button', { name: 'Stop' }).click()
    await expect(resourceNode(page, 'ec2').first()).not.toContainText(/Timing out|% CPU/)
  })

  test('REQ-004.10 pause, step one tick and change the speed', async ({ page }) => {
    await openTemplate(page, 'single-ec2', 'Single EC2 web server')
    await showLoadPanel(page)
    await loadPanel(page).getByRole('button', { name: 'Set the target to 1 M req/s' }).click()
    await run(page)
    const group = page.getByRole('group', { name: 'Run' })
    await expect(group.getByRole('button', { name: 'Pause' })).toBeEnabled({ timeout: 20_000 })

    // 60x: the clock moves several seconds per wall second.
    await group.getByRole('combobox', { name: 'Playback speed' }).click()
    await page.getByRole('option', { name: '60×' }).click()
    await expect(clock(page)).not.toContainText(/^0:0[0-2] /, { timeout: 10_000 })

    await group.getByRole('button', { name: 'Pause' }).click()
    const paused = (await clock(page).textContent()) ?? ''
    await page.waitForTimeout(600)
    await expect(clock(page)).toHaveText(paused)
    const at = (text: string) => {
      const [m, s] = (text.split(' / ')[0] ?? '0:00').split(':').map(Number)
      return (m ?? 0) * 60 + (s ?? 0)
    }
    await group.getByRole('button', { name: 'Step one tick' }).click()
    await expect.poll(async () => at((await clock(page).textContent()) ?? '')).toBe(at(paused) + 1)
    await group.getByRole('button', { name: 'Resume' }).click()
    await expect(group.getByRole('button', { name: 'Pause' })).toBeVisible()
  })

  test('REQ-004.2 a design with no traffic source is refused and says what is missing', async ({
    page,
  }) => {
    await openTemplate(page, 'single-ec2', 'Single EC2 web server')
    // The canvas never lets a design hold an unreachable public entry (it refuses deleting the
    // route or the gateway while clients are connected), so a learner gets to a design that cannot
    // run by removing the internet clients. The private-subnet-only refusal needs an imported file
    // with a violation, and is covered by the engine, integration and UI unit tests (REQ-004.2).
    await resourceNode(page, 'clients')
      .first()
      .click({ position: { x: 10, y: 8 } })
    await page.keyboard.press('Delete')
    await expect(resourceNode(page, 'clients')).toHaveCount(0)

    await showLoadPanel(page)
    await run(page)
    const refusal = loadPanel(page).getByTestId('refusal')
    await expect(refusal).toContainText('This design cannot run yet')
    await expect(refusal).toContainText('There is no Clients component')
    await expect(refusal.getByRole('button', { name: 'Open lesson' })).toBeVisible()
  })

  test('REQ-004.14 pin the single EC2 run, change the design, run again, compare', async ({
    page,
  }) => {
    await openTemplate(page, 'single-ec2', 'Single EC2 web server')
    await showLoadPanel(page)
    await loadPanel(page).getByRole('button', { name: 'Set the target to 1 M req/s' }).click()
    await run(page)
    const results = page.getByRole('region', { name: 'Bottom panel' })
    await results.getByRole('tab', { name: 'Compare' }).click()
    await expect(results.getByRole('button', { name: 'Pin this run as baseline' })).toBeEnabled({
      timeout: 20_000,
    })
    await results.getByRole('button', { name: 'Pin this run as baseline' }).click()
    await expect(results.getByTestId('baseline-badge')).toContainText(
      'Baseline: Single EC2 web server',
    )

    // Change the design: a bigger instance type behind the same entry point.
    await resourceNode(page, 'ec2').first().click()
    const type = page.getByRole('combobox', { name: /Instance type/ })
    await type.click()
    await page.getByRole('option', { name: /c5\.4xlarge/ }).click()
    await run(page)

    await expect(results.getByTestId('compare-table')).toBeVisible({ timeout: 20_000 })
    await expect(results.getByRole('region', { name: /^Baseline:/ })).toBeVisible()
    await expect(results.getByRole('region', { name: /^Current:/ })).toBeVisible()
    await expect(results.getByTestId('first-failure')).toHaveCount(2)
    await expect(results.getByTestId('compare-table')).toContainText(/web-server at 0:0\d/)
  })

  test('REQ-004.15 the assumptions panel lists sources and assumed labels', async ({ page }) => {
    await openTemplate(page, 'single-ec2', 'Single EC2 web server')
    await showLoadPanel(page)
    await run(page)
    const results = page.getByRole('region', { name: 'Bottom panel' })
    await results.getByRole('tab', { name: 'Assumptions' }).click()
    const table = results.getByRole('table', { name: 'Constants used by the last run' })
    await expect(table).toBeVisible({ timeout: 20_000 })
    await expect(table.getByText('Assumed').first()).toBeVisible()
    await expect(table.getByRole('link').first()).toHaveAttribute('href', /^https:\/\//)
    await results.getByRole('radio', { name: 'Assumed' }).click()
    await expect(table.getByText('Cited')).toHaveCount(0)
  })

  for (const theme of ['light', 'dark'] as const) {
    test(`REQ-004.12 the results panel has no serious axe violations (${theme})`, async ({
      page,
    }) => {
      await page.addInitScript(
        ([key, value]) => localStorage.setItem(key as string, value as string),
        [THEME_KEY, theme],
      )
      await openTemplate(page, 'single-ec2', 'Single EC2 web server')
      await showLoadPanel(page)
      await loadPanel(page).getByRole('button', { name: 'Set the target to 1 M req/s' }).click()
      await run(page)
      const results = page.getByRole('region', { name: 'Bottom panel' })
      for (const tab of ['Charts', 'First failure', 'Compare', 'Assumptions']) {
        await results.getByRole('tab', { name: tab }).click()
        await expect(results.getByRole('tabpanel', { name: tab })).toBeVisible()
        expect(await violations(page, '[data-region="bottom"]'), tab).toEqual([])
      }
      expect(await violations(page, '[data-testid="load-panel"]')).toEqual([])
    })
  }
})
