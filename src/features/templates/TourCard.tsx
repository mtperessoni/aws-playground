import { ArrowLeft, ArrowRight, BookOpen, Check, X } from 'lucide-react'
import { type KeyboardEvent, useEffect, useRef } from 'react'
import { openLesson } from '@/core/shell/shellStore'
import { useDesignStore } from '@/core/store/designStore'
import { labelOfComponent } from '@/modules/templates/diff'
import { Button, Card, ComponentIcon, cn } from '@/ui'
import { templateOfDesign, useOpenRequest } from './actions'
import { NextStepPanel } from './NextStepPanel'
import { getTemplate, nextTemplateOf } from './registry'
import { useTourStore } from './tourStore'
import { useT } from './useT'

/**
 * The step card of a template tour (REQ-006.4): which component is on show, why it is there, a
 * link to its lesson, and back / next / exit. Keyboard: arrow keys move, Escape leaves. The
 * highlight itself is the canvas focus set by `tourStore`.
 */
export function TourCard() {
  const t = useT()
  const templateId = useTourStore((s) => s.templateId)
  const step = useTourStore((s) => s.step)
  const next = useTourStore((s) => s.next)
  const back = useTourStore((s) => s.back)
  const exit = useTourStore((s) => s.exit)
  const design = useDesignStore((s) => s.design)
  const request = useOpenRequest((s) => s.request)
  const primary = useRef<HTMLButtonElement>(null)

  const template = getTemplate(templateId)
  // The tour belongs to the copy it was started on: if the canvas now holds another design, drop it.
  const onThisDesign = template !== undefined && templateOfDesign(design)?.id === template.id
  const active = template !== undefined && onThisDesign

  // biome-ignore lint/correctness/useExhaustiveDependencies: refocus on every step so the keyboard keeps its place
  useEffect(() => {
    if (active) primary.current?.focus()
  }, [active, step])

  useEffect(() => {
    if (templateId && !onThisDesign) exit()
  }, [templateId, onThisDesign, exit])

  if (!active || !template) return null

  const total = template.tour.length
  const done = step >= total
  const current = done ? undefined : template.tour[step]
  const node = current ? design.nodes.find((n) => n.id === current.nodeId) : undefined
  const typeLabel = node ? labelOfComponent(node.type) : ''
  const following = nextTemplateOf(template)

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      exit()
    } else if (e.key === 'ArrowRight' && !done) {
      e.preventDefault()
      next()
    } else if (e.key === 'ArrowLeft' && step > 0) {
      e.preventDefault()
      back()
    }
  }

  return (
    <aside
      aria-label={t('tour.region')}
      data-testid="tour-card"
      data-step={step}
      onKeyDown={onKeyDown}
      className={cn(
        'fixed bottom-16 left-1/2 z-popover -translate-x-1/2',
        done ? 'w-[min(40rem,calc(100vw-2rem))]' : 'w-[min(32rem,calc(100vw-2rem))]',
      )}
    >
      <Card className="flex max-h-[70vh] flex-col gap-3 overflow-auto p-4 shadow-lg">
        {current ? (
          <div aria-live="polite" className="flex flex-col gap-2">
            <p className="text-xs font-medium text-fg-muted">
              {t('tour.step', { current: step + 1, total })}
            </p>
            <div className="flex items-center gap-2">
              {node ? <ComponentIcon id={node.type} tile /> : null}
              <h2 className="text-lg font-semibold leading-6">
                {typeLabel || current.nodeId}
                {node?.name && node.name !== typeLabel ? (
                  <span className="ml-2 font-mono text-sm font-normal text-fg-muted">
                    {node.name}
                  </span>
                ) : null}
              </h2>
            </div>
            <p className="text-base">{current.why}</p>
            <div>
              <Button
                variant="link"
                size="sm"
                leadingIcon={<BookOpen />}
                onClick={() => openLesson(current.lesson)}
              >
                {t('tour.lesson', { name: typeLabel || current.lesson.lessonId })}
              </Button>
            </div>
          </div>
        ) : (
          <div aria-live="polite" className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold leading-6">
              {t('tour.doneTitle', { name: template.name })}
            </h2>
            <p className="text-sm text-fg-muted">{t('tour.doneBody')}</p>
            {following ? (
              <NextStepPanel
                from={template}
                to={following}
                onOpenNext={() => request({ kind: 'template', template: following, tour: true })}
              />
            ) : null}
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          <Button
            ref={done ? primary : undefined}
            size="sm"
            variant="ghost"
            leadingIcon={<X />}
            onClick={exit}
          >
            {done ? t('tour.close') : t('tour.exit')}
          </Button>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<ArrowLeft />}
              disabled={step === 0}
              onClick={back}
            >
              {t('tour.back')}
            </Button>
            {done ? null : (
              <Button
                ref={primary}
                size="sm"
                variant="primary"
                trailingIcon={step === total - 1 ? <Check /> : <ArrowRight />}
                onClick={next}
              >
                {step === total - 1 ? t('tour.finish') : t('tour.next')}
              </Button>
            )}
          </div>
        </div>
        <p className="text-xs text-fg-subtle">{t('tour.keys')}</p>
      </Card>
    </aside>
  )
}
