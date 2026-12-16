import type { Page } from '@playwright/test'

/**
 * Open the app and close the first-visit template gallery, which covers the page on a fresh
 * profile (no autosave, no saved projects). Safe to call when the gallery does not appear.
 */
export async function openApp(page: Page, hash = ''): Promise<void> {
  await page.goto(`/${hash}`)
  await dismissGallery(page)
}

/**
 * Close the first-visit template gallery if it is showing (also needed after a reload).
 *
 * Waiting for it to appear is allowed to time out (a visit with an autosave shows no gallery), but
 * once it is visible it MUST close: a gallery that stays open fails the test here, not somewhere
 * unrelated.
 */
export async function dismissGallery(page: Page): Promise<void> {
  const gallery = page.getByRole('dialog', { name: /template/i })
  const appeared = await gallery
    .waitFor({ state: 'visible', timeout: 4000 })
    .then(() => true)
    .catch(() => false)
  if (!appeared) return
  await page.keyboard.press('Escape')
  await gallery.waitFor({ state: 'hidden', timeout: 5000 })
}
