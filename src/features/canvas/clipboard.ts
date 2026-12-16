import { getComponent } from '@/core/catalog/registry'
import { newId } from '@/core/design/ids'
import type { Design, DesignEdge, DesignNode } from '@/core/design/schema'
import { evaluateChange } from '@/core/rules/engine'
import { applyConnection } from '@/core/rules/proposals'
import type { Finding } from '@/core/rules/types'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { useDesignStore } from '@/core/store/designStore'
import { suggestedConfig } from '@/modules/network/placement'
import { growToFit, subtreeIds } from './geometry'
import { useCanvasUi } from './store'

/**
 * Copy, paste and duplicate. A copy is a snapshot of the selected nodes with everything inside
 * them and the edges between them. Pasting gives every node a new id, keeps the structure, and
 * asks the rules about each top-level piece: a piece AWS would refuse here (a second internet
 * gateway, a subnet in a full VPC) is skipped and named in a message, the rest is pasted as ONE
 * undo step.
 */

interface Snapshot {
  nodes: DesignNode[]
  edges: DesignEdge[]
  /** Ids of the nodes the learner selected (the roots of the copied pieces). */
  roots: string[]
}

let clipboard: Snapshot | null = null
let pasteCount = 0

export function hasClipboard(): boolean {
  return clipboard !== null
}

export function clearClipboard(): void {
  clipboard = null
  pasteCount = 0
}

export function copySelection(): boolean {
  const { nodeIds } = useSelectionStore.getState()
  const d = useDesignStore.getState().design
  if (nodeIds.length === 0) return false
  const ids = subtreeIds(d, nodeIds)
  const roots = nodeIds.filter((id) => {
    let p = d.nodes.find((n) => n.id === id)?.parentId
    while (p) {
      if (nodeIds.includes(p)) return false
      p = d.nodes.find((n) => n.id === p)?.parentId
    }
    return d.nodes.some((n) => n.id === id)
  })
  clipboard = {
    nodes: structuredClone(d.nodes.filter((n) => ids.has(n.id))),
    edges: structuredClone(d.edges.filter((e) => ids.has(e.source) && ids.has(e.target))),
    roots,
  }
  pasteCount = 0
  return true
}

export interface PasteResult {
  pasted: string[]
  skipped: { name: string; findings: Finding[] }[]
}

function withNewConfig(work: Design, node: DesignNode): DesignNode {
  // Settings that must differ from the original (a subnet CIDR, an AZ letter) come from the network module.
  const fresh = suggestedConfig(work, node.type, node.parentId)
  return Object.keys(fresh).length ? { ...node, config: { ...node.config, ...fresh } } : node
}

/** Paste the snapshot (offset a little each time). Returns what was added and what was skipped. */
export function pasteClipboard(): PasteResult {
  const empty: PasteResult = { pasted: [], skipped: [] }
  if (!clipboard) return empty
  const snap = clipboard
  const base = useDesignStore.getState().design
  const offset = 24 * (pasteCount + 1)
  const present = new Set(base.nodes.map((n) => n.id))
  const byParent = new Map<string, DesignNode[]>()
  for (const n of snap.nodes) {
    if (!n.parentId) continue
    const list = byParent.get(n.parentId) ?? []
    list.push(n)
    byParent.set(n.parentId, list)
  }

  let work = base
  const added: DesignNode[] = []
  const addedEdges: DesignEdge[] = []
  const idMap = new Map<string, string>()
  const skipped: PasteResult['skipped'] = []

  for (const rootId of snap.roots) {
    const root = snap.nodes.find((n) => n.id === rootId)
    if (!root) continue
    // The piece goes back under its old parent when that still exists, else on the canvas root.
    const parentId = root.parentId && present.has(root.parentId) ? root.parentId : null
    const piece: DesignNode[] = []
    const localIds = new Map<string, string>()
    const walk = (n: DesignNode, parent: string | null, isRoot: boolean) => {
      const id = newId('node')
      localIds.set(n.id, id)
      const copy: DesignNode = {
        ...structuredClone(n),
        id,
        parentId: parent,
        position: isRoot
          ? { x: n.position.x + offset, y: n.position.y + offset }
          : { ...n.position },
        name: isRoot ? `${n.name} copy` : n.name,
      }
      piece.push(copy)
      for (const child of byParent.get(n.id) ?? []) walk(child, id, false)
    }
    walk(root, parentId, true)

    // Validate the piece one node at a time, parents first, against what is already there.
    let candidate = work
    let blocked: Finding[] = []
    for (const node of piece) {
      const next = withNewConfig(candidate, node)
      const after: Design = { ...candidate, nodes: [...candidate.nodes, next] }
      const verdict = evaluateChange(candidate, after)
      if (!verdict.allowed) {
        blocked = verdict.blocking
        break
      }
      candidate = after
    }
    if (blocked.length) {
      skipped.push({ name: root.name, findings: blocked })
      continue
    }
    work = candidate
    for (const [from, to] of localIds) idMap.set(from, to)
    added.push(...piece.map((p) => work.nodes.find((n) => n.id === p.id) as DesignNode))
  }

  for (const e of snap.edges) {
    const source = idMap.get(e.source)
    const target = idMap.get(e.target)
    if (!source || !target) continue
    const copy: DesignEdge = { ...structuredClone(e), id: newId('edge'), source, target }
    const { design: after } = applyConnection(work, copy)
    if (!evaluateChange(work, after).allowed) continue
    work = after
    addedEdges.push(copy)
  }

  if (added.length === 0) {
    reportSkipped(skipped)
    return { pasted: [], skipped }
  }
  pasteCount++
  useDesignStore.getState().commit((draft) => {
    draft.nodes.push(...added)
    draft.edges.push(...addedEdges)
    for (const n of added) growToFit(draft, n.id)
  })
  useSelectionStore.getState().select({ nodeIds: added.map((n) => n.id) })
  reportSkipped(skipped)
  return { pasted: added.map((n) => n.id), skipped }
}

function reportSkipped(skipped: PasteResult['skipped']): void {
  if (skipped.length === 0) return
  const first = skipped[0]
  const names = skipped.map((s) => s.name).join(', ')
  useCanvasUi.getState().notify({
    severity: 'warn',
    message: `Skipped ${names}: AWS would refuse it here.`,
    findings: first?.findings ?? [],
  })
}

/** Copy and paste in one go. */
export function duplicateSelection(): PasteResult {
  if (!copySelection()) return { pasted: [], skipped: [] }
  return pasteClipboard()
}

export function componentLabel(type: string): string {
  return getComponent(type)?.label ?? type
}
