import type { Contributions, PanelContribution, ToolbarContribution } from './contributions'

let all: Contributions[] = []

export function registerContributions(list: Contributions[]): void {
  all = list
}

export function getCanvas() {
  return all.find((c) => c.canvas)?.canvas
}
export function getPanels(region?: PanelContribution['region']): PanelContribution[] {
  return all
    .flatMap((c) => c.panels ?? [])
    .filter((p) => !region || p.region === region)
    .sort((a, b) => a.order - b.order)
}
export function getToolbar(group?: ToolbarContribution['group']): ToolbarContribution[] {
  return all
    .flatMap((c) => c.toolbar ?? [])
    .filter((t) => !group || t.group === group)
    .sort((a, b) => a.order - b.order)
}
export function getOverlays() {
  return all.flatMap((c) => c.overlays ?? [])
}
