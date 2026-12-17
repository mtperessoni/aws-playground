import '@xyflow/react/dist/base.css'
import './canvas.css'
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  type EdgeChangeset,
  MiniMap,
  type NodeChangeset,
  type OnConnectStartParams,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  useReactFlow,
} from '@xyflow/react'
import { LayoutDashboard } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { getComponent } from '@/core/catalog/registry'
import { isPublicSubnet } from '@/core/reachability'
import { useFindings } from '@/core/rules/useFindings'
import { useOverlayStore } from '@/core/shell/overlayStore'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { openLesson } from '@/core/shell/shellStore'
import { useDesignStore } from '@/core/store/designStore'
import { subnetPlacements } from '@/modules/services/placement'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  EmptyState,
} from '@/ui'
import { connectNodes, finishNodeDrag, requestDelete } from './actions'
import { duplicateSelection, hasClipboard, pasteClipboard } from './clipboard'
import { DragGhost } from './DragGhost'
import { EdgeMarkers, FlowEdgeView } from './edges'
import { layoutOf, subtreeIds } from './geometry'
import {
  buildFlowEdges,
  buildFlowNodes,
  type EdgeCache,
  edgeIssues,
  externalIds,
  type FlowEdge,
  type FlowNode,
  type NodeCache,
  validationByEdge,
  validationByNode,
} from './mapping'
import { ContainerNodeView, ResourceNodeView } from './nodes'
import { DeleteConfirm, NoticeCard, RunLegend, ZoomControls } from './overlays'
import { useCanvasShortcuts } from './shortcuts'
import { type CanvasBridge, getCanvasBridge, setCanvasBridge, useCanvasUi } from './store'
import { connectionAnswers, placementAnswers } from './verdicts'

const nodeTypes = { resource: ResourceNodeView, container: ContainerNodeView }
const edgeTypes = { flow: FlowEdgeView }
const FIT = { padding: 0.12, maxZoom: 1 } as const

type Ctx = { kind: 'pane' } | { kind: 'node'; id: string } | { kind: 'edge'; id: string }

/** The canvas: the design drawn with React Flow, edited by drag, drop, connect and keyboard. */
export function CanvasView() {
  return (
    <ReactFlowProvider>
      <CanvasFlow />
    </ReactFlowProvider>
  )
}

function isExternal(node: FlowNode): boolean {
  return 'external' in node.data && node.data.external === true
}

function select(nodeIds: string[], edgeIds: string[] = []): void {
  useSelectionStore.getState().select({ nodeIds, edgeIds })
}

