import type { Design } from '@/core/design/schema'
import type { Finding } from '@/core/rules/types'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { useShellStore } from '@/core/shell/shellStore'
import type { SourceMapEntry } from '@/core/terraform'

/** Id of the export dialog in `useShellStore().dialogs`. */
export const TERRAFORM_DIALOG = 'terraform'
/** Id of the code view panel (bottom region: the right region switches to Settings whenever a component is selected, which would hide the code). */
export const TERRAFORM_PANEL = 'terraform'

export function openExportDialog(): void {
  useShellStore.getState().openDialog(TERRAFORM_DIALOG)
}

export function closeExportDialog(): void {
  useShellStore.getState().closeDialog(TERRAFORM_DIALOG)
}

export function openCodeView(): void {
  useShellStore.getState().openPanel(TERRAFORM_PANEL, 'bottom')
}

/** Select what a finding is about and ask the canvas to bring it into view (as the Problems panel does). */
export function focusFinding(finding: Finding): void {
  const sel = useSelectionStore.getState()
  const node = finding.nodeIds[0]
  if (node) sel.focus(node)
  else if (finding.edgeIds[0]) sel.select({ edgeIds: [finding.edgeIds[0]] })
}

/** Select the nodes that produced these blocks (REQ-010.7, code view to canvas). */
export function selectOriginOf(entries: readonly SourceMapEntry[]): string[] {
  const ids = [...new Set(entries.map((e) => e.nodeId))]
  const sel = useSelectionStore.getState()
  if (ids.length === 1) sel.focus(ids[0] as string)
  else if (ids.length > 1) sel.select({ nodeIds: ids })
  return ids
}

export function nodeLabel(design: Design, id: string): string {
  return design.nodes.find((n) => n.id === id)?.name || id
}
