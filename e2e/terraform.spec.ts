import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'
import JSZip from 'jszip'
import { openApp } from './helpers'

/**
 * Terraform export (PRD-010, REQ-010.1, .4, .7), driven through the real canvas and shell. The HA
 * web design comes from the template gallery; a violating design comes in through the Open-file
 * input (the palette refuses to drop an EC2 outside a subnet, so it cannot build one).
 */

const THEME_KEY = 'aws-playground:theme'

// Dialogs and tabs animate; axe must not sample a half-transparent frame.
test.use({ reducedMotion: 'reduce' })

const fileGroup = (page: Page) => page.getByRole('group', { name: 'File' })
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Export Terraform' })
const codeView = (page: Page) => page.getByRole('region', { name: /source, read only$/ })

async function openHaTemplate(page: Page) {
  await openApp(page)
  await fileGroup(page).getByRole('button', { name: 'Templates' }).click()
  await page
    .getByRole('dialog', { name: 'Start from a template' })
    .getByRole('button', { name: 'Open template: Highly available web app' })
    .click()
  await expect(
    page.getByRole('button', { name: /^Project name: Highly available web app/ }),
  ).toBeVisible()
  await expect(page.getByTestId('resource-node').first()).toBeVisible()
}

function misplacedEc2File(): string {
  const node = (id: string, type: string, parentId: string | null) => ({
    id,
    type,
    parentId,
    position: { x: 24, y: 24 },
    name: id,
    config: {},
  })
  return JSON.stringify({
    format: 'aws-playground',
    formatVersion: 1,
    appVersion: '0.1.0',
    savedAt: '2026-12-16T10:00:00.000Z',
    design: {
      id: 'design_misplaced',
      name: 'Misplaced EC2',
      createdAt: '2026-12-16T10:00:00.000Z',
      updatedAt: '2026-12-16T10:00:00.000Z',
      // An EC2 instance placed straight in a region: AWS rejects it, the file must still open.
      nodes: [node('region-1', 'region', null), node('web-1', 'ec2', 'region-1')],
      edges: [],
      extensions: {},
    },
  })
}

async function openMisplacedEc2(page: Page) {
  await openApp(page)
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    fileGroup(page).getByRole('button', { name: 'Open file…' }).click(),
  ])
  await chooser.setFiles({
    name: 'misplaced.awsplayground.json',
    mimeType: 'application/json',
    buffer: Buffer.from(misplacedEc2File()),
  })
  await expect(page.getByRole('button', { name: /^Project name: Misplaced EC2/ })).toBeVisible()
}

