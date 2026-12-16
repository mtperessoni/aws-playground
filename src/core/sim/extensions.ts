import type { Design, DesignNode } from '../design/schema'
import type {
  ConstantUse,
  HostOverhead,
  OverheadContribution,
  OverheadScope,
  SimExtension,
  TelemetryFlowSpec,
} from './types'

const extensions = new Map<string, SimExtension>()

/**
 * Registers a module's hook into other modules' nodes (observability agents add overhead to hosts
 * and telemetry to the NAT gateway). Called from a module's `sim.ts` at import time; a later
 * registration with the same id replaces the earlier one.
 */
export function registerSimExtension(ext: SimExtension): void {
  extensions.set(ext.id, ext)
}

export function listSimExtensions(): SimExtension[] {
  return [...extensions.values()]
}

/** Test helper. */
export function clearSimExtensions(): void {
  extensions.clear()
}

/** Everything the registered extensions add to a node. */
export function hostOverheadOf(design: Design, node: DesignNode): HostOverhead {
  const contributions: OverheadContribution[] = []
  for (const ext of extensions.values())
    contributions.push(...(ext.hostOverhead?.(design, node) ?? []))
  return { contributions }
}

export function telemetryOf(design: Design): TelemetryFlowSpec[] {
  const out: TelemetryFlowSpec[] = []
  for (const ext of extensions.values()) out.push(...(ext.telemetry?.(design) ?? []))
  return out
}

export interface OverheadShare {
  cpuFraction: number
  memoryMb: number
}

/**
 * The summed share of one scope. `where.groupId` / `where.profileId` select the contributions
 * meant for that node group or Fargate profile (those with no id apply everywhere).
 */
export function overheadShare(
  overhead: HostOverhead,
  scope: OverheadScope,
  where: { groupId?: string; profileId?: string } = {},
): OverheadShare {
  let cpuFraction = 0
  let memoryMb = 0
  for (const c of overhead.contributions) {
    if (c.scope !== scope) continue
    if (c.groupId && c.groupId !== where.groupId) continue
    if (c.profileId && c.profileId !== where.profileId) continue
    cpuFraction += c.cpuFraction
    memoryMb += c.memoryMb
  }
  return { cpuFraction: Math.min(0.95, cpuFraction), memoryMb }
}

/** The constants behind every contribution, for the assumptions list. */
export function overheadConstants(overhead: HostOverhead): ConstantUse[] {
  return overhead.contributions.flatMap((c) => c.constants)
}
