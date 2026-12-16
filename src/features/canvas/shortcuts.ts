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

/**
 * Keyboard commands of the canvas. Undo and redo work anywhere outside a text field; the commands
 * that act on the selection (delete, copy, paste, duplicate, rename) only when focus is on the
 * canvas or nothing is focused, so a button in another panel never deletes a node.
 */
export function handleCanvasKey(e: KeyboardEvent, canvas: HTMLElement | null): boolean {
  if (e.defaultPrevented || isEditableTarget(e.target)) return false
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

  const active = document.activeElement
  const onCanvas = !active || active === document.body || Boolean(canvas?.contains(active))
  if (!onCanvas) return false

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
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [root])
}
