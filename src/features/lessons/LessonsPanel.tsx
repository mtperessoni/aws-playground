import { ArrowLeft, ArrowRight, List } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { closeLesson, useShellStore } from '@/core/shell/shellStore'
import { Button, IconButton } from '@/ui'
import { useLessonHistory } from './history'
import { LessonIndex } from './LessonIndex'
import { LessonView } from './LessonView'

/** The panel's own bar: back and forward through the lessons opened here, and the index. */
function HistoryBar({ onIndex, indexActive }: { onIndex: () => void; indexActive: boolean }) {
  const { t } = useTranslation()
  const canBack = useLessonHistory((s) => s.index > 0)
  const canForward = useLessonHistory((s) => s.index < s.entries.length - 1)
  const back = useLessonHistory((s) => s.back)
  const forward = useLessonHistory((s) => s.forward)
  return (
    // biome-ignore lint/a11y/useSemanticElements: a labelled group of buttons, not a form fieldset
    <div
      role="group"
      data-sticky-bar
      aria-label={t('lessons.ui.historyLabel')}
      className="sticky top-0 z-sticky flex h-10 items-center gap-1 border-b border-border bg-surface px-2"
    >
      <IconButton
        label={t('lessons.ui.back')}
        icon={<ArrowLeft />}
        size="sm"
        disabled={!canBack}
        onClick={back}
      />
      <IconButton
        label={t('lessons.ui.forward')}
        icon={<ArrowRight />}
        size="sm"
        disabled={!canForward}
        onClick={forward}
      />
      <Button
        variant="ghost"
        size="sm"
        className="ml-auto"
        leadingIcon={<List />}
        aria-pressed={indexActive}
        onClick={onIndex}
      >
        {t('lessons.ui.allLessons')}
      </Button>
    </div>
  )
}

/**
 * The right-region `lessons` panel: shows whatever `useShellStore().lesson` points at (opened by
 * `openLesson` from anywhere), or the index when nothing is selected (REQ-005.1).
 */
export function LessonsPanel() {
  const lesson = useShellStore((s) => s.lesson)
  const visible = useShellStore((s) => Object.values(s.openPanels).includes('lessons'))
  const record = useLessonHistory((s) => s.record)
  const [query, setQuery] = useState('')

  // Everything that sets the shell's lesson (a refusal, a link, a button) lands in the history.
  useEffect(() => record(lesson), [lesson, record])

  return (
    <div className="flex min-h-full flex-col" data-testid="lessons-panel">
      <HistoryBar onIndex={closeLesson} indexActive={lesson === null} />
      {lesson ? (
        <LessonView
          key={`${lesson.lessonId}#${lesson.section ?? ''}`}
          lessonRef={lesson}
          visible={visible}
          onIndex={closeLesson}
        />
      ) : (
        <LessonIndex query={query} onQuery={setQuery} />
      )}
    </div>
  )
}
