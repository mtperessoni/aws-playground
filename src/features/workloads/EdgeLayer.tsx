import { type RefObject, useEffect, useRef, useState } from 'react'
import { type EdgeKind, edgeStyle } from '@/ui'

/**
 * A line between two cards of the cluster view. `from` and `to` are `data-anchor` values; the
 * layer finds the elements and draws between their sides. Each line has an accessible equivalent
 * in the cards themselves (selector text, rule text), so the layer is `aria-hidden`.
 */
export interface DrawnEdge {
  id: string
  from: string
  to: string
  kind: EdgeKind
  /** For tests and tooltips: what the line means. */
  title: string
}

interface Placed extends DrawnEdge {
  d: string
}

const KINDS: EdgeKind[] = ['traffic', 'route', 'blocked']

function measure(root: HTMLElement, edges: DrawnEdge[]): Placed[] {
  const box = root.getBoundingClientRect()
  const find = (anchor: string) =>
    [...root.querySelectorAll<HTMLElement>('[data-anchor]')].find(
      (el) => el.dataset.anchor === anchor,
    )
  const out: Placed[] = []
  for (const e of edges) {
    const a = find(e.from)
    const b = find(e.to)
    if (!a || !b) continue
    const ra = a.getBoundingClientRect()
    const rb = b.getBoundingClientRect()
    const forward = ra.left + ra.width / 2 <= rb.left + rb.width / 2
    const x1 = (forward ? ra.right : ra.left) - box.left
    const x2 = (forward ? rb.left : rb.right) - box.left
    const y1 = ra.top + ra.height / 2 - box.top
    const y2 = rb.top + rb.height / 2 - box.top
    const dx = Math.max(24, Math.abs(x2 - x1) / 2) * (forward ? 1 : -1)
    out.push({
      ...e,
      d: `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`,
    })
  }
  return out
}

export function EdgeLayer({
  root,
  edges,
}: {
  root: RefObject<HTMLElement | null>
  edges: DrawnEdge[]
}) {
  const [placed, setPlaced] = useState<Placed[]>([])
  const signature = JSON.stringify(edges)

  const run = () => {
    const el = root.current
    if (!el) return
    const next = measure(el, JSON.parse(signature) as DrawnEdge[])
    setPlaced((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
  }
  const latest = useRef(run)
  latest.current = run

  // Measure after every render (a card may have grown); only a changed result is stored.
  useEffect(run)
  // One observer for the life of the layer: the container resized, or the window did.
  useEffect(() => {
    const el = root.current
    if (!el) return
    const observer = new ResizeObserver(() => latest.current())
    observer.observe(el)
    const onResize = () => latest.current()
    window.addEventListener('resize', onResize)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', onResize)
    }
  }, [root])

  return (
    <svg
      aria-hidden
      className="pointer-events-none absolute inset-0 size-full overflow-visible"
      data-testid="edge-layer"
    >
      <defs>
        {KINDS.map((k) => (
          <marker
            key={k}
            id={`workload-arrow-${k}`}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" style={{ fill: `var(--edge-${k})` }} />
          </marker>
        ))}
      </defs>
      {placed.map((e) => (
        <path
          key={e.id}
          d={e.d}
          data-edge={e.id}
          data-kind={e.kind}
          markerEnd={`url(#workload-arrow-${e.kind})`}
          style={edgeStyle(e.kind)}
        >
          <title>{e.title}</title>
        </path>
      ))}
    </svg>
  )
}

/** The edges as a list a screen reader (and a test) can read: the drawn lines in words. */
export function EdgeList({ edges }: { edges: DrawnEdge[] }) {
  if (edges.length === 0) return null
  return (
    <ul className="sr-only" aria-label="Connections">
      {edges.map((e) => (
        <li key={e.id} data-edge-text={e.id}>
          {e.title}
        </li>
      ))}
    </ul>
  )
}
