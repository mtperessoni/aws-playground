import AxeBuilder from '@axe-core/playwright'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { openApp } from './helpers'

/**
 * PRD-008 workload editor, driven through the real canvas (headless): a VPC with two AZs and an
 * EKS cluster is built by dragging from the palette; the cluster view and its forms do the rest.
 */

interface Pt {
  x: number
  y: number
}

const node = (page: Page, type: string): Locator =>
  page.locator(
    `[data-testid="resource-node"][data-type="${type}"], [data-testid="container-node"][data-type="${type}"]`,
  )

async function box(l: Locator) {
  const b = await l.boundingBox()
  if (!b) throw new Error('element has no box')
  return b
}

const at = (
  b: { x: number; y: number; width: number; height: number },
  fx: number,
  fy: number,
): Pt => ({
  x: b.x + b.width * fx,
  y: b.y + b.height * fy,
})

async function dragFromPalette(page: Page, id: string, to: Pt) {
  const item = page.locator(`[data-component="${id}"]`)
  await item.scrollIntoViewIfNeeded()
  const b = await box(item)
  await page.mouse.move(b.x + 30, b.y + b.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + 60, b.y + b.height / 2, { steps: 3 })
  await page.mouse.move(to.x, to.y, { steps: 10 })
  await page.mouse.up()
}

async function drop(page: Page, id: string, to: Pt, expectedCount: number) {
  await dragFromPalette(page, id, to)
  await expect(node(page, id)).toHaveCount(expectedCount)
}

/** Region > VPC > two AZs with a subnet each > an EKS cluster in the VPC with a node group. */
async function buildClusterScene(page: Page, type: 'eks-cluster' | 'ecs-cluster' = 'eks-cluster') {
  await openApp(page)
  const canvas = await box(page.getByTestId('canvas'))
  await drop(page, 'region', at(canvas, 0.5, 0.5), 1)
  const region = await box(node(page, 'region'))
  await drop(page, 'vpc', at(region, 0.5, 0.45), 1)
  const vpc = await box(node(page, 'vpc'))
  await drop(page, 'az', at(vpc, 0.25, 0.3), 1)
  await drop(page, 'az', at(vpc, 0.75, 0.3), 2)
  await drop(page, 'subnet', at(await box(node(page, 'az').first()), 0.5, 0.5), 1)
  await drop(page, 'subnet', at(await box(node(page, 'az').nth(1)), 0.5, 0.5), 2)
  const vpcNow = await box(node(page, 'vpc'))
  await drop(page, type, { x: vpcNow.x + vpcNow.width * 0.5, y: vpcNow.y + vpcNow.height - 30 }, 1)
  if (type === 'ecs-cluster') return
  // A node group goes into the selected cluster: select it, then press Enter on the palette item.
  await selectCluster(page)
  const item = page.locator('[data-component="eks-node-group"]')
  await item.scrollIntoViewIfNeeded()
  await item.focus()
  await page.keyboard.press('Enter')
  await expect(node(page, 'eks-node-group')).toHaveCount(1)
}

const view = (page: Page) => page.getByRole('dialog', { name: /^Inside / })
const edit = (page: Page) => page.getByRole('group', { name: 'Edit' })

async function selectCluster(page: Page, type = 'eks-cluster') {
  const b = await box(node(page, type))
  // The empty bottom strip of the container: a click that selects the cluster, not a child.
  await page.mouse.click(b.x + b.width / 2, b.y + b.height - 8)
}

async function openClusterView(page: Page, type = 'eks-cluster') {
  await selectCluster(page, type)
  await edit(page).getByRole('button', { name: 'Open cluster view' }).click()
  await expect(view(page)).toBeVisible()
}

async function seriousViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    // Only the cluster view is checked: the canvas handles (aria-prohibited-attr) and the toast close
    // buttons (target-size) belong to other owners and are reported in the hand-back.
    .include('[role="dialog"]')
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

