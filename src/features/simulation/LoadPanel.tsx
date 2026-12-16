import { useMemo, useState } from 'react'
import { useDesignStore } from '@/core/store/designStore'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Badge,
  Button,
  Callout,
  Field,
  NumberInput,
  Progress,
  SegmentedControl,
  Select,
} from '@/ui'
import {
  LOAD_SHAPES,
  type LoadProfile,
  type LoadShape,
  listEntryPoints,
  MAX_RPS,
  nextExtension,
  readExtension,
  readProfile,
  readSettings,
  readStoredProfile,
  safeParseLoadProfile,
} from './engine'
import { VerdictBadge } from './FailureReport'
import { formatClock, formatDuration, formatRps } from './format'
import { t } from './i18n'
import {
  checkProfile,
  type FieldErrors,
  type FieldPath,
  getField,
  integerProblem,
  RANGES,
  rangeMessage,
  setField,
} from './profileForm'
import { RefusalCallout } from './RefusalCallout'
import { useIsStale, useSimStore } from './store'
import { useElapsed } from './useElapsed'

const ALL_ENTRIES = '__all__'
const PRESETS = [1_000, 10_000, 100_000, 1_000_000, 10_000_000]
const MAX_SEED = 4_294_967_295

/** One undo step: the whole `extensions.simulation` value is replaced once per edit. */
function commitExtension(change: Parameters<typeof nextExtension>[1]): void {
  const store = useDesignStore.getState()
  const next = nextExtension(store.design, change)
  if (JSON.stringify(next) === JSON.stringify(readExtension(store.design))) return
  store.commit((d) => {
    d.extensions.simulation = next
  })
}

interface FormState {
  profile: LoadProfile
  errors: FieldErrors
  drafts: Partial<Record<FieldPath, number | null>>
  edit: (path: FieldPath, value: number | null, scale?: number) => void
  setShape: (shape: LoadShape) => void
}

/** The form's state: the stored profile plus the values the learner typed that did not validate. */
function useProfileForm(): FormState {
  const design = useDesignStore((s) => s.design)
  const profile = useMemo(() => readProfile(design), [design])
  const [errors, setErrors] = useState<FieldErrors>({})
  const [drafts, setDrafts] = useState<Partial<Record<FieldPath, number | null>>>({})

  const clear = (path: FieldPath) => {
    setErrors((e) => {
      const { [path]: _gone, ...rest } = e
      return rest
    })
    setDrafts((d) => {
      const { [path]: _gone, ...rest } = d
      return rest
    })
  }

  const edit: FormState['edit'] = (path, value, scale = 1) => {
    if (value === null) {
      setDrafts((d) => ({ ...d, [path]: null }))
      setErrors((e) => ({ ...e, [path]: t('sim.validation.required') }))
      return
    }
    const stored = value / scale
    const problem = integerProblem(path, stored)
    const candidate = setField(readProfile(useDesignStore.getState().design), path, stored)
    const checked = problem ? null : checkProfile(candidate)
    if (checked?.ok) {
      clear(path)
      commitExtension({ profile: checked.profile })
      return
    }
    setDrafts((d) => ({ ...d, [path]: value }))
    setErrors((e) => ({
      ...e,
      [path]:
        problem ?? (checked && !checked.ok ? (checked.errors[path] ?? rangeMessage(path)) : ''),
    }))
  }

  const setShape = (shape: LoadShape) => {
    const checked = checkProfile({ ...readProfile(useDesignStore.getState().design), shape })
    if (checked.ok) commitExtension({ profile: checked.profile })
  }

  return { profile, errors, drafts, edit, setShape }
}

function NumField({
  form,
  path,
  label,
  help,
  unit,
  scale = 1,
  step = 1,
}: {
  form: FormState
  path: FieldPath
  label: string
  help?: string
  unit?: string
  /** Display factor: a share stored as 0..1 is shown as 0..100 %. */
  scale?: number
  step?: number
}) {
  const draft = form.drafts[path]
  const stored = getField(form.profile, path)
  const shown = draft !== undefined ? draft : Number((stored * scale).toPrecision(8))
  return (
    <Field label={label} help={help} error={form.errors[path]}>
      <NumberInput
        size="sm"
        value={shown}
        step={step}
        unit={unit ?? RANGES[path].unit}
        hideSteppers={false}
        onValueChange={(v) => form.edit(path, v, scale)}
      />
    </Field>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">{title}</h3>
      {children}
    </section>
  )
}

