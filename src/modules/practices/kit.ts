import type { DesignIndex } from '@/core/design/design'
import type { DesignNode } from '@/core/design/schema'
import { isPublicSubnet } from '@/core/reachability'
import type {
  LessonRef,
  Pillar,
  PracticeLevel,
  PracticeSource,
  Rule,
  RuleContext,
  Violation,
} from '@/core/rules/types'
import { BACKEND_ID, isAgentId } from '@/modules/observability/ids'
import { nameOf } from '@/modules/services/topology'

/**
 * The best-practices module (rule ids `bp.<pillar>.<topic>`): AWS best practices a design can
 * follow beyond what AWS enforces. Every rule is `advice`, names its Well-Architected pillar, the
 * place AWS publishes it, and the smallest level it belongs to (`core/rules/practices.ts`).
 */

export const DOCS = 'https://docs.aws.amazon.com'
export const HUB = `${DOCS}/securityhub/latest/userguide`
export const WA = `${DOCS}/wellarchitected/latest`

export interface PracticeSpec {
  id: string
  title: string
  pillar: Pillar
  source: PracticeSource
  /** Security Hub control id, e.g. `RDS.5`. */
  control?: string
  level: PracticeLevel
  docUrl: string
  lesson?: LessonRef
  evaluate(ctx: RuleContext): Violation[]
}

export function practice(spec: PracticeSpec): Rule {
  return { ...spec, severity: 'advice' }
}

/** The Security Hub control page and anchor of a control id: `RDS.5` -> `rds-controls.html#rds-5`. */
export function hubUrl(control: string): string {
  const [service = '', n = ''] = control.toLowerCase().split('.')
  return `${HUB}/${service}-controls.html#${service}-${n}`
}

export const LOAD_BALANCERS: ReadonlySet<string> = new Set(['alb', 'nlb'])

/** Observability agents and vendor backends draw plain edges too, but they carry no requests. */
const isTelemetry = (n: DesignNode) => isAgentId(n.type) || n.type === BACKEND_ID

/**
 * The nodes that send requests to this one: plain edges only (not route table associations or
 * security group attachments), and not an agent's "installed on" edge.
 */
export function trafficInto(index: DesignIndex, nodeId: string): DesignNode[] {
  return index
    .edgesTo(nodeId)
    .filter((e) => e.type === 'traffic')
    .flatMap((e) => {
      const n = index.node(e.source)
      return n && !isTelemetry(n) ? [n] : []
    })
}

/** The nodes this one sends requests to (see `trafficInto`). */
export function trafficOutOf(index: DesignIndex, nodeId: string): DesignNode[] {
  return index
    .edgesFrom(nodeId)
    .filter((e) => e.type === 'traffic')
    .flatMap((e) => {
      const n = index.node(e.target)
      return n && !isTelemetry(n) ? [n] : []
    })
}

/** Load balancers that send traffic to the node. */
export function loadBalancersOf(index: DesignIndex, nodeId: string): DesignNode[] {
  return trafficInto(index, nodeId).filter((n) => LOAD_BALANCERS.has(n.type))
}

/** Whether the node sits directly in a public subnet. */
export function inPublicSubnet(ctx: RuleContext, node: DesignNode): DesignNode | undefined {
  const parent = ctx.index.parent(node.id)
  return parent?.type === 'subnet' && isPublicSubnet(ctx.design, parent.id) ? parent : undefined
}

export function bool(node: DesignNode, key: string, fallback = false): boolean {
  const v = node.config[key]
  return typeof v === 'boolean' ? v : fallback
}

export function number(node: DesignNode, key: string, fallback: number): number {
  const v = node.config[key]
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

export function text(node: DesignNode, key: string, fallback = ''): string {
  const v = node.config[key]
  return typeof v === 'string' ? v : fallback
}

/** One violation per node matching `bad`, with the same what/why text keyed by the rule id. */
export function perNode(
  id: string,
  nodes: DesignNode[],
  bad: (n: DesignNode) => boolean,
  what: string,
  why: string,
  params: (n: DesignNode) => Record<string, string | number> = () => ({}),
): Violation[] {
  return nodes.filter(bad).map((n) => ({
    nodeIds: [n.id],
    what: { key: `${id}.what`, fallback: what, params: { name: nameOf(n), ...params(n) } },
    why: { key: `${id}.why`, fallback: why },
  }))
}

export { nameOf }
