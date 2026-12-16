import { Download, FilePlus, FolderOpen, Library, Save, Share, TriangleAlert } from 'lucide-react'
import { useDesignStore } from '@/core/store/designStore'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
} from '@/ui'
import { newDesign, openFromPicker, saveToFile, saveToLibrary } from './actions'
import { useExportEntries } from './exports'
import { openProjectsDialog } from './ProjectsDialog'

export function NewButton() {
  return <IconButton label="New design" icon={<FilePlus />} onClick={newDesign} />
}

export function OpenButton() {
  return (
    <IconButton label="Open file…" icon={<FolderOpen />} onClick={() => void openFromPicker()} />
  )
}

export function SaveButton() {
  return <IconButton label="Save" shortcut="Ctrl+S" icon={<Save />} onClick={() => saveToFile()} />
}

/** Save as / Export: the file download, the library, and whatever other features registered. */
export function ExportMenu() {
  const extra = useExportEntries()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton label="Export" icon={<Share />} />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem icon={<Download />} onSelect={() => saveToFile()}>
          Download design file (.json)
        </DropdownMenuItem>
        <DropdownMenuItem icon={<Library />} onSelect={() => saveToLibrary()}>
          Save to project library
        </DropdownMenuItem>
        {extra.length > 0 ? <DropdownMenuSeparator /> : null}
        {extra.map((entry) => (
          <DropdownMenuItem
            key={entry.id}
            onSelect={() => entry.onSelect(useDesignStore.getState().design)}
          >
            {entry.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function ProjectsButton() {
  return <IconButton label="Projects" icon={<Library />} onClick={openProjectsDialog} />
}

/** Plain-text "Unsaved changes" next to the file buttons (the dot by the name is not enough alone). */
export function UnsavedIndicator() {
  const dirty = useDesignStore((s) => s.dirty)
  return (
    <output className="flex min-w-0 items-center gap-1 text-xs text-fg-muted">
      {dirty ? (
        <>
          <TriangleAlert className="size-3.5 shrink-0 text-warn-indicator" aria-hidden />
          <span className="truncate">Unsaved changes</span>
        </>
      ) : null}
    </output>
  )
}
