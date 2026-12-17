import type { Edge, Node } from '@xyflow/react'
import { getComponent } from '@/core/catalog/registry'
import type { Design, DesignEdge, DesignNode, Point, Size } from '@/core/design/schema'
import { explain } from '@/core/i18n'
import type { Finding } from '@/core/rules/types'
import type {
  EdgeIssueText,
  EdgeOverlay,
  EdgeParticles,
  NodeOverlay,
  VirtualEdge,
} from '@/core/shell/overlayStore'
import type { BoundaryKind, BoundaryState, CategoryId, EdgeKind } from '@/ui'
import { isContainerType, LEAF_SIZE, layoutOf, minSizes } from './geometry'
import type { DragState } from './store'

/**
 * Design to React Flow. The design in `useDesignStore` is the source of truth; these functions
 * derive what React Flow draws from it plus the transient state of the moment (selection, a drag
 * in progress, findings, overlays). Unchanged nodes keep their exact object so React Flow and the
 * memoised node components skip them (ADR-0015).
 */

export type Validation = 'warning' | 'error'
export type ConnectHint = 'valid' | 'invalid' | undefined

export type ResourceData = {
  nodeId: string
  parentId?: string
  typeId: string
  icon: string
  category?: CategoryId
  name: string
  subtitle?: string
  /** Where the component runs when the drawing cannot show it (see `subnetPlacement`). */
  placement?: string
  validation?: Validation
  overlay?: NodeOverlay
  dimmed: boolean
  connect: ConnectHint
  external: boolean
}

export type ContainerData = {
  nodeId: string
  parentId?: string
  typeId: string
  boundary: BoundaryKind
  name: string
  meta?: string
  state: BoundaryState
  minWidth: number
  minHeight: number
  connect: ConnectHint
}

export type ResourceNode = Node<ResourceData, 'resource'>
export type ContainerNode = Node<ContainerData, 'container'>
export type FlowNode = ResourceNode | ContainerNode

export type FlowEdgeData = {
  kind: EdgeKind
  label?: string
  animated?: boolean
  /** Thickness multiplier from the requests per second flowing through the edge. */
  weight: number
  virtual: boolean
  /** Requests drawn as dots travelling the edge while a run plays. */
  particles?: EdgeParticles
  /** The path walk is crossing this edge now. */
  pulse?: boolean
  /** Why the requests of this edge fail or stop, shown on the edge. */
  issue?: EdgeIssue
}
export type FlowEdge = Edge<FlowEdgeData, 'flow'>

const SUBTITLE_KEYS = [
  'instanceType',
  'instanceClass',
  'nodeType',
  'engine',
  'runtime',
  'scheme',
  'cidr',
  'zone',
  'code',
]

export function subtitleOf(node: DesignNode): string | undefined {
  for (const key of SUBTITLE_KEYS) {
    const v = node.config[key]
    if (typeof v === 'string' && v) return v
  }
  return undefined
}

function boundaryOf(type: string, isPublic: boolean): BoundaryKind {
  if (type === 'region') return 'region'
  if (type === 'az') return 'az'
  if (type === 'subnet') return isPublic ? 'subnet-public' : 'subnet-private'
  return 'vpc'
}

/** Worst finding per node: a block is an error, a warning is a warning. */
export function validationByNode(findings: readonly Finding[]): Map<string, Validation> {
  const out = new Map<string, Validation>()
  for (const f of findings) {
    const level: Validation = f.severity === 'block' ? 'error' : 'warning'
    for (const id of f.nodeIds) if (out.get(id) !== 'error') out.set(id, level)
  }
  return out
}

export function validationByEdge(findings: readonly Finding[]): Map<string, Validation> {
  const out = new Map<string, Validation>()
  for (const f of findings) {
    const level: Validation = f.severity === 'block' ? 'error' : 'warning'
    for (const id of f.edgeIds) if (out.get(id) !== 'error') out.set(id, level)
  }
  return out
}

const focusOf = (id: string | undefined) => (id ? { focusNodeId: id } : {})

/** A problem shown on an edge: a finding of the design, or a hop a run found blocked. */
export interface EdgeIssue extends EdgeIssueText {
  tone: 'warn' | 'fail'
}

