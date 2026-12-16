import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'

const THEME_KEY = 'aws-playground:theme'

async function openGallery(page: Page, theme: 'light' | 'dark') {
  await page.addInitScript(
    ([key, value]) => localStorage.setItem(key as string, value as string),
    [THEME_KEY, theme],
  )
  await page.goto('/#/design-system')
  await expect(page.getByRole('heading', { level: 1, name: /design system/i })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
  await expect(page.getByTestId('sample-canvas')).toBeVisible()
}

async function seriousViolations(page: Page, include?: string) {
  let builder = new AxeBuilder({ page }).withTags([
    'wcag2a',
    'wcag2aa',
    'wcag21a',
    'wcag21aa',
    'wcag22aa',
  ])
  if (include) builder = builder.include(include)
  const { violations } = await builder.analyze()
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

for (const theme of ['light', 'dark'] as const) {
  test.describe(`gallery in the ${theme} theme`, () => {
    test(`renders every section and has no serious or critical axe violations (${theme})`, async ({
      page,
    }) => {
      await openGallery(page, theme)
      for (const title of [
        'Tokens',
        'Buttons and form controls',
        'Overlays and menus',
        'Navigation, feedback and data',
        'Domain visuals',
        'Canvas composition',
        'App shell',
      ]) {
        await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible()
      }
      // Fonts load and the boundary kinds are all drawn.
      await expect(page.locator('.ui-boundary[data-kind="subnet-public"]').first()).toBeVisible()
      await expect(page.locator('.ui-boundary[data-kind="subnet-private"]').first()).toBeVisible()
      expect(await seriousViolations(page)).toEqual([])
    })

    test(`open overlays have no serious or critical axe violations (${theme})`, async ({
      page,
    }) => {
      await openGallery(page, theme)
      await page.getByRole('button', { name: 'Open dialog' }).click()
      const dialog = page.getByRole('dialog', { name: 'Create a subnet' })
      await expect(dialog).toBeVisible()
      expect(await seriousViolations(page)).toEqual([])
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
      await expect(page.getByRole('button', { name: 'Open dialog' })).toBeFocused()

      await page.getByRole('button', { name: 'View options' }).click()
      await expect(page.getByRole('menu')).toBeVisible()
      // Scoped: Radix hides the page behind a modal menu with aria-hidden while trapping focus in the
      // menu, which the page-level aria-hidden-focus rule cannot tell apart from a real problem.
      expect(await seriousViolations(page, '[role="menu"]')).toEqual([])
      await page.keyboard.press('Escape')

      await page.getByRole('button', { name: 'Open command palette' }).click()
      await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible()
      expect(await seriousViolations(page, '[role="dialog"]')).toEqual([])
    })
  })
}

test.describe('theme switching', () => {
  test('toggle applies at once, persists across reloads and is set before first paint', async ({
    page,
  }) => {
    await page.goto('/#/design-system')
    await page.locator('header').getByRole('radio', { name: 'Dark theme' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    expect(await page.evaluate((k) => localStorage.getItem(k), THEME_KEY)).toBe('dark')
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    expect(bg).not.toBe('rgb(248, 250, 252)')

    // The inline script in index.html sets the attribute before the bundle runs.
    await page.route('**/assets/*.js', (route) => route.abort())
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await page.unroute('**/assets/*.js')

    await page.reload()
    await page.locator('header').getByRole('radio', { name: 'Light theme' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  })

  test('system preference follows the OS colour scheme', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.goto('/#/design-system')
    await page.locator('header').getByRole('radio', { name: 'System theme' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await page.emulateMedia({ colorScheme: 'light' })
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  })

  test('reduced motion removes transitions', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/#/design-system')
    const d = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--duration-base').trim(),
    )
    expect(Number.parseFloat(d)).toBeLessThan(0.1)
  })
})

test.describe('canvas language', () => {
  test('public and private subnets differ by label and pattern, not colour alone', async ({
    page,
  }) => {
    await openGallery(page, 'light')
    const pub = page.locator('.ui-boundary[data-kind="subnet-public"]').first()
    const priv = page.locator('.ui-boundary[data-kind="subnet-private"]').first()
    await expect(pub.getByText('Public', { exact: true })).toBeVisible()
    await expect(priv.getByText('Private', { exact: true })).toBeVisible()
    const image = (loc: typeof pub) => loc.evaluate((el) => getComputedStyle(el).backgroundImage)
    const [a, b] = [await image(pub), await image(priv)]
    expect(a).toContain('repeating-linear-gradient')
    expect(b).toContain('radial-gradient')
    const region = page.locator('.ui-boundary[data-kind="region"]').first()
    expect(await region.evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe('dashed')
  })
})

test.describe('keyboard', () => {
  test('a dialog traps focus and Escape returns it', async ({ page }) => {
    await openGallery(page, 'light')
    const trigger = page.getByRole('button', { name: 'Open dialog' })
    await trigger.focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Create a subnet' })
    await expect(dialog).toBeVisible()
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab')
      expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true)
    }
    await page.keyboard.press('Escape')
    await expect(trigger).toBeFocused()
  })
})
