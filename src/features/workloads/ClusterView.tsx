/**
 * Inside a cluster (REQ-008.1): the nodes, the namespaces and, in each, Ingresses, Services,
 * Deployments with their pods and autoscalers, with the lines that join them. For an ECS cluster:
 * the capacity, the task definitions and the services with their tasks (REQ-008.9).
 *
 * The lines are drawn from the same data the rules read (`endpointsOf`, `backendsOf`, `targetOf`),
 * so a Service whose selector matches nothing visibly has no line to any pod.
 */
import {
  Box,
  CircleAlert,
  CircleCheck,
  Cpu,
  Globe,
  Layers,
  Pencil,
  Server,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import { type ReactNode, useRef } from 'react'
import type { Design, DesignNode } from '@/core/design/schema'
import type { Finding } from '@/core/rules/types'
import { useDesignStore } from '@/core/store/designStore'
import type { EcsService, EcsTaskDefinition } from '@/modules/workloads'
import {
  backendsOf,
  type ClusterWorkloads,
  type Deployment,
  endpointsOf,
  type Hpa,
  type Ingress,
  matchingDeployments,
  type Pod,
  podsOf,
  type Service,
  targetOf,
  type WorkloadKind,
} from '@/modules/workloads'
import { Badge, Button, cn, IconButton } from '@/ui'
import { capacityOf, findingsFor, type NodeCapacity } from './cluster'
import { type DrawnEdge, EdgeLayer, EdgeList } from './EdgeLayer'
import { t } from './strings'

/** Pods drawn per Deployment; the rest are counted. */
export const MAX_DRAWN = 24

export interface ViewActions {
  edit: (kind: WorkloadKind, id: string) => void
  remove: (kind: WorkloadKind, id: string, name: string) => void
}

// ----------------------------------------------------------------------------- pieces

function CardShell({
  anchor,
  title,
  kind,
  badges,
  actions,
  children,
  problems,
}: {
  anchor: string
  title: string
  /** "Deployment": names the buttons. */
  kind: string
  badges?: ReactNode
  actions: { edit: () => void; remove: () => void }
  children?: ReactNode
  problems: Finding[]
}) {
  const worst = problems.some((p) => p.severity === 'block') ? 'fail' : 'warn'
  return (
    <article
      data-anchor={anchor}
      data-card={anchor}
      aria-label={`${kind} ${title}`}
      className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-surface-raised p-3 shadow-xs"
    >
      <header className="flex items-center gap-1.5">
        <h5 className="min-w-0 flex-1 truncate font-mono text-sm font-semibold leading-5 text-fg">
          {title}
        </h5>
        {badges}
        {problems.length > 0 ? (
          <Badge tone={worst} icon={<TriangleAlert aria-hidden />}>
            {t('problems', '{{count}} to review', { count: problems.length })}
          </Badge>
        ) : null}
        <IconButton
          label={t('edit', 'Edit {{kind}} {{name}}', { kind, name: title })}
          icon={<Pencil />}
          size="sm"
          onClick={actions.edit}
        />
        <IconButton
          label={t('delete', 'Delete {{kind}} {{name}}', { kind, name: title })}
          icon={<Trash2 />}
          size="sm"
          onClick={actions.remove}
        />
      </header>
      {children}
    </article>
  )
}

function Column({
  title,
  icon,
  children,
}: {
  title: string
  icon: ReactNode
  children: ReactNode
}) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-3">
      <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase leading-4 tracking-wide text-fg-muted [&_svg]:size-3.5">
        {icon}
        {title}
      </h4>
      {children}
    </section>
  )
}

const selectorText = (s: Record<string, string>) =>
  Object.entries(s)
    .sort(([a], [b]) => a.localeCompare(b, 'en'))
    .map(([k, v]) => `${k}=${v}`)
    .join(', ') || t('selector.empty', '(empty)')

