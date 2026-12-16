/**
 * The cluster view (REQ-008.1): a large, non-modal window over the canvas that shows what is
 * inside the selected EKS or ECS cluster and lets the learner add objects through forms.
 *
 * It is non-modal on purpose: the lesson a form's "Lesson" button opens is a panel beside the
 * canvas, and a modal window would hide it. It is docked to the left so the panels on the right
 * (settings, lessons) stay in view. Open it with `useShellStore().openDialog(CLUSTER_VIEW_DIALOG)`
 * after selecting a cluster node on the canvas.
 */
import { Plus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { useShellStore } from '@/core/shell/shellStore'
import { useDesignStore } from '@/core/store/designStore'
import {
  addNamespace,
  asRecipe,
  clusterManifests,
  clusterWorkloads,
  clusterYaml,
  manifestText,
  removeNamespace,
  removeObject,
  type WorkloadKind,
} from '@/modules/workloads'
import {
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  ExplanationBlock,
  Field,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from '@/ui'
import { EcsBody, NamespaceSection, NodesStrip } from './ClusterView'
import {
  type ClusterFlavor,
  capacityOf,
  findingsOfCluster,
  flavorOf,
  isClusterNode,
  selectedCluster,
  workloadFindings,
} from './cluster'
import { NOUN, ObjectEditor } from './forms/ObjectEditor'
import { ManifestPane } from './ManifestPane'
import { say, t } from './strings'

export const CLUSTER_VIEW_DIALOG = 'cluster-view'

interface EditorState {
  kind: WorkloadKind
  editingId?: string
  namespace: string
}

const ADD: Record<ClusterFlavor, { kind: WorkloadKind; label: string }[]> = {
  eks: [
    { kind: 'deployment', label: 'Add Deployment' },
    { kind: 'service', label: 'Add Service' },
    { kind: 'ingress', label: 'Add Ingress' },
    { kind: 'hpa', label: 'Add HPA' },
  ],
  ecs: [
    { kind: 'taskDefinition', label: 'Add task definition' },
    { kind: 'ecsService', label: 'Add ECS service' },
  ],
}

function NewNamespace({ onAdd }: { onAdd: (name: string) => string | undefined }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState<string>()
  const submit = () => {
    const problem = onAdd(name)
    if (problem) setError(problem)
    else {
      setOpen(false)
      setName('')
      setError(undefined)
    }
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" leadingIcon={<Plus />}>
          {t('namespace.new', 'New namespace')}
        </Button>
      </PopoverTrigger>
      <PopoverContent>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <Field label={t('namespace.name', 'Namespace name')} error={error}>
            <Input
              mono
              value={name}
              autoComplete="off"
              onChange={(e) => {
                setName(e.target.value.trim())
                setError(undefined)
              }}
            />
          </Field>
          <Button type="submit" variant="primary" size="sm">
            {t('namespace.add', 'Add namespace')}
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  )
}

function Problems({ clusterId }: { clusterId: string }) {
  const design = useDesignStore((s) => s.design)
  const findings = useMemo(
    () => findingsOfCluster(workloadFindings(design), clusterId),
    [design, clusterId],
  )
  return (
    <section
      aria-label={t('rules', 'What the rules say about this cluster')}
      className="flex flex-col gap-2"
    >
      <h4 className="text-sm font-semibold leading-5 text-fg">
        {t('rules.title', 'What the rules say')}
      </h4>
      {findings.length === 0 ? (
        <p className="text-sm text-fg-muted">{t('rules.none', 'Nothing to review.')}</p>
      ) : (
        findings.map((f) => (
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
        ))
      )}
    </section>
  )
}

function Manifests({
  flavor,
  clusterId,
  name,
}: {
  flavor: ClusterFlavor
  clusterId: string
  name: string
}) {
  const design = useDesignStore((s) => s.design)
  const cluster = clusterWorkloads(design, clusterId)
  if (flavor === 'eks') {
    const empty = clusterManifests(cluster).length === 0
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-fg-muted">
          {t(
            'manifests.help',
            'Every object of the cluster as one file you could `kubectl apply`.',
          )}
        </p>
        <ManifestPane
          format="yaml"
          title={t('manifests.cluster', 'Cluster manifest')}
          text={empty ? '# No objects yet\n' : clusterYaml(cluster)}
        />
      </div>
    )
  }
  const panes = [
    ...cluster.taskDefinitions.map((td) => ({
      id: td.id,
      title: `Task definition ${td.family}`,
      ...manifestText('taskDefinition', td, cluster, name),
    })),
    ...cluster.ecsServices.map((s) => ({
      id: s.id,
      title: `Service ${s.name}`,
      ...manifestText('ecsService', s, cluster, name),
    })),
  ]
  return panes.length === 0 ? (
    <p className="text-sm text-fg-muted">{t('manifests.none', 'No objects yet.')}</p>
  ) : (
    <div className="grid gap-4 @3xl:grid-cols-2">
      {panes.map((p) => (
        <ManifestPane key={p.id} format={p.format} text={p.text} title={p.title} />
      ))}
    </div>
  )
}

function Body({
  clusterId,
  onEditing,
}: {
  clusterId: string
  /** Tells the window a form is open: the view must not jump to another cluster under it. */
  onEditing: (editing: boolean) => void
}) {
  const design = useDesignStore((s) => s.design)
  const node = design.nodes.find((n) => n.id === clusterId)
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [tab, setTab] = useState('cluster')
  const [namespace, setNamespace] = useState('default')
  const [removing, setRemoving] = useState<string | null>(null)
  const findings = useMemo(() => workloadFindings(design), [design])
  const editingNow = editor !== null
  useEffect(() => {
    onEditing(editingNow)
    return () => onEditing(false)
  }, [editingNow, onEditing])
  // The cluster was switched: leave a form that belonged to the old one.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `clusterId` is the trigger
  useEffect(() => setEditor(null), [clusterId])
  if (!isClusterNode(node)) return null
  const flavor = flavorOf(node)
  const cluster = clusterWorkloads(design, clusterId)
  const commit = useDesignStore.getState().commit
  const ns = cluster.namespaces.includes(namespace) ? namespace : 'default'

  const actions = {
    edit: (kind: WorkloadKind, id: string) => setEditor({ kind, editingId: id, namespace: ns }),
    remove: (kind: WorkloadKind, id: string, name: string) => {
      commit(asRecipe((d) => removeObject(d, clusterId, kind, id)))
      toast.success(t('deleted', 'Deleted {{noun}} {{name}}', { noun: NOUN(kind), name }))
    },
  }

  if (editor)
    return (
      <ObjectEditor
        key={`${editor.kind}:${editor.editingId ?? 'new'}`}
        kind={editor.kind}
        clusterId={clusterId}
        clusterName={node.name}
        namespace={editor.namespace}
        {...(editor.editingId ? { editingId: editor.editingId } : {})}
        onClose={() => setEditor(null)}
      />
    )

  return (
    <div className="@container flex min-h-0 flex-col gap-4">
      <div
        className="flex flex-wrap items-end gap-2"
        role="toolbar"
        aria-label={t('add', 'Add to the cluster')}
      >
        {ADD[flavor].map((a) => (
          <Button
            key={a.kind}
            size="sm"
            variant={
              a.kind === 'deployment' || a.kind === 'taskDefinition' ? 'primary' : 'secondary'
            }
            leadingIcon={<Plus />}
            onClick={() => setEditor({ kind: a.kind, namespace: ns })}
          >
            {t(`add.${a.kind}`, a.label)}
          </Button>
        ))}
        {flavor === 'eks' ? (
          <>
            <Field
              label={t('namespace.target', 'Namespace for new objects')}
              className="ml-auto w-48"
            >
              <Select
                size="sm"
                value={ns}
                onValueChange={setNamespace}
                options={cluster.namespaces.map((n) => ({ value: n, label: n }))}
              />
            </Field>
            <NewNamespace
              onAdd={(name) => {
                const r = addNamespace(design, clusterId, name)
                if (!r.ok) return r.issues.map((i) => i.detail).join('. ')
                commit(asRecipe((d) => addNamespace(d, clusterId, name)))
                setNamespace(name)
                return undefined
              }}
            />
          </>
        ) : null}
      </div>
      <Tabs value={tab} onValueChange={setTab} className="gap-4">
        <TabsList aria-label={t('views', 'Cluster views')}>
          <TabsTrigger value="cluster">{t('tab.cluster', 'Cluster')}</TabsTrigger>
          <TabsTrigger value="manifests">{t('tab.manifests', 'Manifests')}</TabsTrigger>
        </TabsList>
        <TabsContent value="cluster" className="flex flex-col gap-4">
          {flavor === 'eks' ? (
            <>
              <NodesStrip capacity={capacityOf(design, node)} />
              {cluster.namespaces.map((n) => (
                <NamespaceSection
                  key={n}
                  ns={n}
                  cluster={cluster}
                  design={design}
                  findings={findings}
                  actions={actions}
                  onRemoveNamespace={setRemoving}
                />
              ))}
            </>
          ) : (
            <>
              <NodesStrip capacity={capacityOf(design, node)} />
              <EcsBody cluster={cluster} findings={findings} actions={actions} />
            </>
          )}
          <Problems clusterId={clusterId} />
        </TabsContent>
        <TabsContent value="manifests">
          <Manifests flavor={flavor} clusterId={clusterId} name={node.name} />
        </TabsContent>
      </Tabs>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={t('namespace.remove.title', 'Remove namespace {{ns}}?', { ns: removing ?? '' })}
        description={t(
          'namespace.remove.body',
          'Everything in the namespace is removed with it: its Deployments, Services, Ingresses and autoscalers. You can undo this.',
        )}
        confirmLabel={t('namespace.remove.confirm', 'Remove namespace')}
        tone="danger"
        onConfirm={() => {
          if (removing) commit(asRecipe((d) => removeNamespace(d, clusterId, removing)))
          if (removing === namespace) setNamespace('default')
          setRemoving(null)
        }}
      />
    </div>
  )
}

/**
 * Always mounted (an overlay). Follows the selected cluster while open, so double-click handling
 * on the canvas only has to select the node and open this dialog.
 */
export function ClusterViewDialog() {
  const open = useShellStore((s) => Boolean(s.dialogs[CLUSTER_VIEW_DIALOG]))
  const close = useShellStore((s) => s.closeDialog)
  const design = useDesignStore((s) => s.design)
  const selection = useSelectionStore((s) => s.nodeIds)
  const selected = selectedCluster(design, selection)
  const [pinned, setPinned] = useState<string | null>(null)
  // While a form is open the view keeps its cluster: selecting another node must not drop the draft.
  const [editing, setEditing] = useState(false)
  useEffect(() => {
    if (open && selected && !editing) setPinned(selected.id)
  }, [open, selected, editing])
  const node = open ? design.nodes.find((n) => n.id === pinned) : undefined
  const cluster = isClusterNode(node) ? node : undefined
  return (
    <Dialog
      open={open}
      modal={false}
      onOpenChange={(next) => {
        if (!next) close(CLUSTER_VIEW_DIALOG)
      }}
    >
      {open ? (
        <DialogContent
          size="xl"
          title={
            cluster
              ? t('title', 'Inside {{name}}', { name: cluster.name })
              : t('title.none', 'Cluster view')
          }
          description={
            cluster
              ? flavorOf(cluster) === 'eks'
                ? t(
                    'description.eks',
                    'Namespaces, nodes and pods of this EKS cluster, and the forms that create them.',
                  )
                : t(
                    'description.ecs',
                    'The capacity, task definitions and services of this ECS cluster.',
                  )
              : undefined
          }
          className="top-14 left-4 h-[calc(100vh-4.5rem)] max-h-none w-[min(64rem,calc(100vw-26rem))] max-w-none translate-x-0 translate-y-0"
          // The lesson and settings panels stay usable beside it: clicking them must not close it.
          onInteractOutside={(e) => e.preventDefault()}
          onFocusOutside={(e) => e.preventDefault()}
        >
          {cluster ? (
            <Body clusterId={cluster.id} onEditing={setEditing} />
          ) : (
            <EmptyState
              title={t('empty.title', 'No cluster selected')}
              description={t(
                'empty.body',
                'Select an EKS cluster or an ECS cluster on the canvas, then open the cluster view.',
              )}
            />
          )}
        </DialogContent>
      ) : null}
    </Dialog>
  )
}
