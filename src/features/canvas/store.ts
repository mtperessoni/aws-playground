import { create } from 'zustand'
import type { Point, Size } from '@/core/design/schema'
import type { Finding } from '@/core/rules/types'

/**
 * Transient canvas state that is not part of the design and is never undone: what a drag
 * highlights, the refusal on screen, the rename in progress. The design stays in `useDesignStore`.
 */

export interface DragState {
  /** Component type being placed or moved. */
  type: string
  /** Set when an existing node is being moved (palette drags leave it empty). */
  nodeId?: string
  /** Containers that accept the dragged component. */
  accepting: ReadonlySet<string>
  /** A dragged node and what it holds: never a target, never dimmed. */
  exclude: ReadonlySet<string>
  /** Whether dropping on the empty canvas would be accepted. */
  rootAccepts: boolean
}

export interface Notice {
  id: number
  severity: 'block' | 'warn' | 'info'
  /** Plain sentence shown when there is no finding to explain (a skipped paste, a duplicate edge). */
  message?: string
  findings: Finding[]
}

export interface GhostState {
  type: string
  x: number
  y: number
  /** Where the ghost flies back to when the drop is refused. */
  returnTo?: { x: number; y: number }
}

export interface PendingDelete {
  nodeIds: string[]
  edgeIds: string[]
}

interface CanvasUiState {
  /** Positions and sizes React Flow reports while a drag or a resize is in progress. */
  livePositions: ReadonlyMap<string, Point>
  liveSizes: ReadonlyMap<string, Size>
  setLivePositions: (m: ReadonlyMap<string, Point>) => void
  setLiveSizes: (m: ReadonlyMap<string, Size>) => void
  drag: DragState | null
  setDrag: (drag: DragState | null) => void
  ghost: GhostState | null
  setGhost: (ghost: GhostState | null) => void
  /** Valid / invalid targets while a connection is dragged from `sourceId`. */
  connect: { sourceId: string; targets: ReadonlyMap<string, boolean> } | null
  setConnect: (c: CanvasUiState['connect']) => void
  notice: Notice | null
  notify: (n: Omit<Notice, 'id'>) => void
  dismissNotice: () => void
  renamingId: string | null
  setRenaming: (id: string | null) => void
  pendingDelete: PendingDelete | null
  setPendingDelete: (p: PendingDelete | null) => void
}

let noticeSeq = 0

export const useCanvasUi = create<CanvasUiState>()((set) => ({
  livePositions: new Map(),
  liveSizes: new Map(),
  setLivePositions: (livePositions) => set({ livePositions }),
  setLiveSizes: (liveSizes) => set({ liveSizes }),
  drag: null,
  setDrag: (drag) => set({ drag }),
  ghost: null,
  setGhost: (ghost) => set({ ghost }),
  connect: null,
  setConnect: (connect) => set({ connect }),
  notice: null,
  notify: (n) => set({ notice: { ...n, id: ++noticeSeq } }),
  dismissNotice: () => set({ notice: null }),
  renamingId: null,
  setRenaming: (renamingId) => set({ renamingId }),
  pendingDelete: null,
  setPendingDelete: (pendingDelete) => set({ pendingDelete }),
}))

/**
 * The few things the canvas needs from React Flow outside its component tree (the palette drops
 * onto it, the toolbar fits its view). The canvas registers them on mount.
 */
export interface CanvasBridge {
  /** Flow coordinates of a screen point, or `null` when the point is outside the canvas. */
  toFlow: (clientX: number, clientY: number) => { x: number; y: number } | null
  /** Flow coordinates of the middle of the visible canvas. */
  center: () => { x: number; y: number }
  fitView: () => void
  zoomTo: (zoom: number) => void
  zoomBy: (factor: number) => void
  focusNode: (nodeId: string) => void
}

let bridge: CanvasBridge | null = null
export function setCanvasBridge(next: CanvasBridge | null): void {
  bridge = next
}
export function getCanvasBridge(): CanvasBridge | null {
  return bridge
}
