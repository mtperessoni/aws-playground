import '@/ui/__tests__/helpers'
import '@/core/bootstrap'
import { designBuilder } from '@/core/design/builder'
import type { Design } from '@/core/design/schema'
import { useOverlayStore } from '@/core/shell/overlayStore'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { useShellStore } from '@/core/shell/shellStore'
import { useDesignStore } from '@/core/store/designStore'

/** Load a design into the real stores and reset everything the inspector reads. */
export function load(design: Design, selectedNodeId?: string): void {
  useDesignStore.getState().load(design)
  useOverlayStore.getState().clear()
  useShellStore.setState({ openPanels: {}, lesson: null })
  useSelectionStore.setState({
    nodeIds: selectedNodeId ? [selectedNodeId] : [],
    edgeIds: [],
    focusNodeId: null,
  })
}

export const design = () => useDesignStore.getState().design
export const nodeOf = (id: string) => {
  const n = design().nodes.find((x) => x.id === id)
  if (!n) throw new Error(`no node ${id}`)
  return n
}
export const undoSteps = () => useDesignStore.temporal.getState().pastStates.length

/** region > vpc 10.0.0.0/16 > az-a > subnet 10.0.1.0/24, plus an empty route table and security group. */
export function networkDesign(): Design {
  const b = designBuilder('inspector')
  const region = b.node('region', { id: 'region', name: 'us-east-1' })
  const vpc = b.node('vpc', {
    id: 'vpc',
    parent: region,
    name: 'app-vpc',
    config: { cidr: '10.0.0.0/16' },
  })
  const az = b.node('az', { id: 'az-a', parent: vpc, name: 'us-east-1a', config: { zone: 'a' } })
  b.node('subnet', {
    id: 'subnet-a',
    parent: az,
    name: 'subnet-a',
    config: { cidr: '10.0.1.0/24' },
  })
  b.node('internet-gateway', { id: 'igw', parent: vpc, name: 'igw' })
  b.node('route-table', { id: 'rt', parent: vpc, name: 'routes' })
  b.node('security-group', { id: 'sg', parent: vpc, name: 'web-sg' })
  b.node('security-group', { id: 'sg-2', parent: vpc, name: 'db-sg' })
  return b.build()
}
