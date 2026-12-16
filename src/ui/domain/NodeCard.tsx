import { CircleCheck, CornerRightDown, Flame, Network, OctagonX, TriangleAlert } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../cn'
import { Meter, type Status } from '../primitives/Progress'
import { ComponentIcon } from './ComponentIcon'
import type { CategoryId } from './categories'

export type NodeValidation = 'warning' | 'error'

export interface NodeCardProps extends Omit<ComponentProps<'div'>, 'children'> {
  /** Component id: picks the icon and category colour. */
  componentId: string
  icon?: string
  category?: CategoryId
  /** The learner's name for this node ("web-1"). */
  name: string
  /** Second line: instance type, CIDR, engine ("t3.micro", "10.0.1.0/24"). */
  subtitle?: string
  /**
   * Where the component runs when the drawing cannot show it: the subnets a component that spans
   * several uses ("in private-a · private-b"), or a standby elsewhere ("standby in private-b").
   */
  placement?: string
  selected?: boolean
  /** Faded while a drag shows where it may be dropped. */
  dimmed?: boolean
  /** Result of the rules for this node. */
  validation?: NodeValidation
  /** Result of the simulation or telemetry for this node. */
  run?: Status
  /** Short overlay text ("82 % CPU", "Pending"). */
  badge?: string
  /** 0..1 or more; shows a utilisation bar. */
  utilization?: number
  /**
   * Where the trouble is during a run: `bottleneck` (this node's own limit fails requests) or
   * `affected` (its requests fail further down the path), with the words to show.
   */
  flag?: { kind: 'bottleneck' | 'affected'; text: string }
  /** Slot at the right edge (a settings or lesson button). */
  actions?: ReactNode
}

const VALIDATION = {
  warning: { Icon: TriangleAlert, text: 'Warning', color: 'text-warn-fg' },
  error: { Icon: OctagonX, text: 'Error', color: 'text-fail-fg' },
} as const

const FLAG = {
  bottleneck: { Icon: Flame, className: 'bg-fail-solid text-on-solid' },
  affected: {
    Icon: CornerRightDown,
    className: 'border border-warn-border bg-warn-subtle text-warn-fg',
  },
} as const

const RUN = {
  ok: { Icon: CircleCheck, text: 'Healthy', color: 'text-ok-fg' },
  warn: { Icon: TriangleAlert, text: 'Under pressure', color: 'text-warn-fg' },
  fail: { Icon: OctagonX, text: 'Failing', color: 'text-fail-fg' },
} as const

/**
 * A component on the canvas. Presentational: React Flow (or anything else) positions it and
 * supplies handles through `children`-less composition around it. Every state has an icon or a
 * border pattern as well as a colour, so it reads without colour.
 */
export function NodeCard({
  componentId,
  icon,
  category,
  name,
  subtitle,
  placement,
  selected,
  dimmed,
  validation,
  run,
  badge,
  utilization,
  flag,
  actions,
  className,
  ...props
}: NodeCardProps) {
  const status = validation ? VALIDATION[validation] : run ? RUN[run] : undefined
  const states = [selected && 'selected', status?.text.toLowerCase(), flag?.text]
    .filter(Boolean)
    .join(', ')
  const flagStyle = flag ? FLAG[flag.kind] : undefined
  return (
    // biome-ignore lint/a11y/useSemanticElements: a node is a labelled grouping of canvas content, not a form fieldset
    <div
      role="group"
      aria-label={`${name}${subtitle ? `, ${subtitle}` : ''}${placement ? `, ${placement}` : ''}${states ? ` (${states})` : ''}`}
      className={cn('ui-node flex w-44 flex-col gap-1.5 p-2', className)}
      data-selected={selected || undefined}
      // A dimmed node cannot take part in the current drag: inactive, so the faded text is exempt from contrast rules.
      aria-disabled={dimmed || undefined}
      data-dimmed={dimmed || undefined}
      data-validation={validation}
      data-run={run}
      data-flag={flag?.kind}
      {...props}
    >
      <div className="flex items-center gap-2">
        <ComponentIcon id={componentId} icon={icon} category={category} tile size="md" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium leading-4 text-fg" title={name}>
            {name}
          </p>
          {subtitle ? (
            <p className="truncate font-mono text-xs leading-4 text-fg-muted" title={subtitle}>
              {subtitle}
            </p>
          ) : null}
        </div>
        {status ? (
          <span
            className={cn('inline-flex shrink-0', status.color)}
            role="img"
            aria-label={status.text}
          >
            <status.Icon className="size-4" aria-hidden />
          </span>
        ) : null}
        {actions}
      </div>
      {placement ? (
        <p
          className="flex min-w-0 items-start gap-1 text-xs leading-4 text-fg-muted"
          data-testid="node-placement"
          title={placement}
        >
          <Network className="mt-0.5 size-3 shrink-0" aria-hidden />
          {/* Wraps rather than truncates the line (the subnet names are its point), only between
              names, never inside one ("private-" / "b"); a name too long for the card truncates. */}
          <span className="min-w-0">
            {placement.split(' · ').map((part, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one fixed string
              <span key={i}>
                {i > 0 ? ' · ' : null}
                <span className="inline-block max-w-full truncate whitespace-nowrap align-bottom">
                  {part}
                </span>
              </span>
            ))}
          </span>
        </p>
      ) : null}
      {flag && flagStyle ? (
        <span
          className={cn(
            'inline-flex max-w-full items-start gap-1 self-start rounded-lg px-2 py-0.5 text-xs leading-4 font-semibold',
            flagStyle.className,
          )}
          data-testid="node-flag"
          data-kind={flag.kind}
          title={flag.text}
        >
          <flagStyle.Icon className="mt-0.5 size-3 shrink-0" aria-hidden />
          <span className="break-words">{flag.text}</span>
        </span>
      ) : null}
      {badge ? (
        <span className="self-start rounded-full bg-surface-sunken px-2 py-0.5 text-xs font-medium text-fg-muted">
          {badge}
        </span>
      ) : null}
      {utilization !== undefined ? (
        <Meter
          value={utilization}
          size="sm"
          aria-label={`${name} utilisation`}
          valueText={`${Math.round(utilization * 100)} %`}
        />
      ) : null}
    </div>
  )
}
