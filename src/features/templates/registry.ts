import type { Template, TemplateModule } from '@/modules/templates/types'

/**
 * Every `src/modules/<m>/templates.ts` contributes templates (engineering guide section 4). Found at
 * build time, ordered by module path so the gallery never depends on bundler iteration order, and
 * checked for clashing ids so a duplicate fails loudly instead of hiding a template.
 */
const found = import.meta.glob<TemplateModule>('/src/modules/*/templates.ts', { eager: true })

export function collectTemplates(loaded: Record<string, TemplateModule> = found): Template[] {
  const seen = new Map<string, string>()
  const out: Template[] = []
  for (const [path, mod] of Object.entries(loaded).sort(([a], [b]) => a.localeCompare(b))) {
    for (const t of mod.default) {
      const prev = seen.get(t.id)
      if (prev) throw new Error(`Duplicate template id "${t.id}" in ${path} and ${prev}`)
      seen.set(t.id, path)
      out.push(t)
    }
  }
  return out
}

const templates = collectTemplates()

export function listTemplates(): Template[] {
  return templates
}

export function getTemplate(id: string | null | undefined): Template | undefined {
  return id ? templates.find((t) => t.id === id) : undefined
}

export function nextTemplateOf(t: Template): Template | undefined {
  return getTemplate(t.nextTemplateId)
}
