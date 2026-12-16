import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { dismissGallery, openApp } from './helpers'

/**
 * Save, open, export, the project library and autosave (REQ-001.11, REQ-001.13). The canvas is a
 * different feature, so designs come in through the file chooser, exactly as a learner's file would.
 */

const AUTOSAVE_KEY = 'awsp:v1:autosave'

// Dialogs animate in; axe must not sample a half-transparent frame.
test.use({ reducedMotion: 'reduce' })

function designFileText(
  name: string,
  withViolation = true,
  updatedAt = '2026-12-16T10:00:00.000Z',
): string {
  const node = (id: string, type: string, parentId: string | null) => ({
    id,
    type,
    parentId,
    position: { x: 24, y: 24 },
    name: id,
    config: {},
  })
  return JSON.stringify(
    {
      format: 'aws-playground',
      formatVersion: 1,
      appVersion: '0.1.0',
      savedAt: '2026-12-16T10:00:00.000Z',
      design: {
        id: `design_${name.replace(/\W+/g, '')}`,
        name,
        createdAt: '2026-12-16T10:00:00.000Z',
        updatedAt,
        // An EC2 instance placed straight in a region: AWS rejects it, the file must still open.
        nodes: [
          node('region-1', 'region', null),
          node('web-1', 'ec2', withViolation ? 'region-1' : null),
        ],
        edges: [],
        extensions: {},
      },
    },
    null,
    2,
  )
}

const fileGroup = (page: Page) => page.getByRole('group', { name: 'File' })
const projectButton = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name: new RegExp(`^Project name: ${name}`) })

async function chooseFile(page: Page, button: Locator, name: string, text: string) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()])
  await chooser.setFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) })
}

async function openDesign(page: Page, name: string, withViolation = true, updatedAt?: string) {
  await chooseFile(
    page,
    fileGroup(page).getByRole('button', { name: 'Open file…' }),
    `${name}.awsplayground.json`,
    designFileText(name, withViolation, updatedAt),
  )
  await expect(projectButton(page, name)).toBeVisible()
}

/** Drop a file on the window, the way the browser would (drag events carry a DataTransfer). */
async function dropFile(page: Page, text: string, name: string) {
  const dataTransfer = await page.evaluateHandle(
    ({ text, name }) => {
      const dt = new DataTransfer()
      dt.items.add(new File([text], name, { type: 'application/json' }))
      return dt
    },
    { text, name },
  )
  await page.dispatchEvent('body', 'dragenter', { dataTransfer })
  await page.dispatchEvent('body', 'dragover', { dataTransfer })
  await page.dispatchEvent('body', 'drop', { dataTransfer })
}

/** Open the library, save the current design to it and close it again. */
async function projectsSave(page: Page) {
  await fileGroup(page).getByRole('button', { name: 'Projects' }).click()
  const dialog = page.getByRole('dialog', { name: 'Project library' })
  await dialog.getByRole('button', { name: 'Save current to library' }).click()
  await expect(dialog.getByRole('row').nth(1)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
}

async function seriousViolations(page: Page, include: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .include(include)
    .analyze()
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({ id: v.id, nodes: v.nodes.slice(0, 3).map((n) => n.target.join(' ')) }))
}

async function renameTo(page: Page, name: string) {
  await page.getByRole('button', { name: /^Project name:/ }).click()
  const input = page.getByRole('textbox', { name: 'Project name' })
  await input.fill(name)
  await input.press('Enter')
  await expect(projectButton(page, name)).toBeVisible()
}

test.beforeEach(async ({ page }) => {
  await openApp(page)
  await expect(fileGroup(page)).toBeVisible()
})