test.describe('workload editor (PRD-008)', () => {
  // The scene is built through the UI (about 20 drags), so a test needs more than the default 30 s.
  test.setTimeout(150_000)

  test('REQ-008.1 .2 .3 .4 .8 .10 forms create a Deployment and a Service inside the cluster', async ({
    page,
  }) => {
    await buildClusterScene(page)

    // The button needs a cluster to be selected.
    const canvasBox = await box(page.getByTestId('canvas'))
    await page.mouse.click(canvasBox.x + 40, canvasBox.y + 40)
    await expect(edit(page).getByRole('button', { name: 'Open cluster view' })).toBeDisabled()

    // REQ-008.1: namespace default and the nodes of the node group.
    await openClusterView(page)
    const dialog = view(page)
    await expect(dialog.getByRole('region', { name: 'Namespace default' })).toBeVisible()
    await expect(dialog.getByTestId('node')).toHaveCount(2)

    // REQ-008.2 and .8: the Deployment form with its YAML beside it.
    await dialog.getByRole('button', { name: 'Add Deployment' }).click()
    const yaml = dialog.getByTestId('manifest-text')
    await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('web')
    await expect(yaml).toContainText('replicas: 3')
    await dialog.getByRole('spinbutton', { name: 'Replicas', exact: true }).fill('2')
    await expect(yaml).toContainText('replicas: 2')
    await dialog.getByRole('spinbutton', { name: 'Replicas', exact: true }).fill('4')
    await expect(yaml).toContainText('replicas: 4')
    await expect(yaml).toContainText('image: nginx:1.27')
    await dialog.getByRole('button', { name: 'Create Deployment' }).click()
    await expect(dialog.getByTestId('pod')).toHaveCount(4)

    // REQ-008.3: a Service whose selector is picked from the labels of the Deployment.
    await dialog.getByRole('button', { name: 'Add Service' }).click()
    // REQ-008.10: the info button opens the Service lesson beside the canvas.
    await dialog.getByRole('button', { name: 'Open the Service lesson' }).click()
    await expect(
      page.getByTestId('lessons-panel').getByRole('heading', { level: 2 }).first(),
    ).toContainText(/service/i)
    await expect(dialog.getByRole('button', { name: /app=web/, pressed: true })).toBeVisible()
    await dialog.getByRole('button', { name: 'Create Service' }).click()
    await expect(
      dialog.locator(`path[data-edge$="->${await podsAnchorDeployment(dialog)}"]`),
    ).toHaveCount(1)
    await expect(dialog.getByTestId('endpoints')).toContainText('4 of 4 pods ready')

    // Change the replicas of the existing Deployment: pods and YAML follow.
    await dialog.getByRole('button', { name: 'Edit Deployment web' }).click()
    await dialog.getByRole('spinbutton', { name: 'Replicas', exact: true }).fill('6')
    await expect(dialog.getByTestId('manifest-text')).toContainText('replicas: 6')
    await dialog.getByRole('button', { name: 'Save changes' }).click()
    await expect(dialog.getByTestId('pod')).toHaveCount(6)

    // REQ-008.4: a selector that matches nothing is warned about.
    await dialog.getByRole('button', { name: 'Add Service' }).click()
    await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('orphan')
    await dialog.getByRole('button', { name: /app=web/ }).click()
    await dialog.getByRole('button', { name: 'Add label' }).click()
    await dialog.getByRole('textbox', { name: 'label 1 key', exact: true }).fill('app')
    await dialog.getByRole('textbox', { name: 'label 1 value', exact: true }).fill('wrong')
    await expect(dialog.getByText(/has no endpoints/).first()).toBeVisible()
    await dialog.getByRole('button', { name: 'Create Service' }).click()
    await expect(dialog.getByTestId('no-endpoints')).toContainText('app=wrong')
  })

  test('REQ-008.5 .6 an Ingress rule and an autoscaler are drawn and linked', async ({ page }) => {
    await buildClusterScene(page)
    await openClusterView(page)
    const dialog = view(page)
    await dialog.getByRole('button', { name: 'Add Deployment' }).click()
    await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('api')
    await dialog.getByRole('button', { name: 'Create Deployment' }).click()
    await dialog.getByRole('button', { name: 'Add Service' }).click()
    await dialog.getByRole('button', { name: 'Create Service' }).click()

    await dialog.getByRole('button', { name: 'Add Ingress' }).click()
    await dialog.getByRole('textbox', { name: 'Rule 1 path 1', exact: true }).fill('/api')
    await expect(dialog.getByTestId('manifest-text')).toContainText('path: /api')
    await dialog.getByRole('button', { name: 'Create Ingress' }).click()
    await expect(dialog.getByTestId('ingress-rule')).toContainText('/api → api:80')
    await expect(dialog.locator('path[data-edge^="ing_"]')).toHaveCount(1)

    await dialog.getByRole('button', { name: 'Add HPA' }).click()
    await expect(dialog.getByTestId('manifest-text')).toContainText('averageUtilization: 70')
    await dialog.getByRole('button', { name: 'Create HorizontalPodAutoscaler' }).click()
    await expect(dialog.locator('path[data-edge^="hpa_"]')).toHaveCount(1)
    await expect(dialog.getByText('2 to 10 pods at 70% CPU')).toBeVisible()
  })

  test('REQ-008.1 deleting the cluster node removes its workloads and undo brings them back', async ({
    page,
  }) => {
    await buildClusterScene(page)
    await openClusterView(page)
    const dialog = view(page)
    await dialog.getByRole('button', { name: 'Add Deployment' }).click()
    await dialog.getByRole('button', { name: 'Create Deployment' }).click()
    await expect(dialog.getByTestId('pod')).toHaveCount(3)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)

    await selectCluster(page)
    await page.keyboard.press('Delete')
    const confirm = page.getByRole('alertdialog')
    if (await confirm.isVisible().catch(() => false))
      await confirm.getByRole('button', { name: 'Delete' }).click()
    await expect(node(page, 'eks-cluster')).toHaveCount(0)

    await edit(page).getByRole('button', { name: 'Undo' }).click()
    await expect(node(page, 'eks-cluster')).toHaveCount(1)
    await openClusterView(page)
    await expect(view(page).getByTestId('pod')).toHaveCount(3)
  })

  test('REQ-008.9 an ECS task definition and service are created, tasks drawn and the JSON shown', async ({
    page,
  }) => {
    await buildClusterScene(page, 'ecs-cluster')
    await openClusterView(page, 'ecs-cluster')
    const dialog = view(page)
    await dialog.getByRole('button', { name: 'Add task definition' }).click()
    await dialog.getByRole('textbox', { name: 'Family', exact: true }).fill('orders')
    await expect(dialog.getByTestId('manifest-text')).toContainText('"family": "orders"')
    await dialog.getByRole('button', { name: 'Create task definition' }).click()
    await dialog.getByRole('button', { name: 'Add ECS service' }).click()
    await dialog.getByRole('spinbutton', { name: 'Desired count', exact: true }).fill('3')
    await expect(dialog.getByTestId('manifest-text')).toContainText('"desiredCount": 3')
    await dialog.getByRole('button', { name: 'Create ECS service' }).click()
    await expect(dialog.getByTestId('task')).toHaveCount(3)
    await dialog.getByRole('tab', { name: 'Manifests' }).click()
    await expect(
      dialog.getByRole('region', { name: 'Task definition orders (JSON)', exact: true }),
    ).toContainText('"requiresCompatibilities"')
  })

  for (const theme of ['light', 'dark'] as const) {
    test(`REQ-008.1 .8 the cluster view and a form have no serious or critical axe violations (${theme})`, async ({
      page,
    }) => {
      await buildClusterScene(page)
      if (theme === 'dark') {
        await page.getByRole('radio', { name: 'Dark theme' }).click()
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
      }
      await openClusterView(page)
      const dialog = view(page)
      await dialog.getByRole('button', { name: 'Add Deployment' }).click()
      await dialog.getByRole('button', { name: 'Create Deployment' }).click()
      await dialog.getByRole('button', { name: 'Add Service' }).click()
      await dialog.getByRole('button', { name: 'Create Service' }).click()
      await dialog.getByRole('button', { name: 'Add Ingress' }).click()
      await dialog.getByRole('button', { name: 'Create Ingress' }).click()
      await dialog.getByRole('button', { name: 'Add HPA' }).click()
      await dialog.getByRole('button', { name: 'Create HorizontalPodAutoscaler' }).click()
      await expect(dialog.getByTestId('pod')).toHaveCount(3)
      expect(await seriousViolations(page)).toEqual([])

      await dialog.getByRole('tab', { name: 'Manifests' }).click()
      await expect(dialog.getByTestId('manifest-text')).toContainText('kind: Deployment')
      expect(await seriousViolations(page)).toEqual([])
      await dialog.getByRole('tab', { name: 'Cluster' }).click()

      await dialog.getByRole('button', { name: 'Edit Deployment web' }).click()
      await dialog.getByRole('switch', { name: /Readiness probe/ }).click()
      await expect(dialog.getByTestId('manifest-text')).toContainText('readinessProbe:')
      expect(await seriousViolations(page)).toEqual([])
    })
  }
})

/** The id of the first Deployment drawn in the view (from the anchor of its pods). */
async function podsAnchorDeployment(dialog: Locator): Promise<string> {
  const anchor = await dialog.locator('[data-anchor^="pods:"]').first().getAttribute('data-anchor')
  return (anchor ?? '').replace('pods:', '')
}
