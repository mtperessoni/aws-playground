import { Scale } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { LessonSummary } from '@/core/lessons'
import { openLesson } from '@/core/shell/shellStore'
import {
  CATEGORY_STYLES,
  type CategoryId,
  ComponentIcon,
  categoryOf,
  EmptyState,
  SearchInput,
} from '@/ui'
import { useLessonData } from './data'

function matches(l: LessonSummary, q: string): boolean {
  const needle = q.trim().toLowerCase()
  if (!needle) return true
  return [l.title, l.summary, l.id].some((text) => text.toLowerCase().includes(needle))
}

function LessonRow({ lesson }: { lesson: LessonSummary }) {
  return (
    <li>
      <button
        type="button"
        data-lesson-id={lesson.id}
        onClick={() => openLesson({ lessonId: lesson.id })}
        className="focus-ring flex w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-surface-hover"
      >
        {lesson.kind === 'component' ? (
          <ComponentIcon id={lesson.id} tile size="sm" />
        ) : (
          <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-surface-sunken text-fg-muted [&_svg]:size-4">
            <Scale aria-hidden />
          </span>
        )}
        <span className="min-w-0">
          <span className="block text-sm font-medium leading-5 text-fg">{lesson.title}</span>
          <span className="block text-xs leading-4 text-fg-muted">{lesson.summary}</span>
        </span>
      </button>
    </li>
  )
}

/** All lessons grouped by category, then the comparison lessons, with a search box. */
export function LessonIndex({ query, onQuery }: { query: string; onQuery: (q: string) => void }) {
  const { t, i18n } = useTranslation()
  const { lessons } = useLessonData()
  const all = useMemo(() => lessons.listLessons(i18n.language), [lessons, i18n.language])
  const found = all.filter((l) => matches(l, query))

  const groups = new Map<CategoryId, LessonSummary[]>()
  for (const l of found) {
    if (l.kind !== 'component') continue
    const id = categoryOf(l.id)
    groups.set(id, [...(groups.get(id) ?? []), l])
  }
  const comparisons = found.filter((l) => l.kind === 'comparison')
  const ordered = (Object.keys(CATEGORY_STYLES) as CategoryId[]).filter((id) => groups.has(id))

  return (
    <div className="flex flex-col gap-4 p-3">
      <p className="text-sm leading-5 text-fg-muted">{t('lessons.ui.indexIntro')}</p>
      <SearchInput
        aria-label={t('lessons.ui.searchLabel')}
        placeholder={t('lessons.ui.searchPlaceholder')}
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        onClear={() => onQuery('')}
      />
      {found.length === 0 ? (
        <EmptyState
          title={t('lessons.ui.noResults', { query: query.trim() })}
          description={t('lessons.ui.noResultsHint')}
        />
      ) : null}
      {ordered.length > 0 ? (
        <section aria-labelledby="lessons-components-h" className="flex flex-col gap-3">
          <h2 id="lessons-components-h" className="sr-only">
            {t('lessons.ui.components')}
          </h2>
          {ordered.map((id) => (
            // biome-ignore lint/a11y/useSemanticElements: a titled list group, not a form fieldset
            <div key={id} role="group" aria-labelledby={`lessons-cat-${id}`}>
              <h3
                id={`lessons-cat-${id}`}
                className={`px-2 text-xs font-semibold uppercase tracking-wide ${CATEGORY_STYLES[id].text}`}
              >
                {CATEGORY_STYLES[id].label}
              </h3>
              <ul className="mt-1 flex flex-col">
                {(groups.get(id) ?? []).map((l) => (
                  <LessonRow key={l.id} lesson={l} />
                ))}
              </ul>
            </div>
          ))}
        </section>
      ) : null}
      {comparisons.length > 0 ? (
        <section aria-labelledby="lessons-comparisons-h">
          <h3
            id="lessons-comparisons-h"
            className="px-2 text-xs font-semibold uppercase tracking-wide text-fg-muted"
          >
            {t('lessons.ui.comparisons')}
          </h3>
          <ul className="mt-1 flex flex-col">
            {comparisons.map((l) => (
              <LessonRow key={l.id} lesson={l} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}
