import { useMemo } from 'react'
import { useDesignStore } from '../store/designStore'
import { evaluateDesign } from './engine'
import type { Finding } from './types'

/** Every finding in the current design, recomputed only when the design object changes. */
export function useFindings(): Finding[] {
  const design = useDesignStore((s) => s.design)
  return useMemo(() => evaluateDesign(design), [design])
}

/** Findings that touch a node, for badges on the canvas and the settings panel. */
export function findingsForNode(findings: Finding[], nodeId: string): Finding[] {
  return findings.filter((f) => f.nodeIds.includes(nodeId))
}
