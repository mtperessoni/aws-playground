import { indexDesign } from '@/core/design/design'
import type { Design, DesignNode } from '@/core/design/schema'
import { assume, cite } from '@/core/sim/constants'
import { registerSimExtension } from '@/core/sim/extensions'
import type {
  OverheadContribution,
  OverheadScope,
  SimModel,
  TelemetryFlowSpec,
} from '@/core/sim/types'
import { analyzeAllEgress } from './egress'
import { type TelemetryFlow, telemetryPlan } from './plan'

/**
 * Simulation of the observability agents (PRD-009). Agents are not on the request path: they cost
 * the host they run on CPU and memory (REQ-009.5) and ship telemetry that is added to the NAT
 * gateway's processed data and drawn as virtual edges (REQ-009.4). Both come from `telemetryPlan`,
 * whose numbers are all `assumed` but the Fargate log router memory.
 */

type PerUnit = TelemetryFlowSpec['perUnit']

const SCOPE_OF_MODE: Record<string, { scope: OverheadScope; perUnit: PerUnit }> = {
  'host-agent': { scope: 'instance', perUnit: 'instance' },
  daemonset: { scope: 'node', perUnit: 'node' },
  daemon: { scope: 'node', perUnit: 'instance' },
  sidecar: { scope: 'pod', perUnit: 'pod' },
  'lambda-extension': { scope: 'function', perUnit: 'environment' },
  'lambda-layer': { scope: 'function', perUnit: 'environment' },
}

function describe(flow: TelemetryFlow, design: Design): string {
  return indexDesign(design).node(flow.agentId)?.name || flow.agentId
}

/** True when the agent's host is the node, something inside it, or the ECS cluster around it. */
function hostBelongsTo(design: Design, node: DesignNode, hostId: string): boolean {
  if (hostId === node.id) return true
  const index = indexDesign(design)
  if (index.descendants(node.id).some((d) => d.id === hostId)) return true
  return index.ancestors(node.id).some((a) => a.id === hostId && a.type === 'ecs-cluster')
}

function contributionOf(flow: TelemetryFlow, design: Design): OverheadContribution | undefined {
  const o = flow.overhead
  const m = flow.mode ? SCOPE_OF_MODE[flow.mode] : undefined
  if (!o || !m) return undefined
  const host = indexDesign(design).node(flow.hostId)
  const label = describe(flow, design)
  const constants = [
    o.assumed
      ? assume(
          `agent.${flow.agentId}.cpu`,
          `${label}: CPU share on its host`,
          o.cpuPercent / 100,
          'No vendor publishes one figure; a typical order of magnitude so that the learner sees an agent is not free.',
          { unit: 'share of CPU' },
        )
      : cite(
          `agent.${flow.agentId}.cpu`,
          `${label}: CPU share on its host`,
          o.cpuPercent / 100,
          o.docUrl ?? '',
          { unit: 'share of CPU' },
        ),
    o.assumed
      ? assume(
          `agent.${flow.agentId}.memory`,
          `${label}: memory it holds`,
          o.memoryMb,
          'No vendor publishes one figure; a typical order of magnitude.',
          { unit: 'MB' },
        )
      : cite(
          `agent.${flow.agentId}.memory`,
          `${label}: memory it holds`,
          o.memoryMb,
          o.docUrl ?? '',
          {
            unit: 'MB',
            note: 'AWS says to plan up to 50 MB for the Fargate log router.',
          },
        ),
  ]
  return {
    sourceId: flow.agentId,
    label,
    scope: m.scope,
    cpuFraction: o.cpuPercent / 100,
    memoryMb: o.memoryMb,
    ...(host?.type === 'eks-node-group' ? { groupId: host.id } : {}),
    ...(host?.type === 'fargate-profile' ? { profileId: host.id } : {}),
    constants,
  }
}

registerSimExtension({
  id: 'observability',
  hostOverhead(design, node) {
    return telemetryPlan(design)
      .filter((f) => hostBelongsTo(design, node, f.hostId))
      .flatMap((f) => contributionOf(f, design) ?? [])
  },
  telemetry(design) {
    const problems = new Map(analyzeAllEgress(design).map((r) => [r.agentId, r.problems]))
    return telemetryPlan(design).flatMap((f): TelemetryFlowSpec[] => {
      const m = f.mode ? SCOPE_OF_MODE[f.mode] : undefined
      if (!m || !f.mode) return []
      const label = describe(f, design)
      return [
        {
          id: `${f.agentId}->${f.hostId}`,
          agentId: f.agentId,
          hostId: f.hostId,
          mode: f.mode,
          perUnit: m.perUnit,
          backendId: f.backendId,
          destination: f.destination,
          signals: f.signals,
          ships: f.ships,
          reason: problems.get(f.agentId)?.[0]?.missingHop,
          natGatewayId: f.natGatewayId,
          kbPerMinute: f.kbPerMinute,
          constants: [
            assume(
              `agent.${f.agentId}.kb-per-minute`,
              `${label}: telemetry shipped per host per minute`,
              Math.round(f.kbPerMinute),
              'Logs 500 KB, metrics 120 KB and traces 300 KB per minute (a quarter for a partial signal); no vendor publishes one figure.',
              { unit: 'KB/min' },
            ),
          ],
        },
      ]
    })
  },
})

/** Agents add no model of their own: they are not on the request path. */
const models: SimModel[] = []

export default models