function RunStatus() {
  const phase = useSimStore((s) => s.phase)
  const startedAt = useSimStore((s) => s.startedAt)
  const refusal = useSimStore((s) => s.refusal)
  const error = useSimStore((s) => s.error)
  const cancel = useSimStore((s) => s.cancel)
  const progress = useSimStore((s) => s.progress)
  const elapsed = useElapsed(phase !== 'idle' ? startedAt : null)
  return (
    <div className="flex flex-col gap-3">
      {phase !== 'idle' ? (
        <div className="flex flex-col gap-2" data-testid="run-progress">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span role="status">
              {phase === 'checking' ? t('sim.run.checking') : t('sim.run.running')}
              <span className="ml-2 font-mono tabular-nums text-fg-muted">
                {formatDuration(elapsed)}
              </span>
            </span>
            <Button size="sm" variant="secondary" onClick={cancel}>
              {t('sim.run.cancel')}
            </Button>
          </div>
          <Progress
            aria-label={t('sim.run.progress')}
            value={progress === null ? null : Math.round(progress * 100)}
          />
        </div>
      ) : null}
      {refusal && !refusal.ok ? <RefusalCallout check={refusal} /> : null}
      {error ? (
        <Callout tone="block" title={t('sim.error.title')}>
          {error}
        </Callout>
      ) : null}
    </div>
  )
}

function LastRun() {
  const result = useSimStore((s) => s.result)
  const report = useSimStore((s) => s.report)
  const setTab = useSimStore((s) => s.setResultsTab)
  const stale = useIsStale()
  if (!result || !report) return null
  return (
    <div
      className="flex flex-col gap-2 rounded-lg border border-border bg-surface-raised p-3"
      data-testid="last-run"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-fg">{t('sim.lastRun.title')}</h3>
        <VerdictBadge verdict={report.verdict} />
        {stale ? <Badge tone="warn">{t('sim.stale.badge')}</Badge> : null}
      </div>
      <p className="text-sm text-fg-muted">
        {report.firstFailure
          ? t('sim.lastRun.failed', {
              summary: report.firstFailure.summary,
              time: formatClock(report.firstFailure.atS),
            })
          : t('sim.lastRun.held', { rate: formatRps(result.profile.targetRps) })}
      </p>
      <div>
        <Button size="sm" variant="secondary" onClick={() => setTab('report')}>
          {t('sim.lastRun.open')}
        </Button>
      </div>
    </div>
  )
}

