import { BookOpen, MousePointerClick } from 'lucide-react'
import { getComponent } from '@/core/catalog/registry'
import type { Design, DesignEdge, DesignNode } from '@/core/design/schema'
import { findingsForNode, useAdvice, useFindings } from '@/core/rules/useFindings'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { openLesson } from '@/core/shell/shellStore'
import { useDesignStore } from '@/core/store/designStore'
import { Badge, Button, ComponentIcon, EmptyState, Field, Input, ScrollArea } from '@/ui'
import { applyName } from './edit'
import { nodeName } from './nodePaths'
import { FindingBlock, OutcomeView } from './Outcome'
import { SettingsForm } from './SettingsForm'
import { SuggestWiring } from './SuggestWiring'
import { t } from './strings'
import { useDraft } from './useDraft'

function NameField({ node }: { node: DesignNode }) {
  const draft = useDraft<string>(node.name, (name) => applyName(node.id, name))
  return (
    <div className="flex flex-col gap-2">
      <Field label={t('name', 'Name')} error={draft.outcome?.error}>
        <Input
          value={draft.value}
          autoComplete="off"
          onChange={(e) => draft.change(e.target.value, 'typing')}
          onBlur={draft.flush}
          onKeyDown={(e) => {
            if (e.key === 'Enter') draft.flush()
            if (e.key === 'Escape') draft.revert()
          }}
        />
      </Field>
      <OutcomeView outcome={draft.outcome} />
    </div>
  )
}

function NodeSettings({ node, design }: { node: DesignNode; design: Design }) {
  const def = getComponent(node.type)
  const findings = findingsForNode(useFindings(), node.id)
  const advice = findingsForNode(useAdvice(), node.id)
  const lessonId = def?.lessonId ?? def?.id ?? node.type
  return (
    <div className="flex flex-col gap-4 p-3">
      <header className="flex items-start gap-2">
        <ComponentIcon id={node.type} icon={def?.icon} category={def?.category} tile size="lg" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-lg font-semibold leading-6 text-fg">
            {node.name || def?.label || node.type}
          </h3>
          <p className="text-xs text-fg-muted">{def?.label ?? node.type}</p>
        </div>
        <Button
          size="sm"
          leadingIcon={<BookOpen />}
          onClick={() => openLesson({ lessonId })}
          aria-label={t('lesson.label', 'Open the {{name}} lesson', {
            name: def?.label ?? node.type,
          })}
        >
          {t('lesson', 'Lesson')}
        </Button>
      </header>
      {def?.summary ? <p className="text-sm text-fg-muted">{def.summary}</p> : null}
      <NameField node={node} />
      <SettingsForm node={node} design={design} />
      {node.type === 'vpc' || node.type === 'subnet' ? (
        <SuggestWiring nodeId={node.id} design={design} />
      ) : null}
      <section
        aria-label={t('findings', 'Problems with this component')}
        className="flex flex-col gap-2"
      >
        <h4 className="flex items-center gap-2 text-sm font-medium leading-5 text-fg">
          {t('findings', 'Problems with this component')}
          <Badge tone={findings.length ? 'warn' : 'ok'}>{findings.length}</Badge>
        </h4>
        {findings.length === 0 ? (
          <p className="text-xs text-fg-muted">{t('findings.none', 'No problems.')}</p>
        ) : (
          findings.map((f) => <FindingBlock key={f.key} finding={f} />)
        )}
      </section>
      {advice.length > 0 ? (
        <section
          aria-label={t('practices', 'Best practices for this component')}
          className="flex flex-col gap-2"
        >
          <h4 className="flex items-center gap-2 text-sm font-medium leading-5 text-fg">
            {t('practices', 'Best practices for this component')}
            <Badge tone="brand">{advice.length}</Badge>
          </h4>
          {advice.map((f) => (
            <FindingBlock key={f.key} finding={f} />
          ))}
        </section>
      ) : null}
    </div>
  )
}

function MultiSummary({ nodes }: { nodes: DesignNode[] }) {
  return (
    <div className="flex flex-col gap-3 p-3">
      <h3 className="text-lg font-semibold leading-6 text-fg">
        {t('multi', '{{count}} components selected', { count: nodes.length })}
      </h3>
      <p className="text-sm text-fg-muted">
        {t('multi.help', 'Select one component to edit its settings.')}
      </p>
      <ul className="flex flex-col gap-1">
        {nodes.map((n) => (
          <li key={n.id} className="flex items-center gap-2 text-sm text-fg">
            <ComponentIcon id={n.type} />
            <span className="truncate">{n.name || n.type}</span>
            <span className="text-xs text-fg-muted">{getComponent(n.type)?.label ?? n.type}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function EdgeSummary({ edge, design }: { edge: DesignEdge; design: Design }) {
  const findings = useFindings().filter((f) => f.edgeIds.includes(edge.id))
  return (
    <div className="flex flex-col gap-3 p-3">
      <h3 className="text-lg font-semibold leading-6 text-fg">
        {edge.name || t('edge', 'Connection')}
      </h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-fg-muted">{t('edge.type', 'Type')}</dt>
        <dd className="font-mono text-fg">{edge.type}</dd>
        <dt className="text-fg-muted">{t('edge.from', 'From')}</dt>
        <dd className="text-fg">{nodeName(design, edge.source)}</dd>
        <dt className="text-fg-muted">{t('edge.to', 'To')}</dt>
        <dd className="text-fg">{nodeName(design, edge.target)}</dd>
      </dl>
      {findings.map((f) => (
        <FindingBlock key={f.key} finding={f} />
      ))}
    </div>
  )
}

/** The settings panel: what the single selected component, connection or selection is (REQ-001.9). */
export function SettingsPanel() {
  const nodeIds = useSelectionStore((s) => s.nodeIds)
  const edgeIds = useSelectionStore((s) => s.edgeIds)
  const design = useDesignStore((s) => s.design)

  const nodes = nodeIds.flatMap((id) => design.nodes.filter((n) => n.id === id))
  let body: React.ReactNode
  if (nodes.length === 1 && nodes[0] && edgeIds.length === 0) {
    body = <NodeSettings key={nodes[0].id} node={nodes[0]} design={design} />
  } else if (nodes.length > 1) {
    body = <MultiSummary nodes={nodes} />
  } else if (nodes.length === 0 && edgeIds.length === 1) {
    const edge = design.edges.find((e) => e.id === edgeIds[0])
    body = edge ? <EdgeSummary key={edge.id} edge={edge} design={design} /> : null
  } else if (nodes.length + edgeIds.length > 1) {
    body = (
      <div className="p-3 text-sm text-fg-muted">
        {t('multi.mixed', '{{count}} items selected.', { count: nodes.length + edgeIds.length })}
      </div>
    )
  }
  if (!body) {
    return (
      <EmptyState
        icon={<MousePointerClick />}
        title={t('empty.title', 'Nothing selected')}
        description={t(
          'empty.body',
          'Select a component on the canvas to see and edit its settings.',
        )}
      />
    )
  }
  return <ScrollArea className="size-full">{body}</ScrollArea>
}
