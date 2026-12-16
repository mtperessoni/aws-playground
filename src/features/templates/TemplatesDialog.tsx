import { ChevronDown, ChevronUp, FilePlus2, Route } from 'lucide-react'
import { useId, useState } from 'react'
import { useShellStore } from '@/core/shell/shellStore'
import { labelOfComponent } from '@/modules/templates/diff'
import type { Template } from '@/modules/templates/types'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  ComponentIcon,
  ConfirmDialog,
  cn,
  Dialog,
  DialogContent,
} from '@/ui'
import { TEMPLATES_DIALOG, useOpenRequest } from './actions'
import { NextStepPanel } from './NextStepPanel'
import { listTemplates, nextTemplateOf } from './registry'
import { useT } from './useT'

function TemplateCard({ template }: { template: Template }) {
  const t = useT()
  const request = useOpenRequest((s) => s.request)
  const [showNext, setShowNext] = useState(false)
  const nextId = useId()
  const usesId = useId()
  const next = nextTemplateOf(template)
  return (
    <li
      data-template-id={template.id}
      className={cn('flex', showNext && 'sm:col-span-2 lg:col-span-3')}
    >
      <Card className="flex w-full flex-col">
        <CardHeader>
          <div className="flex items-start justify-between gap-2">
            <CardTitle>{template.name}</CardTitle>
            <Badge
              tone={template.level === 'beginner' ? 'info' : 'brand'}
              data-level={template.level}
            >
              {t(`dialog.level.${template.level}`)}
            </Badge>
          </div>
          <CardDescription>{template.description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-1 flex-col gap-3">
          <div>
            <p id={usesId} className="mb-1.5 text-xs font-medium text-fg-muted">
              {t('dialog.uses')}
            </p>
            <ul aria-labelledby={usesId} className="flex flex-wrap gap-1.5">
              {template.componentsUsed.map((id) => (
                <li key={id}>
                  <Badge tone="neutral" size="md" icon={<ComponentIcon id={id} size="sm" />}>
                    {labelOfComponent(id)}
                  </Badge>
                </li>
              ))}
            </ul>
          </div>
          {next && showNext ? (
            <div id={nextId}>
              <NextStepPanel
                from={template}
                to={next}
                onOpenNext={() => request({ kind: 'template', template: next, tour: false })}
              />
            </div>
          ) : null}
        </CardContent>
        <CardFooter className="flex-wrap">
          <Button
            size="sm"
            variant="primary"
            aria-label={`${t('dialog.open')}: ${template.name}`}
            onClick={() => request({ kind: 'template', template, tour: false })}
          >
            {t('dialog.open')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            leadingIcon={<Route />}
            aria-label={`${t('dialog.openTour')}: ${template.name}`}
            onClick={() => request({ kind: 'template', template, tour: true })}
          >
            {t('dialog.openTour')}
          </Button>
          {next ? (
            <Button
              size="sm"
              variant="ghost"
              aria-expanded={showNext}
              aria-controls={nextId}
              aria-label={`${showNext ? t('dialog.hideNextStep') : t('dialog.nextStep')}: ${template.name}`}
              trailingIcon={showNext ? <ChevronUp /> : <ChevronDown />}
              onClick={() => setShowNext((v) => !v)}
            >
              {showNext ? t('dialog.hideNextStep') : t('dialog.nextStep')}
            </Button>
          ) : null}
        </CardFooter>
      </Card>
    </li>
  )
}

/** The gallery (REQ-006.1, REQ-006.2): five template cards and a blank canvas option. */
export function TemplatesDialog() {
  const t = useT()
  const open = useShellStore((s) => Boolean(s.dialogs[TEMPLATES_DIALOG]))
  const openDialog = useShellStore((s) => s.openDialog)
  const closeDialog = useShellStore((s) => s.closeDialog)
  const request = useOpenRequest((s) => s.request)
  const pending = useOpenRequest((s) => s.pending)
  const confirm = useOpenRequest((s) => s.confirm)
  const cancel = useOpenRequest((s) => s.cancel)

  const name = pending?.kind === 'template' ? pending.template.name : t('confirm.blank')

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(o) => (o ? openDialog(TEMPLATES_DIALOG) : closeDialog(TEMPLATES_DIALOG))}
      >
        <DialogContent size="xl" title={t('dialog.title')} description={t('dialog.description')}>
          <ul aria-label={t('dialog.list')} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {listTemplates().map((template) => (
              <TemplateCard key={template.id} template={template} />
            ))}
          </ul>
          <Card flat className="mt-4">
            <CardHeader>
              <CardTitle>{t('dialog.blankTitle')}</CardTitle>
              <CardDescription>{t('dialog.blankDescription')}</CardDescription>
            </CardHeader>
            <CardFooter>
              <Button
                size="sm"
                variant="secondary"
                leadingIcon={<FilePlus2 />}
                onClick={() => request({ kind: 'blank' })}
              >
                {t('dialog.blankButton')}
              </Button>
            </CardFooter>
          </Card>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(o) => {
          if (!o) cancel()
        }}
        title={t('confirm.title')}
        description={t('confirm.description', { name })}
        confirmLabel={t('confirm.confirm')}
        cancelLabel={t('confirm.cancel')}
        onConfirm={confirm}
      />
    </>
  )
}
