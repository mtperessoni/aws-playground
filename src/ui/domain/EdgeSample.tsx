import { cn } from '../cn'
import { type EdgeKind, edgeStyle } from './edgeStyles'

export interface EdgeSampleProps {
  kind: EdgeKind
  /** Visible text next to the line (legends). The kind is never conveyed by the stroke alone. */
  label?: string
  className?: string
}

/** A short line drawn with an edge style: legend entries and the gallery. */
export function EdgeSample({ kind, label, className }: EdgeSampleProps) {
  return (
    <span className={cn('inline-flex items-center gap-2 text-sm text-fg', className)}>
      <svg width="40" height="10" viewBox="0 0 40 10" aria-hidden>
        <line x1="2" y1="5" x2="38" y2="5" style={edgeStyle(kind)} />
        {kind === 'blocked' ? (
          <path
            d="M17 1l6 8M23 1l-6 8"
            style={{ ...edgeStyle('blocked'), strokeDasharray: 'none' }}
          />
        ) : null}
      </svg>
      {label}
    </span>
  )
}
