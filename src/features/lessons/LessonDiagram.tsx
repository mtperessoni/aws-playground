import { useTranslation } from 'react-i18next'
import type { LessonSummary } from '@/core/lessons'
import { Badge, Card, ComponentIcon, ContainerBoundary, MiniDiagram } from '@/ui'

/**
 * Components whose lesson must show them spread over two Availability Zones (REQ-005.5): a database
 * subnet group, a load balancer or a group of instances is useless in a single zone.
 * `MiniDiagram` draws one boundary chain and cannot express two sibling zones, so these lessons
 * compose the same `ContainerBoundary` visuals here (a need reported for `src/ui`).
 */
/** `subnet`: an internet-facing load balancer sits in public subnets; the rest sit in private ones. */
const SPREAD: Record<
  string,
  { group: string; first: string; second: string; subnet: 'public' | 'private' }
> = {
  rds: { group: 'rdsGroup', first: 'rdsPrimary', second: 'rdsStandby', subnet: 'private' },
  elasticache: { group: 'cacheGroup', first: 'cacheNode', second: 'cacheNode', subnet: 'private' },
  alb: { group: 'lbGroup', first: 'lbNode', second: 'lbNode', subnet: 'public' },
  nlb: { group: 'lbGroup', first: 'lbNode', second: 'lbNode', subnet: 'public' },
  'auto-scaling-group': {
    group: 'asgGroup',
    first: 'asgNode',
    second: 'asgNode',
    subnet: 'private',
  },
}

/** Lessons whose component lives in a public subnet. */
const PUBLIC_SUBNET = new Set(['nat-gateway'])

function Marker({ id, name }: { id: string; name: string }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border-2 border-node-selected bg-node px-2 py-1.5 shadow-sm">
      <ComponentIcon id={id} tile size="sm" />
      <span className="text-sm font-medium text-fg">{name}</span>
    </div>
  )
}

function SpreadDiagram({ lesson }: { lesson: LessonSummary }) {
  const { t } = useTranslation()
  const spec = SPREAD[lesson.id]
  if (!spec) return null
  const d = (key: string) => t(`lessons.ui.diagram.${key}`)
  const caption = t('lessons.ui.diagram.caption', { name: lesson.title })
  return (
    <figure className="m-0" data-testid="lesson-diagram" data-diagram="multi-az">
      <div
        role="img"
        aria-label={t('lessons.ui.diagram.label', {
          name: lesson.title,
          group: d(spec.group),
          azA: d('azA'),
          azB: d('azB'),
        })}
      >
        <div aria-hidden>
          <ContainerBoundary kind="region" label={d('regionLabel')}>
            <ContainerBoundary kind="vpc" label={d('vpcLabel')}>
              <Card flat className="flex flex-col gap-3 p-2">
                <Badge tone="outline" className="self-start">
                  {d(spec.group)}
                </Badge>
                <div className="flex flex-col gap-4">
                  <ContainerBoundary kind="az" label={d('azA')} className="min-w-0">
                    <ContainerBoundary
                      kind={`subnet-${spec.subnet}`}
                      label={d(spec.subnet === 'public' ? 'publicA' : 'subnetA')}
                      className="min-w-0"
                    >
                      <Marker id={lesson.id} name={d(spec.first)} />
                    </ContainerBoundary>
                  </ContainerBoundary>
                  <ContainerBoundary kind="az" label={d('azB')} className="min-w-0">
                    <ContainerBoundary
                      kind={`subnet-${spec.subnet}`}
                      label={d(spec.subnet === 'public' ? 'publicB' : 'subnetB')}
                      className="min-w-0"
                    >
                      <Marker id={lesson.id} name={d(spec.second)} />
                    </ContainerBoundary>
                  </ContainerBoundary>
                </div>
              </Card>
            </ContainerBoundary>
          </ContainerBoundary>
        </div>
      </div>
      <figcaption className="mt-1.5 text-xs text-fg-muted">{caption}</figcaption>
    </figure>
  )
}

/**
 * "Where it sits" (REQ-005.5), keyed by the lesson's `scope`. Comparison lessons have no single
 * place, so they draw nothing.
 */
export function LessonDiagram({ lesson }: { lesson: LessonSummary }) {
  if (lesson.kind !== 'component' || !lesson.scope) return null
  if (lesson.scope === 'vpc' && SPREAD[lesson.id]) return <SpreadDiagram lesson={lesson} />
  return (
    <div data-testid="lesson-diagram" data-diagram={lesson.scope}>
      <MiniDiagram
        scope={lesson.scope}
        componentId={lesson.id}
        componentName={lesson.title}
        subnetKind={PUBLIC_SUBNET.has(lesson.id) ? 'public' : 'private'}
      />
    </div>
  )
}
