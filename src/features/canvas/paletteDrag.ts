import { indexDesign } from '@/core/design/design'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { useDesignStore } from '@/core/store/designStore'
import { type PlaceResult, placeComponent, planPlacement } from './actions'
import { containerAt, isContainerType } from './geometry'
import { getCanvasBridge, useCanvasUi } from './store'
import { placementAnswers } from './verdicts'

/**
 * Dragging a component out of the palette. Pointer events instead of the HTML drag-and-drop API:
 * the browser's drag image cannot be styled, its drop target gets no pointer position while the
 * drag is going, and a refused drop could not fly back to the palette. The controller runs on
 * `window` for the length of one drag, asks the rules once which containers accept the component
 * (REQ-001.2), and on release places it through `placeComponent` (REQ-001.3, REQ-001.4).
 */

const THRESHOLD = 4
const RETURN_MS = 260

interface Session {
  type: string
  startX: number
  startY: number
  origin: { x: number; y: number }
  active: boolean
}

let session: Session | null = null
let suppressClick = false
let returnTimer: ReturnType<typeof setTimeout> | undefined

/** After a drag the browser may still fire `click` on the item: swallow that one. */
export function consumeSuppressedClick(): boolean {
  const was = suppressClick
  suppressClick = false
  return was
}

function stop(): void {
  window.removeEventListener('pointermove', onMove)
  window.removeEventListener('pointerup', onUp)
  window.removeEventListener('pointercancel', onCancel)
  window.removeEventListener('keydown', onKey)
  session = null
  useCanvasUi.getState().setDrag(null)
}

function activate(s: Session): void {
  s.active = true
  const design = useDesignStore.getState().design
  const answers = placementAnswers(design, s.type)
  const accepting = new Set<string>()
  for (const [id, a] of answers.containers) if (a.allowed) accepting.add(id)
  useCanvasUi.getState().setDrag({
    type: s.type,
    accepting,
    exclude: new Set(),
    rootAccepts: answers.root.allowed,
  })
}

function onMove(e: PointerEvent): void {
  const s = session
  if (!s) return
  if (!s.active) {
    if (Math.hypot(e.clientX - s.startX, e.clientY - s.startY) < THRESHOLD) return
    activate(s)
  }
  useCanvasUi.getState().setGhost({ type: s.type, x: e.clientX, y: e.clientY })
}

function flyBack(s: Session, from: { x: number; y: number }): void {
  const ui = useCanvasUi.getState()
  ui.setGhost({ type: s.type, x: from.x, y: from.y })
  // Next frame: the ghost has been drawn at the release point, now send it home.
  requestAnimationFrame(() => {
    useCanvasUi.getState().setGhost({ type: s.type, x: from.x, y: from.y, returnTo: s.origin })
  })
  clearTimeout(returnTimer)
  returnTimer = setTimeout(() => useCanvasUi.getState().setGhost(null), RETURN_MS)
}

function onUp(e: PointerEvent): void {
  const s = session
  if (!s) return
  const wasActive = s.active
  stop()
  if (!wasActive) return // a click: the item's own click handler adds the component
  suppressClick = true
  setTimeout(() => {
    suppressClick = false
  }, 0)
  const point = getCanvasBridge()?.toFlow(e.clientX, e.clientY)
  if (!point) {
    flyBack(s, { x: e.clientX, y: e.clientY })
    return
  }
  const design = useDesignStore.getState().design
  const parent = containerAt(design, point)
  const result = placeComponent(s.type, { parentId: parent?.id ?? null, at: point })
  if (result.ok) {
    useCanvasUi.getState().setGhost(null)
    useSelectionStore.getState().select({ nodeIds: [result.nodeId] })
  } else {
    flyBack(s, { x: e.clientX, y: e.clientY })
  }
}

function onCancel(): void {
  if (!session) return
  stop()
  useCanvasUi.getState().setGhost(null)
}

function onKey(e: KeyboardEvent): void {
  if (e.key === 'Escape') onCancel()
}

export function beginPaletteDrag(
  type: string,
  e: { button: number; clientX: number; clientY: number; currentTarget: Element },
): void {
  if (e.button !== 0 || session) return
  const rect = e.currentTarget.getBoundingClientRect()
  session = {
    type,
    startX: e.clientX,
    startY: e.clientY,
    origin: { x: rect.left + 24, y: rect.top + rect.height / 2 },
    active: false,
  }
  clearTimeout(returnTimer)
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onCancel)
  window.addEventListener('keydown', onKey)
}

/**
 * The keyboard (and click) way to add a component: it goes into the selected container when the
 * rules accept it there, else into the nearest container above that does, else onto the canvas.
 * When nothing accepts it, the first candidate's refusal is shown.
 */
export function addFromPalette(type: string): PlaceResult {
  const design = useDesignStore.getState().design
  const sel = useSelectionStore.getState().nodeIds
  const chain: (string | null)[] = []
  const picked = sel.length === 1 ? design.nodes.find((n) => n.id === sel[0]) : undefined
  if (picked) {
    if (isContainerType(picked.type)) chain.push(picked.id)
    for (const a of indexDesign(design).ancestors(picked.id)) chain.push(a.id)
  }
  chain.push(null)
  const target = chain.find((parentId) => planPlacement(type, { parentId })?.verdict.allowed)
  const result = placeComponent(type, {
    parentId: target === undefined ? (chain[0] ?? null) : target,
  })
  if (result.ok) useSelectionStore.getState().select({ nodeIds: [result.nodeId] })
  return result
}
