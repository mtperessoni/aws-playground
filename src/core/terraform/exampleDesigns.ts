import type { Design } from '../design/schema'

interface ExampleLike {
  componentId: string
  title: string
  build(): Design
}

/**
 * The "Try it" designs of every module (`src/modules/<m>/examples.ts`), for the export tests and
 * `scripts/validate-terraform.mjs --examples`. Importing this file does not register components:
 * import `@/core/bootstrap` first.
 */
const files = import.meta.glob<{ default: ExampleLike[] }>('/src/modules/*/examples.ts', {
  eager: true,
})

interface TemplateLike {
  id: string
  build(): Design
}

const templateFiles = import.meta.glob<{ default: TemplateLike[] }>('/src/modules/*/templates.ts', {
  eager: true,
})

export interface NamedDesign {
  name: string
  design: Design
}

export function exampleDesigns(): NamedDesign[] {
  return Object.entries(files).flatMap(([path, m]) => {
    const module = path.split('/')[3] ?? 'module'
    return m.default.map((example) => ({
      name: `${module}-${example.componentId}`,
      design: example.build(),
    }))
  })
}

/** The starter templates (PRD-006): REQ-010.3 says every template export must validate. */
export function templateDesigns(): NamedDesign[] {
  return Object.values(templateFiles).flatMap((m) =>
    m.default.map((t) => ({ name: `template-${t.id}`, design: t.build() })),
  )
}
