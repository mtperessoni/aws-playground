import { Info } from 'lucide-react'
import { useId, useMemo, useState } from 'react'
import { searchComponents } from '@/core/catalog/registry'
import { CATEGORIES, type ComponentDefinition } from '@/core/catalog/types'
import { openLesson } from '@/core/shell/shellStore'
import { ComponentIcon, EmptyState, IconButton, SearchInput } from '@/ui'
import { addFromPalette, beginPaletteDrag, consumeSuppressedClick } from './paletteDrag'

/** Components grouped by category, in the order the catalog lists categories. */
export function groupByCategory(
  defs: readonly ComponentDefinition[],
): { id: string; label: string; items: ComponentDefinition[] }[] {
  return CATEGORIES.map((c) => ({
    id: c.id,
    label: c.label,
    items: defs.filter((d) => d.category === c.id),
  })).filter((g) => g.items.length > 0)
}

function PaletteItem({ def }: { def: ComponentDefinition }) {
  const hintId = useId()
  return (
    <li
      className="flex items-center gap-1 rounded-md hover:bg-surface-hover"
      data-testid="palette-item"
    >
      <button
        type="button"
        data-component={def.id}
        title={def.summary}
        aria-describedby={hintId}
        onPointerDown={(e) => beginPaletteDrag(def.id, e)}
        onClick={() => {
          if (!consumeSuppressedClick()) addFromPalette(def.id)
        }}
        className="focus-ring flex min-w-0 flex-1 touch-none select-none items-center gap-2 rounded-md p-1.5 text-left"
      >
        <ComponentIcon id={def.id} icon={def.icon} category={def.category} tile size="md" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-fg">{def.label}</span>
        <span id={hintId} className="sr-only">
          Drag onto the canvas, or press Enter to add to the selected container.
        </span>
      </button>
      <IconButton
        size="sm"
        label={`About ${def.label}`}
        icon={<Info />}
        onClick={() => openLesson({ lessonId: def.lessonId ?? def.id })}
      />
    </li>
  )
}

/** The left panel: search, then every available component by category (REQ-001.1). */
export function Palette() {
  const [query, setQuery] = useState('')
  const groups = useMemo(() => groupByCategory(searchComponents(query)), [query])
  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="palette">
      <div className="border-b border-border p-3">
        <SearchInput
          aria-label="Search components"
          placeholder="Search components"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onClear={() => setQuery('')}
        />
        <p className="mt-2 text-xs text-fg-muted">
          Drag onto the canvas, or select a container and press Enter on a component.
        </p>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-2">
        {groups.length === 0 ? (
          <EmptyState title="No component matches" description={`Nothing is called "${query}".`} />
        ) : (
          groups.map((g) => (
            <section key={g.id} aria-label={g.label} className="mb-3">
              <h3 className="px-1.5 pb-1 text-xs font-semibold uppercase tracking-wide text-fg-muted">
                {g.label}
              </h3>
              <ul className="flex flex-col">
                {g.items.map((def) => (
                  <PaletteItem key={def.id} def={def} />
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </div>
  )
}
