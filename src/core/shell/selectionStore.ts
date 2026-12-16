import { create } from 'zustand'

/** What is selected on the canvas. The canvas writes it; lessons, settings and code views read it. */
interface SelectionState {
  nodeIds: string[]
  edgeIds: string[]
  select: (sel: { nodeIds?: string[]; edgeIds?: string[] }) => void
  clear: () => void
  /** Canvas pans and zooms to this node when set (violations panel, first-failure report). */
  focusNodeId: string | null
  focus: (nodeId: string | null) => void
}

export const useSelectionStore = create<SelectionState>()((set) => ({
  nodeIds: [],
  edgeIds: [],
  select: ({ nodeIds = [], edgeIds = [] }) => set({ nodeIds, edgeIds }),
  clear: () => set({ nodeIds: [], edgeIds: [] }),
  focusNodeId: null,
  focus: (focusNodeId) => set({ focusNodeId, nodeIds: focusNodeId ? [focusNodeId] : [] }),
}))
