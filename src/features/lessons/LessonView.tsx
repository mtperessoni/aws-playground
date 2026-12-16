import { FlaskConical, List } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { LessonRef } from '@/core/rules/types'
import { openLesson } from '@/core/shell/shellStore'
import { useDesignStore } from '@/core/store/designStore'
import {
  Badge,
  Button,
  CATEGORY_STYLES,
  Callout,
  ConfirmDialog,
  categoryOf,
  cn,
  EmptyState,
  toast,
} from '@/ui'
import { Blocks } from './Blocks'
import { SectionNavContext } from './context'
import { useLessonData } from './data'
import { LessonDiagram } from './LessonDiagram'
import { LINK_CLASS } from './LessonLink'
import { resolveLesson, sectionSelector } from './resolve'
import { scrollToElement } from './scroll'

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

/** "Try it" (REQ-005.7): loads the module's minimal valid example, asking first when work is unsaved. */
function TryIt({ componentId }: { componentId: string }) {
  const { t } = useTranslation()
  const { examples } = useLessonData()
  const dirty = useDesignStore((s) => s.dirty)
  const [confirm, setConfirm] = useState(false)
  const example = examples.find((e) => e.componentId === componentId)
  if (!example) return null

  const load = () => {
    useDesignStore.getState().load(example.build())
    toast.success(t('lessons.ui.tryItLoaded', { title: example.title }))
  }
  return (
    <>
      <Button
        variant="primary"
        size="sm"
        leadingIcon={<FlaskConical />}
        title={t('lessons.ui.tryItHint')}
        onClick={() => (dirty ? setConfirm(true) : load())}
      >
        {t('lessons.ui.tryIt')}
      </Button>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t('lessons.ui.tryItConfirmTitle')}
        description={t('lessons.ui.tryItConfirmBody')}
        confirmLabel={t('lessons.ui.tryItConfirm')}
        cancelLabel={t('lessons.ui.cancel')}
        tone="danger"
        onConfirm={() => {
          setConfirm(false)
          load()
        }}
      />
    </>
  )
}

