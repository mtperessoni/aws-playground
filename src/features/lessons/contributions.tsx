import { BookOpen } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import '@/core/i18n'
import type { Contributions } from '@/core/shell/contributions'
import { useShellStore } from '@/core/shell/shellStore'
import { Button } from '@/ui'
import { LessonsPanel } from './LessonsPanel'

export const LESSONS_PANEL_ID = 'lessons'

/** Help > Lessons: opens the panel on whatever it last showed (the index when nothing is selected). */
function LessonsToolbarButton() {
  const { t } = useTranslation()
  const openPanel = useShellStore((s) => s.openPanel)
  return (
    <Button
      variant="ghost"
      size="sm"
      leadingIcon={<BookOpen />}
      onClick={() => openPanel(LESSONS_PANEL_ID, 'right')}
    >
      {t('lessons.ui.toolbar')}
    </Button>
  )
}

export default {
  panels: [
    {
      id: LESSONS_PANEL_ID,
      region: 'right',
      title: 'Lessons',
      icon: 'book-open',
      order: 20,
      component: LessonsPanel,
    },
  ],
  toolbar: [{ id: 'lessons-open', group: 'help', order: 10, component: LessonsToolbarButton }],
} satisfies Contributions
