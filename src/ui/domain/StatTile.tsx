import { CircleCheck, OctagonX, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '../cn'
import { Meter, type MeterThresholds, meterStatus, type Status } from '../primitives/Progress'

const STATUS = {
  ok: { Icon: CircleCheck, text: 'OK', color: 'text-ok-fg' },
  warn: { Icon: TriangleAlert, text: 'High', color: 'text-warn-fg' },
  fail: { Icon: OctagonX, text: 'Critical', color: 'text-fail-fg' },
} as const

export function StatusMark({ status, label }: { status: Status; label?: string }) {
  const s = STATUS[status]
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs font-semibold', s.color)}>
      <s.Icon className="size-3.5" aria-hidden />
      {label ?? s.text}
    </span>
  )
}

export interface StatTileProps {
  label: string
  value: ReactNode
  /** Unit after the value: `req/s`, `ms`, `%`. */
  unit?: string
  /** Small line below: "of 10,000 limit". */
  hint?: ReactNode
  status?: Status
  icon?: ReactNode
  className?: string
}

/** One headline number (throughput, p99, error rate) with an optional status. */
export function StatTile({ label, value, unit, hint, status, icon, className }: StatTileProps) {
  return (
    <div
      className={cn(
        'flex flex-col gap-1 rounded-lg border border-border bg-surface-raised p-3',
        className,
      )}
      data-status={status}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-medium text-fg-muted [&_svg]:size-3.5">
          {icon}
          {label}
        </span>
        {status ? <StatusMark status={status} /> : null}
      </div>
      <p className="flex items-baseline gap-1">
        <span className="font-mono text-2xl font-semibold leading-8 tabular-nums text-fg">
          {value}
        </span>
        {unit ? <span className="text-sm text-fg-muted">{unit}</span> : null}
      </p>
      {hint ? <p className="text-xs text-fg-muted">{hint}</p> : null}
    </div>
  )
}

export interface MetricBarProps extends MeterThresholds {
  label: string
  /** Fraction of capacity: 0.62 is 62 %, 1.2 is over capacity. */
  value: number
  /** Text at the right, default the percentage. */
  valueLabel?: ReactNode
  caption?: ReactNode
  className?: string
}

/** Utilisation of one resource against its limit. Colour comes from `warnAt` / `failAt`, and an icon repeats it. */
export function MetricBar({
  label,
  value,
  valueLabel,
  caption,
  warnAt,
  failAt,
  className,
}: MetricBarProps) {
  const status = meterStatus(value, 1, { warnAt, failAt })
  const pct = `${Math.round(value * 100)} %`
  return (
    <div className={cn('flex flex-col gap-1', className)} data-status={status}>
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="font-medium text-fg">{label}</span>
        <span className="flex items-center gap-2">
          <StatusMark status={status} label={value > 1 ? 'Over capacity' : undefined} />
          <span className="font-mono tabular-nums text-fg">{valueLabel ?? pct}</span>
        </span>
      </div>
      <Meter
        value={value}
        max={1}
        warnAt={warnAt}
        failAt={failAt}
        aria-label={label}
        valueText={pct}
      />
      {caption ? <p className="text-xs text-fg-muted">{caption}</p> : null}
    </div>
  )
}