test.describe('REQ-001.11 save and open', () => {
  test('Save downloads a versioned file that opens back, violations and all', async ({ page }) => {
    await openDesign(page, 'Prod VPC')
    // A file with a misplaced EC2 opens, and says how many problems it has.
    await expect(page.getByText(/Opened with \d+ problems? — see the Problems panel/)).toBeVisible()
    await expect(page.getByText('Unsaved changes')).toHaveCount(0)

    await renameTo(page, 'Saved copy')
    await expect(page.getByText('Unsaved changes')).toBeVisible()

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      fileGroup(page).getByRole('button', { name: 'Save' }).click(),
    ])
    expect(download.suggestedFilename()).toBe('saved-copy.awsplayground.json')
    const path = await download.path()
    const saved = JSON.parse(readFileSync(path, 'utf8'))
    expect(saved).toMatchObject({ format: 'aws-playground', formatVersion: 1 })
    expect(saved.design.name).toBe('Saved copy')
    expect(saved.design.nodes.map((n: { id: string }) => n.id)).toEqual(['region-1', 'web-1'])
    await expect(page.getByText('Unsaved changes')).toHaveCount(0)

    // Start over, then open the file we just saved.
    await fileGroup(page).getByRole('button', { name: 'New design' }).click()
    await expect(projectButton(page, 'Untitled design')).toBeVisible()
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      fileGroup(page).getByRole('button', { name: 'Open file…' }).click(),
    ])
    await chooser.setFiles(path)
    await expect(projectButton(page, 'Saved copy')).toBeVisible()
    await expect(page.getByText(/Opened with \d+ problems?/).first()).toBeVisible()
  })

  test('Ctrl+S saves the file instead of the browser page', async ({ page }) => {
    await openDesign(page, 'Shortcut', false)
    await renameTo(page, 'Shortcut two')
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.keyboard.press('Control+s'),
    ])
    expect(download.suggestedFilename()).toBe('shortcut-two.awsplayground.json')
  })

  test('the Export menu offers the file download', async ({ page }) => {
    await openDesign(page, 'Export me', false)
    await fileGroup(page).getByRole('button', { name: 'Export' }).click()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('menuitem', { name: 'Download design file (.json)' }).click(),
    ])
    expect(download.suggestedFilename()).toBe('export-me.awsplayground.json')
  })

  test('a corrupted file shows a specific reason and leaves the design alone', async ({ page }) => {
    await openDesign(page, 'Keep me', false)
    await chooseFile(
      page,
      fileGroup(page).getByRole('button', { name: 'Open file…' }),
      'broken.json',
      '{ not json',
    )
    const dialog = page.getByRole('dialog', { name: 'This file is not valid JSON' })
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('broken.json')
    await expect(dialog).toContainText('Your current design was not changed.')
    expect(await seriousViolations(page, '[role=dialog]')).toEqual([])
    await dialog.getByRole('button', { name: 'Close' }).first().click()
    await expect(dialog).toBeHidden()
    await expect(projectButton(page, 'Keep me')).toBeVisible()

    // A file that is JSON but whose design points at things that do not exist.
    const broken = JSON.parse(designFileText('Dangling', false))
    broken.design.edges = [
      { id: 'e1', source: 'web-1', target: 'ghost', type: 'traffic', config: {} },
    ]
    await chooseFile(
      page,
      fileGroup(page).getByRole('button', { name: 'Open file…' }),
      'dangling.json',
      JSON.stringify(broken),
    )
    const refs = page.getByRole('dialog', { name: 'The design in this file has broken references' })
    await expect(refs).toBeVisible()
    await expect(refs).toContainText('points to a node that does not exist')
  })

  test('dropping a file on the window offers Open and Add to library', async ({ page }) => {
    const drop = async (text: string, name: string) => {
      const dataTransfer = await page.evaluateHandle(
        ({ text, name }) => {
          const dt = new DataTransfer()
          dt.items.add(new File([text], name, { type: 'application/json' }))
          return dt
        },
        { text, name },
      )
      await page.dispatchEvent('body', 'dragenter', { dataTransfer })
      await expect(page.getByText('Drop a design file to open it')).toBeVisible()
      await page.dispatchEvent('body', 'dragover', { dataTransfer })
      await page.dispatchEvent('body', 'drop', { dataTransfer })
    }

    await drop(designFileText('Dropped one', false), 'dropped.awsplayground.json')
    const dialog = page.getByRole('dialog', { name: 'Open Dropped one?' })
    await expect(dialog).toBeVisible()
    expect(await seriousViolations(page, '[role=dialog]')).toEqual([])
    await dialog.getByRole('button', { name: 'Add to library' }).click()
    await expect(projectButton(page, 'Untitled design')).toBeVisible()
    await fileGroup(page).getByRole('button', { name: 'Projects' }).click()
    await expect(page.getByRole('row', { name: /Dropped one/ })).toBeVisible()
    await page.keyboard.press('Escape')

    await drop(designFileText('Dropped two', false), 'two.awsplayground.json')
    await page
      .getByRole('dialog', { name: 'Open Dropped two?' })
      .getByRole('button', { name: 'Open', exact: true })
      .click()
    await expect(projectButton(page, 'Dropped two')).toBeVisible()
  })

  test('asks before unsaved changes are replaced', async ({ page }) => {
    await openDesign(page, 'Precious', false)
    await renameTo(page, 'Precious edited')
    await fileGroup(page).getByRole('button', { name: 'New design' }).click()
    const dialog = page.getByRole('dialog', { name: 'Discard unsaved changes?' })
    await expect(dialog).toBeVisible()
    expect(await seriousViolations(page, '[role=dialog]')).toEqual([])
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(projectButton(page, 'Precious edited')).toBeVisible()

    await fileGroup(page).getByRole('button', { name: 'New design' }).click()
    await page.getByRole('button', { name: 'Discard changes' }).click()
    await expect(projectButton(page, 'Untitled design')).toBeVisible()
  })
})

