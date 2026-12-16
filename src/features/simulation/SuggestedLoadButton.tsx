import { Rocket } from 'lucide-react'
import { useDesignStore } from '@/core/store/designStore'
import { templateOfDesign } from '@/features/templates/actions'
import { checkOutcome } from '@/modules/templates/suggestedLoad'
import { Button, toast } from '@/ui'
import { nextExtension, readExtension } from './engine'
import { t } from './i18n'
import { checkProfile } from './profileForm'
import { useSimStore } from './store'
import { profileOfSuggestedLoad } from './suggestedLoad'

/**
 * Template designs only: sets the template's suggested load (one undo step), runs it and says
 * whether the outcome is the one the template promised (REQ-006.5, REQ-006.7).
 */
export function SuggestedLoadButton() {
  const design = useDesignStore((s) => s.design)
  const busy = useSimStore((s) => s.phase !== 'idle')
  const template = templateOfDesign(design)
  if (!template) return null

  const go = async () => {
    const checked = checkProfile(profileOfSuggestedLoad(template.load))
    if (!checked.ok) return
    const store = useDesignStore.getState()
    const next = nextExtension(store.design, { profile: checked.profile })
    if (JSON.stringify(next) !== JSON.stringify(readExtension(store.design))) {
      store.commit((d) => {
        d.extensions.simulation = next
      })
    }
    await useSimStore.getState().run()
    const { report } = useSimStore.getState()
    if (!report) return
    const check = checkOutcome(template.expected, {
      firstFailure: report.firstFailure ? { nodeId: report.firstFailure.nodeId } : null,
    })
    if (check.ok) toast.success(t('sim.suggested.met', { summary: template.expected.summary }))
    else toast.warning(t('sim.suggested.differs', { problem: check.problems.join(' ') }))
  }

  return (
    <Button
      size="sm"
      variant="secondary"
      leadingIcon={<Rocket aria-hidden />}
      loading={busy}
      title={template.load.rationale}
      onClick={() => void go()}
    >
      {t('sim.suggested.button')}
    </Button>
  )
}
