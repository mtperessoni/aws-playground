import { inlineText } from './parse'
import {
  type Block,
  COMPONENT_SECTIONS,
  DEFAULT_LANGUAGE,
  type Inline,
  type Lesson,
  type LinkTarget,
} from './types'

/*
 * The content lint (REQ-005.2, REQ-005.3, REQ-005.4). Pure functions over parsed lessons so the
 * content suite, the unit tests and any future CI script share one definition. The heuristic is
 * specified in TRD-005 section "Source-link lint".
 */

/** Hosts whose pages count as a source for a claim. Vendor documentation is allowed (vision principle 1). */
export const SOURCE_HOSTS: readonly string[] = [
  'docs.aws.amazon.com',
  'aws.amazon.com',
  'docs.datadoghq.com',
  'docs.newrelic.com',
  'opentelemetry.io',
  'docs.fluentbit.io',
  'kubernetes.io',
  'developer.hashicorp.com',
  'registry.terraform.io',
]

export function isSourceHost(host: string): boolean {
  return SOURCE_HOSTS.includes(host.toLowerCase())
}

/** Pages on `aws.amazon.com` that are opinion or announcements, not documentation. */
const NOT_DOCUMENTATION = /^\/(blogs?|apn|partners|new|about-aws\/whats-new)(\/|$)/

export function isSourceLink(href: string): boolean {
  if (!href.startsWith('https://')) return false
  try {
    const url = new URL(href)
    return isSourceHost(url.hostname) && !NOT_DOCUMENTATION.test(url.pathname)
  } catch {
    return false
  }
}

// ---------------------------------------------------------------- walking the AST

export function linksIn(nodes: Inline[]): { href: string; target: LinkTarget }[] {
  const out: { href: string; target: LinkTarget }[] = []
  for (const n of nodes) {
    if (n.type === 'link') {
      out.push({ href: n.href, target: n.target })
      out.push(...linksIn(n.children))
    } else if (n.type === 'strong' || n.type === 'em') out.push(...linksIn(n.children))
  }
  return out
}

export function termsIn(nodes: Inline[]): string[] {
  const out: string[] = []
  for (const n of nodes) {
    if (n.type === 'term') out.push(n.term)
    else if (n.type === 'link' || n.type === 'strong' || n.type === 'em')
      out.push(...termsIn(n.children))
  }
  return out
}

/** Every inline run of a block list, table cells and nested items included. */
export function inlineRuns(blocks: Block[]): Inline[][] {
  const out: Inline[][] = []
  for (const b of blocks) {
    if (b.type === 'paragraph' || b.type === 'heading') out.push(b.children)
    else if (b.type === 'list') for (const item of b.items) out.push(...inlineRuns(item))
    else if (b.type === 'quote') out.push(...inlineRuns(b.children))
    else if (b.type === 'table') {
      for (const cell of b.header) out.push(cell)
      for (const row of b.rows) for (const cell of row) out.push(cell)
    }
  }
  return out
}

export function lessonLinks(lesson: Lesson) {
  return lesson.sections.flatMap((s) => inlineRuns(s.blocks).flatMap(linksIn))
}

export function lessonTerms(lesson: Lesson): string[] {
  return lesson.sections.flatMap((s) => inlineRuns(s.blocks).flatMap(termsIn))
}

// ---------------------------------------------------------------- REQ-005.3: claims need a source

export interface Unit {
  kind: 'paragraph' | 'list-item' | 'table-row'
  children: Inline[]
}

/**
 * The units a claim is checked in: a paragraph, a list item (its own paragraphs; nested items are
 * their own units) or a table row (the cells together).
 */
export function unitsOf(blocks: Block[]): Unit[] {
  const out: Unit[] = []
  for (const b of blocks) {
    if (b.type === 'paragraph') out.push({ kind: 'paragraph', children: b.children })
    else if (b.type === 'list') {
      for (const item of b.items) {
        const own = item.filter(
          (x): x is Extract<Block, { type: 'paragraph' }> => x.type === 'paragraph',
        )
        if (own.length > 0) {
          out.push({
            kind: 'list-item',
            children: own.flatMap((p) => [...p.children, { type: 'text', text: ' ' } as Inline]),
          })
        }
        out.push(...unitsOf(item.filter((x) => x.type !== 'paragraph')))
      }
    } else if (b.type === 'quote') out.push(...unitsOf(b.children))
    else if (b.type === 'table') {
      for (const row of [b.header, ...b.rows]) {
        out.push({
          kind: 'table-row',
          children: row.flatMap((c) => [...c, { type: 'text', text: ' ' } as Inline]),
        })
      }
    }
  }
  return out
}

/** Numerals that are part of a proper name or an example identifier, not a quantity. */
const NAME_MASKS: RegExp[] = [
  /\bRoute 53\b/gi,
  /\bRFC ?\d+\b/gi,
  // Region and AZ names (us-east-1, eu-west-2a, ap-southeast-4); not any hyphenated phrase.
  /\b(?:us|eu|ap|sa|ca|me|af|il|mx|cn)(?:-[a-z]+)+-\d[a-z]?\b/g,
  /\bhttps?:\/\/\S+/g,
]

