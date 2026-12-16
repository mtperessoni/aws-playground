import { ExternalLink } from 'lucide-react'
import { type ReactNode, useContext } from 'react'
import { useTranslation } from 'react-i18next'
import type { Block, Inline } from '@/core/lessons'
import type { LessonRef, LessonSection } from '@/core/rules/types'
import { openLesson } from '@/core/shell/shellStore'
import { cn, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui'
import { InLinkContext, SectionNavContext } from './context'
import { useLessonData } from './data'
import { LINK_CLASS } from './LessonLink'
import { Term } from './Term'

/** Link text: a glossary term inside it stays plain text. */
function LinkText({ nodes }: { nodes: Inline[] }) {
  return (
    <InLinkContext.Provider value={true}>
      <Inlines nodes={nodes} />
    </InLinkContext.Provider>
  )
}

/** A lesson that exists in the library (any language), so a link never opens an empty panel. */
function useLessonExists(id: string): boolean {
  const { lessons } = useLessonData()
  return lessons.getLesson(id) !== undefined
}

function LessonInlineLink({
  lessonId,
  section,
  children,
}: {
  lessonId: string
  section?: string
  children: ReactNode
}) {
  const exists = useLessonExists(lessonId)
  if (!exists) return <>{children}</>
  const ref: LessonRef = section ? { lessonId, section: section as LessonSection } : { lessonId }
  return (
    <button type="button" className={LINK_CLASS} onClick={() => openLesson(ref)}>
      {children}
    </button>
  )
}

export function InlineView({ node }: { node: Inline }): ReactNode {
  const { t } = useTranslation()
  const goTo = useContext(SectionNavContext)
  switch (node.type) {
    case 'text':
      return node.text
    case 'code':
      return (
        <code className="rounded-xs bg-surface-sunken px-1 py-0.5 font-mono break-words text-fg">
          {node.text}
        </code>
      )
    case 'strong':
      return (
        <strong className="font-semibold text-fg">
          <Inlines nodes={node.children} />
        </strong>
      )
    case 'em':
      return (
        <em>
          <Inlines nodes={node.children} />
        </em>
      )
    case 'term':
      return <Term term={node.term} text={node.text} />
    case 'link': {
      const { target } = node
      if (target.kind === 'external') {
        return (
          <a
            href={node.href}
            target="_blank"
            rel="noopener noreferrer"
            className={LINK_CLASS}
            data-external
          >
            <LinkText nodes={node.children} />
            <ExternalLink className="ml-0.5 inline size-3 align-baseline" aria-hidden />
            <span className="sr-only">{t('lessons.ui.opensInNewTab')}</span>
          </a>
        )
      }
      if (target.kind === 'lesson') {
        return (
          <LessonInlineLink
            lessonId={target.lessonId}
            {...(target.section ? { section: target.section } : {})}
          >
            <LinkText nodes={node.children} />
          </LessonInlineLink>
        )
      }
      return (
        <button type="button" className={LINK_CLASS} onClick={() => goTo(target.anchor)}>
          <LinkText nodes={node.children} />
        </button>
      )
    }
  }
}

export function Inlines({ nodes }: { nodes: Inline[] }) {
  return (
    <>
      {nodes.map((n, i) => (
        // The AST is static for a given lesson, so the position is a stable key.
        // biome-ignore lint/suspicious/noArrayIndexKey: static AST, never reordered
        <InlineView key={i} node={n} />
      ))}
    </>
  )
}

function ListView({ block, depth }: { block: Extract<Block, { type: 'list' }>; depth: number }) {
  const Tag = block.ordered ? 'ol' : 'ul'
  return (
    <Tag
      {...(block.ordered ? { start: block.start } : {})}
      className={cn(
        'flex flex-col gap-1.5 pl-5 marker:text-fg-muted',
        block.ordered ? 'list-decimal' : 'list-disc',
      )}
    >
      {block.items.map((item, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static AST, never reordered
        <li key={i} className="pl-0.5">
          <div className="flex flex-col gap-1.5">
            <Blocks blocks={item} depth={depth + 1} />
          </div>
        </li>
      ))}
    </Tag>
  )
}

function TableView({ block, label }: { block: Extract<Block, { type: 'table' }>; label: string }) {
  return (
    // A wide table scrolls sideways, so the region takes focus and can be read with the keyboard.
    // biome-ignore lint/a11y/useSemanticElements: a labelled scroll region, not a section of the page
    <div
      role="region"
      aria-label={label}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a sideways-scrolling region must be reachable by keyboard
      tabIndex={0}
      className="focus-ring overflow-x-auto rounded-lg"
    >
      <Table aria-label={label} wrapperClassName="overflow-visible">
        <TableHeader>
          <TableRow>
            {block.header.map((cell, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: static AST, never reordered
              <TableHead key={i} className="h-auto whitespace-normal py-2 align-top normal-case">
                <Inlines nodes={cell} />
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {block.rows.map((row, r) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: static AST, never reordered
            <TableRow key={r}>
              {row.map((cell, c) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: static AST, never reordered
                <TableCell key={c} className="min-w-28 align-top leading-5">
                  <Inlines nodes={cell} />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

const HEADING: Record<number, string> = {
  3: 'text-base font-semibold',
  4: 'text-sm font-semibold',
  5: 'text-sm font-semibold text-fg-muted',
  6: 'text-sm font-semibold text-fg-muted',
}

export function BlockView({
  block,
  depth,
  label,
}: {
  block: Block
  depth: number
  /** Accessible name for tables: the section they belong to. */
  label?: string
}): ReactNode {
  const { t } = useTranslation()
  switch (block.type) {
    case 'paragraph':
      return (
        <p className="leading-6 text-fg">
          <Inlines nodes={block.children} />
        </p>
      )
    case 'heading': {
      // The panel title is an h2 and sections are h3, so a lesson's `###` is an h4.
      const Tag = `h${Math.min(block.level + 1, 6)}` as 'h4' | 'h5' | 'h6'
      return (
        <Tag className={cn('mt-1', HEADING[block.level])}>
          <Inlines nodes={block.children} />
        </Tag>
      )
    }
    case 'list':
      return <ListView block={block} depth={depth} />
    case 'table':
      return <TableView block={block} label={label ?? t('lessons.ui.tableOf', { section: '' })} />
    case 'code':
      return (
        // biome-ignore lint/a11y/useSemanticElements: a labelled scroll region, not a section of the page
        <div
          role="region"
          aria-label={t('lessons.ui.codeBlock')}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a sideways-scrolling region must be reachable by keyboard
          tabIndex={0}
          className="focus-ring overflow-x-auto rounded-md border border-border bg-surface-sunken"
        >
          <pre className="p-3 font-mono text-xs leading-5 text-fg">
            <code>{block.text}</code>
          </pre>
        </div>
      )
    case 'quote':
      return (
        <blockquote className="flex flex-col gap-1.5 border-l-4 border-border-strong pl-3 text-fg-muted">
          <Blocks blocks={block.children} depth={depth + 1} />
        </blockquote>
      )
  }
}

export function Blocks({
  blocks,
  depth = 0,
  label,
}: {
  blocks: Block[]
  depth?: number
  label?: string
}) {
  return (
    <>
      {blocks.map((b, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static AST, never reordered
        <BlockView key={i} block={b} depth={depth} {...(label ? { label } : {})} />
      ))}
    </>
  )
}
