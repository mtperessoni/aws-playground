import { useEffect } from 'react'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { useShellStore } from '@/core/shell/shellStore'

/** Always mounted: when a single component is selected, show its settings (REQ-001.9). */
export function SettingsAutoOpen() {
  const selected = useSelectionStore((s) => (s.nodeIds.length === 1 ? s.nodeIds[0] : null))
  const openPanel = useShellStore((s) => s.openPanel)
  useEffect(() => {
    if (selected) openPanel('settings', 'right')
  }, [selected, openPanel])
  return null
}
