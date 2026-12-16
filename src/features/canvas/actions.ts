import { getComponent } from '@/core/catalog/registry'
import { absolutePosition } from '@/core/design/design'
import { newId } from '@/core/design/ids'
import type { Design, DesignEdge, DesignNode, Point, Size } from '@/core/design/schema'
import { type ChangeVerdict, evaluateChange } from '@/core/rules/engine'
import {
  applyPlacement,
  type PlacementProposal,
  proposeConnection,
  proposePlacement,
} from '@/core/rules/proposals'
import type { Finding } from '@/core/rules/types'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { useDesignStore } from '@/core/store/designStore'
import {
  clampInto,
  containerAt,
  freeSlot,
  growToFit,
  isContainerType,
  LEAF_SIZE,
  layoutOf,
  minSizeOf,
  nominalSize,
  subtreeIds,
} from './geometry'
import { getCanvasBridge, useCanvasUi } from './store'
import { alreadyConnected, configForDrop, edgeTypeBetween } from './verdicts'

/**
 * Every change the canvas makes to the design. Each function reads the design, asks the rules
 * what the change would add (`proposePlacement`, `proposeConnection`), and either commits ONE
 * undo step or shows the rule's explanation and changes nothing.
 */

const design = (): Design => useDesignStore.getState().design

function refuse(findings: Finding[]): void {
  useCanvasUi.getState().notify({ severity: 'block', findings })
}

function advise(findings: Finding[]): void {
  if (findings.length) useCanvasUi.getState().notify({ severity: 'warn', findings })
}

function say(message: string, severity: 'info' | 'warn' = 'info'): void {
  useCanvasUi.getState().notify({ severity, message, findings: [] })
}

function uniqueName(d: Design, type: string): string {
  const label = getComponent(type)?.label ?? type
  const taken = new Set(d.nodes.map((n) => n.name))
  if (!taken.has(label)) return label
  for (let i = 2; i < 10_000; i++) if (!taken.has(`${label} ${i}`)) return `${label} ${i}`
  return label
}

export type PlaceResult = { ok: true; nodeId: string } | { ok: false }

export interface PlaceTarget {
  parentId: string | null
  /** Flow coordinates the new node is centred on. Without it the node goes to a free slot. */
  at?: Point
}

interface PlacementPlan {
  proposal: PlacementProposal
  verdict: ChangeVerdict
}

/** Ask the rules whether a component may go here, without changing anything. */
export function planPlacement(type: string, target: PlaceTarget): PlacementPlan | null {
  const def = getComponent(type)
  if (!def) return null
  const d = design()
  const size: Size = def.container ? def.defaultSize : LEAF_SIZE
  const layout = layoutOf(d)
  const origin = target.parentId ? layout.get(target.parentId)?.box : undefined

  let position: Point
  if (target.at) {
    position = {
      x: target.at.x - (origin?.x ?? 0) - size.width / 2,
      y: target.at.y - (origin?.y ?? 0) - size.height / 2,
    }
  } else if (target.parentId) {
    position = freeSlot(d, target.parentId, size)
  } else {
    const c = getCanvasBridge()?.center() ?? { x: 0, y: 0 }
    position = { x: c.x - size.width / 2, y: c.y - size.height / 2 }
  }
  position = clampInto(d, target.parentId, position, size)
  position = { x: Math.round(position.x), y: Math.round(position.y) }

  const proposal: PlacementProposal = {
    type,
    parentId: target.parentId,
    position,
    config: configForDrop(d, type, target.parentId),
  }
  return { proposal, verdict: proposePlacement(d, proposal) }
}

/** Add a component from the palette (drop, or the keyboard "add"): one undo step, or a refusal. */
export function placeComponent(type: string, target: PlaceTarget): PlaceResult {
  const plan = planPlacement(type, target)
  if (!plan) return { ok: false }
  if (!plan.verdict.allowed) {
    refuse(plan.verdict.blocking)
    return { ok: false }
  }
  const d = design()
  const { node } = applyPlacement(d, plan.proposal)
  const placed: DesignNode = { ...node, name: uniqueName(d, type) }
  useDesignStore.getState().commit((draft) => {
    draft.nodes.push(placed)
    growToFit(draft, placed.id)
  })
  advise(plan.verdict.warnings)
  return { ok: true, nodeId: placed.id }
}

export interface DragEnd {
  nodes: { id: string; position: Point }[]
  /** Where the pointer was released, in flow coordinates. */
  pointer: Point
}