test.describe('REQ-001.13 autosave and restore', () => {
  const waitForAutosave = (page: Page, name: string) =>
    expect
      .poll(() =>
        page.evaluate(
          ([key, wanted]) =>
            JSON.parse(localStorage.getItem(key as string) ?? 'null')?.design?.name === wanted,
          [AUTOSAVE_KEY, name],
        ),
      )
      .toBe(true)

  test('reload offers to restore the last design, and Restore brings it back', async ({ page }) => {
    await openDesign(page, 'Before reload')
    await waitForAutosave(page, 'Before reload')

    await page.reload()
    const dialog = page.getByRole('dialog', { name: 'Restore your last design?' })
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('Before reload')
    await expect(dialog).toContainText('Components')
    expect(await seriousViolations(page, '[role=dialog]')).toEqual([])

    // Esc does not decide; the choice is explicit.
    await page.keyboard.press('Escape')
    await expect(dialog).toBeVisible()

    await dialog.getByRole('button', { name: 'Restore' }).click()
    await expect(dialog).toBeHidden()
    await expect(projectButton(page, 'Before reload')).toBeVisible()
  })

  test('Start fresh discards the old copy, so the next visit does not ask again', async ({
    page,
  }) => {
    await openDesign(page, 'Old work', false)
    await waitForAutosave(page, 'Old work')
    await page.reload()
    await page
      .getByRole('dialog', { name: 'Restore your last design?' })
      .getByRole('button', { name: 'Start fresh' })
      .click()
    await expect(projectButton(page, 'Untitled design')).toBeVisible()
    await page.reload()
    await dismissGallery(page)
    await expect(fileGroup(page)).toBeVisible()
    await expect(page.getByRole('dialog', { name: 'Restore your last design?' })).toHaveCount(0)
  })

  test('the prompt says when the copy was written, and a file dropped meanwhile is ignored', async ({
    page,
  }) => {
    await openDesign(page, 'Before drop', false)
    await waitForAutosave(page, 'Before drop')
    await page.reload()
    const dialog = page.getByRole('dialog', { name: 'Restore your last design?' })
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('Saved in this browser')

    await dropFile(page, designFileText('Dropped over prompt', false), 'over.awsplayground.json')
    await expect(page.getByRole('dialog', { name: /^Open Dropped over prompt/ })).toHaveCount(0)
    await expect(page.getByText('Drop a design file to open it')).toHaveCount(0)
    await expect(dialog).toBeVisible()

    await dialog.getByRole('button', { name: 'Restore' }).click()
    await expect(projectButton(page, 'Before drop')).toBeVisible()
    // Autosave works again after the answer.
    await renameTo(page, 'After restore')
    await waitForAutosave(page, 'After restore')
  })

  test("Start fresh in a second tab keeps the first tab's newer autosave", async ({
    page,
    context,
  }) => {
    await openDesign(page, 'Tab one', false)
    await waitForAutosave(page, 'Tab one')

    const second = await context.newPage()
    await second.goto('/')
    const prompt = second.getByRole('dialog', { name: 'Restore your last design?' })
    await expect(prompt).toBeVisible()

    // The first tab keeps working after the second tab's prompt appeared.
    await renameTo(page, 'Tab one newer')
    await waitForAutosave(page, 'Tab one newer')

    await prompt.getByRole('button', { name: 'Start fresh' }).click()
    await expect(prompt).toBeHidden()
    expect(
      await page.evaluate(
        (key) => JSON.parse(localStorage.getItem(key) ?? 'null')?.design?.name,
        AUTOSAVE_KEY,
      ),
    ).toBe('Tab one newer')
    await second.close()
  })

  test('a full browser store shows one notice and keeps working', async ({ page }) => {
    await page.addInitScript(() => {
      const original = Storage.prototype.setItem
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key.startsWith('awsp:')) throw new DOMException('full', 'QuotaExceededError')
        return original.call(this, key, value)
      }
    })
    await openApp(page)
    await openDesign(page, 'Too big', false)
    await expect(page.getByText(/Autosave paused: browser storage is full/)).toBeVisible()
    await renameTo(page, 'Still editable')
    await expect(page.getByText(/Autosave paused/)).toHaveCount(1)
  })
})

