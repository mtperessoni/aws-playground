import { type RefObject, useEffect } from 'react'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { redo, undo, useDesignStore } from '@/core/store/designStore'
import { requestDelete } from './actions'
import { copySelection, duplicateSelection, pasteClipboard } from './clipboard'
import { useCanvasUi } from './store'

/** True when the key press belongs to a text control (the browser's own undo, delete and copy apply). */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (tag === 'INPUT') {
    const type = (target as HTMLInputElement).type
    return !['button', 'checkbox', 'radio', 'range', 'submit', 'reset'].includes(type)
  }
  return false
}

/** A modal dialog (confirmation, command palette, template gallery...) is open. */
export function isModalOpen(): boolean {
  return (
    useCanvasUi.getState().pendingDelete !== null ||
    document.querySelector('[role="dialog"], [role="alertdialog"]') !== null
  )
}

let lastPointerOnCanvas = false
/** Where the last pointer press happened: the canvas, or somewhere else on the page. */
export function setLastPointerOnCanvas(on: boolean): void {
  lastPointerOnCanvas = on
}

function hasTextSelection(): boolean {
  const sel = window.getSelection()
  return Boolean(sel && !sel.isCollapsed && sel.toString().length > 0)
}

/**
 * The commands that act on the selection belong to the canvas only while the learner is working on
 * it: focus is inside the canvas, or nothing has focus and the last press was on the canvas.
 * Reading a lesson (text selected, focus in a panel) must keep Ctrl+C, Ctrl+A and Backspace.
 */
function canvasHasTheKeyboard(canvas: HTMLElement | null): boolean {
  const active = document.activeElement
  if (active && active !== document.body) return Boolean(canvas?.contains(active))
  return lastPointerOnCanvas
}

/**
 * Keyboard commands of the canvas. Nothing runs while a modal dialog is open. Undo and redo work
 * anywhere outside a text field; the commands that act on the selection (delete, copy, paste,
 * duplicate, rename) only when the canvas has the keyboard, so a button in another panel never
 * deletes a node.
 */
export function handleCanvasKey(e: KeyboardEvent, canvas: HTMLElement | null): boolean {
  if (e.defaultPrevented || isEditableTarget(e.target) || isModalOpen()) return false
  const mod = e.ctrlKey || e.metaKey
  const key = e.key.toLowerCase()

  if (mod && key === 'z' && !e.shiftKey) {
    undo()
    return true
  }
  if (mod && ((key === 'z' && e.shiftKey) || key === 'y')) {
    redo()
    return true
  }

  if (!canvasHasTheKeyboard(canvas)) return false
  // Text the learner selected is theirs: copy and select-all stay with the browser.
  if (mod && (key === 'c' || key === 'a') && hasTextSelection()) return false

  if (e.key === 'Delete' || e.key === 'Backspace') {
    requestDelete()
    return true
  }
  if (mod && key === 'c') return copySelection()
  if (mod && key === 'v') {
    pasteClipboard()
    return true
  }
  if (mod && key === 'd') {
    duplicateSelection()
    return true
  }
  if (mod && key === 'a') {
    const ids = useDesignStore.getState().design.nodes.map((n) => n.id)
    useSelectionStore.getState().select({ nodeIds: ids })
    return true
  }
  if (e.key === 'F2') {
    const only = useSelectionStore.getState().nodeIds
    if (only.length === 1) useCanvasUi.getState().setRenaming(only[0] ?? null)
    return only.length === 1
  }
  if (e.key === 'Escape') {
    const ui = useCanvasUi.getState()
    if (ui.notice) ui.dismissNotice()
    else useSelectionStore.getState().clear()
    return true
  }
  return false
}

export function useCanvasShortcuts(root: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (handleCanvasKey(e, root.current)) e.preventDefault()
    }
    const onPointer = (e: PointerEvent) =>
      setLastPointerOnCanvas(e.target instanceof Node && Boolean(root.current?.contains(e.target)))
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onPointer, true)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onPointer, true)
    }
  }, [root])
}
