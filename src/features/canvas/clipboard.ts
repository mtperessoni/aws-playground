import { getComponent } from '@/core/catalog/registry'
import { newId } from '@/core/design/ids'
import type { Design, DesignEdge, DesignNode } from '@/core/design/schema'
import { explain } from '@/core/i18n'
import type { JsonValue } from '@/core/json'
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
  /** Pieces and connections that were not pasted, each with the rules that refused them. */
  skipped: { name: string; findings: Finding[] }[]
}

function withNewConfig(work: Design, node: DesignNode): DesignNode {
  // Settings that must differ from the original (a subnet CIDR, an AZ letter) come from the network module.
  const fresh = suggestedConfig(work, node.type, node.parentId)
  return Object.keys(fresh).length ? { ...node, config: { ...node.config, ...fresh } } : node
}

/** Replace, deep inside a setting, every id that belongs to the copied set by its pasted copy. */
export function remapIds<T extends JsonValue>(value: T, idMap: ReadonlyMap<string, string>): T {
  const map = (v: JsonValue): JsonValue => {
    if (typeof v === 'string') {
      const hit = idMap.get(v)
      if (hit) return hit
      // Some settings keep a list of ids as one comma separated text.
      if (v.includes(',')) {
        const parts = v.split(',')
        if (parts.some((p) => idMap.has(p.trim()))) {
          return parts.map((p) => idMap.get(p.trim()) ?? p).join(',')
        }
      }
      return v
    }
    if (Array.isArray(v)) return v.map(map)
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, map(x)]))
    }
    return v
  }
  return map(value) as T
}

const sentence = (f: Finding | undefined): string => (f ? explain(f.what) : 'AWS would refuse it')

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
  /** Original id to pasted id, for the pieces accepted so far. */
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
      piece.push({
        ...structuredClone(n),
        id,
        parentId: parent,
        position: isRoot
          ? { x: n.position.x + offset, y: n.position.y + offset }
          : { ...n.position },
        name: isRoot ? `${n.name} copy` : n.name,
      })
      for (const child of byParent.get(n.id) ?? []) walk(child, id, false)
    }
    walk(root, parentId, true)

    // Settings that name other nodes (subnet lists, security groups, route targets) follow the
    // copies; names of nodes outside the copied set stay and the rules decide if they still fit.
    const refs = new Map([...idMap, ...localIds])
    let candidate = work
    const nodes = piece.map((p) => {
      const next = withNewConfig(candidate, { ...p, config: remapIds(p.config, refs) })
      candidate = { ...candidate, nodes: [...candidate.nodes, next] }
      return next
    })
    const verdict = evaluateChange(work, candidate)
    if (!verdict.allowed) {
      skipped.push({ name: root.name, findings: verdict.blocking })
      continue
    }
    work = candidate
    for (const [from, to] of localIds) idMap.set(from, to)
    added.push(...nodes)
  }

  for (const e of snap.edges) {
    const source = idMap.get(e.source)
    const target = idMap.get(e.target)
    if (!source || !target) continue
    const copy: DesignEdge = {
      ...structuredClone(e),
      id: newId('edge'),
      source,
      target,
      config: remapIds(e.config, idMap),
    }
    const { design: after } = applyConnection(work, copy)
    const verdict = evaluateChange(work, after)
    if (!verdict.allowed) {
      const name = (id: string) => work.nodes.find((n) => n.id === id)?.name ?? id
      skipped.push({
        name: `connection ${name(source)} to ${name(target)}`,
        findings: verdict.blocking,
      })
      continue
    }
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

/** Say exactly what was left out and which rule said no. */
function reportSkipped(skipped: PasteResult['skipped']): void {
  if (skipped.length === 0) return
  const message = skipped.map((s) => `Skipped ${s.name}: ${sentence(s.findings[0])}`).join(' ')
  useCanvasUi.getState().notify({
    severity: 'warn',
    message,
    findings: skipped[0]?.findings ?? [],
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
