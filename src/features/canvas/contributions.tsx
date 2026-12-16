import { Redo2, Undo2 } from 'lucide-react'
import { useStore } from 'zustand'
import type { Contributions } from '@/core/shell/contributions'
import { redo, undo, useDesignStore } from '@/core/store/designStore'
import { IconButton } from '@/ui'
import { CanvasView } from './CanvasView'
import { Palette } from './Palette'

function UndoButton() {
  const steps = useStore(useDesignStore.temporal, (s) => s.pastStates.length)
  return (
    <IconButton
      label="Undo"
      shortcut="Ctrl+Z"
      icon={<Undo2 />}
      disabled={steps === 0}
      onClick={() => undo()}
    />
  )
}

function RedoButton() {
  const steps = useStore(useDesignStore.temporal, (s) => s.futureStates.length)
  return (
    <IconButton
      label="Redo"
      shortcut="Ctrl+Shift+Z"
      icon={<Redo2 />}
      disabled={steps === 0}
      onClick={() => redo()}
    />
  )
}

export default {
  canvas: CanvasView,
  panels: [
    {
      id: 'palette',
      region: 'left',
      title: 'Components',
      icon: 'layout-grid',
      order: 10,
      defaultOpen: true,
      component: Palette,
    },
  ],
  toolbar: [
    { id: 'canvas-undo', group: 'edit', order: 10, component: UndoButton },
    { id: 'canvas-redo', group: 'edit', order: 20, component: RedoButton },
  ],
} satisfies Contributions
