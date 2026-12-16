import { useEffect, useState } from 'react'
import type { Design } from '@/core/design/schema'
import { useDesignStore } from '@/core/store/designStore'
import { type ExportResult, exportDesign } from '@/core/terraform'

export interface ExportState {
  /** The design this result was computed from. */
  design: Design
  result: ExportResult | null
  /** The exporter threw (a bug in a mapper that the generator did not catch). */
  error: string | null
}

export interface UseTerraformExport extends ExportState {
  /** The design changed after `result` was computed: it is about to be replaced. */
  stale: boolean
}

type IdleHandle = { cancel: () => void }

/** Run `fn` when the browser is idle (or soon after, where there is no idle callback). */
function whenIdle(fn: () => void): IdleHandle {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(fn, { timeout: 500 })
    return { cancel: () => cancelIdleCallback(id) }
  }
  const id = setTimeout(fn, 0)
  return { cancel: () => clearTimeout(id) }
}

function compute(design: Design): ExportState {
  try {
    return { design, result: exportDesign(design), error: null }
  } catch (e) {
    return { design, result: null, error: e instanceof Error ? e.message : String(e) }
  }
}

/**
 * The Terraform export of the open design, recomputed after the design stops changing for
 * `delayMs` and then in an idle slot, so editing on the canvas never waits for the exporter
 * (about 30 ms for the HA web template, but designs can be larger). Nothing runs while `enabled`
 * is false (a hidden panel, a closed dialog). Selection changes never recompute: the result
 * depends on the design only.
 */
export function useTerraformExport(enabled: boolean, delayMs: number): UseTerraformExport | null {
  const design = useDesignStore((s) => s.design)
  const [state, setState] = useState<ExportState | null>(null)
  const computedFor = state?.design

  useEffect(() => {
    if (!enabled || computedFor === design) return
    let idle: IdleHandle | undefined
    const timer = setTimeout(() => {
      idle = whenIdle(() => setState(compute(design)))
    }, delayMs)
    return () => {
      clearTimeout(timer)
      idle?.cancel()
    }
  }, [enabled, design, computedFor, delayMs])

  return state ? { ...state, stale: state.design !== design } : null
}