/** A node (or a selection) was dropped after a drag: move it, or re-parent it when the rules allow. */
export function finishNodeDrag(end: DragEnd): void {
  const d = design()
  const byId = new Map(d.nodes.map((n) => [n.id, n]))
  const moved = end.nodes.filter((n) => byId.has(n.id))
  if (moved.length === 0) return
  // Children move with their parent on their own: only the top of each dragged group counts.
  const ids = new Set(moved.map((m) => m.id))
  const tops = moved.filter((m) => {
    let p = byId.get(m.id)?.parentId
    while (p) {
      if (ids.has(p)) return false
      p = byId.get(p)?.parentId
    }
    return true
  })

  if (tops.length === 1) {
    const only = tops[0] as (typeof tops)[number]
    const node = byId.get(only.id) as DesignNode
    const exclude = subtreeIds(d, [node.id])
    const targetId = containerAt(d, end.pointer, exclude)?.id ?? null
    const size = nominalSize(node)
    if (targetId !== node.parentId) {
      const verdict = proposePlacement(d, {
        type: node.type,
        parentId: targetId,
        nodeId: node.id,
      })
      if (!verdict.allowed) {
        refuse(verdict.blocking)
        return
      }
      const oldOrigin = node.parentId
        ? (absolutePosition(d, node.parentId) ?? { x: 0, y: 0 })
        : { x: 0, y: 0 }
      const newOrigin = targetId
        ? (absolutePosition(d, targetId) ?? { x: 0, y: 0 })
        : { x: 0, y: 0 }
      const abs = { x: oldOrigin.x + only.position.x, y: oldOrigin.y + only.position.y }
      const rel = clampInto(d, targetId, { x: abs.x - newOrigin.x, y: abs.y - newOrigin.y }, size)
      useDesignStore.getState().commit((draft) => {
        const n = draft.nodes.find((x) => x.id === node.id)
        if (!n) return
        n.parentId = targetId
        n.position = rel
        growToFit(draft, n.id)
      })
      advise(verdict.warnings)
      return
    }
  }

  const placements = tops.map((t) => {
    const node = byId.get(t.id) as DesignNode
    return {
      id: t.id,
      position: clampInto(d, node.parentId, t.position, nominalSize(node)),
    }
  })
  const changed = placements.some((p) => {
    const n = byId.get(p.id) as DesignNode
    return n.position.x !== p.position.x || n.position.y !== p.position.y
  })
  if (!changed) return
  useDesignStore.getState().commit((draft) => {
    for (const p of placements) {
      const n = draft.nodes.find((x) => x.id === p.id)
      if (n) n.position = { x: Math.round(p.position.x), y: Math.round(p.position.y) }
    }
  })
}

/** Resize a container, never below the box of its children. */
export function resizeContainer(nodeId: string, size: Size): void {
  const d = design()
  const node = d.nodes.find((n) => n.id === nodeId)
  if (!node) return
  const min = minSizeOf(d, nodeId)
  const next = {
    width: Math.round(Math.max(size.width, min.width)),
    height: Math.round(Math.max(size.height, min.height)),
  }
  const cur = nominalSize(node)
  if (next.width === cur.width && next.height === cur.height && node.size) return
  useDesignStore.getState().commit((draft) => {
    const n = draft.nodes.find((x) => x.id === nodeId)
    if (!n) return
    n.size = next
    growToFit(draft, n.id)
  })
}

/** Draw an edge between two nodes if the rules allow it; otherwise explain why not. */
export function connectNodes(sourceId: string, targetId: string): boolean {
  if (sourceId === targetId) return false
  const d = design()
  if (!d.nodes.some((n) => n.id === sourceId) || !d.nodes.some((n) => n.id === targetId)) {
    return false
  }
  if (alreadyConnected(d, sourceId, targetId)) {
    say('These two components are already connected.')
    return false
  }
  const type = edgeTypeBetween(d, sourceId, targetId)
  const verdict = proposeConnection(d, { source: sourceId, target: targetId, type })
  if (!verdict.allowed) {
    refuse(verdict.blocking)
    return false
  }
  const edge: DesignEdge = {
    id: newId('edge'),
    source: sourceId,
    target: targetId,
    type,
    config: {},
  }
  useDesignStore.getState().commit((draft) => void draft.edges.push(edge))
  advise(verdict.warnings)
  return true
}

export function renameNode(nodeId: string, name: string): void {
  const clean = name.trim()
  const node = design().nodes.find((n) => n.id === nodeId)
  if (!node || !clean || clean === node.name) return
  useDesignStore.getState().commit((draft) => {
    const n = draft.nodes.find((x) => x.id === nodeId)
    if (n) n.name = clean
  })
}

