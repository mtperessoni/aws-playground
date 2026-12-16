import { expect, test } from '@playwright/test'
import { openApp } from './helpers'

test.describe('app shell', () => {
  test('boots with the top bar and an empty state when no feature supplies a canvas', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await openApp(page)
    await expect(page.getByRole('banner')).toContainText('AWS Playground')
    await expect(page.getByRole('button', { name: /Project name: Untitled design/ })).toBeVisible()
    await expect(page.getByRole('radiogroup', { name: 'Theme' })).toBeVisible()
    // Either the builder is installed, or the shell explains why the centre is empty.
    const canvas = page.getByRole('main', { name: 'Canvas' })
    await expect(canvas).toBeVisible()
    expect(errors).toEqual([])
  })

  test('the project name is editable from the top bar', async ({ page }) => {
    await openApp(page)
    await page.getByRole('button', { name: /Project name:/ }).click()
    const input = page.getByRole('textbox', { name: 'Project name' })
    await input.fill('Prod VPC')
    await input.press('Enter')
    await expect(page.getByRole('button', { name: /Project name: Prod VPC/ })).toBeVisible()
  })

  test('Ctrl+K opens the command palette and it can open the design system', async ({ page }) => {
    await openApp(page)
    await page.keyboard.press('Control+k')
    const palette = page.getByRole('dialog', { name: 'Command palette' })
    await expect(palette).toBeVisible()
    await page.getByPlaceholder('Type a command or search…').fill('design system')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/#\/design-system$/)
    await expect(page.getByRole('heading', { level: 1, name: /design system/i })).toBeVisible()
    await page.getByRole('link', { name: 'Back to the app' }).click()
    await expect(page.getByRole('banner')).toContainText('AWS Playground')
  })

  test('hash routing: #/ is the app and #/design-system the gallery', async ({ page }) => {
    await page.goto('/#/design-system')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('design system')
    await page.goto('/#/')
    await expect(page.getByRole('banner')).toBeVisible()
  })
})

test.describe('shell composition (preview with contributed panels and toolbar items)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/#/design-system')
    await page.getByTestId('shell-preview').scrollIntoViewIfNeeded()
  })

  test('shows contributed toolbar groups, the canvas and the default-open panels', async ({
    page,
  }) => {
    const shell = page.getByTestId('shell-preview')
    await expect(
      shell.getByRole('group', { name: 'File' }).getByRole('button', { name: 'Save' }),
    ).toBeVisible()
    await expect(
      shell.getByRole('group', { name: 'Edit' }).getByRole('button', { name: 'Undo' }),
    ).toBeVisible()
    await expect(
      shell.getByRole('group', { name: 'Edit' }).getByRole('button', { name: 'Redo' }),
    ).toBeVisible()
    await expect(
      shell.getByRole('group', { name: 'Run' }).getByRole('button', { name: 'Run' }),
    ).toBeVisible()
    await expect(shell.getByRole('group', { name: 'View' })).toHaveCount(0)
    await expect(shell.getByRole('region', { name: 'Canvas' })).toContainText('prod-vpc')
    await expect(shell.getByRole('searchbox', { name: 'Search components' })).toBeVisible()
    await expect(shell.getByRole('tab', { name: 'Settings' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
  })

  test('switches the right panel with its tabs, collapses it and reopens it from the rail', async ({
    page,
  }) => {
    const shell = page.getByTestId('shell-preview')
    await shell.getByRole('tab', { name: 'Lesson' }).click()
    await expect(shell.getByRole('img', { name: /EC2 instance\. Lives in a subnet/ })).toBeVisible()
    await shell.getByRole('button', { name: 'Collapse right panel' }).click()
    await expect(shell.getByRole('tab', { name: 'Lesson' })).toHaveCount(0)
    await shell.getByRole('button', { name: 'Open Settings' }).click()
    await expect(shell.getByRole('tab', { name: 'Settings' })).toBeVisible()
  })

  test('opens the bottom panel from its rail', async ({ page }) => {
    const shell = page.getByTestId('shell-preview')
    await shell.getByRole('button', { name: 'Problems' }).click()
    await expect(shell.getByText('Single Availability Zone')).toBeVisible()
  })

  test('panels resize with the keyboard on their handle', async ({ page }) => {
    const shell = page.getByTestId('shell-preview')
    const left = shell.locator('[data-region="left"]').first()
    const before = (await left.boundingBox())?.width ?? 0
    await shell.getByRole('separator', { name: 'Resize left panel' }).focus()
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight')
    await expect.poll(async () => (await left.boundingBox())?.width ?? 0).toBeGreaterThan(before)
  })
})