function CanvasFlow() {
  const rf = useReactFlow<FlowNode, FlowEdge>()
  const rootRef = useRef<HTMLDivElement>(null)

  const design = useDesignStore((s) => s.design)
  const findings = useFindings()
  const selNodeIds = useSelectionStore((s) => s.nodeIds)
  const selEdgeIds = useSelectionStore((s) => s.edgeIds)
  const focusNodeId = useSelectionStore((s) => s.focusNodeId)
  const overlayNodes = useOverlayStore((s) => s.nodes)
  const overlayEdges = useOverlayStore((s) => s.edges)
  const virtualEdges = useOverlayStore((s) => s.virtualEdges)
  const overlayPaused = useOverlayStore((s) => s.paused)
  const drag = useCanvasUi((s) => s.drag)
  const connect = useCanvasUi((s) => s.connect)
  const livePositions = useCanvasUi((s) => s.livePositions)
  const liveSizes = useCanvasUi((s) => s.liveSizes)
  const [ctx, setCtx] = useState<Ctx>({ kind: 'pane' })

  const measured = useRef(new Map<string, { width: number; height: number }>())
  const dragging = useRef(false)
  const nodeCache = useRef<NodeCache>(new Map())
  const edgeCache = useRef<EdgeCache>(new Map())
  const prevNodes = useRef<FlowNode[]>([])
  const prevEdges = useRef<FlowEdge[]>([])
  const startedWithNodes = useRef(design.nodes.length > 0)

  useCanvasShortcuts(rootRef)

  // --- design -> React Flow -------------------------------------------------------------------
  const publicSubnets = useMemo(
    () =>
      new Set(
        design.nodes
          .filter((n) => n.type === 'subnet' && isPublicSubnet(design, n.id))
          .map((n) => n.id),
      ),
    [design],
  )
  const placements = useMemo(() => subnetPlacements(design), [design])
  const nodeValidation = useMemo(() => validationByNode(findings), [findings])
  const edgeValidation = useMemo(() => validationByEdge(findings), [findings])
  const issues = useMemo(() => edgeIssues(findings, design), [findings, design])
  const selectedNodes = useMemo(() => new Set(selNodeIds), [selNodeIds])
  const selectedEdges = useMemo(() => new Set(selEdgeIds), [selEdgeIds])
  const externals = useMemo(() => externalIds(virtualEdges), [virtualEdges])

  const nodes = useMemo(() => {
    const next = buildFlowNodes(
      {
        design,
        selected: selectedNodes,
        validation: nodeValidation,
        overlay: overlayNodes,
        publicSubnets,
        placements,
        drag,
        connect,
        livePositions,
        liveSizes,
        measured: measured.current,
        externals,
      },
      nodeCache.current,
      prevNodes.current,
    )
    prevNodes.current = next
    return next
  }, [
    design,
    selectedNodes,
    nodeValidation,
    overlayNodes,
    publicSubnets,
    placements,
    drag,
    connect,
    livePositions,
    liveSizes,
    externals,
  ])

  const edges = useMemo(() => {
    const next = buildFlowEdges(
      {
        design,
        selected: selectedEdges,
        validation: edgeValidation,
        overlay: overlayEdges,
        virtualEdges,
        issues,
      },
      edgeCache.current,
      prevEdges.current,
    )
    prevEdges.current = next
    return next
  }, [design, selectedEdges, edgeValidation, overlayEdges, virtualEdges, issues])

  // Selection that points at something that no longer exists (after a delete or an undo) is dropped.
  useEffect(() => {
    const sel = useSelectionStore.getState()
    const nodeIds = new Set(design.nodes.map((n) => n.id))
    const edgeIds = new Set(design.edges.map((e) => e.id))
    const keepNodes = sel.nodeIds.filter((id) => nodeIds.has(id))
    const keepEdges = sel.edgeIds.filter((id) => edgeIds.has(id))
    if (keepNodes.length !== sel.nodeIds.length || keepEdges.length !== sel.edgeIds.length) {
      select(keepNodes, keepEdges)
    }
  }, [design])

  // --- what the rest of the app can ask of the canvas -----------------------------------------
  useEffect(() => {
    const el = () => rootRef.current
    const bridge: CanvasBridge = {
      toFlow(x, y) {
        const r = el()?.getBoundingClientRect()
        if (!r || x < r.left || x > r.right || y < r.top || y > r.bottom) return null
        return rf.screenToFlowPosition({ x, y })
      },
      center() {
        const r = el()?.getBoundingClientRect()
        if (!r) return { x: 0, y: 0 }
        return rf.screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 })
      },
      fitView: () => void rf.fitView({ ...FIT, duration: 160 }),
      zoomTo: (zoom) => void rf.zoomTo(zoom, { duration: 120 }),
      zoomBy: (factor) =>
        void rf.zoomTo(Math.min(2, Math.max(0.2, rf.getZoom() * factor)), { duration: 120 }),
      focusNode(nodeId) {
        const box = layoutOf(useDesignStore.getState().design).get(nodeId)?.box
        const r = el()?.getBoundingClientRect()
        if (!box || !r) return
        const fit = Math.min(1, r.width / (box.width * 1.6), r.height / (box.height * 1.6))
        const zoom = Math.max(0.5, Math.min(1, fit))
        void rf.setCenter(box.x + box.width / 2, box.y + box.height / 2, { zoom, duration: 300 })
      },
    }
    setCanvasBridge(bridge)
    return () => setCanvasBridge(null)
  }, [rf])

  // The violations panel (or a report) asks the canvas to show a node.
  useEffect(() => {
    if (!focusNodeId) return
    getCanvasBridge()?.focusNode(focusNodeId)
    useSelectionStore.setState({ focusNodeId: null })
  }, [focusNodeId])

  // A different design (opened file, template, project): show all of it.
  const lastDesignId = useRef(design.id)
  useEffect(() => {
    if (lastDesignId.current === design.id) return
    lastDesignId.current = design.id
    const t = requestAnimationFrame(() => void rf.fitView({ ...FIT }))
    return () => cancelAnimationFrame(t)
  }, [design.id, rf])

  // Space pans, Shift lets a marquee start over a container.
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const toggle = (cls: string, on: boolean) => root.classList.toggle(cls, on)
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space') toggle('canvas-panning', true)
      if (e.key === 'Shift') toggle('canvas-selecting', true)
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') toggle('canvas-panning', false)
      if (e.key === 'Shift') toggle('canvas-selecting', false)
    }
    const reset = () => {
      toggle('canvas-panning', false)
      toggle('canvas-selecting', false)
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', reset)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', reset)
    }
  }, [])

  // --- React Flow events ----------------------------------------------------------------------
  const onNodesChange = (changeset: NodeChangeset<FlowNode>) => {
    const ui = useCanvasUi.getState()
    let positions: Map<string, { x: number; y: number }> | null = null
    let sizes: Map<string, { width: number; height: number }> | null = null
    let nextSel: Set<string> | null = null
    const arrow: { id: string; position: { x: number; y: number } }[] = []
    for (const ch of changeset.toArray()) {
      if (ch.type === 'position') {
        if (ch.dragging && ch.position) {
          positions ??= new Map(ui.livePositions)
          positions.set(ch.id, ch.position)
        } else if (!ch.dragging && ch.position && !dragging.current) {
          // An arrow-key move: React Flow reports it without a drag. Gathered, so that moving a
          // whole selection with one key press is one undo step.
          arrow.push({ id: ch.id, position: ch.position })
        }
      } else if (ch.type === 'dimensions' && ch.dimensions) {
        if (ch.resizing) {
          sizes ??= new Map(ui.liveSizes)
          sizes.set(ch.id, { width: ch.dimensions.width, height: ch.dimensions.height })
        } else if (ch.resizing === undefined) {
          measured.current.set(ch.id, {
            width: ch.dimensions.width,
            height: ch.dimensions.height,
          })
        }
      } else if (ch.type === 'select') {
        nextSel ??= new Set(useSelectionStore.getState().nodeIds)
        if (ch.selected) nextSel.add(ch.id)
        else nextSel.delete(ch.id)
      }
    }
    if (arrow.length > 0) {
      const d = useDesignStore.getState().design
      const layout = layoutOf(d)
      const first = arrow[0] as (typeof arrow)[number]
      const abs = layout.get(first.id)
      const node = d.nodes.find((n) => n.id === first.id)
      if (abs && node) {
        const origin = { x: abs.box.x - node.position.x, y: abs.box.y - node.position.y }
        finishNodeDrag({
          nodes: arrow,
          pointer: {
            x: origin.x + first.position.x + abs.box.width / 2,
            y: origin.y + first.position.y + abs.box.height / 2,
          },
        })
      }
    }
    if (positions) ui.setLivePositions(positions)
    if (sizes) ui.setLiveSizes(sizes)
    if (nextSel) select([...nextSel], useSelectionStore.getState().edgeIds)
  }

  const onEdgesChange = (changeset: EdgeChangeset<FlowEdge>) => {
    let next: Set<string> | null = null
    for (const ch of changeset.toArray()) {
      if (ch.type !== 'select') continue
      next ??= new Set(useSelectionStore.getState().edgeIds)
      if (ch.selected) next.add(ch.id)
      else next.delete(ch.id)
    }
    if (next) select(useSelectionStore.getState().nodeIds, [...next])
  }

  const startDrag = (nodeId: string) => {
    const d = useDesignStore.getState().design
    const node = d.nodes.find((n) => n.id === nodeId)
    if (!node) return
    dragging.current = true
    const answers = placementAnswers(d, node.type, { nodeId })
    const accepting = new Set<string>()
    for (const [id, a] of answers.containers) if (a.allowed) accepting.add(id)
    useCanvasUi.getState().setDrag({
      type: node.type,
      nodeId,
      accepting,
      exclude: subtreeIds(d, [nodeId]),
      rootAccepts: answers.root.allowed,
    })
  }

  const endDrag = (
    event: MouseEvent | TouchEvent | React.MouseEvent | React.TouchEvent,
    moved: FlowNode[],
  ) => {
    dragging.current = false
    const point =
      'changedTouches' in event
        ? (event.changedTouches[0] ?? { clientX: 0, clientY: 0 })
        : { clientX: event.clientX, clientY: event.clientY }
    const pointer = rf.screenToFlowPosition({ x: point.clientX, y: point.clientY })
    finishNodeDrag({ nodes: moved.map((n) => ({ id: n.id, position: n.position })), pointer })
    const ui = useCanvasUi.getState()
    ui.setLivePositions(new Map())
    ui.setDrag(null)
  }

  const onConnectStart = (_: unknown, params: OnConnectStartParams) => {
    rootRef.current?.classList.add('canvas-connecting')
    if (params.handleType !== 'source' || !params.nodeId) return
    const d = useDesignStore.getState().design
    useCanvasUi.getState().setConnect({
      sourceId: params.nodeId,
      targets: connectionAnswers(d, params.nodeId),
    })
  }
  const onConnectEnd = () => {
    rootRef.current?.classList.remove('canvas-connecting')
    useCanvasUi.getState().setConnect(null)
  }

  // A paused run holds its dots still: SMIL runs on each SVG's own clock, so pause every one,
  // again after a step redraws them.
  useEffect(() => {
    if (!overlayEdges) return
    for (const svg of rootRef.current?.querySelectorAll('svg') ?? []) {
      if (overlayPaused) svg.pauseAnimations?.()
      else svg.unpauseAnimations?.()
    }
  }, [overlayPaused, overlayEdges])

  const onMove = (_: unknown, vp: { zoom: number }) => {
    rootRef.current?.style.setProperty('--zoom', String(vp.zoom))
  }

  const contextNode = ctx.kind === 'node' ? design.nodes.find((n) => n.id === ctx.id) : undefined
  const contextEdge = ctx.kind === 'edge' ? design.edges.find((e) => e.id === ctx.id) : undefined

  return (
    <div
      ref={rootRef}
      className="canvas-flow relative size-full"
      data-testid="canvas"
      data-sim-paused={overlayPaused || undefined}
      data-drop-root={drag ? (drag.rootAccepts ? 'accepts' : 'refuses') : undefined}
    >
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div className="size-full">
            <ReactFlow<FlowNode, FlowEdge>
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={(c) => void connectNodes(c.source, c.target)}
              onConnectStart={onConnectStart}
              onConnectEnd={onConnectEnd}
              onNodeDragStart={(_, node) => startDrag(node.id)}
              onNodeDragStop={(e, _node, moved) => endDrag(e, moved)}
              onSelectionDragStart={(_, moved) => moved[0] && startDrag(moved[0].id)}
              onSelectionDragStop={(e, moved) => endDrag(e, moved as FlowNode[])}
              onNodeDoubleClick={(_, node) => {
                if (!isExternal(node)) useCanvasUi.getState().setRenaming(node.id)
              }}
              onNodeContextMenu={(_, node) => {
                if (isExternal(node)) return
                if (!useSelectionStore.getState().nodeIds.includes(node.id)) select([node.id])
                setCtx({ kind: 'node', id: node.id })
              }}
              onEdgeContextMenu={(_, edge) => {
                select([], [edge.id])
                setCtx({ kind: 'edge', id: edge.id })
              }}
              onPaneContextMenu={() => setCtx({ kind: 'pane' })}
              onMove={onMove}
              onInit={(inst) =>
                rootRef.current?.style.setProperty('--zoom', String(inst.getZoom()))
              }
              connectionMode={ConnectionMode.Strict}
              deleteKeyCode={null}
              selectionOnDrag
              selectionMode={SelectionMode.Full}
              panOnDrag={[1]}
              panOnScroll
              zoomOnScroll={false}
              panActivationKeyCode="Space"
              multiSelectionKeyCode={['Shift', 'Control', 'Meta']}
              minZoom={0.2}
              maxZoom={2}
              defaultViewport={{ x: 24, y: 48, zoom: 0.75 }}
              fitView={startedWithNodes.current}
              fitViewOptions={FIT}
              edgesReconnectable={false}
              attributionPosition="top-right"
              aria-label="Architecture canvas"
            >
              <Background variant={BackgroundVariant.Dots} gap={20} size={1.5} />
              <MiniMap
                pannable
                zoomable
                position="bottom-right"
                ariaLabel="Minimap"
                nodeColor={(n) => (n.type === 'container' ? 'var(--border)' : 'var(--fg-muted)')}
                onClick={(_, pos) => void rf.setCenter(pos.x, pos.y, { duration: 200 })}
                style={{ width: 168, height: 112 }}
              />
              <ZoomControls />
              <RunLegend />
            </ReactFlow>
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent>
          {contextNode ? (
            <>
              <ContextMenuItem
                shortcut="F2"
                onSelect={() => useCanvasUi.getState().setRenaming(contextNode.id)}
              >
                Rename
              </ContextMenuItem>
              <ContextMenuItem shortcut="Ctrl+D" onSelect={() => void duplicateSelection()}>
                Duplicate
              </ContextMenuItem>
              <ContextMenuItem
                onSelect={() =>
                  openLesson({
                    lessonId: getComponent(contextNode.type)?.lessonId ?? contextNode.type,
                  })
                }
              >
                About this component
              </ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem danger shortcut="Del" onSelect={() => requestDelete()}>
                Delete
              </ContextMenuItem>
            </>
          ) : contextEdge ? (
            <ContextMenuItem danger shortcut="Del" onSelect={() => requestDelete()}>
              Delete connection
            </ContextMenuItem>
          ) : (
            <>
              <ContextMenuItem
                shortcut="Ctrl+V"
                disabled={!hasClipboard()}
                onSelect={() => void pasteClipboard()}
              >
                Paste
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => void rf.fitView({ ...FIT, duration: 160 })}>
                Fit view
              </ContextMenuItem>
            </>
          )}
        </ContextMenuContent>
      </ContextMenu>

      <EdgeMarkers />
      {design.nodes.length === 0 ? (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <EmptyState
            icon={<LayoutDashboard />}
            title="Start with a Region"
            description="Drag a Region from the palette onto the canvas, then nest a VPC, Availability Zones and subnets inside it."
          />
        </div>
      ) : null}
      <NoticeCard />
      <DeleteConfirm />
      <DragGhost />
    </div>
  )
}
