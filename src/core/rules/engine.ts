import { indexDesign } from '../design/design'
import type { Design } from '../design/schema'
import { bestPracticesOf, ruleApplies } from './practices'
import { listRules } from './registry'
import type { Finding, Rule } from './types'

function keyOf(ruleId: string, nodeIds: string[], edgeIds: string[], discriminator?: string) {
  return [
    ruleId,
    [...nodeIds].sort().join(','),
    [...edgeIds].sort().join(','),
    discriminator ?? '',
  ].join('|')
}

const RANK = { block: 0, warn: 1, advice: 2 } as const

/**
 * Run every registered rule (or the given ones) over a design. Best-practice rules run only when
 * the design's best-practice level includes them (`practices.ts`).
 */
export function evaluateDesign(design: Design, rules: readonly Rule[] = listRules()): Finding[] {
  const index = indexDesign(design)
  const findings: Finding[] = []
  const seen = new Set<string>()
  const setting = bestPracticesOf(design)
  for (const rule of rules) {
    if (!ruleApplies(rule, setting)) continue
    for (const v of rule.evaluate({ design, index })) {
      const edgeIds = v.edgeIds ?? []
      const key = keyOf(rule.id, v.nodeIds, edgeIds, v.discriminator)
      if (seen.has(key)) continue
      seen.add(key)
      findings.push({
        key,
        ruleId: rule.id,
        severity: v.severity ?? rule.severity,
        nodeIds: v.nodeIds,
        edgeIds,
        what: v.what,
        why: v.why,
        ...(v.focusNodeId ? { focusNodeId: v.focusNodeId } : {}),
        docUrl: rule.docUrl,
        assumed: rule.assumed ?? false,
        lesson: rule.lesson,
        ...(rule.pillar ? { pillar: rule.pillar } : {}),
        ...(rule.source ? { source: rule.source } : {}),
        ...(rule.control ? { control: rule.control } : {}),
        ...(rule.level ? { level: rule.level } : {}),
      })
    }
  }
  // Blocks first, then warnings, then advice; stable inside each group.
  return findings.sort((a, b) => RANK[a.severity] - RANK[b.severity])
}

export interface ChangeVerdict {
  /** False when the change adds at least one blocking finding. */
  allowed: boolean
  /** Findings that exist after the change but not before. */
  added: Finding[]
  /** Blocking findings among `added`: the reasons to refuse. */
  blocking: Finding[]
  warnings: Finding[]
  /** Findings the change fixed. */
  resolved: Finding[]
}

/**
 * Compare a design with the design a change would produce. Only findings the change *introduces*
 * refuse it, so a file opened with violations can still be edited towards a valid design.
 */
export function evaluateChange(
  before: Design,
  after: Design,
  rules: readonly Rule[] = listRules(),
): ChangeVerdict {
  const prev = evaluateDesign(before, rules)
  const next = evaluateDesign(after, rules)
  const prevKeys = new Set(prev.map((f) => f.key))
  const nextKeys = new Set(next.map((f) => f.key))
  const added = next.filter((f) => !prevKeys.has(f.key))
  const blocking = added.filter((f) => f.severity === 'block')
  return {
    allowed: blocking.length === 0,
    added,
    blocking,
    warnings: added.filter((f) => f.severity === 'warn'),
    resolved: prev.filter((f) => !nextKeys.has(f.key)),
  }
}
