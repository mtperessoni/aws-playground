/**
 * One workload form with everything around its fields (REQ-008.2, .3, .5, .6, .8, .9, .10):
 * inline validation (`checkObject`), the rule findings the new object would raise
 * (`ExplanationBlock`), the generated manifest beside it, the lesson button, and one undo step on
 * submit.
 */
import { type ComponentType, type FormEvent, useMemo, useState } from 'react'
import { useDesignStore } from '@/core/store/designStore'
import {
  addObject,
  asRecipe,
  checkObject,
  clusterWorkloads,
  type KindMap,
  LESSON_IDS,
  manifestText,
  updateObject,
  type WorkloadKind,
  workloadsProblem,
} from '@/modules/workloads'
import { Button, Callout, ExplanationBlock, toast } from '@/ui'
import { findingsFor, workloadFindings } from '../cluster'
import { ManifestPane } from '../ManifestPane'
import { say, t } from '../strings'
import { LessonButton } from './controls'
import { blankDraft } from './drafts'
import {
  DeploymentFields,
  EcsServiceFields,
  type FieldsProps,
  HpaFields,
  IngressFields,
  ServiceFields,
  TaskDefinitionFields,
} from './fields'

interface Spec {
  /** "Deployment": in titles and button names. */
  noun: string
  lessonId: string
  /** Issue fields the form draws inline; anything else is listed under the form. */
  claimed: readonly string[]
  Fields: ComponentType<FieldsProps<never>>
}

const SPECS: Record<WorkloadKind, Spec> = {
  deployment: {
    noun: 'Deployment',
    lessonId: LESSON_IDS.deployment,
    claimed: [
      'name',
      'namespace',
      'image',
      'labels',
      'replicas',
      'ports',
      'resources',
      'readinessProbe',
      'livenessProbe',
    ],
    Fields: DeploymentFields as unknown as ComponentType<FieldsProps<never>>,
  },
  service: {
    noun: 'Service',
    lessonId: LESSON_IDS.service,
    claimed: ['name', 'namespace', 'selector', 'ports'],
    Fields: ServiceFields as unknown as ComponentType<FieldsProps<never>>,
  },
  ingress: {
    noun: 'Ingress',
    lessonId: LESSON_IDS.ingress,
    claimed: ['name', 'namespace', 'rules'],
    Fields: IngressFields as unknown as ComponentType<FieldsProps<never>>,
  },
  hpa: {
    noun: 'HorizontalPodAutoscaler',
    lessonId: LESSON_IDS.hpa,
    claimed: [
      'name',
      'namespace',
      'targetDeployment',
      'replicas',
      'maxReplicas',
      'cpuTargetPercent',
    ],
    Fields: HpaFields as unknown as ComponentType<FieldsProps<never>>,
  },
  taskDefinition: {
    noun: 'task definition',
    lessonId: LESSON_IDS.ecsTask,
    claimed: ['family', 'image', 'cpu', 'memory', 'resources', 'containerPort', 'networkMode'],
    Fields: TaskDefinitionFields as unknown as ComponentType<FieldsProps<never>>,
  },
  ecsService: {
    noun: 'ECS service',
    lessonId: LESSON_IDS.ecsTask,
    claimed: ['name', 'desiredCount', 'taskDefinitionId'],
    Fields: EcsServiceFields as unknown as ComponentType<FieldsProps<never>>,
  },
}

export const NOUN = (kind: WorkloadKind): string => SPECS[kind].noun

/** Replace NaN (an emptied number box) by 0 so the manifest pane never prints `.nan`. */
function finite<T>(value: T): T {
  if (typeof value === 'number') return (Number.isNaN(value) ? 0 : value) as T
  if (Array.isArray(value)) return value.map(finite) as T
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, finite(v)])) as T
  return value
}

export interface ObjectEditorProps {
  kind: WorkloadKind
  clusterId: string
  /** Name of the cluster node (the `cluster` field of the ECS service JSON). */
  clusterName: string
  /** Namespace a new Kubernetes object starts in. */
  namespace: string
  /** Edit this object instead of creating one. */
  editingId?: string
  onClose: () => void
}

const LISTS = {
  deployment: 'deployments',
  service: 'services',
  ingress: 'ingresses',
  hpa: 'hpas',
  taskDefinition: 'taskDefinitions',
  ecsService: 'ecsServices',
} as const

