import '@/ui/__tests__/helpers'
import '@/core/bootstrap'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { designBuilder } from '@/core/design/builder'
import type { Design } from '@/core/design/schema'
import { useOverlayStore } from '@/core/shell/overlayStore'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { useShellStore } from '@/core/shell/shellStore'
import { useDesignStore } from '@/core/store/designStore'
import { clusterWorkloads } from '@/modules/workloads'
import { add, webApp } from '@/modules/workloads/testing'
import { CLUSTER_VIEW_DIALOG, ClusterViewDialog } from '../ClusterViewDialog'

export const EKS = 'eks'
export const ECS = 'ecs'

/** An EKS cluster with a node group of 2 nodes and an ECS cluster, on a bare canvas. */
export function clusters(): Design {
  const b = designBuilder('workloads ui')
  const eks = b.node('eks-cluster', { id: EKS, name: 'prod-eks' })
  b.node('eks-node-group', { id: 'ng', parent: eks, name: 'general', config: { desiredSize: 2 } })
  b.node('ecs-cluster', { id: ECS, name: 'prod-ecs' })
  return b.build()
}

/** The same with the usual web app (Deployment, Service, Ingress, HPA) in the EKS cluster. */
export function withWebApp(): Design {
  return webApp(clusters(), EKS)
}

export function loadDesign(design: Design, selected: string | undefined = EKS): void {
  useDesignStore.getState().load(design)
  useOverlayStore.getState().clear()
  useShellStore.setState({ openPanels: {}, lesson: null, dialogs: {} })
  useSelectionStore.setState({
    nodeIds: selected ? [selected] : [],
    edgeIds: [],
    focusNodeId: null,
  })
}

/** Load a design, select a cluster and open the cluster view over it. */
export function openView(design: Design, selected: string = EKS) {
  loadDesign(design, selected)
  useShellStore.setState({ dialogs: { [CLUSTER_VIEW_DIALOG]: true } })
  const user = userEvent.setup()
  render(<ClusterViewDialog />)
  return user
}

export const design = () => useDesignStore.getState().design
export const undoSteps = () => useDesignStore.temporal.getState().pastStates.length
export const workloads = (id: string = EKS) => clusterWorkloads(design(), id)
export const paneText = () => screen.getByTestId('manifest-text').textContent ?? ''

/** A pick from a Radix Select: open it with the keyboard, click the option. */
export async function pick(
  user: ReturnType<typeof userEvent.setup>,
  name: string | RegExp,
  option: string,
) {
  const trigger = screen.getByRole('combobox', { name })
  trigger.focus()
  await user.keyboard('{Enter}')
  await user.click(await screen.findByRole('option', { name: option }))
}

/** Replace the text of a number or text box, one keystroke at a time. */
export async function typeInto(
  user: ReturnType<typeof userEvent.setup>,
  box: HTMLElement,
  text: string,
) {
  await user.clear(box)
  if (text !== '') await user.type(box, text)
}

export { act, add }
