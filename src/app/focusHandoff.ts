import type { PanelRegion } from '@/core/shell/contributions'

/**
 * Collapsing a panel unmounts the button that was clicked, and opening one unmounts the rail
 * button. The clicker asks here for focus to land on the control that replaces it; the new
 * control takes the request when it mounts. Nothing is requested at start-up, so the shell
 * never steals focus on load.
 */
let pending: { kind: 'rail' | 'tabs'; region: PanelRegion } | null = null

export function requestFocus(kind: 'rail' | 'tabs', region: PanelRegion): void {
  pending = { kind, region }
}

export function takeFocusRequest(kind: 'rail' | 'tabs', region: PanelRegion): boolean {
  if (pending?.kind === kind && pending.region === region) {
    pending = null
    return true
  }
  return false
}