/**
 * The worst finding of each edge, in words (`findings` come sorted, blocks first). Best-practice
 * advice is not a problem of the edge and is left out.
 */
export function edgeIssues(findings: readonly Finding[], design?: Design): Map<string, EdgeIssue> {
  const targets = new Map(design?.edges.map((e) => [e.id, e.target]) ?? [])
  const out = new Map<string, EdgeIssue>()
  for (const f of findings) {
    if (f.severity === 'advice') continue
    for (const id of f.edgeIds) {
      if (out.has(id)) continue
      out.set(id, {
        tone: f.severity === 'block' ? 'fail' : 'warn',
        text: explain(f.what),
        ...(f.why ? { detail: explain(f.why) } : {}),
        ...focusOf(f.focusNodeId ?? targets.get(id) ?? f.nodeIds[0]),
      })
    }
  }
  return out
}

export interface FlowInputs {
  design: Design
  selected: ReadonlySet<string>
  validation: ReadonlyMap<string, Validation>
  overlay: Readonly<Record<string, NodeOverlay>>
  publicSubnets: ReadonlySet<string>
  /** The placement line of each node that has one, by node id (see `subnetPlacements`). */
  placements: ReadonlyMap<string, string>
  drag: DragState | null
  connect: { sourceId: string; targets: ReadonlyMap<string, boolean> } | null
  /** Positions and sizes React Flow reports while a drag or a resize is in progress. */
  livePositions: ReadonlyMap<string, Point>
  liveSizes: ReadonlyMap<string, Size>
  /** What React Flow measured for resource cards (their height depends on their content). */
  measured: ReadonlyMap<string, Size>
  /** Pseudo nodes for `external:<name>` ends of virtual edges. */
  externals: readonly string[]
}

interface CacheEntry {
  sig: readonly unknown[]
  node: FlowNode
}
export type NodeCache = Map<string, CacheEntry>

