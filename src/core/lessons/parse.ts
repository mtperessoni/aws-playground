import { parse as parseYaml } from 'yaml'
import { z } from 'zod'
import type { Block, Inline, Lesson, LessonSectionBody, LinkTarget } from './types'

/*
 * A deliberately small Markdown dialect (see TRD-005 section "Markdown subset"): paragraphs, `###`
 * sub-headings, bullet and numbered lists (nested), GFM tables, fenced code, block quotes, and the
 * inline forms `code`, **strong**, *em*, [links](url) and {{glossary terms}}. The output is a typed
 * AST, never HTML, so a renderer cannot inject markup. Raw HTML is plain text.
 */

// ---------------------------------------------------------------- inline

const ESCAPABLE = /[\\`*_{}[\]()#+\-.!|<>~]/

/** Classifies a link target; `null` means unsafe or unknown: the parser keeps the label as plain text. */
export function classifyHref(href: string): LinkTarget | null {
  if (href.startsWith('lesson:')) {
    const [lessonId = '', section] = href.slice('lesson:'.length).split('#')
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(lessonId)) return null
    return section ? { kind: 'lesson', lessonId, section } : { kind: 'lesson', lessonId }
  }
  if (href.startsWith('#') && href.length > 1) return { kind: 'anchor', anchor: href.slice(1) }
  if (/^https?:\/\//i.test(href)) {
    try {
      return { kind: 'external', host: new URL(href).hostname.toLowerCase() }
    } catch {
      return null
    }
  }
  return null
}

function findClosing(src: string, open: number, openCh: string, closeCh: string): number {
  let depth = 0
  for (let i = open; i < src.length; i++) {
    const ch = src[i]
    if (ch === '\\') {
      i++
      continue
    }
    if (ch === openCh) depth++
    else if (ch === closeCh) {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

function matchLink(src: string, at: number): { end: number; label: string; href: string } | null {
  const labelEnd = findClosing(src, at, '[', ']')
  if (labelEnd < 0 || src[labelEnd + 1] !== '(') return null
  const urlEnd = findClosing(src, labelEnd + 1, '(', ')')
  if (urlEnd < 0) return null
  const rawUrl = src.slice(labelEnd + 2, urlEnd).trim()
  const href = rawUrl.split(/\s+"/)[0]?.trim() ?? ''
  if (!href) return null
  return { end: urlEnd + 1, label: src.slice(at + 1, labelEnd), href }
}

export function parseInline(src: string): Inline[] {
  const out: Inline[] = []
  let buf = ''
  const flush = () => {
    if (buf) {
      out.push({ type: 'text', text: buf })
      buf = ''
    }
  }
  let i = 0
  while (i < src.length) {
    const ch = src[i] as string
    const next = src[i + 1]
    if (ch === '\\' && next !== undefined && ESCAPABLE.test(next)) {
      buf += next
      i += 2
      continue
    }
    if (ch === '`') {
      const end = src.indexOf('`', i + 1)
      if (end > i + 1) {
        flush()
        out.push({ type: 'code', text: src.slice(i + 1, end) })
        i = end + 1
        continue
      }
    }
    if (ch === '{' && next === '{') {
      const end = src.indexOf('}}', i + 2)
      if (end > i + 2) {
        const inner = src.slice(i + 2, end).trim()
        const [term = '', shown] = inner.split('|')
        if (term.trim()) {
          flush()
          out.push({ type: 'term', term: term.trim(), text: (shown ?? term).trim() })
          i = end + 2
          continue
        }
      }
    }
    if (ch === '[') {
      const link = matchLink(src, i)
      if (link) {
        flush()
        const children = parseInline(link.label)
        const target = classifyHref(link.href)
        if (target) out.push({ type: 'link', href: link.href, target, children })
        else out.push(...children)
        i = link.end
        continue
      }
    }
    if (ch === '*' && next === '*') {
      const end = src.indexOf('**', i + 2)
      if (end > i + 2) {
        flush()
        out.push({ type: 'strong', children: parseInline(src.slice(i + 2, end)) })
        i = end + 2
        continue
      }
    }
    if ((ch === '*' || ch === '_') && next !== undefined && next !== ' ' && next !== ch) {
      const prev = src[i - 1]
      const wordBefore = prev !== undefined && /[A-Za-z0-9]/.test(prev)
      if (!(ch === '_' && wordBefore)) {
        const end = src.indexOf(ch, i + 1)
        const after = end >= 0 ? src[end + 1] : undefined
        const wordAfter = after !== undefined && /[A-Za-z0-9]/.test(after)
        if (end > i + 1 && src[end - 1] !== ' ' && !(ch === '_' && wordAfter)) {
          flush()
          out.push({ type: 'em', children: parseInline(src.slice(i + 1, end)) })
          i = end + 1
          continue
        }
      }
    }
    buf += ch
    i++
  }
  flush()
  return out
}

