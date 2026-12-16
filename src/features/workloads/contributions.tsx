import { Boxes } from 'lucide-react'
import { useEffect } from 'react'
import type { Contributions } from '@/core/shell/contributions'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { useShellStore } from '@/core/shell/shellStore'
import { useDesignStore } from '@/core/store/designStore'
import { Button } from '@/ui'
import { CLUSTER_VIEW_DIALOG, ClusterViewDialog } from './ClusterViewDialog'
import { watchClusterNodes } from './cleanup'
import { selectedCluster } from './cluster'
import { t } from './strings'

/** `edit` group: opens the cluster view for the selected EKS or ECS cluster (REQ-008.1). */
function OpenClusterViewButton() {
  const design = useDesignStore((s) => s.design)
  const selection = useSelectionStore((s) => s.nodeIds)
  const openDialog = useShellStore((s) => s.openDialog)
  const cluster = selectedCluster(design, selection)
  return (
    <Button
      size="sm"
      variant="secondary"
      leadingIcon={<Boxes />}
      disabled={!cluster}
      title={
        cluster ? undefined : t('open.hint', 'Select an EKS or ECS cluster on the canvas first')
      }
      onClick={() => openDialog(CLUSTER_VIEW_DIALOG)}
    >
      {t('open', 'Open cluster view')}
    </Button>
  )
}

/** Always mounted: removes the workloads of a deleted cluster node. */
function ClusterCleanup() {
  useEffect(() => watchClusterNodes(), [])
  return null
}

/**
 * The workload editor (PRD-008): the cluster view with its forms, and the cleanup that keeps
 * `extensions.workloads` in step with the cluster nodes on the canvas.
 */
export default {
  toolbar: [{ id: 'workloads-open', group: 'edit', order: 60, component: OpenClusterViewButton }],
  overlays: [
    { id: 'workloads-cluster-view', component: ClusterViewDialog },
    { id: 'workloads-cleanup', component: ClusterCleanup },
  ],
} satisfies Contributions
