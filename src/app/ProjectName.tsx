import { Pencil } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useDesignStore } from '@/core/store/designStore'
import { cn, Input } from '@/ui'

/** The design's name in the top bar. Click, Enter or F2 on the button to rename; Enter saves, Esc cancels. */
export function ProjectName() {
  const name = useDesignStore((s) => s.design.name)
  const dirty = useDesignStore((s) => s.dirty)
  const rename = useDesignStore((s) => s.rename)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(name)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const wasEditing = useRef(false)
  const returnFocus = useRef(false)

  useEffect(() => {
    // Return focus to the button after an edit so keyboard users keep their place.
    // Deferred so the Enter that committed the edit cannot also "press" the freshly focused button.
    let timer: ReturnType<typeof setTimeout> | undefined
    if (wasEditing.current && !editing && returnFocus.current) {
      timer = setTimeout(() => buttonRef.current?.focus(), 0)
    }
    if (!editing) returnFocus.current = false
    wasEditing.current = editing
    return () => clearTimeout(timer)
  }, [editing])

  const commit = () => {
    const next = draft.trim()
    if (next && next !== name) rename(next)
    setEditing(false)
  }

  if (editing) {
    return (
      <Input
        autoFocus
        size="sm"
        aria-label="Project name"
        value={draft}
        maxLength={80}
        wrapperClassName="w-56"
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            returnFocus.current = true
            commit()
          }
          if (e.key === 'Escape') {
            e.stopPropagation()
            returnFocus.current = true
            setDraft(name)
            setEditing(false)
          }
        }}
      />
    )
  }

  return (
    <button
      ref={buttonRef}
      type="button"
      aria-label={`Project name: ${name}${dirty ? ' (unsaved changes)' : ''}. Rename`}
      onClick={() => {
        setDraft(name)
        setEditing(true)
      }}
      onKeyDown={(e) => {
        if (e.key === 'F2') {
          e.preventDefault()
          setDraft(name)
          setEditing(true)
        }
      }}
      className="focus-ring group flex h-7 max-w-64 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-fg hover:bg-surface-hover"
    >
      <span className="truncate">{name}</span>
      {dirty ? (
        <span
          className={cn('size-1.5 shrink-0 rounded-full bg-warn-indicator')}
          title="Unsaved changes"
          aria-hidden
        />
      ) : null}
      <Pencil
        className="size-3 shrink-0 text-fg-subtle opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
        aria-hidden
      />
    </button>
  )
}
