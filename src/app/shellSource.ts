import { createContext, useContext } from 'react'
import { getCanvas, getOverlays, getPanels, getToolbar } from '@/core/shell/registry'

/** Where the shell reads its contributions from. The app uses the core registry; the gallery preview and tests can pass their own. */
export interface ShellSource {
  getCanvas: typeof getCanvas
  getOverlays: typeof getOverlays
  getPanels: typeof getPanels
  getToolbar: typeof getToolbar
}

export const registrySource: ShellSource = { getCanvas, getOverlays, getPanels, getToolbar }

export const ShellSourceContext = createContext<ShellSource>(registrySource)

/** True inside a preview frame: landmarks (banner, main) become plain regions so the page keeps one of each. */
export const EmbeddedContext = createContext(false)

export function useShellSource(): ShellSource {
  return useContext(ShellSourceContext)
}

/** Builds a source from one `Contributions` object (previews and tests). */
export function sourceFrom(c: import('@/core/shell/contributions').Contributions): ShellSource {
  return {
    getCanvas: () => c.canvas,
    getOverlays: () => c.overlays ?? [],
    getPanels: (region) =>
      (c.panels ?? [])
        .filter((p) => !region || p.region === region)
        .sort((a, b) => a.order - b.order),
    getToolbar: (group) =>
      (c.toolbar ?? [])
        .filter((t) => !group || t.group === group)
        .sort((a, b) => a.order - b.order),
  }
}