export function ObjectEditor({
  kind,
  clusterId,
  clusterName,
  namespace,
  editingId,
  onClose,
}: ObjectEditorProps) {
  const spec = SPECS[kind]
  const design = useDesignStore((s) => s.design)
  const cluster = clusterWorkloads(design, clusterId)
  const existing = editingId
    ? (cluster[LISTS[kind]] as unknown as { id: string }[]).find((o) => o.id === editingId)
    : undefined
  const [draft, setDraft] = useState<KindMap[WorkloadKind]>(
    () => (existing as KindMap[WorkloadKind] | undefined) ?? blankDraft(kind, cluster, namespace),
  )
  const set = (patch: Partial<KindMap[WorkloadKind]>) =>
    setDraft((d) => ({ ...d, ...patch }) as KindMap[WorkloadKind])
  // Edit mode follows the id asked for, not whether the object still exists: if it is removed while
  // the form is open (Undo), the form must not quietly create it again.
  const editing = editingId !== undefined
  const gone = editing && existing === undefined
  const unreadable = workloadsProblem(design)

  const issues = useMemo(() => {
    if (unreadable) return []
    try {
      return checkObject(design, clusterId, kind, draft as never, editing ? draft.id : undefined)
    } catch {
      return []
    }
  }, [design, clusterId, kind, draft, editing, unreadable])

  const err = (...fields: string[]) => {
    const text = [
      ...new Set(
        issues
          .filter((i) => fields.includes(i.field.split('.')[0] ?? i.field))
          .map((i) =>
            /expected (number|int)/i.test(i.detail)
              ? t('required', 'Enter a whole number')
              : i.detail,
          ),
      ),
    ].join('. ')
    return text === '' ? undefined : text
  }
  const leftover = issues.filter((i) => !spec.claimed.includes(i.field.split('.')[0] ?? i.field))

  // What the rules will say about this object once it is in the design.
  const findings = useMemo(() => {
    if (issues.length > 0 || unreadable || gone) return []
    try {
      const { id, ...rest } = draft
      const r = editing
        ? updateObject(design, clusterId, kind, id, rest as never)
        : addObject(design, clusterId, kind, draft as never)
      return r.ok ? findingsFor(workloadFindings(r.design), id) : []
    } catch {
      return []
    }
  }, [design, clusterId, kind, draft, editing, issues.length, unreadable, gone])

  const manifest = useMemo(() => {
    try {
      return manifestText(kind, finite(draft) as never, cluster, clusterName)
    } catch {
      return { format: 'yaml' as const, text: '' }
    }
  }, [kind, draft, cluster, clusterName])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (issues.length > 0 || unreadable || gone) return
    const { id, ...rest } = draft
    useDesignStore
      .getState()
      .commit(
        asRecipe((d) =>
          editing
            ? updateObject(d, clusterId, kind, id, rest as never)
            : addObject(d, clusterId, kind, draft as never),
        ),
      )
    toast.success(
      editing
        ? t('saved', 'Saved the {{noun}}', { noun: spec.noun })
        : t('created', 'Created the {{noun}}', { noun: spec.noun }),
    )
    onClose()
  }

  const { Fields } = spec
  const name = 'family' in draft ? draft.family : 'name' in draft ? draft.name : ''
  const blocked = issues.length > 0 || Boolean(unreadable) || gone
  return (
    <div className="grid min-h-0 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
      <form
        aria-label={
          editing
            ? t('form.edit', 'Edit {{noun}}', { noun: spec.noun })
            : t('form.new', 'New {{noun}}', { noun: spec.noun })
        }
        onSubmit={submit}
        noValidate
        className="flex min-w-0 flex-col gap-4"
      >
        <header className="flex items-center gap-2">
          <h3 className="min-w-0 flex-1 truncate text-base font-semibold leading-6 text-fg">
            {editing
              ? t('form.edit.title', 'Edit {{noun}} {{name}}', { noun: spec.noun, name })
              : t('form.new.title', 'New {{noun}}', { noun: spec.noun })}
          </h3>
          <LessonButton lessonId={spec.lessonId} label={spec.noun} />
        </header>
        {gone ? (
          <Callout tone="warn" title={t('gone', 'This {{noun}} was removed', { noun: spec.noun })}>
            {t(
              'gone.help',
              'Something removed it while the form was open (Undo, for example). Cancel to go back.',
            )}
          </Callout>
        ) : null}
        {unreadable ? (
          <Callout tone="block" title={t('unreadable', 'The workloads data cannot be read')}>
            {unreadable}
          </Callout>
        ) : null}
        <Fields draft={draft as never} set={set as never} err={err} cluster={cluster} />
        {leftover.length > 0 ? (
          <Callout tone="block" title={t('fixThese', 'Fix these to continue')}>
            <ul className="list-disc pl-4">
              {leftover.map((i) => (
                <li key={`${i.field}:${i.detail}`}>{i.detail}</li>
              ))}
            </ul>
          </Callout>
        ) : null}
        {findings.length > 0 ? (
          <section
            aria-label={t('findings', 'What the rules say about this {{noun}}', {
              noun: spec.noun,
            })}
            className="flex flex-col gap-2"
          >
            <h4 className="text-sm font-medium leading-5 text-fg">
              {t('findings.title', 'What the rules say')}
            </h4>
            {findings.map((f) => (
              <ExplanationBlock
                key={f.key}
                severity={f.severity}
                what={say(f.what)}
                why={say(f.why)}
                lesson={f.lesson}
                docUrl={f.docUrl}
                assumed={f.assumed}
                data-rule={f.ruleId}
              />
            ))}
          </section>
        ) : null}
        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
          {blocked ? (
            <p id="workload-form-blocked" className="mr-auto text-xs text-fg-muted">
              {gone ? '' : t('blocked', 'Fix the marked fields to continue.')}
            </p>
          ) : null}
          <Button variant="secondary" onClick={onClose}>
            {t('cancel', 'Cancel')}
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={blocked}
            aria-describedby={blocked ? 'workload-form-blocked' : undefined}
          >
            {editing
              ? t('save', 'Save changes')
              : t('create', 'Create {{noun}}', { noun: spec.noun })}
          </Button>
        </footer>
      </form>
      <div className="min-w-0 lg:sticky lg:top-0 lg:self-start">
        <ManifestPane
          format={manifest.format}
          text={manifest.text}
          title={t('manifest.of', '{{noun}} manifest', { noun: spec.noun })}
        />
      </div>
    </div>
  )
}