/** Plain text of inline nodes (code spans included unless `skipCode`). Terms show their display text. */
export function inlineText(nodes: Inline[], skipCode = false): string {
  let s = ''
  for (const n of nodes) {
    if (n.type === 'text') s += n.text
    else if (n.type === 'code') s += skipCode ? ' ' : n.text
    else if (n.type === 'term') s += n.text
    else s += inlineText(n.children, skipCode)
  }
  return s
}

// ---------------------------------------------------------------- blocks

const LIST_RE = /^( {0,3})([-*+]|\d{1,9}[.)])( +|$)(.*)$/
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})([^`]*)$/
const FENCE_CLOSE_RE = /^ {0,3}(`{3,}|~{3,})\s*$/
const HEADING_RE = /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/

interface Fence {
  char: string
  len: number
  lang: string
}

/** An opening code fence (any info string without backticks), or `null`. */
function openFence(line: string): Fence | null {
  const m = FENCE_RE.exec(line)
  if (!m) return null
  const marker = m[1] as string
  return {
    char: marker[0] as string,
    len: marker.length,
    lang: (m[2] ?? '').trim().split(/\s+/)[0] ?? '',
  }
}

/** A closing fence uses the same character, at least as many of it, and nothing else on the line. */
function closesFence(line: string, open: Fence): boolean {
  const m = FENCE_CLOSE_RE.exec(line)
  return m !== null && (m[1] as string)[0] === open.char && (m[1] as string).length >= open.len
}
const SEPARATOR_RE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/

const blank = (s: string) => s.trim() === ''
const indentOf = (s: string) => s.length - s.trimStart().length

function splitRow(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
  const cells: string[] = []
  let cur = ''
  let inCode = false
  for (let i = 0; i < s.length; i++) {
    const ch = s[i] as string
    if (ch === '\\' && s[i + 1] === '|') {
      cur += '|'
      i++
    } else if (ch === '`') {
      inCode = !inCode
      cur += ch
    } else if (ch === '|' && !inCode) {
      cells.push(cur.trim())
      cur = ''
    } else cur += ch
  }
  cells.push(cur.trim())
  return cells
}

function startsTable(lines: string[], i: number): boolean {
  const head = lines[i]
  const sep = lines[i + 1]
  return (
    head !== undefined &&
    sep !== undefined &&
    head.includes('|') &&
    sep.includes('-') &&
    SEPARATOR_RE.test(sep)
  )
}

function interruptsParagraph(lines: string[], i: number): boolean {
  const ln = lines[i] as string
  if (FENCE_RE.test(ln) || HEADING_RE.test(ln) || /^ {0,3}>/.test(ln)) return true
  const m = LIST_RE.exec(ln)
  if (m && m[4] !== '' && (/^[-*+]$/.test(m[2] as string) || m[2] === '1.' || m[2] === '1)')) {
    return true
  }
  return startsTable(lines, i)
}

export function parseBlocks(lines: string[]): Block[] {
  const blocks: Block[] = []
  const n = lines.length
  let i = 0
  while (i < n) {
    const line = lines[i] as string
    if (blank(line)) {
      i++
      continue
    }
    const fence = openFence(line)
    if (fence) {
      const body: string[] = []
      i++
      while (i < n && !closesFence(lines[i] as string, fence)) {
        body.push(lines[i] as string)
        i++
      }
      i++ // closing fence
      blocks.push({ type: 'code', lang: fence.lang, text: body.join('\n') })
      continue
    }
    const heading = HEADING_RE.exec(line)
    if (heading) {
      const level = (heading[1] as string).length
      if (level >= 3) {
        blocks.push({
          type: 'heading',
          level: level as 3 | 4 | 5 | 6,
          children: parseInline(heading[2] as string),
        })
      } else {
        // `#` and `##` are structure, not content; keep the text visible rather than lose it.
        blocks.push({ type: 'paragraph', children: parseInline(heading[2] as string) })
      }
      i++
      continue
    }
    if (/^ {0,3}>/.test(line)) {
      const inner: string[] = []
      while (i < n && /^ {0,3}>/.test(lines[i] as string)) {
        inner.push((lines[i] as string).replace(/^ {0,3}> ?/, ''))
        i++
      }
      blocks.push({ type: 'quote', children: parseBlocks(inner) })
      continue
    }
    if (startsTable(lines, i)) {
      const header = splitRow(line).map(parseInline)
      i += 2
      const rows: Inline[][][] = []
      while (i < n && !blank(lines[i] as string) && (lines[i] as string).includes('|')) {
        const cells = splitRow(lines[i] as string).map(parseInline)
        while (cells.length < header.length) cells.push([])
        rows.push(cells)
        i++
      }
      blocks.push({ type: 'table', header, rows })
      continue
    }
    const first = LIST_RE.exec(line)
    if (first) {
      const ordered = /\d/.test(first[2] as string)
      const baseIndent = (first[1] as string).length
      const start = ordered ? Number.parseInt(first[2] as string, 10) : 1
      const items: Block[][] = []
      while (i < n) {
        const m = LIST_RE.exec(lines[i] as string)
        if (!m || m[1]?.length !== baseIndent || /\d/.test(m[2] as string) !== ordered) break
        const spaces = Math.min(Math.max((m[3] as string).length, 1), 4)
        const offset = baseIndent + (m[2] as string).length + spaces
        const itemLines = [m[4] as string]
        i++
        while (i < n) {
          const ln = lines[i] as string
          if (blank(ln)) {
            let j = i
            while (j < n && blank(lines[j] as string)) j++
            if (j < n && indentOf(lines[j] as string) >= offset) {
              for (; i < j; i++) itemLines.push('')
              continue
            }
            break
          }
          if (indentOf(ln) >= offset) {
            itemLines.push(ln.slice(offset))
            i++
          } else if (
            LIST_RE.test(ln) ||
            FENCE_RE.test(ln) ||
            HEADING_RE.test(ln) ||
            /^ {0,3}>/.test(ln)
          ) {
            break
          } else {
            itemLines.push(ln.trim()) // lazy continuation of the item's paragraph
            i++
          }
        }
        items.push(parseBlocks(itemLines))
        let j = i
        while (j < n && blank(lines[j] as string)) j++
        if (j > i && j < n) {
          const nm = LIST_RE.exec(lines[j] as string)
          if (nm && nm[1]?.length === baseIndent && /\d/.test(nm[2] as string) === ordered) i = j
          else break
        }
      }
      blocks.push({ type: 'list', ordered, start, items })
      continue
    }
    const para: string[] = [line.trim()]
    i++
    while (i < n && !blank(lines[i] as string) && !interruptsParagraph(lines, i)) {
      para.push((lines[i] as string).trim())
      i++
    }
    blocks.push({ type: 'paragraph', children: parseInline(para.join(' ')) })
  }
  return blocks
}

export function parseMarkdown(src: string): Block[] {
  return parseBlocks(src.replaceAll('\t', '    ').split(/\r?\n/))
}

// ---------------------------------------------------------------- sections and files

export function slugify(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/\{\{|\}\}/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

interface RawSection {
  heading: string
  slug: string
  lines: string[]
}

/** Splits a lesson body at its `##` headings (outside code fences). A `{#slug}` suffix sets the slug explicitly. */
export function splitSections(body: string): {
  preamble: string[]
  sections: RawSection[]
  problems: string[]
} {
  const preamble: string[] = []
  const sections: RawSection[] = []
  const problems: string[] = []
  let fence: Fence | null = null
  for (const line of body.replaceAll('\t', '    ').split(/\r?\n/)) {
    if (fence === null) fence = openFence(line)
    else if (closesFence(line, fence)) fence = null
    const h = fence === null ? /^##\s+(.+?)\s*$/.exec(line) : null
    if (h && !line.startsWith('###')) {
      const explicit = /\s*\{#([a-z0-9]+(?:-[a-z0-9]+)*)\}\s*$/.exec(h[1] as string)
      const heading = (
        explicit ? (h[1] as string).slice(0, explicit.index) : (h[1] as string)
      ).trim()
      const slug = explicit?.[1] ?? slugify(heading)
      sections.push({ heading, slug, lines: [] })
      continue
    }
    if (fence === null && /^#\s+/.test(line)) {
      problems.push(`level-1 heading "${line.trim()}" is not allowed in a lesson body`)
      continue
    }
    const current = sections[sections.length - 1]
    if (current) current.lines.push(line)
    else preamble.push(line)
  }
  return { preamble, sections, problems }
}

const slugRe = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Strict on purpose: a misspelt key such as `relatd` must fail loudly instead of defaulting. */
const frontmatterSchema = z
  .strictObject({
    id: z.string().regex(slugRe, 'id must be lowercase kebab-case'),
    title: z.string().min(1),
    kind: z.enum(['component', 'comparison']),
    scope: z.enum(['global', 'region', 'vpc', 'az', 'subnet']).optional(),
    summary: z.string().min(1),
    related: z.array(z.string().regex(slugRe)).default([]),
  })
  .superRefine((fm, ctx) => {
    if (fm.kind === 'component' && !fm.scope) {
      ctx.addIssue({
        code: 'custom',
        message: 'a component lesson needs a `scope`',
        path: ['scope'],
      })
    }
  })

const FRONTMATTER_RE = /^﻿?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/

export interface ParsedLesson {
  lesson?: Lesson
  problems: string[]
}

/** Parses one lesson file. `lng` and the file name come from the path `.../lessons/<lng>/<id>.md`. */
export function parseLesson(path: string, raw: string): ParsedLesson {
  const problems: string[] = []
  const pm = /(?:^|\/)lessons\/([^/]+)\/([^/]+)\.md$/.exec(path.replaceAll('\\', '/'))
  if (!pm) return { problems: [`path does not look like lessons/<lng>/<id>.md`] }
  const lng = pm[1] as string
  const fileId = pm[2] as string

  const fmMatch = FRONTMATTER_RE.exec(raw)
  if (!fmMatch) return { problems: ['missing frontmatter block (--- ... ---)'] }
  let data: unknown
  try {
    data = parseYaml(fmMatch[1] as string)
  } catch (e) {
    return { problems: [`frontmatter is not valid YAML: ${(e as Error).message}`] }
  }
  const fm = frontmatterSchema.safeParse(data)
  if (!fm.success) {
    return {
      problems: fm.error.issues.map(
        (is) => `frontmatter ${is.path.join('.') || '(root)'}: ${is.message}`,
      ),
    }
  }
  if (fm.data.id !== fileId) {
    // Fatal: the file name is the lesson's address, a mismatch would register it under another id.
    return { problems: [`frontmatter id "${fm.data.id}" differs from file name "${fileId}"`] }
  }

  const body = raw.slice(fmMatch[0].length)
  const split = splitSections(body)
  problems.push(...split.problems)
  if (split.preamble.some((l) => !blank(l))) problems.push('text before the first `##` heading')
  const seen = new Set<string>()
  const sections: LessonSectionBody[] = []
  for (const s of split.sections) {
    if (seen.has(s.slug)) problems.push(`duplicate section "${s.slug}"`)
    seen.add(s.slug)
    sections.push({ slug: s.slug, heading: s.heading, blocks: parseBlocks(s.lines) })
  }

  const lesson: Lesson = {
    id: fm.data.id,
    lng,
    title: fm.data.title,
    kind: fm.data.kind,
    ...(fm.data.scope ? { scope: fm.data.scope } : {}),
    summary: fm.data.summary,
    related: fm.data.related,
    sections,
    path,
  }
  return { lesson, problems }
}
