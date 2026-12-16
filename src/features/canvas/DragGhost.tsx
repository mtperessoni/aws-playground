import { createPortal } from 'react-dom'
import { getComponent } from '@/core/catalog/registry'
import { ComponentIcon } from '@/ui'
import { useCanvasUi } from './store'

/** What follows the pointer while a component is dragged out of the palette. */
export function DragGhost() {
  const ghost = useCanvasUi((s) => s.ghost)
  if (!ghost) return null
  const def = getComponent(ghost.type)
  const at = ghost.returnTo ?? ghost
  return createPortal(
    <div
      aria-hidden
      data-testid="drag-ghost"
      data-returning={ghost.returnTo ? 'true' : undefined}
      className="canvas-ghost pointer-events-none fixed top-0 left-0 z-popover flex items-center gap-2 rounded-lg border border-border-strong bg-surface-raised px-2 py-1.5 text-sm font-medium text-fg shadow-lg"
      style={{
        transform: `translate(${at.x + 8}px, ${at.y + 8}px)`,
        opacity: ghost.returnTo ? 0 : 1,
      }}
    >
      <ComponentIcon id={ghost.type} icon={def?.icon} category={def?.category} tile size="md" />
      {def?.label ?? ghost.type}
    </div>,
    document.body,
  )
}
