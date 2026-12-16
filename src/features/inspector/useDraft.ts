import { useCallback, useEffect, useRef, useState } from 'react'
import type { EditOutcome } from './edit'

/** Typing is committed after this much idle time (or on blur / Enter), so it is one undo step. */
export const EDIT_IDLE_MS = 400

export type EditMode = 'typing' | 'now'

export interface Draft<T> {
  /** What the control shows: the learner's text while editing or refused, else the design's value. */
  value: T
  outcome: EditOutcome | null
  /** `typing` waits for idle, blur or Enter; `now` applies at once (select, switch, picker). */
  change: (value: T, mode?: EditMode) => void
  /** Apply a pending typed value now (blur, Enter). */
  flush: () => void
  /** Drop the typed value and show the design's again (Escape). */
  revert: () => void
}

/**
 * Local edit state for one control. `run` applies a value to the design and says what happened;
 * a refused value stays on screen with its explanation until the learner changes or reverts it.
 */
export function useDraft<T>(committed: T, run: (value: T) => EditOutcome): Draft<T> {
  const key = JSON.stringify(committed ?? null)
  const [draft, setDraft] = useState<{ v: T } | null>(null)
  const [outcome, setOutcome] = useState<EditOutcome | null>(null)
  const pending = useRef<{ v: T } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // True while the design change we are about to see is our own commit: its outcome (a warning) stays.
  const own = useRef(false)
  const runRef = useRef(run)
  runRef.current = run

  const cancel = useCallback(() => {
    if (timer.current !== undefined) clearTimeout(timer.current)
    timer.current = undefined
  }, [])

  const flush = useCallback(() => {
    cancel()
    const p = pending.current
    if (!p) return
    pending.current = null
    const out = runRef.current(p.v)
    own.current = out.committed
    setOutcome(out)
  }, [cancel])

  // The design moved under us (our own commit, undo, another panel): follow it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` is the trigger
  useEffect(() => {
    cancel()
    pending.current = null
    setDraft(null)
    // Something else changed the design (undo, a reorder, another panel): an old message would
    // describe the wrong value.
    if (!own.current) setOutcome(null)
    own.current = false
  }, [key, cancel])

  // Leaving the panel with an edit still waiting must not lose it.
  useEffect(() => flush, [flush])

  const change = useCallback(
    (v: T, mode: EditMode = 'typing') => {
      setDraft({ v })
      setOutcome(null)
      pending.current = { v }
      own.current = false
      cancel()
      if (mode === 'now') flush()
      else timer.current = setTimeout(flush, EDIT_IDLE_MS)
    },
    [cancel, flush],
  )

  const revert = useCallback(() => {
    own.current = false
    cancel()
    pending.current = null
    setDraft(null)
    setOutcome(null)
  }, [cancel])

  return { value: draft ? draft.v : committed, outcome, change, flush, revert }
}
