import type { LessonSection } from '../rules/types'

export type LessonKind = 'component' | 'comparison'

/** Where the component sits; drives the "where it lives" diagram (REQ-005.5). */
export type LessonScope = 'global' | 'region' | 'vpc' | 'az' | 'subnet'

export const LESSON_KINDS: readonly LessonKind[] = ['component', 'comparison']
export const LESSON_SCOPES: readonly LessonScope[] = ['global', 'region', 'vpc', 'az', 'subnet']

/** The language every lesson exists in and the fallback for missing translations. */
export const DEFAULT_LANGUAGE = 'en'

/** `pt_BR`, `pt-br` and `pt-BR` name one language. */
export const languageKey = (lng: string) => lng.replaceAll('_', '-').toLowerCase()

/** The nine fixed `##` headings of a component lesson, in order (REQ-005.2). */
export const COMPONENT_SECTIONS: readonly { slug: LessonSection; heading: string }[] = [
  { slug: 'what-it-is', heading: 'What it is' },
  { slug: 'how-it-works', heading: 'How it works' },
  { slug: 'when-to-use', heading: 'When to use' },
  { slug: 'when-not-to-use', heading: 'When not to use' },
  { slug: 'compared-with', heading: 'Compared with' },
  { slug: 'limits-and-quotas', heading: 'Limits and quotas' },
  { slug: 'cost-model', heading: 'Cost model' },
  { slug: 'common-mistakes', heading: 'Common mistakes' },
  { slug: 'sources', heading: 'Sources' },
]

/** Fixed slugs of a comparison lesson; between `decision-table` and `sources` come one or more `choose-<x>-when`. */
export const COMPARISON_FIXED_SLUGS = {
  first: 'summary',
  second: 'decision-table',
  last: 'sources',
} as const

/** Where a link inside a lesson points. Anything else is dropped to plain text by the parser. */
export type LinkTarget =
  | { kind: 'external'; host: string }
  | { kind: 'lesson'; lessonId: string; section?: string }
  | { kind: 'anchor'; anchor: string }

export type Inline =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string }
  | { type: 'strong'; children: Inline[] }
  | { type: 'em'; children: Inline[] }
  | { type: 'link'; href: string; target: LinkTarget; children: Inline[] }
  /** `{{term}}` or `{{term|shown text}}`: the UI resolves `term` in the glossary and shows `text`. */
  | { type: 'term'; term: string; text: string }

export type Block =
  | { type: 'paragraph'; children: Inline[] }
  | { type: 'heading'; level: 3 | 4 | 5 | 6; children: Inline[] }
  | { type: 'list'; ordered: boolean; start: number; items: Block[][] }
  | { type: 'table'; header: Inline[][]; rows: Inline[][][] }
  | { type: 'code'; lang: string; text: string }
  | { type: 'quote'; children: Block[] }

export interface LessonSectionBody {
  /** Kebab-case id. For component lessons it is a `LessonSection`. */
  slug: string
  /** The heading text as written (translated in other languages). */
  heading: string
  blocks: Block[]
}

export interface LessonSummary {
  id: string
  /** Language of this text (may differ from the one asked for: fallback to English). */
  lng: string
  title: string
  kind: LessonKind
  scope?: LessonScope
  summary: string
  related: string[]
}

export interface Lesson extends LessonSummary {
  sections: LessonSectionBody[]
  /** Source path of the Markdown file. */
  path: string
}

export interface LessonProblem {
  path: string
  message: string
}

export interface GlossaryEntry {
  /** Canonical spelling, e.g. `CIDR`, `VPC endpoint`. */
  term: string
  definition: string
  /** AWS (or vendor) documentation page for the term. */
  url: string
  aliases: string[]
}
