import type { Design } from '@/core/design/schema'
import { analyzeAllEgress, type EgressPath } from './egress'
import type { AgentId, AgentMode, Signal } from './ids'
import { type Overhead, overheadFor, telemetryKbPerMinute } from './overhead'
import { signalsFor } from './signals'

/**
 * What the simulation round reads (REQ-009.4, REQ-009.5): one entry per attached agent with its
 * host, the signals it collects, its overhead on the host, how much it ships, where, and through
 * which NAT gateway. The simulation owns the clock and the load; this module owns the facts.
 */
export interface TelemetryFlow {
  agentId: string
  agentType: AgentId
  hostId: string
  mode: AgentMode | undefined
  /** Signals the agent can send in this mode (`yes` and `partial`). */
  signals: Signal[]
  /** The backend node to draw the flow to; absent when the agent ships to CloudWatch or the internet. */
  backendId?: string
  /** `Datadog`, `CloudWatch`... for labels. */
  destination: string
  /** True when the host has a working path out (the flow animates; otherwise it is drawn as stopped). */
  ships: boolean
  path: EgressPath
  /** The NAT gateway whose processed data grows by the telemetry bytes. */
  natGatewayId?: string
  /** Added to the host (REQ-009.5). All values are assumptions. */
  overhead: Overhead | undefined
  /** Kilobytes per minute shipped, assumed. */
  kbPerMinute: number
}

export function telemetryPlan(design: Design): TelemetryFlow[] {
  return analyzeAllEgress(design).map((r) => ({
    agentId: r.agentId,
    agentType: r.agentType,
    hostId: r.hostId,
    mode: r.mode,
    signals: r.mode ? (signalsFor(r.agentType, r.mode)?.collected ?? []) : [],
    backendId: r.backendId,
    destination: r.destination,
    ships: r.problems.length === 0,
    path: r.path,
    natGatewayId: r.natGatewayId,
    overhead: r.mode ? overheadFor(r.agentType, r.mode) : undefined,
    kbPerMinute: r.mode ? telemetryKbPerMinute(r.agentType, r.mode) : 0,
  }))
}