/** One lesson: title, diagram, section navigation, the sections, related lessons. */
export function LessonView({
  lessonRef,
  visible,
  onIndex,
}: {
  lessonRef: LessonRef
  /** The panel is on screen. A hidden panel cannot scroll, so the scroll waits for this. */
  visible: boolean
  onIndex: () => void
}) {
  const { t, i18n } = useTranslation()
  const { lessons } = useLessonData()
  const resolved = resolveLesson(lessons, lessonRef.lessonId, i18n.language)
  const top = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState<string | undefined>(lessonRef.section)

  // A new reference (a refusal link, a related lesson, back/forward) resets the highlight, then
  // scrolls once the panel is on screen. The same reference opened again scrolls again.
  useEffect(() => {
    setActive(lessonRef.section)
  }, [lessonRef])

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll only on a new reference or when shown
  useEffect(() => {
    if (!visible || !resolved) return
    // Two frames: a panel that has just opened is still being sized by the resizable layout, and
    // a scroll measured before that lands in the wrong place. Landing is instant, never animated.
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        const target = lessonRef.section
          ? root.current?.querySelector(sectionSelector(lessonRef.section))
          : null
        const el = target ?? top.current
        if (el) scrollToElement(el, 'auto')
      })
    })
    return () => {
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
    }
  }, [lessonRef, visible, resolved?.lesson.id])

  if (!resolved) {
    return (
      <EmptyState
        title={t('lessons.ui.notFound')}
        description={t('lessons.ui.notFoundHint', { id: lessonRef.lessonId })}
        action={
          <Button size="sm" leadingIcon={<List />} onClick={onIndex}>
            {t('lessons.ui.allLessons')}
          </Button>
        }
      />
    )
  }

  const { lesson, sections } = resolved
  const category = lesson.kind === 'component' ? CATEGORY_STYLES[categoryOf(lesson.id)] : undefined
  const goTo = (slug: string) => {
    setActive(slug)
    const el = root.current?.querySelector(sectionSelector(slug))
    if (el) scrollToElement(el, prefersReducedMotion() ? 'auto' : 'smooth')
  }

  return (
    <SectionNavContext.Provider value={goTo}>
      <div ref={root} className="flex flex-col" data-lesson-id={lesson.id}>
        <div ref={top} className="flex flex-col gap-3 p-3">
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {category ? (
                <Badge tone="neutral" className={category.text}>
                  {category.label}
                </Badge>
              ) : (
                <Badge tone="brand">{t('lessons.ui.comparison')}</Badge>
              )}
            </div>
            <h2 className="text-xl font-semibold leading-7 text-fg">{lesson.title}</h2>
            <p className="leading-6 text-fg-muted">{lesson.summary}</p>
          </div>
          {resolved.fallback ? (
            <Callout tone="info" title={t('lessons.ui.fallbackTitle')}>
              {t('lessons.ui.fallbackBody')}
            </Callout>
          ) : null}
          {lesson.kind === 'component' ? (
            <div className="flex flex-wrap items-center gap-2">
              <TryIt componentId={lesson.id} />
            </div>
          ) : null}
          <LessonDiagram lesson={lesson} />
        </div>

        <nav
          data-sticky-bar
          aria-label={t('lessons.ui.sections')}
          className="sticky top-10 z-sticky border-y border-border bg-surface"
        >
          <ol className="flex gap-1 overflow-x-auto p-1.5">
            {sections.map((s) => (
              <li key={s.slug} className="shrink-0">
                <button
                  type="button"
                  data-nav-section={s.slug}
                  aria-current={active === s.slug ? 'location' : undefined}
                  onClick={() => goTo(s.slug)}
                  className={cn(
                    'focus-ring h-7 whitespace-nowrap rounded-md px-2 text-xs font-medium text-fg-muted hover:bg-surface-hover hover:text-fg',
                    'aria-[current=location]:bg-primary-subtle aria-[current=location]:font-semibold aria-[current=location]:text-primary-fg',
                    'aria-[current=location]:underline aria-[current=location]:decoration-2 aria-[current=location]:underline-offset-4',
                  )}
                >
                  {s.heading}
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <div className="flex flex-col gap-1 p-3">
          {sections.map((s) => {
            const highlighted = active === s.slug
            return (
              <section
                key={s.slug}
                id={`lesson-${lesson.id}-${s.slug}`}
                data-section={s.slug}
                data-highlighted={highlighted ? 'true' : undefined}
                aria-labelledby={`lesson-${lesson.id}-${s.slug}-h`}
                className={cn(
                  'flex flex-col gap-2 rounded-lg border-l-4 border-transparent px-3 py-2',
                  'data-[highlighted=true]:border-primary data-[highlighted=true]:bg-primary-subtle',
                )}
              >
                <h3
                  id={`lesson-${lesson.id}-${s.slug}-h`}
                  className="flex flex-wrap items-center gap-2 text-lg font-semibold leading-6 text-fg"
                >
                  {s.heading}
                  {highlighted ? (
                    <Badge tone="brand" size="sm">
                      {lessonRef.section === s.slug
                        ? t('lessons.ui.linkedSection')
                        : t('lessons.ui.currentSection')}
                    </Badge>
                  ) : null}
                  {s.fallback ? (
                    <Badge tone="outline" size="sm">
                      {t('lessons.ui.sectionFallback')}
                    </Badge>
                  ) : null}
                </h3>
                <Blocks blocks={s.blocks} label={t('lessons.ui.tableOf', { section: s.heading })} />
              </section>
            )
          })}

          {lesson.related.length > 0 ? (
            <section aria-labelledby={`lesson-${lesson.id}-related-h`} className="mt-2 px-3 py-2">
              <h3
                id={`lesson-${lesson.id}-related-h`}
                className="mb-2 text-lg font-semibold leading-6 text-fg"
              >
                {t('lessons.ui.related')}
              </h3>
              <ul className="flex flex-col gap-1.5">
                {lesson.related.map((id) => {
                  const other = lessons.getLesson(id, i18n.language)
                  if (!other) return null
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        className={LINK_CLASS}
                        onClick={() => openLesson({ lessonId: id })}
                      >
                        {other.title}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </SectionNavContext.Provider>
  )
}
