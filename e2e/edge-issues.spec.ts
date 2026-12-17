import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'

const AUTOSAVE_KEY = 'awsp:v1:autosave'

/**
 * Clients -> Route 53 -> an internet-facing ALB in public subnets -> one instance. The ALB has no
 * security group drawn, so the default group stops every request from the internet.
 */
const design = JSON.parse(
  readFileSync(new URL('./fixtures/blocked-alb.json', import.meta.url), 'utf8'),
) as object

const issueOn = (page: import('@playwright/test').Page, edgeId: string) =>
  page.locator(`[data-testid="edge-issue"][data-edge-id="${edgeId}"]`)

test.describe('REQ-003.21 why requests stop, on the edge', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(
      ([key, saved]) => {
        const now = new Date().toISOString()
        localStorage.setItem(
          key as string,
          JSON.stringify({
            format: 'aws-playground',
            formatVersion: 1,
            appVersion: '0',
            savedAt: now,
            design: saved,
          }),
        )
      },
      [AUTOSAVE_KEY, design] as const,
    )
    await page.goto('/')
    await page
      .getByRole('dialog', { name: 'Restore your last design?' })
      .getByRole('button', { name: 'Restore' })
      .click()
    await expect(page.locator('[data-testid="resource-node"][data-type="alb"]')).toBeVisible()
  })

  test('before a run, the blocked connection says where and why, and points at the cause', async ({
    page,
  }) => {
    const issue = issueOn(page, 'e-zone-alb')
    await expect(issue).toBeVisible()
    await expect(issue).toHaveAttribute('data-tone', 'warn')
    await expect(issue).toContainText('Blocked by the security group at web-alb')
    await expect(issue).toHaveAttribute('title', /no security group drawn/)
    // The connection that gets through has no issue.
    await expect(issueOn(page, 'e-clients-zone')).toHaveCount(0)

    await issue.click()
    await expect(page.locator('.react-flow__node[data-id="alb"]')).toHaveClass(/selected/)
  })

  test('during a run, the blocked hop of the run replaces the hint', async ({ page }) => {
    await page
      .getByRole('group', { name: 'Run' })
      .getByRole('button', { name: 'Run', exact: true })
      .click()
    const issue = issueOn(page, 'e-zone-alb')
    await expect(issue).toHaveAttribute('data-tone', 'fail', { timeout: 20_000 })
    await expect(issue).toContainText('Blocked by the security group')
    await expect(issue).toHaveAttribute('title', /no security group drawn/)
  })
})
