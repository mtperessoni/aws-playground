import { useCallback, useEffect, useRef, useState } from 'react'
import type { Design } from '@/core/design/schema'
import {
  type AutosaveMeta,
  type ProjectStorage,
  projectStorage,
} from '@/core/storage/projectStorage'
import { useDesignStore } from '@/core/store/designStore'
import { toast } from '@/ui'
import { guardUnsaved, openFile, saveToFile } from './actions'
import { type Autosaver, isBlankDesign, readRestorable, startAutosave } from './autosave'
import { autosaveProblemMessage } from './messages'
import { useProjectsUi } from './projectsUi'

export interface AutosaveLifecycle {
  /** The autosaved design waiting for "Restore your last design?", if any. */
  restorable: Design | null
  /** When the browser wrote that copy (the autosave record), if it is known. */
  restorableWrittenAt: string | null
  restore: () => void
  startFresh: () => void
}

/**
 * REQ-001.13. Starts the debounced autosave when the app mounts. When the previous visit left a
 * non-blank autosave and the editor is still blank, autosave stays paused (so the old copy is not
 * overwritten) until the learner chooses Restore or Start fresh.
 */
export function useAutosaveLifecycle(storage: ProjectStorage = projectStorage): AutosaveLifecycle {
  const [restorable, setRestorable] = useState<Design | null>(null)
  // The record of the copy the prompt offered: Start fresh only deletes that copy or this tab's own.
  const [shown, setShown] = useState<AutosaveMeta | null>(null)
  const saver = useRef<Autosaver | null>(null)

  useEffect(() => {
    const candidate = isBlankDesign(useDesignStore.getState().design)
      ? readRestorable(storage)
      : null
    const autosaver = startAutosave({
      storage,
      source: useDesignStore,
      paused: candidate !== null,
      onProblem: (reason) => toast.warning(autosaveProblemMessage(reason), { duration: 10_000 }),
    })
    saver.current = autosaver
    setRestorable(candidate)
    setShown(candidate ? storage.loadAutosaveMeta() : null)

    const flush = () => {
      if (document.visibilityState === 'hidden') autosaver.flush()
    }
    const flushNow = () => autosaver.flush()
    document.addEventListener('visibilitychange', flush)
    window.addEventListener('pagehide', flushNow)
    return () => {
      document.removeEventListener('visibilitychange', flush)
      window.removeEventListener('pagehide', flushNow)
      autosaver.stop()
      saver.current = null
    }
  }, [storage])

  const restore = useCallback(() => {
    if (!restorable) return
    // Replaces the design like Open does, so it goes through the same unsaved-changes guard. When
    // the learner cancels that, the prompt stays and autosave stays paused.
    guardUnsaved(() => {
      saver.current?.resume()
      // Not saved to a file yet, so the restored design counts as unsaved.
      useDesignStore.getState().load(restorable, { dirty: true })
      setRestorable(null)
      toast.success(`Restored ${restorable.name}`)
    })
  }, [restorable])

  const startFresh = useCallback(() => {
    // All tabs share one autosave slot: a newer copy written by another tab is kept.
    if (!storage.clearOwnAutosave(shown)) {
      toast.info('Another tab saved a newer copy, so it was kept.')
    }
    saver.current?.resume()
    setRestorable(null)
  }, [storage, shown])

  return { restorable, restorableWrittenAt: shown?.writtenAt ?? null, restore, startFresh }
}

/** Ask the browser to confirm leaving while the design has unsaved changes. */
export function useUnsavedWarning(): void {
  const dirty = useDesignStore((s) => s.dirty)
  useEffect(() => {
    if (!dirty) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])
}

/** Ctrl/Cmd+S saves the design file instead of the browser's "save page". */
export function useSaveShortcut(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault()
        saveToFile()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files')

/**
 * Drag a `.awsplayground.json` anywhere on the window to open it. While `disabled` (the restore
 * prompt is showing) the file is still kept from navigating the page, but it is not opened.
 */
export function useFileDrop(disabled = false): void {
  const off = useRef(disabled)
  off.current = disabled
  useEffect(() => {
    let depth = 0
    const setDragging = (dragging: boolean) => useProjectsUi.setState({ dragging })
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e) || off.current) return
      depth += 1
      setDragging(true)
    }
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDragging(false)
    }
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    }
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth = 0
      setDragging(false)
      if (off.current) return
      const file = e.dataTransfer?.files?.[0]
      if (file) void openFile(file, 'choose')
    }
    window.addEventListener('dragenter', onEnter)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('dragover', onOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragenter', onEnter)
      window.removeEventListener('dragleave', onLeave)
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('drop', onDrop)
    }
  }, [])
}