function PodChip({ pod }: { pod: Pod }) {
  return (
    <li
      data-testid="pod"
      data-pod={pod.name}
      data-ready={pod.ready}
      title={
        pod.ready
          ? t('pod.ready', 'Ready')
          : t('pod.notReady', 'Not ready: {{why}}', { why: pod.reason ?? '' })
      }
      className={cn(
        'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-xs',
        pod.ready
          ? 'border-ok-border bg-ok-subtle text-ok-fg'
          : 'border-warn-border bg-warn-subtle text-warn-fg',
      )}
    >
      {pod.ready ? (
        <CircleCheck className="size-3" aria-hidden />
      ) : (
        <CircleAlert className="size-3" aria-hidden />
      )}
      <span>{pod.name}</span>
      <span className="sr-only">
        {pod.ready
          ? t('pod.ready', 'Ready')
          : t('pod.notReady', 'Not ready: {{why}}', { why: pod.reason ?? '' })}
      </span>
    </li>
  )
}

function PodList({ pods, anchor, label }: { pods: Pod[]; anchor: string; label: string }) {
  const shown = pods.slice(0, MAX_DRAWN)
  return (
    <div data-anchor={anchor} className="rounded-md border border-dashed border-border-strong p-2">
      {pods.length === 0 ? (
        <p className="text-xs text-fg-muted">{t('pods.none', 'No pods: replicas is 0')}</p>
      ) : (
        <ul aria-label={label} className="flex flex-wrap gap-1.5">
          {shown.map((p) => (
            <PodChip key={p.name} pod={p} />
          ))}
          {pods.length > shown.length ? (
            <li className="text-xs text-fg-muted">
              {t('pods.more', '+{{count}} more', { count: pods.length - shown.length })}
            </li>
          ) : null}
        </ul>
      )}
    </div>
  )
}

// ----------------------------------------------------------------------------- Kubernetes