export interface DeletePlan {
  nodeIds: string[]
  edgeIds: string[]
  /** Names, for the confirmation list. */
  nodes: DesignNode[]
  edges: DesignEdge[]
  /** A selected container holds something: ask first. */
  needsConfirm: boolean
}

/** What deleting these nodes and edges removes: their contents and every edge that touches them. */
export function planDelete(d: Design, nodeIds: string[], edgeIds: string[]): DeletePlan {
  const gone = subtreeIds(
    d,
    nodeIds.filter((id) => d.nodes.some((n) => n.id === id)),
  )
  const edgeSet = new Set(edgeIds)
  const edges = d.edges.filter((e) => edgeSet.has(e.id) || gone.has(e.source) || gone.has(e.target))
  const nodes = d.nodes.filter((n) => gone.has(n.id))
  const needsConfirm = nodeIds.some((id) => d.nodes.some((n) => n.parentId === id))
  return {
    nodeIds: nodes.map((n) => n.id),
    edgeIds: edges.map((e) => e.id),
    nodes,
    edges,
    needsConfirm,
  }
}

/**
 * The design without these nodes (and everything inside them) and these edges (and every edge that
 * touches a removed node). Computed from the design it is given, so it never leaves a node whose
 * parent was removed.
 */
export function removeFrom(
  d: Design,
  nodeIds: Iterable<string>,
  edgeIds: Iterable<string>,
): Design {
  const gone = subtreeIds(
    d,
    [...nodeIds].filter((id) => d.nodes.some((n) => n.id === id)),
  )
  const edgeSet = new Set(edgeIds)
  return {
    ...d,
    nodes: d.nodes.filter((n) => !gone.has(n.id)),
    edges: d.edges.filter((e) => !edgeSet.has(e.id) && !gone.has(e.source) && !gone.has(e.target)),
  }
}

export type DeleteOutcome = 'deleted' | 'refused' | 'missing'

function describePlan(plan: DeletePlan): string {
  const names = plan.nodes.slice(0, 3).map((n) => n.name)
  const more = plan.nodes.length - names.length
  if (names.length === 0) return `${plan.edges.length} connection(s)`
  return [...names, more > 0 ? `and ${more} more` : ''].filter(Boolean).join(', ')
}

/**
 * Ask the rules whether this deletion is allowed, and tell the learner when it is not. Judged on
 * the design as it is now (never on a plan made earlier), so what a confirmation dialog stored
 * minutes ago cannot be applied to a design that has changed since.
 */
function checkDelete(
  nodeIds: string[],
  edgeIds: string[],
): { outcome: 'ok'; after: Design; plan: DeletePlan } | { outcome: DeleteOutcome } {
  const d = design()
  const plan = planDelete(d, nodeIds, edgeIds)
  if (plan.nodeIds.length === 0 && plan.edgeIds.length === 0) {
    say('Nothing was deleted: those components no longer exist.', 'warn')
    return { outcome: 'missing' }
  }
  const after = removeFrom(d, nodeIds, edgeIds)
  const verdict = evaluateChange(d, after)
  if (!verdict.allowed) {
    useCanvasUi.getState().notify({
      severity: 'block',
      message: `Not deleted: removing ${describePlan(plan)} would break an AWS rule.`,
      findings: verdict.blocking,
    })
    return { outcome: 'refused' }
  }
  return { outcome: 'ok', after, plan }
}

/** Delete these nodes and edges (what they hold and what touches them goes too), if the rules allow it. */
export function executeDelete(nodeIds: string[], edgeIds: string[]): DeleteOutcome {
  const checked = checkDelete(nodeIds, edgeIds)
  if (checked.outcome !== 'ok') return checked.outcome
  useDesignStore.getState().commit((draft) => {
    const next = removeFrom(draft as Design, nodeIds, edgeIds)
    draft.nodes = next.nodes
    draft.edges = next.edges
  })
  useSelectionStore.getState().clear()
  return 'deleted'
}

/** Delete the selection: at once, or after a confirmation when a container with contents is in it. */
export function requestDelete(): void {
  const sel = useSelectionStore.getState()
  const checked = checkDelete(sel.nodeIds, sel.edgeIds)
  if (checked.outcome !== 'ok') return
  if (checked.plan.needsConfirm) {
    // Only what was asked for is kept; what it removes is worked out again when the learner confirms.
    useCanvasUi.getState().setPendingDelete({ nodeIds: sel.nodeIds, edgeIds: sel.edgeIds })
    return
  }
  executeDelete(sel.nodeIds, sel.edgeIds)
}

export function isContainerNode(node: DesignNode | undefined): boolean {
  return node ? isContainerType(node.type) : false
}