/** A number the learner would read as a quantity: a digit that does not continue a letter or a digit. */
export function hasQuantity(text: string): boolean {
  let t = text
  for (const mask of NAME_MASKS) t = t.replace(mask, ' ')
  return /(?<![A-Za-z0-9])\d/.test(t)
}

const CLAIM_WORDS =
  /\b(must|cannot|can't|never|always|only|limit|limits|limited|per|maximum|minimum|default|defaults|at most|at least|up to|no more than)\b/i

export function hasClaimWord(prose: string): string | undefined {
  const plain = prose.replaceAll('’', "'").replace(/can ?not/gi, 'cannot')
  return CLAIM_WORDS.exec(plain)?.[1]?.toLowerCase()
}

/** Why a unit needs a source, or `undefined` when it makes no checkable claim. */
export function claimReason(unit: Unit): string | undefined {
  // An "Example:" unit illustrates with invented values (addresses and ranges in code spans), which
  // are not claims about AWS. Numbers outside code spans and every claim word still count.
  const isExample = unit.kind === 'paragraph' && /^\s*Example:/.test(inlineText(unit.children))
  if (hasQuantity(inlineText(unit.children, isExample))) return 'contains a number'
  const word = hasClaimWord(inlineText(unit.children, true))
  return word ? `contains the claim word "${word}"` : undefined
}

export interface UnsourcedClaim {
  section: string
  text: string
  reason: string
}

/** Units that state a number or a behaviour but carry no link to an AWS (or vendor) documentation page. */
export function findUnsourcedClaims(lesson: Lesson): UnsourcedClaim[] {
  const out: UnsourcedClaim[] = []
  for (const section of lesson.sections) {
    // No section is exempt: a "Sources" entry is a link, so it passes by itself; prose in it does not.
    for (const unit of unitsOf(section.blocks)) {
      const reason = claimReason(unit)
      if (!reason) continue
      if (linksIn(unit.children).some((l) => isSourceLink(l.href))) continue
      out.push({
        section: section.slug,
        text: inlineText(unit.children).trim().slice(0, 140),
        reason,
      })
    }
  }
  return out
}

// ---------------------------------------------------------------- REQ-005.2 / REQ-005.4: structure

const CHOOSE_RE = /^choose-.+-when$/

/** Structural problems of a lesson; an empty list means the shape is right. */
export function checkStructure(lesson: Lesson): string[] {
  const problems: string[] = []
  const slugs = lesson.sections.map((s) => s.slug)
  if (lesson.kind === 'component') {
    const want = COMPONENT_SECTIONS.map((s) => s.slug as string)
    if (slugs.join('|') !== want.join('|')) {
      problems.push(
        `sections must be exactly [${want.join(', ')}] in order, found [${slugs.join(', ')}]`,
      )
    } else if (lesson.lng === DEFAULT_LANGUAGE) {
      COMPONENT_SECTIONS.forEach((s, i) => {
        const found = lesson.sections[i]?.heading
        if (found !== s.heading)
          problems.push(`heading ${i + 1} must read "${s.heading}", found "${found}"`)
      })
    }
  } else {
    if (slugs[0] !== 'summary') problems.push('a comparison starts with "Summary"')
    if (slugs[1] !== 'decision-table') problems.push('a comparison has "Decision table" second')
    if (slugs[slugs.length - 1] !== 'sources') problems.push('a comparison ends with "Sources"')
    const choose = slugs.slice(2, -1)
    if (choose.length < 2 || !choose.every((s) => CHOOSE_RE.test(s))) {
      problems.push(
        'between "Decision table" and "Sources" a comparison has one "Choose <option> when" section per option (at least two)',
      )
    }
    const table = lesson.sections
      .find((s) => s.slug === 'decision-table')
      ?.blocks.find((b) => b.type === 'table')
    if (table?.type !== 'table') problems.push('"Decision table" holds no table')
    else if (table.header.length < 3 || table.rows.length < 3) {
      problems.push(
        'the decision table needs a criterion column, at least two option columns and at least three rows',
      )
    }
  }
  for (const s of lesson.sections) {
    if (s.blocks.length === 0) problems.push(`section "${s.slug}" is empty`)
  }
  const sources = lesson.sections.find((s) => s.slug === 'sources')
  if (
    sources &&
    !inlineRuns(sources.blocks)
      .flatMap(linksIn)
      .some((l) => isSourceLink(l.href))
  ) {
    problems.push('"Sources" lists no AWS or vendor documentation link')
  }
  return problems
}

// ---------------------------------------------------------------- translations

/**
 * The claim-word rule is English, so a translation is held to its original differently: in every
 * section it keeps every documentation link of the English lesson. It may reword; it may not drop evidence.
 */
export function checkTranslationParity(translation: Lesson, original: Lesson): string[] {
  const sourceUrls = (lesson: Lesson, slug: string) =>
    new Set(
      inlineRuns(lesson.sections.find((s) => s.slug === slug)?.blocks ?? [])
        .flatMap(linksIn)
        .filter((l) => isSourceLink(l.href))
        .map((l) => l.href),
    )
  const problems: string[] = []
  for (const section of original.sections) {
    const have = sourceUrls(translation, section.slug)
    for (const url of sourceUrls(original, section.slug)) {
      if (!have.has(url)) problems.push(`[${section.slug}] missing source ${url}`)
    }
  }
  return problems
}
