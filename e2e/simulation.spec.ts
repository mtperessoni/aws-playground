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

test.describe('the request flow on the canvas', () => {
  const nodeById = (page: Page, id: string) =>
    page.locator(`[data-testid="resource-node"][data-node-id="${id}"]`)

  async function runSingleEc2At1M(page: Page) {
    await openTemplate(page, 'single-ec2', 'Single EC2 web server')
    await showLoadPanel(page)
    await loadPanel(page).getByRole('button', { name: 'Set the target to 1 M req/s' }).click()
    await run(page)
  }

  test('REQ-004.11 a request walks the path first, then dots flow and the EC2 is the bottleneck', async ({
    page,
  }) => {
    // The walk lasts about a second, so record what the canvas showed instead of racing it.
    await page.addInitScript(() => {
      const seen = { pulse: false, traced: false, legend: false }
      ;(window as unknown as { __walk: typeof seen }).__walk = seen
      document.addEventListener('DOMContentLoaded', () => {
        new MutationObserver(() => {
          seen.pulse ||= document.querySelector('[data-testid="edge-pulse"]') !== null
          seen.traced ||= document.querySelector('[data-traced="true"]') !== null
          seen.legend ||=
            document
              .querySelector('[data-testid="run-legend"]')
              ?.textContent?.includes('One request walks the path') ?? false
        }).observe(document.body, { subtree: true, childList: true, attributes: true })
      })
    })
    await runSingleEc2At1M(page)

    // The path walk: a bright dot crosses a hop, the lit nodes glow, the legend says what it is.
    const legend = page.getByTestId('run-legend')
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __walk: object }).__walk), {
        timeout: 20_000,
      })
      .toEqual({ pulse: true, traced: true, legend: true })

    // The load: dots on the users -> web-server edge, some of them bursting red at the server.
    await expect(page.getByTestId('edge-particle').first()).toBeAttached({ timeout: 20_000 })
    await expect(legend).toContainText('Bottleneck: its own limit fails requests')
    const web = resourceNode(page, 'ec2').first()
    await expect(web.getByTestId('node-flag')).toHaveText('Bottleneck: CPU', { timeout: 20_000 })
    await expect(web).toHaveAttribute('data-heat', 'critical')
    await expect(
      page.locator('[data-testid="edge-particle"][data-outcome="fail"]').first(),
    ).toBeAttached()
    await expect(resourceNode(page, 'clients').first().getByTestId('node-flag')).toHaveText(
      'Affected by web-server',
    )
    // The dots really move: the same dot is somewhere else a moment later.
    // At 1 M req/s a t3.micro fails almost every request, so most dots are red: any dot will do.
    const dot = page.getByTestId('edge-particle').first()
    const at = () => dot.evaluate((g) => g.getBoundingClientRect().toJSON() as DOMRect)
    const before = await at()
    await page.waitForTimeout(300)
    const after = await at()
    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeGreaterThan(2)

    // Pause freezes them where they are.
    const group = page.getByRole('group', { name: 'Run' })
    await group.getByRole('button', { name: 'Pause' }).click()
    await expect(page.getByTestId('canvas')).toHaveAttribute('data-sim-paused', 'true')
    const held = await at()
    await page.waitForTimeout(300)
    const stillHeld = await at()
    expect(Math.hypot(stillHeld.x - held.x, stillHeld.y - held.y)).toBeLessThan(0.5)

    // Stop clears the dots, the flags and the legend.
    await page.getByRole('group', { name: 'Run' }).getByRole('button', { name: 'Stop' }).click()
    await expect(page.getByTestId('edge-particle')).toHaveCount(0)
    await expect(page.getByTestId('node-flag')).toHaveCount(0)
    await expect(legend).toHaveCount(0)
  })

  test('REQ-004.11 REQ-006.5 the highly available web app shows the database as the bottleneck', async ({
    page,
  }) => {
    await page.goto('/')
    await expect(gallery(page)).toBeVisible()
    await gallery(page)
      .locator('li[data-template-id="ha-web"]')
      .getByRole('button', { name: 'Open template: Highly available web app' })
      .click()
    await expect(gallery(page)).toHaveCount(0)
    await expect(nodeById(page, 'db')).toBeVisible()

    // At 1x, pause as soon as the database gives way: later the fleet saturates too while it
    // scales out, and the upstream nodes then name the fleet, the nearer bottleneck.
    const group = page.getByRole('group', { name: 'Run' })
    await group.getByRole('combobox', { name: 'Playback speed' }).click()
    await page.getByRole('option', { name: '1×' }).click()
    await page.getByRole('button', { name: 'Run suggested load' }).click()
    await expect(nodeById(page, 'db').getByTestId('node-flag')).toHaveText(
      'Bottleneck: connections',
      { timeout: 30_000 },
    )
    await group.getByRole('button', { name: 'Pause' }).click()
    await expect(nodeById(page, 'web-fleet').getByTestId('node-flag')).toHaveText(
      'Affected by orders-db',
    )
    await expect(nodeById(page, 'alb').getByTestId('node-flag')).toHaveText('Affected by orders-db')
    // Saturated first, then refusing: once the connections run out, the red bursts are on the
    // way into the database.
    await group.getByRole('combobox', { name: 'Playback speed' }).click()
    await page.getByRole('option', { name: '10×' }).click()
    await group.getByRole('button', { name: 'Resume' }).click()
    await expect(
      page
        .locator(
          '.react-flow__edge[data-id="e-fleet-db"] [data-testid="edge-particle"][data-outcome="fail"]',
        )
        .first(),
    ).toBeAttached({ timeout: 20_000 })
  })

  test('REQ-004.11 with reduced motion nothing moves, and the words stay', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await runSingleEc2At1M(page)
    const web = resourceNode(page, 'ec2').first()
    await expect(web.getByTestId('node-flag')).toHaveText('Bottleneck: CPU', { timeout: 30_000 })
    // Pausing holds the dots still as well (checked here with the dots hidden: the clock stops).
    const group = page.getByRole('group', { name: 'Run' })
    await group.getByRole('button', { name: 'Pause' }).click()
    await expect(page.getByTestId('canvas')).toHaveAttribute('data-sim-paused', 'true')
    await group.getByRole('button', { name: 'Resume' }).click()
    await expect(page.getByTestId('canvas')).not.toHaveAttribute('data-sim-paused', 'true')
    await expect(page.getByTestId('edge-particles').first()).toBeAttached()
    await expect(page.getByTestId('edge-particles').first()).toHaveCSS('display', 'none')
    await expect(web).toHaveCSS('animation-name', 'none')
    await expect(page.getByTestId('run-legend')).toBeVisible()
  })
})
