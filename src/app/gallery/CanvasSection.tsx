import { useEffect, useRef, useState } from 'react'
import {
  ContainerBoundary,
  EDGE_KINDS,
  type EdgeKind,
  EdgeSample,
  edgeStyle,
  NodeCard,
  ScrollArea,
} from '@/ui'
import { Demo, Section } from './parts'

interface SampleEdge {
  from: string
  to: string
  kind: EdgeKind
  label: string
}

const EDGES: SampleEdge[] = [
  { from: 'clients', to: 'igw', kind: 'traffic', label: 'HTTPS' },
  { from: 'igw', to: 'alb', kind: 'traffic', label: '443' },
  { from: 'alb', to: 'web-1', kind: 'traffic', label: '8080' },
  { from: 'alb', to: 'web-2', kind: 'traffic', label: '8080' },
  { from: 'nat', to: 'igw', kind: 'route', label: '0.0.0.0/0' },
  { from: 'web-2', to: 'db', kind: 'blocked', label: 'no route' },
  { from: 'web-1', to: 'backend', kind: 'telemetry', label: 'traces' },
]

interface Line {
  d: string
  kind: EdgeKind
  label: string
  x: number
  y: number
}

/** Draws edges between nodes found by `data-node` inside the container (measured after layout). */
function EdgeLayer({ container }: { container: React.RefObject<HTMLDivElement | null> }) {
  const [lines, setLines] = useState<Line[]>([])
  const [size, setSize] = useState({ w: 0, h: 0 })

  // biome-ignore lint/correctness/useExhaustiveDependencies: measures once and on resize
  useEffect(() => {
    const root = container.current
    if (!root) return
    const measure = () => {
      const base = root.getBoundingClientRect()
      const box = (id: string) => {
        const el = root.querySelector<HTMLElement>(`[data-node="${id}"]`)
        if (!el) return null
        const r = el.getBoundingClientRect()
        return {
          l: r.left - base.left,
          r: r.right - base.left,
          t: r.top - base.top,
          b: r.bottom - base.top,
          cx: r.left - base.left + r.width / 2,
          cy: r.top - base.top + r.height / 2,
        }
      }
      const next: Line[] = []
      for (const e of EDGES) {
        const a = box(e.from)
        const b = box(e.to)
        if (!a || !b) continue
        let d: string
        let x: number
        let y: number
        if (b.t >= a.b) {
          // target below: leave by the bottom, enter by the top
          const my = (a.b + b.t) / 2
          d = `M ${a.cx} ${a.b} C ${a.cx} ${my}, ${b.cx} ${my}, ${b.cx} ${b.t}`
          x = (a.cx + b.cx) / 2
          y = my
        } else if (a.t >= b.b) {
          // target above
          const my = (a.t + b.b) / 2
          d = `M ${a.cx} ${a.t} C ${a.cx} ${my}, ${b.cx} ${my}, ${b.cx} ${b.b}`
          x = (a.cx + b.cx) / 2
          y = my
        } else {
          // same row: side to side
          const right = b.cx > a.cx
          const x1 = right ? a.r : a.l
          const x2 = right ? b.l : b.r
          d = `M ${x1} ${a.cy} L ${x2} ${b.cy}`
          x = (x1 + x2) / 2
          y = (a.cy + b.cy) / 2
        }
        next.push({ d, kind: e.kind, label: e.label, x, y })
      }
      setLines(next)
      setSize({ w: root.scrollWidth, h: root.scrollHeight })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(root)
    return () => ro.disconnect()
  }, [])

  return (
    <svg
      className="pointer-events-none absolute inset-0 z-canvas-overlay"
      width={size.w}
      height={size.h}
      aria-hidden
    >
      {lines.map((l) => (
        <g key={`${l.d}`}>
          <path d={l.d} style={edgeStyle(l.kind)} />
          <text
            x={l.x}
            y={l.y + 4}
            textAnchor="middle"
            className="fill-fg-muted text-xs"
            stroke="var(--bg)"
            strokeWidth="3"
            paintOrder="stroke"
          >
            {l.label}
          </text>
        </g>
      ))}
    </svg>
  )
}

function Node(props: React.ComponentProps<typeof NodeCard> & { id: string }) {
  const { id, ...rest } = props
  return <NodeCard data-node={id} {...rest} />
}

/** The reference composition every canvas screen should look like. */
function SampleCanvas() {
  const ref = useRef<HTMLDivElement>(null)
  return (
    <div
      ref={ref}
      className="relative flex min-w-[1020px] flex-col gap-10 bg-bg p-6"
      data-testid="sample-canvas"
    >
      <div className="flex justify-between px-4">
        <Node id="clients" componentId="clients" name="Users" subtitle="Internet" />
        <Node id="backend" componentId="backend" name="Datadog" subtitle="Vendor backend" />
      </div>

      <ContainerBoundary kind="region" label="us-east-1" className="p-2">
        <ContainerBoundary kind="vpc" label="prod-vpc" meta="10.0.0.0/16" className="p-2">
          <div className="mb-4 flex justify-center">
            <Node id="igw" componentId="internet-gateway" name="prod-igw" subtitle="attached" />
          </div>
          <div className="grid grid-cols-2 gap-6">
            <ContainerBoundary kind="az" label="us-east-1a" className="pt-6">
              <div className="flex flex-col gap-6">
                <ContainerBoundary kind="subnet-public" label="public-a" meta="10.0.1.0/24">
                  <div className="flex gap-3">
                    <Node
                      id="alb"
                      componentId="alb"
                      name="web-alb"
                      subtitle="internet-facing"
                      selected
                    />
                    <Node
                      id="nat"
                      componentId="nat-gateway"
                      name="nat-a"
                      subtitle="Elastic IP"
                      run="ok"
                    />
                  </div>
                </ContainerBoundary>
                <ContainerBoundary
                  kind="subnet-private"
                  label="app-a"
                  meta="10.0.11.0/24"
                  state="accepting"
                >
                  <Node
                    id="web-1"
                    componentId="ec2"
                    name="web-1"
                    subtitle="t3.micro"
                    run="ok"
                    utilization={0.42}
                  />
                </ContainerBoundary>
              </div>
            </ContainerBoundary>
            <ContainerBoundary kind="az" label="us-east-1b" className="pt-6">
              <div className="flex flex-col gap-6">
                <ContainerBoundary
                  kind="subnet-public"
                  label="public-b"
                  meta="10.0.2.0/24"
                  state="dimmed"
                >
                  <div className="flex gap-3">
                    <NodeCard componentId="nat-gateway" name="nat-b" subtitle="Elastic IP" dimmed />
                  </div>
                </ContainerBoundary>
                <ContainerBoundary
                  kind="subnet-private"
                  label="data-b"
                  meta="10.0.12.0/24"
                  state="violation"
                >
                  <div className="flex gap-3">
                    <Node
                      id="web-2"
                      componentId="ec2"
                      name="web-2"
                      subtitle="t3.micro"
                      run="warn"
                      utilization={0.78}
                    />
                    <Node
                      id="db"
                      componentId="rds"
                      name="orders-db"
                      subtitle="db.t3.medium"
                      validation="error"
                    />
                  </div>
                </ContainerBoundary>
              </div>
            </ContainerBoundary>
          </div>
        </ContainerBoundary>
      </ContainerBoundary>
      <EdgeLayer container={ref} />
    </div>
  )
}

export function CanvasSection() {
  return (
    <Section
      id="canvas"
      title="Canvas composition"
      description="Region > VPC > two Availability Zones, each with a public and a private subnet. Shows a selected node, a dimmed container, a container accepting a drop, a violation, running states and the four edge styles."
    >
      <Demo
        title="Reference composition"
        note="This is what the builder draws. The canvas feature positions the same components with React Flow."
      >
        <ScrollArea
          focusable
          viewportLabel="Sample canvas"
          horizontal
          className="w-full rounded-lg border border-border"
        >
          <SampleCanvas />
        </ScrollArea>
        <ul aria-label="Edge legend" className="flex flex-wrap gap-6">
          {EDGE_KINDS.map((e) => (
            <li key={e.kind}>
              <EdgeSample kind={e.kind} label={e.label} />
            </li>
          ))}
        </ul>
      </Demo>
    </Section>
  )
}
