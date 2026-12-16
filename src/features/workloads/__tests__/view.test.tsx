import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { useShellStore } from '@/core/shell/shellStore'
import { useDesignStore } from '@/core/store/designStore'
import { asRecipe, readWorkloadsSafe, removeObject } from '@/modules/workloads'
import { add } from '@/modules/workloads/testing'
import { CLUSTER_VIEW_DIALOG } from '../ClusterViewDialog'
import { watchClusterNodes } from '../cleanup'
import contributions from '../contributions'
import {
  clusters,
  design,
  ECS,
  EKS,
  loadDesign,
  openView,
  paneText,
  typeInto,
  undoSteps,
  withWebApp,
  workloads,
} from './support'

const button = (name: string | RegExp) => screen.getByRole('button', { name })

describe('cluster view', () => {
  it('REQ-008.1 opens on the selected cluster with its namespace, nodes and pods', () => {
    openView(withWebApp())
    expect(screen.getByRole('dialog', { name: 'Inside prod-eks' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Namespace default' })).toBeInTheDocument()
    // The node group of the canvas has 2 nodes.
    const capacity = screen.getByTestId('capacity')
    expect(capacity).toHaveTextContent('general')
    expect(within(capacity).getAllByTestId('node')).toHaveLength(2)
    // The Deployment of the web app has 3 pods, each with a Service line to them.
    expect(screen.getAllByTestId('pod')).toHaveLength(3)
    expect(screen.getByRole('article', { name: 'Deployment web' })).toBeInTheDocument()
  })

  it('REQ-008.1 draws the Ingress rule, the Service line and the autoscaler link of the web app', () => {
    openView(withWebApp())
    const edges = [...document.querySelectorAll('[data-edge]')].map((e) =>
      e.getAttribute('data-edge'),
    )
    expect(edges).toContain('ing-web->svc-web:shop.example.com/')
    expect(edges).toContain('svc-web->dep-web')
    expect(edges).toContain('hpa-web->dep-web')
    // The same lines in words, for a screen reader.
    const words = screen.getByRole('list', { name: 'Connections' })
    expect(words).toHaveTextContent('Service web sends traffic to the pods of Deployment web')
    expect(words).toHaveTextContent('Autoscaler web scales Deployment web')
  })

  it('REQ-008.1 an empty cluster says where to start', () => {
    openView(clusters())
    expect(screen.getByText(/Nothing here yet. Add a Deployment to start./)).toBeInTheDocument()
  })

  it('REQ-008.1 follows the selection: a cluster, then another', () => {
    openView(clusters(), EKS)
    expect(screen.getByRole('dialog', { name: 'Inside prod-eks' })).toBeInTheDocument()
    act(() => useSelectionStore.getState().select({ nodeIds: [ECS] }))
    expect(screen.getByRole('dialog', { name: 'Inside prod-ecs' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add task definition' })).toBeInTheDocument()
  })

  it('REQ-008.1 without a cluster selected it asks for one', () => {
    openView(clusters(), 'ng')
    expect(screen.getByText('No cluster selected')).toBeInTheDocument()
  })

  it('REQ-008.4 the rules findings of the cluster are listed with their explanation', () => {
    const orphan = add(withWebApp(), EKS, 'service', {
      id: 'svc-orphan',
      name: 'orphan',
      selector: { app: 'wrong' },
      ports: [{ port: 80, targetPort: 80, protocol: 'TCP' }],
    })
    openView(orphan)
    const problems = screen.getByRole('region', { name: 'What the rules say about this cluster' })
    const block = problems.querySelector('[data-rule="wl.service.no-endpoints"]') as HTMLElement
    expect(block).not.toBeNull()
    expect(block).toHaveTextContent('Service "orphan" has no endpoints')
    expect(within(block).getByRole('button', { name: 'Open lesson' })).toBeInTheDocument()
    // And the card carries the warning.
    const card = screen.getByRole('article', { name: 'Service orphan' })
    expect(within(card).getByTestId('no-endpoints')).toBeInTheDocument()
  })

  it('REQ-008.2 deleting a Deployment is one undo step', async () => {
    const user = openView(withWebApp())
    const before = undoSteps()
    await user.click(button('Delete Deployment web'))
    expect(workloads().deployments).toHaveLength(0)
    expect(undoSteps()).toBe(before + 1)
    expect(screen.queryAllByTestId('pod')).toHaveLength(0)
  })

  it('REQ-008.2 a new namespace is added and new objects go into the namespace chosen', async () => {
    const user = openView(clusters())
    await user.click(button('New namespace'))
    await user.type(screen.getByRole('textbox', { name: 'Namespace name' }), 'staging')
    await user.click(button('Add namespace'))
    expect(workloads().namespaces).toEqual(['default', 'staging'])
    expect(screen.getByRole('region', { name: 'Namespace staging' })).toBeInTheDocument()
    await user.click(button('Add Deployment'))
    await typeInto(user, screen.getByRole('textbox', { name: 'Name' }), 'api')
    await user.click(button('Create Deployment'))
    expect(workloads().deployments[0]).toMatchObject({ name: 'api', namespace: 'staging' })
    expect(
      within(screen.getByRole('region', { name: 'Namespace staging' })).getAllByTestId('pod'),
    ).toHaveLength(3)
  })

  it('REQ-008.2 an invalid namespace name is refused with its reason', async () => {
    const user = openView(clusters())
    await user.click(button('New namespace'))
    await user.type(screen.getByRole('textbox', { name: 'Namespace name' }), 'Not_Valid')
    await user.click(button('Add namespace'))
    expect(screen.getByText(/must be a DNS label/)).toBeInTheDocument()
    expect(workloads().namespaces).toEqual(['default'])
  })

  it('REQ-008.2 removing a namespace asks first, then removes what is in it', async () => {
    const user = openView(clusters())
    await user.click(button('New namespace'))
    await user.type(screen.getByRole('textbox', { name: 'Namespace name' }), 'staging')
    await user.click(button('Add namespace'))
    await user.click(button('Remove namespace staging'))
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Remove namespace' }))
    expect(workloads().namespaces).toEqual(['default'])
  })

  it('REQ-008.8 the Manifests tab holds the whole cluster as one YAML file', async () => {
    const user = openView(withWebApp())
    await user.click(screen.getByRole('tab', { name: 'Manifests' }))
    const text = paneText()
    for (const kind of [
      'kind: Deployment',
      'kind: Service',
      'kind: Ingress',
      'kind: HorizontalPodAutoscaler',
    ])
      expect(text).toContain(kind)
    expect(text).toContain('---\n')
  })

  it('REQ-008.2 a form keeps its cluster when another node is selected, and a removed object cannot be re-created', async () => {
    const user = openView(withWebApp())
    await user.click(button('Edit Deployment web'))
    act(() => useSelectionStore.getState().select({ nodeIds: [ECS] }))
    expect(screen.getByRole('dialog', { name: 'Inside prod-eks' })).toBeInTheDocument()
    expect(screen.getByRole('form', { name: 'Edit Deployment' })).toBeInTheDocument()
    // Something (Undo, say) removes the Deployment while its form is open.
    act(() => {
      useDesignStore
        .getState()
        .commit(asRecipe((d) => removeObject(d, EKS, 'deployment', 'dep-web')))
    })
    expect(screen.getByText('This Deployment was removed')).toBeInTheDocument()
    expect(button('Save changes')).toBeDisabled()
    expect(workloads().deployments).toHaveLength(0)
  })

  it('REQ-008.2 a stored selector with an empty key does not break the Service form', async () => {
    const odd = withWebApp()
    const raw = JSON.parse(JSON.stringify(odd.extensions.workloads))
    raw.clusters[EKS].services[0].selector = { '': 'x', app: 'web' }
    const user = openView({ ...odd, extensions: { ...odd.extensions, workloads: raw } })
    await user.click(button('Edit Service web'))
    // Both rows are shown (the empty key included) and the form still works.
    expect(screen.getByRole('textbox', { name: 'label 2 key' })).toHaveValue('app')
    await user.click(button('Add label'))
    expect(screen.getByRole('textbox', { name: 'label 3 key' })).toBeInTheDocument()
  })

  it('REQ-008.2 two rows with one key are reported, not silently merged', async () => {
    const user = openView(clusters())
    await user.click(button('Add Deployment'))
    await user.click(button('Add label'))
    await user.type(screen.getByRole('textbox', { name: 'label 2 key' }), 'app')
    expect(screen.getByText(/key "app" is listed twice/)).toBeInTheDocument()
  })

  it('REQ-008.1 the "Open cluster view" button is enabled for a cluster and opens the view', async () => {
    loadDesign(clusters(), EKS)
    const Button = contributions.toolbar?.[0]?.component
    if (!Button) throw new Error('no toolbar button')
    render(<Button />)
    const open = screen.getByRole('button', { name: 'Open cluster view' })
    expect(open).toBeEnabled()
    await userEvent.setup().click(open)
    expect(useShellStore.getState().dialogs[CLUSTER_VIEW_DIALOG]).toBe(true)
    act(() => useSelectionStore.getState().select({ nodeIds: ['ng'] }))
    expect(open).toBeDisabled()
    act(() => useSelectionStore.getState().select({ nodeIds: [] }))
    expect(open).toBeDisabled()
  })
})

describe('deleting a cluster node', () => {
  /** What the canvas does: remove the node (and its children) in one commit. */
  const deleteNode = (id: string) =>
    useDesignStore.getState().commit((d) => {
      d.nodes = d.nodes.filter((n) => n.id !== id && n.parentId !== id)
    })
  const flush = () => act(async () => void (await Promise.resolve()))

  it('REQ-008.1 removes the cluster workloads without adding an undo step of its own', async () => {
    loadDesign(withWebApp())
    const stop = watchClusterNodes()
    try {
      const before = undoSteps()
      deleteNode(EKS)
      await flush()
      expect(Object.keys(readWorkloadsSafe(design()).clusters)).toEqual([])
      expect(undoSteps()).toBe(before + 1)
      // One undo brings back the node and its objects.
      useDesignStore.temporal.getState().undo()
      expect(design().nodes.some((n) => n.id === EKS)).toBe(true)
      expect(workloads().deployments.map((d) => d.name)).toEqual(['web'])
      // Redo lands on the cleaned design.
      useDesignStore.temporal.getState().redo()
      expect(Object.keys(readWorkloadsSafe(design()).clusters)).toEqual([])
    } finally {
      stop()
    }
  })

  it('REQ-008.1 leaves the other cluster alone, and a file opened with workloads for a missing node', async () => {
    const both = add(withWebApp(), ECS, 'taskDefinition', {
      id: 'td-1',
      family: 'api',
      image: 'nginx:1',
    })
    loadDesign(both)
    const stop = watchClusterNodes()
    try {
      deleteNode(ECS)
      await flush()
      expect(Object.keys(readWorkloadsSafe(design()).clusters)).toEqual([EKS])
      // A design loaded with workloads of a node that was never there is not touched.
      const orphan = withWebApp()
      orphan.nodes = orphan.nodes.filter((n) => n.id !== EKS)
      loadDesign(orphan)
      await flush()
      expect(Object.keys(readWorkloadsSafe(design()).clusters)).toEqual([EKS])
      // Same for a file with the same id as the design that was open (a re-open): `load` is not a delete.
      const reopened = withWebApp()
      loadDesign(reopened)
      loadDesign({
        ...reopened,
        nodes: reopened.nodes.filter((n) => n.id !== EKS && n.parentId !== EKS),
      })
      await flush()
      expect(Object.keys(readWorkloadsSafe(design()).clusters)).toEqual([EKS])
    } finally {
      stop()
    }
  })

  it('REQ-008.1 closes the view when its cluster is deleted', async () => {
    const stop = watchClusterNodes()
    try {
      openView(withWebApp())
      act(() => deleteNode(EKS))
      await flush()
      expect(await screen.findByText('No cluster selected')).toBeInTheDocument()
    } finally {
      stop()
    }
  })
})