/** The right-hand `load` panel: what to send (REQ-004.1, .21), where it enters, and the run status. */
export function LoadPanel() {
  const design = useDesignStore((s) => s.design)
  const form = useProfileForm()
  const settings = readSettings(design)
  const entries = useMemo(() => listEntryPoints(design), [design])
  const stored = readStoredProfile(design)
  const invalidStored = stored !== undefined && !safeParseLoadProfile(stored).success
  const [seedError, setSeedError] = useState<string>()
  const { profile } = form

  return (
    <div className="flex flex-col gap-5 p-3" data-testid="load-panel">
      <RunStatus />
      <LastRun />
      {invalidStored ? (
        <Callout tone="warn" title={t('sim.invalidStored.title')}>
          {t('sim.invalidStored.body')}
        </Callout>
      ) : null}

      <Section title={t('sim.load.traffic')}>
        <NumField
          form={form}
          path="targetRps"
          label={t('sim.load.targetRps')}
          help={t('sim.load.targetRps.help', { readable: formatRps(profile.targetRps) })}
        />
        <fieldset className="m-0 flex min-w-0 flex-wrap gap-1.5 border-0 p-0">
          <legend className="sr-only">{t('sim.load.presets')}</legend>
          {PRESETS.map((p) => (
            <Button
              key={p}
              size="sm"
              variant={profile.targetRps === p ? 'subtle' : 'secondary'}
              aria-label={t('sim.load.preset', { rate: formatRps(p) })}
              aria-pressed={profile.targetRps === p}
              onClick={() => form.edit('targetRps', Math.min(p, MAX_RPS))}
            >
              {formatRps(p).replace(' req/s', '')}
            </Button>
          ))}
        </fieldset>
        <Field label={t('sim.load.shape')} help={t(`sim.load.shape.${profile.shape}`)}>
          <SegmentedControl
            aria-label={t('sim.load.shape')}
            value={profile.shape}
            onValueChange={form.setShape}
            options={LOAD_SHAPES.map((s) => ({ value: s, label: t(`sim.shape.${s}`) }))}
          />
        </Field>
        <NumField
          form={form}
          path="durationS"
          label={t('sim.load.duration')}
          help={t('sim.load.duration.help', { readable: formatDuration(profile.durationS) })}
        />
        {profile.shape === 'ramp' ? (
          <NumField
            form={form}
            path="rampS"
            label={t('sim.load.rampS')}
            help={t('sim.load.rampS.help')}
          />
        ) : null}
        {profile.shape === 'spike' ? (
          <>
            <NumField
              form={form}
              path="spike.baseFraction"
              label={t('sim.load.spikeBase')}
              help={t('sim.load.spikeBase.help')}
              scale={100}
            />
            <NumField form={form} path="spike.startS" label={t('sim.load.spikeStart')} />
            <NumField form={form} path="spike.lengthS" label={t('sim.load.spikeLength')} />
          </>
        ) : null}
      </Section>

      <Section title={t('sim.load.work')}>
        <NumField
          form={form}
          path="work.readRatio"
          label={t('sim.load.readRatio')}
          help={t('sim.load.readRatio.help')}
          scale={100}
        />
        <NumField form={form} path="work.payloadKB" label={t('sim.load.payloadKB')} step={0.5} />
        <NumField
          form={form}
          path="work.cpuMs"
          label={t('sim.load.cpuMs')}
          help={t('sim.load.cpuMs.help')}
          step={0.5}
        />
        <NumField
          form={form}
          path="work.dbQueries"
          label={t('sim.load.dbQueries')}
          help={t('sim.load.dbQueries.help')}
        />
        <NumField form={form} path="work.dbQueryMs" label={t('sim.load.dbQueryMs')} step={0.5} />
        <NumField
          form={form}
          path="work.cacheHitRatio"
          label={t('sim.load.cacheHit')}
          help={t('sim.load.cacheHit.help')}
          scale={100}
        />
      </Section>

      <Section title={t('sim.load.run')}>
        <Field
          label={t('sim.load.entry')}
          help={entries.length === 0 ? t('sim.load.entry.none') : t('sim.load.entry.help')}
        >
          <Select
            size="sm"
            value={
              settings.entryNodeId && entries.some((e) => e.nodeId === settings.entryNodeId)
                ? settings.entryNodeId
                : ALL_ENTRIES
            }
            onValueChange={(v) => commitExtension({ entryNodeId: v === ALL_ENTRIES ? null : v })}
            options={[
              { value: ALL_ENTRIES, label: t('sim.load.entry.all') },
              ...entries.map((e) => ({ value: e.nodeId, label: `${e.name} (${e.type})` })),
            ]}
          />
        </Field>
        <Field label={t('sim.load.seed')} help={t('sim.load.seed.help')} error={seedError}>
          <NumberInput
            size="sm"
            value={settings.seed}
            onValueChange={(v) => {
              if (v === null || !Number.isInteger(v) || v < 0 || v > MAX_SEED) {
                setSeedError(t('sim.validation.seed', { max: MAX_SEED.toLocaleString('en-US') }))
                return
              }
              setSeedError(undefined)
              commitExtension({ seed: v })
            }}
          />
        </Field>
      </Section>

      <Accordion type="single" collapsible>
        <AccordionItem value="config">
          <AccordionTrigger>{t('sim.config.title')}</AccordionTrigger>
          <AccordionContent>
            <p className="mb-2 text-xs text-fg-muted">{t('sim.config.help')}</p>
            <pre
              data-testid="run-config"
              className="max-h-64 overflow-auto rounded-md bg-surface-sunken p-2 font-mono text-xs text-fg"
            >
              {JSON.stringify(readExtension(design), null, 2)}
            </pre>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </div>
  )
}