async function openExportFromMenu(page: Page) {
  await fileGroup(page).getByRole('button', { name: 'Export', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Export Terraform…' }).click()
  await expect(dialog(page)).toBeVisible()
}

/** The bottom region starts collapsed (a rail of buttons); open the Terraform panel from it. */
async function openTerraformTab(page: Page) {
  await page
    .getByRole('navigation', { name: /^Bottom panels/ })
    .getByRole('button', { name: /^Terraform/ })
    .click()
  await expect(page.getByRole('tab', { name: 'Terraform', exact: true })).toHaveAttribute(
    'data-state',
    'active',
  )
}

async function openCodePanel(page: Page) {
  await openTerraformTab(page)
  await expect(codeView(page)).toBeVisible()
}

async function seriousViolations(page: Page, include: string) {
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

test.describe('REQ-010.1 export dialog', () => {
  test('REQ-010.1 lists the files and the pinned provider, and downloads a zip without backend or credentials', async ({
    page,
  }) => {
    await openHaTemplate(page)
    await openExportFromMenu(page)
    const d = dialog(page)

    const files = d.getByTestId('terraform-files')
    for (const name of [
      'versions.tf',
      'providers.tf',
      'variables.tf',
      'main.tf',
      'outputs.tf',
      'README.md',
    ]) {
      await expect(files.locator(`[data-file="${name}"]`)).toContainText(/\d+ (B|KB)/)
    }
    await expect(d.getByTestId('terraform-provider')).toContainText(
      /hashicorp\/aws pinned to exactly \d+\.\d+\.\d+/,
    )
    await expect(d.getByText('This code was never applied')).toBeVisible()
    await expect(
      d.getByTestId('terraform-variables').locator('[data-variable="region"]'),
    ).toContainText('us-east-1')

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      d.getByRole('button', { name: 'Download .zip' }).click(),
    ])
    expect(download.suggestedFilename()).toBe('highly-available-web-app-terraform.zip')
    const zip = await JSZip.loadAsync(readFileSync(await download.path()))
    const names = Object.keys(zip.files)
    expect(names).toEqual(
      expect.arrayContaining(
        ['versions.tf', 'providers.tf', 'variables.tf', 'main.tf', 'outputs.tf', 'README.md'].map(
          (f) => `highly-available-web-app-terraform/${f}`,
        ),
      ),
    )
    const text = async (file: string) =>
      (await zip.file(`highly-available-web-app-terraform/${file}`)?.async('string')) ?? ''
    const versions = await text('versions.tf')
    expect(versions).toContain('required_providers')
    // An exact pin: digits only, no `~>`, `>=` or range.
    expect(versions).toMatch(/source\s*=\s*"hashicorp\/aws"\s*\n\s*version\s*=\s*"\d+\.\d+\.\d+"/)
    const all = (
      await Promise.all(
        names.filter((n) => !n.endsWith('/')).map((n) => zip.file(n)?.async('string')),
      )
    ).join('\n')
    expect(all).not.toMatch(/^\s*backend\s/m)
    expect(all).not.toMatch(/access_key|secret_key|\bprofile\s*=|assume_role/)
  })

  test('REQ-010.1 the toolbar button opens the same dialog', async ({ page }) => {
    await openHaTemplate(page)
    await fileGroup(page).getByRole('button', { name: 'Terraform', exact: true }).click()
    await expect(dialog(page)).toBeVisible()
    await expect(dialog(page).getByRole('button', { name: 'Download .zip' })).toBeEnabled()
    await page.keyboard.press('Escape')
    await expect(dialog(page)).toHaveCount(0)
  })
})

test.describe('REQ-010.4 refusal', () => {
  test('REQ-010.4 a misplaced EC2 is refused: the dialog lists the violations and cannot download', async ({
    page,
  }) => {
    await openMisplacedEc2(page)
    await openExportFromMenu(page)
    const d = dialog(page)
    await expect(d.getByTestId('terraform-refused')).toContainText('Export refused')
    const list = d.getByRole('list', { name: 'Blocking violations' })
    await expect(list.getByRole('listitem').first()).toBeVisible()
    await expect(list).toContainText(/EC2/i)
    await expect(d.getByRole('button', { name: 'Download .zip' })).toBeDisabled()
    await expect(d.getByTestId('terraform-files')).toHaveCount(0)

    // Clicking a violation leaves the dialog and selects the node on the canvas.
    await list.getByRole('button').first().click()
    await expect(dialog(page)).toHaveCount(0)
    await expect(
      page.locator('[data-testid="resource-node"][data-type="ec2"][data-selected]'),
    ).toBeVisible()
  })

  test('REQ-010.4 the code view shows the same refusal instead of code', async ({ page }) => {
    await openMisplacedEc2(page)
    await openTerraformTab(page)
    const view = page.getByTestId('terraform-refusal')
    await expect(view).toBeVisible()
    await expect(view.getByRole('list', { name: 'Blocking violations' })).toBeVisible()
    await expect(page.getByTestId('code-line')).toHaveCount(0)
  })
})

test.describe('REQ-010.7 code view', () => {
  test('REQ-010.7 selecting the ALB on the canvas highlights its aws_lb block, and clicking a block selects its node', async ({
    page,
  }) => {
    await openHaTemplate(page)
    await openCodePanel(page)
    await expect(page.getByTestId('code-line').first()).toBeVisible()
    await expect(page.locator('[data-testid="code-line"][data-highlighted]')).toHaveCount(0)

    const alb = page.locator('[data-testid="resource-node"][data-type="alb"]')
    await alb.click()
    // Selecting a component opens the Settings panel on the right; the code view lives at the bottom.
    const lb = page.locator('[data-testid="code-line"][data-address="aws_lb.web_alb"]')
    await expect(lb).toHaveAttribute('data-highlighted', 'true')
    await expect(lb).toContainText('resource "aws_lb" "web_alb"')
    await expect(lb).toBeInViewport()
    await expect(page.getByTestId('code-status')).toContainText(/web-alb: \d+ highlighted blocks/)
    // Another component's block stays plain.
    await expect(page.locator('[data-address="aws_vpc.web_vpc"]')).not.toHaveAttribute(
      'data-highlighted',
      /.*/,
    )

    // Code to canvas: click the VPC block.
    await page
      .locator('[data-testid="code-line"][data-address="aws_vpc.web_vpc"]')
      .scrollIntoViewIfNeeded()
    await page.locator('[data-testid="code-line"][data-address="aws_vpc.web_vpc"] code').click()
    await expect(
      page.locator('[data-testid="container-node"][data-type="vpc"][data-selected]'),
    ).toBeVisible()
    await expect(
      page.locator('[data-testid="code-line"][data-address="aws_vpc.web_vpc"]'),
    ).toHaveAttribute('data-highlighted', 'true')
  })

  test('REQ-010.7 the block buttons are reachable from the keyboard', async ({ page }) => {
    await openHaTemplate(page)
    await openCodePanel(page)
    const first = page.getByRole('button', { name: /^Line \d+, select .* on the canvas/ }).first()
    await first.focus()
    await page.keyboard.press('ArrowDown')
    await expect(first).not.toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('[data-testid="code-line"][data-highlighted]').first()).toBeVisible()
  })

  test('REQ-010.7 large design: opening the code view of the HA web template blocks the page for under 250 ms', async ({
    page,
  }) => {
    await openHaTemplate(page)
    await page.evaluate(() => {
      const w = window as unknown as { __long: number[] }
      w.__long = []
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) w.__long.push(e.duration)
      }).observe({ type: 'longtask', buffered: false })
    })
    await openTerraformTab(page)
    await expect(page.getByTestId('code-line').first()).toBeVisible()
    expect(await page.getByTestId('code-line').count()).toBeGreaterThan(300)
    await page.waitForTimeout(500)
    const longest = await page.evaluate(() =>
      Math.max(0, ...(window as unknown as { __long: number[] }).__long),
    )
    console.log(`longest main-thread task while opening the code view: ${Math.round(longest)} ms`)
    expect(longest).toBeLessThan(250)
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

    test(`REQ-010.1 the export dialog has no serious or critical axe violations (${theme})`, async ({
      page,
    }) => {
      await openHaTemplate(page)
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await openExportFromMenu(page)
      await expect(dialog(page).getByTestId('terraform-files')).toBeVisible()
      expect(await seriousViolations(page, '[role="dialog"]')).toEqual([])
    })

    test(`REQ-010.4 the refusal dialog has no serious or critical axe violations (${theme})`, async ({
      page,
    }) => {
      await openMisplacedEc2(page)
      await openExportFromMenu(page)
      await expect(dialog(page).getByTestId('terraform-refused')).toBeVisible()
      expect(await seriousViolations(page, '[role="dialog"]')).toEqual([])
    })

    test(`REQ-010.7 the code view has no serious or critical axe violations (${theme})`, async ({
      page,
    }) => {
      await openHaTemplate(page)
      await openCodePanel(page)
      await page.locator('[data-testid="resource-node"][data-type="alb"]').click()
      await expect(
        page.locator('[data-testid="code-line"][data-highlighted]').first(),
      ).toBeVisible()
      expect(await seriousViolations(page, '[aria-label="Bottom panel"]')).toEqual([])
    })
  })
}
