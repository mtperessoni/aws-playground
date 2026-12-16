import '@/ui/__tests__/helpers'
import '@/core/bootstrap'
import { createDesign } from '@/core/design/design'
import type { Design, DesignNode } from '@/core/design/schema'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { useShellStore } from '@/core/shell/shellStore'
import { useDesignStore } from '@/core/store/designStore'
import haWeb from '@/modules/templates/designs/ha-web'

export const haWebDesign = (): Design => haWeb.build()

function node(id: string, type: string, parentId: string | null = null): DesignNode {
  return { id, type, parentId, position: { x: 20, y: 20 }, name: id, config: {} }
}

/** An EC2 instance placed straight in a Region: AWS refuses it (REQ-010.4). */
export function misplacedEc2Design(): Design {
  return {
    ...createDesign('Misplaced'),
    nodes: [node('r', 'region'), node('web-1', 'ec2', 'r')],
    edges: [],
  }
}

/** Load a design into the real stores and reset everything the Terraform feature reads. */
export function load(design: Design, selectedNodeId?: string): void {
  useDesignStore.getState().load(design)
  useShellStore.setState({ openPanels: {}, dialogs: {}, lesson: null })
  useSelectionStore.setState({
    nodeIds: selectedNodeId ? [selectedNodeId] : [],
    edgeIds: [],
    focusNodeId: null,
  })
}
