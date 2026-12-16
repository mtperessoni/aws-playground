import type { ReactNode } from 'react'
import { cn } from '../cn'
import { ComponentIcon } from './ComponentIcon'
import type { BoundaryKind } from './ContainerBoundary'

export type DiagramScope = 'global' | 'region' | 'vpc' | 'az' | 'subnet'

const LABEL: Record<BoundaryKind | 'global', string> = {
  global: 'Global (outside any Region)',
  region: 'Region',
  az: 'Availability Zone',
  vpc: 'VPC',
  'subnet-public': 'Subnet',
  'subnet-private': 'Subnet',
}

/** Boundaries from the outside in, for each scope. The component sits in the innermost one. */
function chain(scope: DiagramScope, subnetKind: 'public' | 'private'): (BoundaryKind | 'global')[] {
  const subnet: BoundaryKind = subnetKind === 'public' ? 'subnet-public' : 'subnet-private'
  switch (scope) {
    case 'global':
      return ['global']
    case 'region':
      return ['region']
    case 'vpc':
      return ['region', 'vpc']
    case 'az':
      return ['region', 'vpc', 'az']
    case 'subnet':
      return ['region', 'vpc', 'az', subnet]
  }
}

const SPOKEN: Record<DiagramScope, string> = {
  global: 'Lives outside every Region, at the global level.',
  region: 'Lives in a Region, outside any VPC.',
  vpc: 'Lives in a VPC, inside a Region.',
  az: 'Lives in an Availability Zone, inside a VPC, inside a Region.',
  subnet: 'Lives in a subnet, inside an Availability Zone, inside a VPC, inside a Region.',
}

export interface MiniDiagramProps {
  scope: DiagramScope
  /** Component id for the marker icon (`nat-gateway`). */
  componentId?: string
  /** Name on the marker ("NAT gateway"). */
  componentName?: string
  /** Which subnet kind to draw for `scope="subnet"`. */
  subnetKind?: 'public' | 'private'
  className?: string
}

function Frame({ kind, children }: { kind: BoundaryKind | 'global'; children: ReactNode }) {
  if (kind === 'global') {
    return (
      <div className="rounded-xl border-2 border-dotted border-border-strong p-2 pt-5 relative">
        <span className="absolute -top-2.5 left-2 bg-surface px-1.5 text-xs font-semibold text-fg-muted">
          {LABEL.global}
        </span>
        {children}
      </div>
    )
  }
  return (
    <div className="ui-boundary p-2 pt-5" data-kind={kind}>
      <span className="absolute -top-2.5 left-2 rounded-sm border border-(--b-color) bg-(--boundary-label-bg) px-1.5 text-xs font-semibold leading-4 text-fg">
        {LABEL[kind]}
      </span>
      {children}
    </div>
  )
}

/**
 * "Where this component sits": the nesting for a scope, with the component marked in the
 * innermost boundary. Used by every lesson. Drawn with the same boundary styles as the canvas.
 */
export function MiniDiagram({
  scope,
  componentId,
  componentName = 'This component',
  subnetKind = 'private',
  className,
}: MiniDiagramProps) {
  const layers = chain(scope, subnetKind)
  const marker = (
    <div className="flex items-center gap-2 rounded-lg border-2 border-node-selected bg-node px-2 py-1.5 shadow-sm">
      <ComponentIcon id={componentId} tile size="sm" />
      <span className="text-sm font-medium text-fg">{componentName}</span>
      <span className="ml-auto rounded-sm bg-primary-subtle px-1 text-xs font-semibold text-primary-fg">
        You are here
      </span>
    </div>
  )
  let nested: ReactNode = marker
  for (const kind of [...layers].reverse()) {
    nested = <Frame kind={kind}>{nested}</Frame>
  }
  return (
    <figure className={cn('m-0', className)}>
      <div role="img" aria-label={`${componentName}. ${SPOKEN[scope]}`}>
        <div aria-hidden>{nested}</div>
      </div>
      <figcaption className="mt-1.5 text-xs text-fg-muted">{SPOKEN[scope]}</figcaption>
    </figure>
  )
}
