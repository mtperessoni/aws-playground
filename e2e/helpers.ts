import type { Page } from '@playwright/test'

/**
 * Open the app and close the first-visit template gallery, which covers the page on a fresh
 * profile (no autosave, no saved projects). Safe to call when the gallery does not appear.
 */
export async function openApp(page: Page, hash = ''): Promise<void> {
  await page.goto(`/${hash}`)
  await dismissGallery(page)
}

/** Close the first-visit template gallery if it is showing (also needed after a reload). */
export async function dismissGallery(page: Page): Promise<void> {
  const gallery = page.getByRole('dialog', { name: /template/i })
  try {
    await gallery.waitFor({ state: 'visible', timeout: 1500 })
    await page.keyboard.press('Escape')
    await gallery.waitFor({ state: 'hidden', timeout: 3000 })
  } catch {
    // no gallery on this visit
  }
}
