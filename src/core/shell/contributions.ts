import type { ComponentType } from 'react'

/**
 * Features plug into the app shell by exporting contributions from
 * `src/features/<feature>/contributions.tsx` (auto-discovered, no shared file to edit):
 *
 *   export default {
 *     panels: [{ id: 'violations', region: 'bottom', title: 'Problems', order: 10, component: ViolationsPanel }],
 *     toolbar: [{ id: 'save', group: 'file', order: 10, component: SaveButton }],
 *   } satisfies Contributions
 */
export type PanelRegion = 'left' | 'right' | 'bottom'
export type ToolbarGroup = 'file' | 'edit' | 'view' | 'run' | 'help'

export interface PanelContribution {
  /** Unique across features; used by `useShellStore().openPanel(id)`. */
  id: string
  region: PanelRegion
  title: string
  /** Lucide icon name for the tab (optional). */
  icon?: string
  /** Lower first. */
  order: number
  component: ComponentType
  /** Open on first load. */
  defaultOpen?: boolean
}

export interface ToolbarContribution {
  id: string
  group: ToolbarGroup
  order: number
  /** Renders its own control using the design system (Button, IconButton, Menu...). */
  component: ComponentType
}

export interface Contributions {
  /** Exactly one feature supplies the canvas (the builder). */
  canvas?: ComponentType
  panels?: PanelContribution[]
  toolbar?: ToolbarContribution[]
  /** Always mounted, for dialogs and global listeners (template gallery, shortcuts, toasts...). */
  overlays?: { id: string; component: ComponentType }[]
}
