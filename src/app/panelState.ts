import { useLayoutEffect } from 'react'
import type { PanelRegion } from '@/core/shell/contributions'
import { useShellStore } from '@/core/shell/shellStore'
import { type ShellSource, useShellSource } from './shellSource'

const REGIONS: PanelRegion[] = ['left', 'right', 'bottom']

/**
 * Brings `openPanels` in line with the registered panels:
 *  - a region nobody has touched opens its `defaultOpen` panel (an explicit close stays closed);
 *  - `openPanel(id)` without a region lands in `right`; if `id` belongs to another region, move it there.
 * Returns true when it changed the store.
 */
export function reconcilePanels(
  { getPanels }: ShellSource,
  prev?: Partial<Record<PanelRegion, string | null>>,
): boolean {
  const state = useShellStore.getState()
  const open = { ...state.openPanels }
  let changed = false

  // An id this source does not register (another source, a removed feature) is stale: forget it.
  for (const region of REGIONS) {
    const id = open[region]
    if (id && !getPanels().some((p) => p.id === id)) {
      open[region] = undefined
      changed = true
    }
  }

  for (const region of REGIONS) {
    if (open[region] !== undefined) continue
    const first = getPanels(region).find((p) => p.defaultOpen)
    if (first) {
      open[region] = first.id
      changed = true
    }
  }

  for (const region of REGIONS) {
    const id = open[region]
    if (!id) continue
    const owner = getPanels().find((p) => p.id === id)
    if (owner && owner.region !== region) {
      open[owner.region] = id
      // Put back what the wrongly targeted region showed before `openPanel(id)` landed there.
      const before = prev?.[region]
      const restorable = before && getPanels(region).some((p) => p.id === before)
      open[region] = restorable ? before : before === undefined ? undefined : null
      changed = true
    }
  }

  if (changed) useShellStore.setState({ openPanels: open })
  return changed
}

/** Keeps panel state consistent for the lifetime of the shell. */
export function usePanelReconciliation(): void {
  const source = useShellSource()
  // Layout effect: the default-open panels exist before the first paint.
  useLayoutEffect(() => {
    reconcilePanels(source)
    return useShellStore.subscribe((_state, before) => {
      reconcilePanels(source, before.openPanels)
    })
  }, [source])
}

/** The id open in a region, or null when it is closed or points at a panel that is not registered. */
export function activePanelId(
  source: ShellSource,
  region: PanelRegion,
  open: Partial<Record<PanelRegion, string | null>>,
) {
  const id = open[region]
  return id && source.getPanels(region).some((p) => p.id === id) ? id : null
}