function same(a: readonly unknown[], b: readonly unknown[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false
  return true
}

/** Parents before children, as React Flow requires. Nodes whose parent is missing become roots. */
export function orderNodes(nodes: readonly DesignNode[]): DesignNode[] {
  const ids = new Set(nodes.map((n) => n.id))
  const byParent = new Map<string | null, DesignNode[]>()
  for (const n of nodes) {
    const key = n.parentId && ids.has(n.parentId) ? n.parentId : null
    const list = byParent.get(key) ?? []
    list.push(n)
    byParent.set(key, list)
  }
  const out: DesignNode[] = []
  const queue: (string | null)[] = [null]
  const seen = new Set<string>()
  while (queue.length) {
    const key = queue.shift() as string | null
    for (const n of byParent.get(key) ?? []) {
      if (seen.has(n.id)) continue
      seen.add(n.id)
      out.push(n)
      queue.push(n.id)
    }
  }
  return out
}

export const EXTERNAL_PREFIX = 'external:'

export function buildFlowNodes(
  inputs: FlowInputs,
  cache: NodeCache,
  previous: readonly FlowNode[] = [],
): FlowNode[] {
  const { design, drag } = inputs
  const mins = minSizes(design, inputs.measured)
  const live = new Set<string>()
  const out: FlowNode[] = []
  const ids = new Set(design.nodes.map((n) => n.id))

  for (const n of orderNodes(design.nodes)) {
    live.add(n.id)
    const selected = inputs.selected.has(n.id)
    const validation = inputs.validation.get(n.id)
    const overlay = inputs.overlay[n.id]
    const livePos = inputs.livePositions.get(n.id)
    const liveSize = inputs.liveSizes.get(n.id)
    const hint: ConnectHint = inputs.connect
      ? n.id === inputs.connect.sourceId
        ? undefined
        : inputs.connect.targets.get(n.id)
          ? 'valid'
          : 'invalid'
      : undefined
    const parentId = n.parentId && ids.has(n.parentId) ? n.parentId : undefined
    const def = getComponent(n.type)
    const container = isContainerType(n.type)
    const inDrag = drag && !drag.exclude.has(n.id)

    if (container) {
      const isPublic = inputs.publicSubnets.has(n.id)
      const state: BoundaryState = inDrag
        ? drag.accepting.has(n.id)
          ? 'accepting'
          : 'dimmed'
        : validation === 'error'
          ? 'violation'
          : 'default'
      const min = mins.get(n.id) as Size
      const size = liveSize ?? layoutOf(design).get(n.id)?.box ?? { width: 240, height: 160 }
      const sig = [
        n,
        parentId,
        selected,
        state,
        isPublic,
        livePos,
        liveSize,
        min.width,
        min.height,
        hint,
      ] as const
      const hit = cache.get(n.id)
      if (hit && same(hit.sig, sig)) {
        out.push(hit.node)
        continue
      }
      const node: ContainerNode = {
        id: n.id,
        type: 'container',
        parentId,
        position: livePos ?? n.position,
        width: size.width,
        height: size.height,
        selected,
        data: {
          nodeId: n.id,
          parentId,
          typeId: n.type,
          boundary: boundaryOf(n.type, isPublic),
          name: n.name,
          meta: typeof n.config.cidr === 'string' ? n.config.cidr : undefined,
          state,
          minWidth: min.width,
          minHeight: min.height,
          connect: hint,
        },
      }
      cache.set(n.id, { sig, node })
      out.push(node)
      continue
    }

    const dimmed = Boolean(inDrag)
    const placement = inputs.placements.get(n.id)
    const sig = [
      n,
      parentId,
      selected,
      validation,
      overlay,
      dimmed,
      livePos,
      hint,
      placement,
    ] as const
    const hit = cache.get(n.id)
    if (hit && same(hit.sig, sig)) {
      out.push(hit.node)
      continue
    }
    const measured = inputs.measured.get(n.id)
    const node: ResourceNode = {
      id: n.id,
      type: 'resource',
      parentId,
      position: livePos ?? n.position,
      initialWidth: LEAF_SIZE.width,
      initialHeight: measured?.height ?? LEAF_SIZE.height,
      measured: measured ? { width: measured.width, height: measured.height } : undefined,
      selected,
      data: {
        nodeId: n.id,
        parentId,
        typeId: n.type,
        icon: def?.icon ?? n.type,
        category: def?.category,
        name: n.name || def?.label || n.type,
        subtitle: subtitleOf(n),
        placement,
        validation,
        overlay,
        dimmed,
        connect: hint,
        external: false,
      },
    }
    cache.set(n.id, { sig, node })
    out.push(node)
  }

  // Pseudo nodes for the outside world (a vendor backend), drawn to the right of the design.
  if (inputs.externals.length) {
    const layout = layoutOf(design)
    let right = 0
    let top = 0
    for (const p of layout.values()) {
      right = Math.max(right, p.box.x + p.box.width)
      top = Math.min(top, p.box.y)
    }
    inputs.externals.forEach((id, i) => {
      live.add(id)
      const position = { x: right + 120, y: top + i * 96 }
      const sig = [id, position.x, position.y] as const
      const hit = cache.get(id)
      if (hit && same(hit.sig, sig)) {
        out.push(hit.node)
        return
      }
      const name = id.slice(EXTERNAL_PREFIX.length)
      const node: ResourceNode = {
        id,
        type: 'resource',
        position,
        initialWidth: LEAF_SIZE.width,
        initialHeight: LEAF_SIZE.height,
        draggable: false,
        selectable: false,
        deletable: false,
        data: {
          nodeId: id,
          typeId: 'backend',
          icon: 'backend',
          name,
          subtitle: 'Outside AWS',
          dimmed: false,
          connect: undefined,
          external: true,
        },
      }
      cache.set(id, { sig, node })
      out.push(node)
    })
  }

  for (const id of cache.keys()) if (!live.has(id)) cache.delete(id)
  if (out.length === previous.length && out.every((n, i) => n === previous[i])) {
    return previous as FlowNode[]
  }
  return out
}

/** Which kind of line an edge is drawn with. */
export function edgeKindOf(edge: DesignEdge): EdgeKind {
  switch (edge.type) {
    case 'traffic':
      return 'traffic'
    case 'telemetry':
      return 'telemetry'
    case 'association':
    case 'security-group':
    case 'peering':
    case 'route':
      return 'route'
    default:
      return 'traffic'
  }
}

export function formatRps(rps: number): string {
  if (rps >= 1000) return `${(rps / 1000).toFixed(rps >= 10_000 ? 0 : 1)}k rps`
  return `${Math.round(rps)} rps`
}

interface EdgeCacheEntry {
  sig: readonly unknown[]
  edge: FlowEdge
}
export type EdgeCache = Map<string, EdgeCacheEntry>

export interface EdgeInputs {
  design: Design
  selected: ReadonlySet<string>
  validation: ReadonlyMap<string, Validation>
  overlay: Readonly<Record<string, EdgeOverlay>>
  virtualEdges: readonly VirtualEdge[]
  /** The finding of each edge that has one (see `edgeIssues`). */
  issues?: ReadonlyMap<string, EdgeIssue>
}

export function buildFlowEdges(
  inputs: EdgeInputs,
  cache: EdgeCache,
  previous: readonly FlowEdge[] = [],
): FlowEdge[] {
  const out: FlowEdge[] = []
  const live = new Set<string>()
  const nodeIds = new Set(inputs.design.nodes.map((n) => n.id))
  for (const e of inputs.design.edges) {
    if (!nodeIds.has(e.source) || !nodeIds.has(e.target)) continue
    live.add(e.id)
    const selected = inputs.selected.has(e.id)
    const validation = inputs.validation.get(e.id)
    const overlay = inputs.overlay[e.id]
    const finding = inputs.issues?.get(e.id)
    const sig = [e, selected, validation, overlay, finding] as const
    const hit = cache.get(e.id)
    if (hit && same(hit.sig, sig)) {
      out.push(hit.edge)
      continue
    }
    // What a run found blocked on this edge outranks what the rules expect of it.
    const issue: EdgeIssue | undefined = overlay?.issue
      ? { ...overlay.issue, tone: 'fail' }
      : finding
    const failing = validation === 'error' || overlay?.status === 'fail'
    const rps = overlay?.rps
    const edge: FlowEdge = {
      id: e.id,
      source: e.source,
      target: e.target,
      type: 'flow',
      selected,
      data: {
        kind: failing ? 'blocked' : edgeKindOf(e),
        label: e.name ?? overlay?.label ?? (rps !== undefined ? formatRps(rps) : undefined),
        animated: overlay?.animated,
        weight: rps ? Math.min(3, 1 + Math.log10(1 + rps) / 3) : 1,
        virtual: false,
        particles: overlay?.particles,
        pulse: overlay?.pulse,
        ...(issue ? { issue } : {}),
      },
    }
    cache.set(e.id, { sig, edge })
    out.push(edge)
  }
  for (const v of inputs.virtualEdges) {
    const id = `virtual:${v.id}`
    if (
      !nodeIds.has(v.source) ||
      (!nodeIds.has(v.target) && !v.target.startsWith(EXTERNAL_PREFIX))
    ) {
      continue
    }
    live.add(id)
    const sig = [v] as const
    const hit = cache.get(id)
    if (hit && same(hit.sig, sig)) {
      out.push(hit.edge)
      continue
    }
    const edge: FlowEdge = {
      id,
      source: v.source,
      target: v.target,
      type: 'flow',
      selectable: false,
      focusable: false,
      deletable: false,
      data: {
        kind: v.kind === 'telemetry' ? 'telemetry' : 'traffic',
        label: v.label,
        animated: v.animated,
        weight: 1,
        virtual: true,
      },
    }
    cache.set(id, { sig, edge })
    out.push(edge)
  }
  for (const id of cache.keys()) if (!live.has(id)) cache.delete(id)
  if (out.length === previous.length && out.every((e, i) => e === previous[i])) {
    return previous as FlowEdge[]
  }
  return out
}

/** Names of the `external:<name>` ends used by virtual edges. */
export function externalIds(virtualEdges: readonly VirtualEdge[]): string[] {
  return [
    ...new Set(virtualEdges.map((v) => v.target).filter((t) => t.startsWith(EXTERNAL_PREFIX))),
  ].sort()
}
