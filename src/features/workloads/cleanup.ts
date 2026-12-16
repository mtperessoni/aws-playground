/**
 * Deleting a cluster node removes its workloads (ADR-0013 consequence): the canvas does not know
 * about `extensions.workloads`, so this feature watches the design and cleans up after it.
 *
 * Trade-off, written in `docs/trds/TRD-008-workload-editor/ui.md`: the cleanup is applied with undo
 * tracking paused, so it is not an undo step of its own. Deleting the node is one step; undoing it
 * restores the node together with its workloads (the snapshot before the deletion still holds them),
 * and redoing it lands on the cleaned design. A cluster is cleaned only when it *was* a node of the
 * previous design and no longer is, so a file opened with workloads for a missing node is left
 * alone (the `wl.cluster.missing` rule reports it).
 */
import type { Design } from '@/core/design/schema'
import { useDesignStore } from '@/core/store/designStore'
import { readWorkloadsSafe, removeCluster } from '@/modules/workloads'

/** Cluster ids that have workloads, were nodes in `prev`, and are not nodes in `next`. */
export function orphanedClusters(prev: Design, next: Design): string[] {
  if (prev.id !== next.id) return []
  const had = new Set(prev.nodes.map((n) => n.id))
  const has = new Set(next.nodes.map((n) => n.id))
  return Object.keys(readWorkloadsSafe(next).clusters).filter((id) => had.has(id) && !has.has(id))
}

/** The design without the workloads of the clusters in `ids`. */
export function withoutClusters(design: Design, ids: string[]): Design {
  return ids.reduce(removeCluster, design)
}

/**
 * Start watching the design store. Returns the function that stops it. The cleanup runs in a
 * microtask, after the store (and its undo history) has recorded the deletion that caused it.
 */
export function watchClusterNodes(): () => void {
  return useDesignStore.subscribe((state, prev) => {
    if (state.design === prev.design) return
    const stale = orphanedClusters(prev.design, state.design)
    if (stale.length === 0) return
    queueMicrotask(() => {
      // `load` (open a file, a template) clears the history: that is not a deletion on the canvas.
      if (useDesignStore.temporal.getState().pastStates.length === 0) return
      const current = useDesignStore.getState().design
      const ids = stale.filter((id) => id in readWorkloadsSafe(current).clusters)
      if (ids.length === 0 || ids.some((id) => current.nodes.some((n) => n.id === id))) return
      const cleaned = withoutClusters(current, ids)
      if (cleaned === current) return
      const history = useDesignStore.temporal.getState()
      history.pause()
      try {
        useDesignStore.setState({ design: cleaned })
      } finally {
        history.resume()
      }
    })
  })
}