export function NodesStrip({ capacity }: { capacity: NodeCapacity[] }) {
  return (
    <section aria-label={t('nodes', 'Nodes')} className="flex flex-col gap-2">
      <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase leading-4 tracking-wide text-fg-muted [&_svg]:size-3.5">
        <Server aria-hidden />
        {t('nodes', 'Nodes')}
      </h4>
      {capacity.length === 0 ? (
        <p className="text-sm text-fg-muted">
          {t(
            'nodes.none',
            'No compute yet. Drop a node group or a Fargate profile into the cluster on the canvas.',
          )}
        </p>
      ) : (
        <ul className="flex flex-wrap gap-3">
          {capacity.map((c) => (
            <li
              key={c.id}
              data-testid="capacity"
              className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-border bg-surface-raised p-2.5"
            >
              <p className="text-sm font-medium leading-5 text-fg">
                {c.name}
                <span className="ml-2 font-mono text-xs font-normal text-fg-muted">{c.detail}</span>
              </p>
              {c.kind === 'fargate' ? (
                <p className="text-xs text-fg-muted">
                  {t('nodes.fargate', 'Pods get their own micro-VM; there are no nodes to see')}
                </p>
              ) : (
                <ul
                  aria-label={t('nodes.of', 'Nodes of {{name}}', { name: c.name })}
                  className="flex flex-wrap gap-1.5"
                >
                  {Array.from({ length: Math.min(c.count, 12) }, (_, i) => (
                    <li
                      // biome-ignore lint/suspicious/noArrayIndexKey: nodes are anonymous
                      key={i}
                      data-testid="node"
                      className="inline-flex items-center gap-1 rounded-md border border-border-strong bg-surface-sunken px-1.5 py-0.5 font-mono text-xs text-fg"
                    >
                      <Cpu className="size-3" aria-hidden />
                      node {i + 1}
                    </li>
                  ))}
                  {c.count > 12 ? (
                    <li className="text-xs text-fg-muted">+{c.count - 12} more</li>
                  ) : null}
                  {c.count === 0 ? (
                    <li className="text-xs text-fg-muted">
                      {t('nodes.zero', 'No nodes (desired size 0)')}
                    </li>
                  ) : null}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function DeploymentCard({
  d,
  cluster,
  findings,
  actions,
  design,
}: {
  d: Deployment
  cluster: ClusterWorkloads
  findings: Finding[]
  actions: ViewActions
  design: Design
}) {
  const pods = podsOf(design, d)
  const hpa = cluster.hpas.find((h) => h.namespace === d.namespace && h.targetDeployment === d.name)
  return (
    <CardShell
      anchor={`dep:${d.id}`}
      title={d.name}
      kind="Deployment"
      problems={findings}
      actions={{
        edit: () => actions.edit('deployment', d.id),
        remove: () => actions.remove('deployment', d.id, d.name),
      }}
      badges={
        <Badge tone="neutral">
          {t('replicas.count', '{{count}} replicas', { count: d.replicas })}
        </Badge>
      }
    >
      <p className="truncate font-mono text-xs text-fg-muted" title={d.image}>
        {d.image}
      </p>
      <p className="flex flex-wrap gap-1">
        {Object.entries(d.labels).map(([k, v]) => (
          <Badge key={k} tone="outline" className="font-mono">{`${k}=${v}`}</Badge>
        ))}
      </p>
      <PodList
        pods={pods}
        anchor={`pods:${d.id}`}
        label={t('pods.of', 'Pods of {{name}}', { name: d.name })}
      />
      {hpa ? (
        <p className="text-xs text-fg-muted">
          {t('hpa.scaledBy', 'Scaled by {{name}}: {{min}} to {{max}} pods', {
            name: hpa.name,
            min: hpa.minReplicas,
            max: hpa.maxReplicas,
          })}
        </p>
      ) : null}
    </CardShell>
  )
}

function ServiceCard({
  s,
  design,
  findings,
  actions,
}: {
  s: Service
  design: Design
  findings: Finding[]
  actions: ViewActions
}) {
  const ep = endpointsOf(design, s)
  const none = ep.deployments.length === 0
  return (
    <CardShell
      anchor={`svc:${s.id}`}
      title={s.name}
      kind="Service"
      problems={findings}
      actions={{
        edit: () => actions.edit('service', s.id),
        remove: () => actions.remove('service', s.id, s.name),
      }}
      badges={<Badge tone="brand">{s.type}</Badge>}
    >
      <p className="text-xs text-fg-muted">
        {t('selects', 'Selects')}{' '}
        <span className="font-mono text-fg">{selectorText(s.selector)}</span>
      </p>
      <p className="font-mono text-xs text-fg-muted">
        {s.ports.map((p) => `${p.port}→${p.targetPort}/${p.protocol}`).join(', ')}
      </p>
      {none ? (
        <p
          role="status"
          data-testid="no-endpoints"
          className="flex items-start gap-1.5 rounded-md border border-warn-border bg-warn-subtle p-2 text-xs font-medium text-warn-fg"
        >
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {t('noEndpoints', 'No endpoints: no pod carries {{selector}}', {
            selector: selectorText(s.selector),
          })}
        </p>
      ) : (
        <p data-testid="endpoints" className="text-xs text-fg-muted">
          {t('endpoints', '{{ready}} of {{total}} pods ready behind this Service', {
            ready: ep.ready.length,
            total: ep.pods.length,
          })}
        </p>
      )}
    </CardShell>
  )
}

function IngressCard({
  i,
  cluster,
  findings,
  actions,
}: {
  i: Ingress
  cluster: ClusterWorkloads
  findings: Finding[]
  actions: ViewActions
}) {
  const backends = backendsOf(cluster, i)
  return (
    <CardShell
      anchor={`ing:${i.id}`}
      title={i.name}
      kind="Ingress"
      problems={findings}
      actions={{
        edit: () => actions.edit('ingress', i.id),
        remove: () => actions.remove('ingress', i.id, i.name),
      }}
      badges={
        <Badge tone="brand" icon={<Globe aria-hidden />}>
          {i.scheme}
        </Badge>
      }
    >
      <ul
        aria-label={t('rules.of', 'Rules of {{name}}', { name: i.name })}
        className="flex flex-col gap-1"
      >
        {backends.map((b, n) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: the same rule may be listed twice; the index keeps keys unique
            key={`${n}:${b.host ?? ''}${b.path}:${b.serviceName}:${b.servicePort}`}
            data-testid="ingress-rule"
            className="font-mono text-xs text-fg"
          >
            {b.host ?? '*'}
            {b.path} → {b.serviceName}:{b.servicePort}
            {b.service ? null : (
              <Badge tone="warn" className="ml-1.5" icon={<TriangleAlert aria-hidden />}>
                {t('service.missing', 'Service missing')}
              </Badge>
            )}
          </li>
        ))}
      </ul>
    </CardShell>
  )
}

function HpaCard({
  h,
  cluster,
  findings,
  actions,
}: {
  h: Hpa
  cluster: ClusterWorkloads
  findings: Finding[]
  actions: ViewActions
}) {
  const target = targetOf(cluster, h)
  return (
    <CardShell
      anchor={`hpa:${h.id}`}
      title={h.name}
      kind="Autoscaler"
      problems={findings}
      actions={{
        edit: () => actions.edit('hpa', h.id),
        remove: () => actions.remove('hpa', h.id, h.name),
      }}
    >
      <p className="text-xs text-fg">
        {t('hpa.range', '{{min}} to {{max}} pods at {{cpu}}% CPU', {
          min: h.minReplicas,
          max: h.maxReplicas,
          cpu: h.cpuTargetPercent,
        })}
      </p>
      <p className="text-xs text-fg-muted">
        {t('hpa.scales', 'Scales')} <span className="font-mono text-fg">{h.targetDeployment}</span>
        {target ? null : (
          <Badge tone="warn" className="ml-1.5" icon={<TriangleAlert aria-hidden />}>
            {t('deployment.missing', 'Deployment missing')}
          </Badge>
        )}
      </p>
    </CardShell>
  )
}

/** The lines of one namespace. */
export function edgesOfNamespace(cluster: ClusterWorkloads, ns: string): DrawnEdge[] {
  const edges: DrawnEdge[] = []
  const used = new Set<string>()
  for (const i of cluster.ingresses.filter((x) => x.namespace === ns))
    for (const b of backendsOf(cluster, i)) {
      if (!b.service) continue
      // The same rule listed twice would give two lines with one id.
      let id = `${i.id}->${b.service.id}:${b.host ?? ''}${b.path}`
      while (used.has(id)) id += '+'
      used.add(id)
      edges.push({
        id,
        from: `ing:${i.id}`,
        to: `svc:${b.service.id}`,
        kind: 'traffic',
        title: t('edge.ingress', 'Ingress {{from}} sends {{host}}{{path}} to Service {{to}}', {
          from: i.name,
          host: b.host ?? '',
          path: b.path,
          to: b.service.name,
        }),
      })
    }
  for (const s of cluster.services.filter((x) => x.namespace === ns)) {
    for (const d of matchingDeployments(cluster, s))
      edges.push({
        id: `${s.id}->${d.id}`,
        from: `svc:${s.id}`,
        to: `pods:${d.id}`,
        kind: 'traffic',
        title: t(
          'edge.service',
          'Service {{from}} sends traffic to the pods of Deployment {{to}}',
          {
            from: s.name,
            to: d.name,
          },
        ),
      })
  }
  for (const h of cluster.hpas.filter((x) => x.namespace === ns)) {
    const d = targetOf(cluster, h)
    if (d)
      edges.push({
        id: `${h.id}->${d.id}`,
        from: `hpa:${h.id}`,
        to: `dep:${d.id}`,
        kind: 'route',
        title: t('edge.hpa', 'Autoscaler {{from}} scales Deployment {{to}}', {
          from: h.name,
          to: d.name,
        }),
      })
  }
  return edges
}

export function NamespaceSection({
  ns,
  cluster,
  design,
  findings,
  actions,
  onRemoveNamespace,
}: {
  ns: string
  cluster: ClusterWorkloads
  design: Design
  findings: Finding[]
  actions: ViewActions
  onRemoveNamespace: (ns: string) => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const inNs = <T extends { namespace: string }>(l: T[]) => l.filter((x) => x.namespace === ns)
  const ingresses = inNs(cluster.ingresses)
  const services = inNs(cluster.services)
  const deployments = inNs(cluster.deployments)
  const hpas = inNs(cluster.hpas)
  const edges = edgesOfNamespace(cluster, ns)
  const empty = ingresses.length + services.length + deployments.length + hpas.length === 0
  return (
    <section
      aria-label={t('namespace.of', 'Namespace {{ns}}', { ns })}
      data-namespace={ns}
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-3"
    >
      <header className="flex items-center gap-2">
        <h4 className="flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold leading-5 text-fg">
          <Layers className="size-4 text-fg-muted" aria-hidden />
          {t('namespace', 'Namespace')} <span className="font-mono">{ns}</span>
        </h4>
        {ns === 'default' ? null : (
          <Button
            size="sm"
            variant="ghost"
            leadingIcon={<Trash2 />}
            onClick={() => onRemoveNamespace(ns)}
          >
            {t('namespace.remove', 'Remove namespace {{ns}}', { ns })}
          </Button>
        )}
      </header>
      {empty ? (
        <p className="text-sm text-fg-muted">
          {t('namespace.empty', 'Nothing here yet. Add a Deployment to start.')}
        </p>
      ) : (
        <div ref={root} className="relative grid grid-cols-4 gap-x-10 gap-y-3">
          <EdgeLayer root={root} edges={edges} />
          <EdgeList edges={edges} />
          <Column title={t('col.ingress', 'Ingress')} icon={<Globe aria-hidden />}>
            {ingresses.map((i) => (
              <IngressCard
                key={i.id}
                i={i}
                cluster={cluster}
                findings={findingsFor(findings, i.id)}
                actions={actions}
              />
            ))}
          </Column>
          <Column title={t('col.services', 'Services')} icon={<Server aria-hidden />}>
            {services.map((s) => (
              <ServiceCard
                key={s.id}
                s={s}
                design={design}
                findings={findingsFor(findings, s.id)}
                actions={actions}
              />
            ))}
          </Column>
          <Column title={t('col.deployments', 'Deployments and pods')} icon={<Box aria-hidden />}>
            {deployments.map((d) => (
              <DeploymentCard
                key={d.id}
                d={d}
                cluster={cluster}
                design={design}
                findings={findingsFor(findings, d.id)}
                actions={actions}
              />
            ))}
          </Column>
          <Column title={t('col.hpa', 'Autoscalers')} icon={<Cpu aria-hidden />}>
            {hpas.map((h) => (
              <HpaCard
                key={h.id}
                h={h}
                cluster={cluster}
                findings={findingsFor(findings, h.id)}
                actions={actions}
              />
            ))}
          </Column>
        </div>
      )}
    </section>
  )
}

// ----------------------------------------------------------------------------- ECS

function TaskCard({
  td,
  services,
  findings,
  actions,
}: {
  td: EcsTaskDefinition
  services: EcsService[]
  findings: Finding[]
  actions: ViewActions
}) {
  return (
    <CardShell
      anchor={`td:${td.id}`}
      title={td.family}
      kind="Task definition"
      problems={findings}
      actions={{
        edit: () => actions.edit('taskDefinition', td.id),
        remove: () => actions.remove('taskDefinition', td.id, td.family),
      }}
      badges={<Badge tone="brand">{td.compatibility}</Badge>}
    >
      <p className="truncate font-mono text-xs text-fg-muted" title={td.image}>
        {td.image}
      </p>
      <p className="font-mono text-xs text-fg">
        {td.cpu} CPU units · {td.memory} MiB · :{td.containerPort} · {td.networkMode}
      </p>
      <p className="text-xs text-fg-muted">
        {services.length === 0
          ? t('td.unused', 'No service runs this task definition yet')
          : t('td.usedBy', 'Run by {{names}}', { names: services.map((s) => s.name).join(', ') })}
      </p>
    </CardShell>
  )
}

function EcsServiceCard({
  s,
  td,
  findings,
  actions,
}: {
  s: EcsService
  td: EcsTaskDefinition | undefined
  findings: Finding[]
  actions: ViewActions
}) {
  const tasks = Array.from({ length: Math.min(s.desiredCount, MAX_DRAWN) }, (_, i) => i + 1)
  return (
    <CardShell
      anchor={`ecs:${s.id}`}
      title={s.name}
      kind="ECS service"
      problems={findings}
      actions={{
        edit: () => actions.edit('ecsService', s.id),
        remove: () => actions.remove('ecsService', s.id, s.name),
      }}
      badges={<Badge tone="brand">{s.launchType}</Badge>}
    >
      <p className="text-xs text-fg-muted">
        {t('ecs.runs', 'Runs')}{' '}
        <span className="font-mono text-fg">
          {td?.family ?? t('ecs.noTask', '(no task definition)')}
        </span>
        {' · '}
        {t('ecs.desiredCount', 'desired count {{count}}', { count: s.desiredCount })}
      </p>
      <div className="rounded-md border border-dashed border-border-strong p-2">
        {!td ? (
          <p className="text-xs text-fg-muted">
            {t('tasks.noDefinition', 'No tasks can start: the service has no task definition')}
          </p>
        ) : s.desiredCount === 0 ? (
          <p className="text-xs text-fg-muted">{t('tasks.none', 'No tasks: desired count is 0')}</p>
        ) : (
          <ul
            aria-label={t('tasks.of', 'Tasks of {{name}}', { name: s.name })}
            className="flex flex-wrap gap-1.5"
          >
            {tasks.map((n) => (
              <li
                key={n}
                data-testid="task"
                className="inline-flex items-center gap-1 rounded-md border border-ok-border bg-ok-subtle px-1.5 py-0.5 font-mono text-xs text-ok-fg"
              >
                <CircleCheck className="size-3" aria-hidden />
                {s.name}/task-{n}
                <span className="sr-only">{t('task.running', 'Running')}</span>
              </li>
            ))}
            {s.desiredCount > tasks.length ? (
              <li className="text-xs text-fg-muted">
                {t('pods.more', '+{{count}} more', { count: s.desiredCount - tasks.length })}
              </li>
            ) : null}
          </ul>
        )}
      </div>
    </CardShell>
  )
}

export function EcsBody({
  cluster,
  findings,
  actions,
}: {
  cluster: ClusterWorkloads
  findings: Finding[]
  actions: ViewActions
}) {
  const root = useRef<HTMLDivElement>(null)
  const edges: DrawnEdge[] = cluster.ecsServices.flatMap((s) => {
    const td = cluster.taskDefinitions.find((x) => x.id === s.taskDefinitionId)
    return td
      ? [
          {
            id: `${s.id}->${td.id}`,
            from: `ecs:${s.id}`,
            to: `td:${td.id}`,
            kind: 'route' as const,
            title: t('edge.ecs', 'Service {{from}} runs task definition {{to}}', {
              from: s.name,
              to: td.family,
            }),
          },
        ]
      : []
  })
  const empty = cluster.taskDefinitions.length + cluster.ecsServices.length === 0
  return empty ? (
    <p className="text-sm text-fg-muted">
      {t('ecs.empty', 'Nothing here yet. Add a task definition, then a service that runs it.')}
    </p>
  ) : (
    <div ref={root} className="relative grid grid-cols-2 gap-x-16 gap-y-3">
      <EdgeLayer root={root} edges={edges} />
      <EdgeList edges={edges} />
      <Column title={t('col.services.ecs', 'Services and tasks')} icon={<Server aria-hidden />}>
        {cluster.ecsServices.map((s) => (
          <EcsServiceCard
            key={s.id}
            s={s}
            td={cluster.taskDefinitions.find((x) => x.id === s.taskDefinitionId)}
            findings={findingsFor(findings, s.id)}
            actions={actions}
          />
        ))}
      </Column>
      <Column title={t('col.td', 'Task definitions')} icon={<Layers aria-hidden />}>
        {cluster.taskDefinitions.map((td) => (
          <TaskCard
            key={td.id}
            td={td}
            services={cluster.ecsServices.filter((s) => s.taskDefinitionId === td.id)}
            findings={findingsFor(findings, td.id)}
            actions={actions}
          />
        ))}
      </Column>
    </div>
  )
}

/** The capacity of a cluster read from the canvas. */
export function useCapacity(node: DesignNode): NodeCapacity[] {
  const design = useDesignStore((s) => s.design)
  return capacityOf(design, node)
}
