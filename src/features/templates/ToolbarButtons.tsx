import { LayoutTemplate, Route } from 'lucide-react'
import { useShellStore } from '@/core/shell/shellStore'
import { useDesignStore } from '@/core/store/designStore'
import { Button } from '@/ui'
import { TEMPLATES_DIALOG, templateOfDesign } from './actions'
import { useTourStore } from './tourStore'
import { useT } from './useT'

/** `file` group: opens the gallery. */
export function TemplatesButton() {
  const t = useT()
  const openDialog = useShellStore((s) => s.openDialog)
  return (
    <Button
      size="sm"
      variant="secondary"
      leadingIcon={<LayoutTemplate />}
      onClick={() => openDialog(TEMPLATES_DIALOG)}
    >
      {t('button')}
    </Button>
  )
}

/** `help` group: starts (or restarts) the tour of the template the open design came from. */
export function TourButton() {
  const t = useT()
  const design = useDesignStore((s) => s.design)
  const start = useTourStore((s) => s.start)
  const template = templateOfDesign(design)
  return (
    <Button
      size="sm"
      variant="ghost"
      leadingIcon={<Route />}
      disabled={!template}
      aria-label={t('tourButtonLabel')}
      onClick={() => template && start(template)}
    >
      {t('tourButton')}
    </Button>
  )
}
