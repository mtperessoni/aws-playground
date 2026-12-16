import { type AgentId, type AgentMode, isAgentId, SIGNALS, type Signal } from './ids'
import { signalsFor } from './signals'

/**
 * The numbers the simulation round needs (REQ-009.5): what an agent costs its host, and how much
 * telemetry it ships. No vendor publishes one figure for either: both depend on the load, the
 * configuration and the version, so every value here is `assumed`, a typical order of magnitude
 * chosen to teach "an agent is not free". The simulation shows them as assumptions.
 */

export interface Overhead {
  /** Share of the host's CPU the agent uses while the host is busy, in percent (0 to 100). */
  cpuPercent: number
  /** Memory the agent holds, in MB. On Lambda it comes out of the function's memory size. */
  memoryMb: number
  /** Extra init time of a Lambda extension or layer in milliseconds, 0 elsewhere. */
  initMs: number
  /** True for every agent but the one figure AWS publishes (the Fargate log router memory). */
  assumed: boolean
  docUrl?: string
}

interface Base {
  cpuPercent: number
  memoryMb: number
  lambdaMemoryMb: number
  lambdaInitMs: number
}

const BASE: Record<AgentId, Base> = {
  'agent-newrelic': { cpuPercent: 1, memoryMb: 60, lambdaMemoryMb: 40, lambdaInitMs: 100 },
  'agent-datadog': { cpuPercent: 2, memoryMb: 150, lambdaMemoryMb: 60, lambdaInitMs: 150 },
  'agent-cloudwatch': { cpuPercent: 1, memoryMb: 80, lambdaMemoryMb: 40, lambdaInitMs: 80 },
  'agent-otel': { cpuPercent: 2, memoryMb: 100, lambdaMemoryMb: 80, lambdaInitMs: 200 },
  'agent-fluent-bit': { cpuPercent: 0.5, memoryMb: 20, lambdaMemoryMb: 0, lambdaInitMs: 0 },
}

/** CPU and memory an agent adds to its host in a mode (REQ-009.5). */
export function overheadFor(agentId: string, mode: string): Overhead | undefined {
  if (!isAgentId(agentId)) return undefined
  const base = BASE[agentId]
  const onLambda = mode === 'lambda-extension' || mode === 'lambda-layer'
  if (!signalsFor(agentId, mode)) return undefined
  // AWS tells you to plan up to 50 MB of memory for the Fargate log router (Fluent Bit sidecar).
  if (agentId === 'agent-fluent-bit' && mode === 'sidecar')
    return {
      cpuPercent: base.cpuPercent,
      memoryMb: 50,
      initMs: 0,
      assumed: false,
      docUrl: 'https://docs.aws.amazon.com/eks/latest/userguide/fargate-logging.html',
    }
  return onLambda
    ? { cpuPercent: 0, memoryMb: base.lambdaMemoryMb, initMs: base.lambdaInitMs, assumed: true }
    : { cpuPercent: base.cpuPercent, memoryMb: base.memoryMb, initMs: 0, assumed: true }
}

/** Telemetry one agent produces per host per minute, by signal, in kilobytes (assumed). */
export const TELEMETRY_KB_PER_MINUTE: Record<Signal, number> = {
  logs: 500,
  metrics: 120,
  traces: 300,
}

/** A `partial` signal ships a quarter of a `yes` one: it needs extra setup and is usually sampled. */
export const PARTIAL_FACTOR = 0.25

/**
 * Kilobytes per minute an agent ships out of its host in a mode, summed over its signals. The
 * simulation multiplies it by the host count and adds it to the NAT gateway's processed data when
 * the path out runs through one.
 */
export function telemetryKbPerMinute(agentId: string, mode: AgentMode | string): number {
  const report = signalsFor(agentId, mode)
  if (!report) return 0
  return SIGNALS.reduce((sum, s) => {
    const level = report.signals[s]
    const factor = level === 'yes' ? 1 : level === 'partial' ? PARTIAL_FACTOR : 0
    return sum + TELEMETRY_KB_PER_MINUTE[s] * factor
  }, 0)
}
