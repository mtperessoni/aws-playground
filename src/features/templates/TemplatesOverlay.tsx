import { useEffect } from 'react'
import { useShellStore } from '@/core/shell/shellStore'
import { isFirstVisit, TEMPLATES_DIALOG } from './actions'
import { TemplatesDialog } from './TemplatesDialog'
import { TourCard } from './TourCard'

let offered = false

/**
 * Always mounted: the gallery dialog, the tour card, and the first-visit offer. The gallery opens
 * by itself once per page load when nothing is saved and the canvas is empty (REQ-006.1).
 */
export function TemplatesOverlay() {
  useEffect(() => {
    if (offered) return
    offered = true
    if (isFirstVisit()) useShellStore.getState().openDialog(TEMPLATES_DIALOG)
  }, [])
  return (
    <>
      <TemplatesDialog />
      <TourCard />
    </>
  )
}

/** Test support: forget that the offer was made. */
export function resetFirstVisitOffer(): void {
  offered = false
}
