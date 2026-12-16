import { Globe, Lock, OctagonX } from 'lucide-react'
import type { ComponentProps } from 'react'
import { cn } from '../cn'
import { ComponentIcon } from './ComponentIcon'

export type BoundaryKind = 'region' | 'az' | 'vpc' | 'subnet-public' | 'subnet-private'
export type BoundaryState = 'default' | 'accepting' | 'dimmed' | 'violation'

export const BOUNDARY_KINDS: { kind: BoundaryKind; label: string; describe: string }[] = [
  { kind: 'region', label: 'Region', describe: 'Dashed, outermost, grey' },
  { kind: 'az', label: 'Availability Zone', describe: 'Dashed, blue' },
  { kind: 'vpc', label: 'VPC', describe: 'Solid, brand colour' },
  {
    kind: 'subnet-public',
    label: 'Public subnet',
    describe: 'Warm tint, diagonal hatch, "Public" tag',
  },
  {
    kind: 'subnet-private',
    label: 'Private subnet',
    describe: 'Cool tint, dot grid, "Private" tag',
  },
]

const COMPONENT_ID: Record<BoundaryKind, string> = {
  region: 'region',
  az: 'az',
  vpc: 'vpc',
  'subnet-public': 'subnet',
  'subnet-private': 'subnet',
}

export interface ContainerBoundaryProps extends ComponentProps<'div'> {
  kind: BoundaryKind
  /** Name on the label tab: "us-east-1", "az-a", "prod-vpc", "web-subnet". */
  label: string
  /** Second text on the tab, in mono: the CIDR. */
  meta?: string
  state?: BoundaryState
}

/**
 * Region / AZ / VPC / subnet boundary: the nesting the learner builds. Size and place it from
 * the outside (`className`, `style`); children are drawn inside. Public and private subnets
 * differ by tint, background pattern, border and a "Public" / "Private" tag, never colour alone.
 */
export function ContainerBoundary({
  kind,
  label,
  meta,
  state = 'default',
  className,
  children,
  ...props
}: ContainerBoundaryProps) {
  const subnetTag =
    kind === 'subnet-public' ? (
      <span className="inline-flex items-center gap-1 rounded-sm bg-warn-subtle px-1 text-xs font-semibold text-warn-fg">
        <Globe className="size-3" aria-hidden />
        Public
      </span>
    ) : kind === 'subnet-private' ? (
      <span className="inline-flex items-center gap-1 rounded-sm bg-info-subtle px-1 text-xs font-semibold text-info-fg">
        <Lock className="size-3" aria-hidden />
        Private
      </span>
    ) : null

  return (
    // biome-ignore lint/a11y/useSemanticElements: a boundary is a labelled grouping of canvas nodes, not a form fieldset
    <div
      role="group"
      aria-label={`${BOUNDARY_KINDS.find((k) => k.kind === kind)?.label ?? kind} ${label}${
        state === 'accepting' ? ' (accepts the dragged component)' : ''
      }${state === 'violation' ? ' (has a violation)' : ''}`}
      className={cn('ui-boundary min-h-20 min-w-32 pt-6', className)}
      data-kind={kind}
      aria-disabled={state === 'dimmed' || undefined}
      data-state={state}
      {...props}
    >
      <div
        className="absolute -top-3 left-3 z-base flex max-w-[calc(100%-1.5rem)] items-center gap-1.5 rounded-md border border-(--b-color) bg-(--boundary-label-bg) px-1.5 py-0.5 text-xs leading-4 text-fg"
        data-testid="boundary-label"
      >
        <ComponentIcon id={COMPONENT_ID[kind]} size="sm" />
        <span className="truncate font-semibold">{label}</span>
        {meta ? <span className="font-mono text-fg-muted">{meta}</span> : null}
        {subnetTag}
        {state === 'violation' ? (
          <OctagonX className="size-3.5 shrink-0 text-fail-fg" role="img" aria-label="Violation" />
        ) : null}
      </div>
      <div className="relative p-3 pt-1">{children}</div>
    </div>
  )
}
