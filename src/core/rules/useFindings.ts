import { useMemo } from 'react'
import { useDesignStore } from '../store/designStore'
import { evaluateDesign } from './engine'
import { isAdvice } from './practices'
import type { Finding } from './types'

/** Every finding in the current design, advice included, recomputed only when the design changes. */
export function useAllFindings(): Finding[] {
  const design = useDesignStore((s) => s.design)
  return useMemo(() => evaluateDesign(design), [design])
}

/**
 * The AWS rule findings (`block` and `warn`) of the current design: what the canvas marks and the
 * problem counts show. Best-practice advice lives in its own view (`useAdvice`).
 */
export function useFindings(): Finding[] {
  const all = useAllFindings()
  return useMemo(() => all.filter((f) => !isAdvice(f)), [all])
}

/** The best-practice advice of the current design, at the design's level. */
export function useAdvice(): Finding[] {
  const all = useAllFindings()
  return useMemo(() => all.filter(isAdvice), [all])
}

/** Findings that touch a node, for badges on the canvas and the settings panel. */
export function findingsForNode(findings: Finding[], nodeId: string): Finding[] {
  return findings.filter((f) => f.nodeIds.includes(nodeId))
}