test.describe('REQ-001.11 project library', () => {
  test('save to library, then duplicate, rename, open and delete', async ({ page }) => {
    await openDesign(page, 'Alpha', false)
    await fileGroup(page).getByRole('button', { name: 'Projects' }).click()
    const dialog = page.getByRole('dialog', { name: 'Project library' })
    await expect(dialog.getByText('No saved projects yet')).toBeVisible()

    await dialog.getByRole('button', { name: 'Save current to library' }).click()
    const alpha = dialog.getByRole('row', { name: /Alpha/ })
    await expect(alpha).toBeVisible()
    await expect(alpha).toContainText('Current')
    await expect(alpha.getByRole('cell').nth(2)).toHaveText('2')
    expect(await seriousViolations(page, '[role=dialog]')).toEqual([])

    await dialog.getByRole('button', { name: 'Duplicate Alpha' }).click()
    await expect(dialog.getByRole('row', { name: /Alpha \(copy\)/ })).toBeVisible()

    await dialog.getByRole('button', { name: 'Rename Alpha (copy)' }).click()
    const rename = page.getByRole('dialog', { name: 'Rename project' })
    await rename.getByRole('textbox', { name: 'Project name' }).fill('Beta')
    await rename.getByRole('button', { name: 'Rename' }).click()
    await expect(dialog.getByRole('row', { name: /Beta/ })).toBeVisible()

    await dialog.getByRole('button', { name: 'Delete Beta' }).click()
    const confirm = page.getByRole('alertdialog')
    expect(await seriousViolations(page, '[role=alertdialog]')).toEqual([])
    await confirm.getByRole('button', { name: 'Delete project' }).click()
    await expect(dialog.getByRole('row', { name: /Beta/ })).toHaveCount(0)

    // Survives a reload (the library is in localStorage), and opens from the dialog.
    await page.keyboard.press('Escape')
    await fileGroup(page).getByRole('button', { name: 'New design' }).click()
    await expect(projectButton(page, 'Untitled design')).toBeVisible()
    await page.reload()
    // The blank design replaced the autosave, so there is nothing to restore; the library persists.
    await expect(fileGroup(page)).toBeVisible()
    await expect(page.getByRole('dialog', { name: 'Restore your last design?' })).toHaveCount(0)
    await fileGroup(page).getByRole('button', { name: 'Projects' }).click()
    await page
      .getByRole('dialog', { name: 'Project library' })
      .getByRole('button', { name: 'Open Alpha' })
      .click()
    await expect(projectButton(page, 'Alpha')).toBeVisible()
    await expect(page.getByRole('dialog', { name: 'Project library' })).toHaveCount(0)
  })

  test('saving an older file over a newer library copy asks first', async ({ page }) => {
    const projects = () => fileGroup(page).getByRole('button', { name: 'Projects' })
    // The newer copy goes into the library.
    await openDesign(page, 'Atlas', false, '2026-12-20T10:00:00.000Z')
    await projects().click()
    const dialog = page.getByRole('dialog', { name: 'Project library' })
    await dialog.getByRole('button', { name: 'Save current to library' }).click()
    await expect(dialog.getByRole('row', { name: /Atlas/ })).toBeVisible()
    await page.keyboard.press('Escape')

    // An older file of the same project (same id), then Save to library.
    await openDesign(page, 'Atlas', false, '2026-12-01T10:00:00.000Z')
    await projects().click()
    await dialog.getByRole('button', { name: 'Save current to library' }).click()
    const confirm = page.getByRole('alertdialog', { name: 'Replace the newer library copy?' })
    await expect(confirm).toBeVisible()
    await expect(confirm).toContainText('Library copy')
    await expect(confirm).toContainText('This design')
    await expect(confirm).toContainText('Dec 20, 2026')
    await expect(confirm).toContainText('Dec 1, 2026')
    expect(await seriousViolations(page, '[role=alertdialog]')).toEqual([])

    // Cancel leaves the library alone.
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await expect(confirm).toBeHidden()
    await expect(dialog.getByRole('row')).toHaveCount(2)

    // Save as a new project keeps both.
    await dialog.getByRole('button', { name: 'Save current to library' }).click()
    await confirm.getByRole('button', { name: 'Save as a new project' }).click()
    await expect(confirm).toBeHidden()
    await expect(dialog.getByRole('row', { name: /Atlas \(copy\)/ })).toBeVisible()
    await expect(dialog.getByRole('row')).toHaveCount(3)
    await page.keyboard.press('Escape')
    await expect(projectButton(page, 'Atlas \\(copy\\)')).toBeVisible()
  })

  test('a corrupt library index does not hide the saved projects', async ({ page }) => {
    await openDesign(page, 'Survivor', false)
    await projectsSave(page)
    await page.evaluate(() => localStorage.setItem('awsp:v1:index', '{broken'))
    await fileGroup(page).getByRole('button', { name: 'Projects' }).click()
    const dialog = page.getByRole('dialog', { name: 'Project library' })
    await expect(dialog.getByRole('row', { name: /Survivor/ })).toBeVisible()
  })

  test('a full browser says so and points to a file export', async ({ page }) => {
    await page.addInitScript(() => {
      const original = Storage.prototype.setItem
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key.startsWith('awsp:')) throw new DOMException('full', 'QuotaExceededError')
        return original.call(this, key, value)
      }
    })
    await openApp(page)
    await openDesign(page, 'Large', false)
    await fileGroup(page).getByRole('button', { name: 'Projects' }).click()
    const dialog = page.getByRole('dialog', { name: 'Project library' })
    await dialog.getByRole('button', { name: 'Save current to library' }).click()
    const alert = dialog.getByRole('alert')
    await expect(alert).toContainText('Browser storage is full')
    await expect(alert).toContainText('Download the design as a file')
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      alert.getByRole('button', { name: 'Download design file' }).click(),
    ])
    expect(download.suggestedFilename()).toBe('large.awsplayground.json')
  })
})
