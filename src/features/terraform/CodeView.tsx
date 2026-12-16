import { Check, Code, Copy } from 'lucide-react'
import {
  type KeyboardEvent,
  type MouseEvent,
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { Design } from '@/core/design/schema'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { useShellStore } from '@/core/shell/shellStore'
import {
  blocksForNode,
  type ExportResult,
  nodesAtLine,
  type SourceMapEntry,
  type TfFile,
} from '@/core/terraform'
import {
  Badge,
  Callout,
  cn,
  EmptyState,
  IconButton,
  Spinner,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from '@/ui'
import { focusFinding, nodeLabel, selectOriginOf, TERRAFORM_PANEL } from './actions'
import { ExportRefusal } from './ExportRefusal'
import { isHclFile, plainLines, type Token, type TokenKind, tokenizeHcl } from './hclTokens'
import { t } from './strings'
import { useTerraformExport } from './useTerraformExport'

/** Syntax colours: design tokens only (the category and status text tokens are AA on the code surface). */
const TOKEN_CLASS: Record<TokenKind, string> = {
  keyword: 'text-cat-edge font-semibold',
  attribute: 'text-fg',
  string: 'text-cat-data',
  number: 'text-cat-compute',
  comment: 'text-fg-subtle italic',
  constant: 'text-cat-messaging',
  reference: 'text-cat-network',
  function: 'text-cat-containers',
  punct: 'text-fg-muted',
  plain: 'text-fg',
}

interface BlockStart {
  address: string
  entries: SourceMapEntry[]
  label: string
}

interface CodeLineProps {
  n: number
  tokens: Token[]
  block: BlockStart | undefined
  highlighted: boolean
  tabStop: boolean
  onStop: (line: number) => void
}

/** One numbered line. Memoised: selecting a node re-renders only the lines whose highlight changed. */
const CodeLine = memo(function CodeLine({
  n,
  tokens,
  block,
  highlighted,
  tabStop,
  onStop,
}: CodeLineProps) {
  return (
    <div
      data-testid="code-line"
      data-line={n}
      data-address={block?.address}
      data-highlighted={highlighted || undefined}
      className={cn(
        'flex min-h-5 w-max min-w-full border-l-2',
        highlighted ? 'border-primary bg-primary-subtle' : 'border-transparent bg-surface-sunken',
      )}
    >
      <span className="sticky left-0 z-base w-14 shrink-0 select-none bg-inherit pr-3 text-right text-fg-subtle">
        {block ? (
          <button
            type="button"
            data-block-button
            data-line={n}
            tabIndex={tabStop ? 0 : -1}
            aria-current={highlighted || undefined}
            aria-label={block.label}
            onFocus={() => onStop(n)}
            className="focus-ring -mr-1 rounded-xs px-1 text-fg underline decoration-dotted underline-offset-2 hover:bg-surface-hover"
          >
            {n}
          </button>
        ) : (
          n
        )}
      </span>
      <code className="whitespace-pre pr-4">
        {tokens.map((tok, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: tokens of a line never reorder
          <span key={i} className={TOKEN_CLASS[tok.kind]}>
            {tok.text}
          </span>
        ))}
      </code>
    </div>
  )
})

/** Block starts of each file, with the screen-reader label that names what clicking them selects. */
function blockStarts(
  sourceMap: readonly SourceMapEntry[],
  design: Design,
): Map<string, Map<number, BlockStart>> {
  const byFile = new Map<string, Map<number, BlockStart>>()
  for (const entry of sourceMap) {
    const lines = byFile.get(entry.file) ?? new Map<number, BlockStart>()
    byFile.set(entry.file, lines)
    const at = lines.get(entry.startLine)
    if (at) at.entries.push(entry)
    else lines.set(entry.startLine, { address: entry.address, entries: [entry], label: '' })
  }
  for (const lines of byFile.values()) {
    for (const [line, start] of lines) {
      const names = [...new Set(start.entries.map((e) => nodeLabel(design, e.nodeId)))].join(', ')
      start.label = t(
        'code.selectBlock',
        'Line {{line}}, select {{names}} on the canvas (block {{address}})',
        { names, address: start.address, line },
      )
    }
  }
  return byFile
}

function highlightedLines(entries: readonly SourceMapEntry[]): Map<string, Set<number>> {
  const byFile = new Map<string, Set<number>>()
  for (const e of entries) {
    const set = byFile.get(e.file) ?? new Set<number>()
    byFile.set(e.file, set)
    for (let line = e.startLine; line <= e.endLine; line++) set.add(line)
  }
  return byFile
}

const NO_LINES: ReadonlySet<number> = new Set()

/** Scroll `scroller` so the first highlighted block starts about a quarter down (no smooth motion). */
function scrollToHighlight(scroller: HTMLElement): void {
  const first = scroller.querySelector<HTMLElement>('[data-highlighted][data-address]')
  if (!first) return
  const offset =
    first.getBoundingClientRect().top -
    scroller.getBoundingClientRect().top -
    scroller.clientHeight / 4
  scroller.scrollTop += offset
}

/** What the status line says about the selection. */
function selectionStatus(
  design: Design,
  selected: readonly string[],
  highlighted: readonly SourceMapEntry[],
): string {
  if (selected.length === 0) {
    return t(
      'code.hint',
      'Select a component on the canvas to highlight its code, or click a block to select its component.',
    )
  }
  const names = selected.map((id) => nodeLabel(design, id))
  const subject =
    names.length === 1
      ? (names[0] as string)
      : names.length === 2
        ? t('code.two', '{{a}} and {{b}}', { a: names[0] as string, b: names[1] as string })
        : t('code.many', '{{count}} components', { count: names.length })
  if (highlighted.length === 0) {
    return t(
      'code.noBlocks',
      '{{subject}} produces no Terraform: it is only drawn on the canvas.',
      { subject },
    )
  }
  return t('code.highlighted', '{{subject}}: {{count}} highlighted blocks', {
    subject,
    count: highlighted.length,
  })
}

function CodeBrowser({
  result,
  design,
  stale,
}: {
  result: ExportResult
  design: Design
  stale: boolean
}) {
  const selected = useSelectionStore((s) => s.nodeIds)
  const selectionKey = selected.join(',')
  const [fileName, setFileName] = useState('main.tf')
  const [tabStopLine, setTabStopLine] = useState<number | null>(null)
  const [copied, setCopied] = useState(false)
  const skipScrollFor = useRef<string | null>(null)
  const root = useRef<HTMLDivElement>(null)

  // Only the file on screen is tokenized, once per export.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new export starts a new cache
  const tokenCache = useMemo(() => new Map<string, Token[][]>(), [result.files])
  const linesOf = (file: TfFile): Token[][] => {
    let lines = tokenCache.get(file.path)
    if (!lines) {
      lines = isHclFile(file.path) ? tokenizeHcl(file.content) : plainLines(file.content)
      tokenCache.set(file.path, lines)
    }
    return lines
  }
  const starts = useMemo(() => blockStarts(result.sourceMap, design), [result.sourceMap, design])
  const highlighted = useMemo(
    () => selected.flatMap((id) => blocksForNode(result.sourceMap, id)),
    [selected, result.sourceMap],
  )
  const highlightedByFile = useMemo(() => highlightedLines(highlighted), [highlighted])

  const active = result.files.find((f) => f.path === fileName) ?? result.files[0]
  const activeName = active?.path ?? fileName

  // A selection whose blocks are all in another file brings that file forward.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new selection switches file; a manual tab choice must stick
  useEffect(() => {
    const first = highlighted[0]
    if (first && !highlighted.some((h) => h.file === activeName)) setFileName(first.file)
  }, [selectionKey])

  // ... and scrolls to its first block, unless the learner just clicked that block in the code.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll on a new selection or file, not on every design edit
  useEffect(() => {
    if (skipScrollFor.current === selectionKey) {
      skipScrollFor.current = null
      return
    }
    skipScrollFor.current = null
    const scroller = root.current?.querySelector<HTMLElement>('[data-code-scroller]')
    if (scroller && selectionKey !== '') scrollToHighlight(scroller)
  }, [selectionKey, activeName])

  const activate = (entries: readonly SourceMapEntry[]) => {
    const key = selectOriginOf(entries).join(',')
    // Only a selection that changes is skipped; clicking the node that is already selected must not
    // leave a flag behind that swallows the next real scroll.
    if (key !== selectionKey) skipScrollFor.current = key
  }

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-line]')
    if (!row) return
    // A drag to select text for copying ends in a click: leave the canvas alone then.
    if (e.detail > 0 && window.getSelection()?.toString()) return
    const entries = nodesAtLine(result.sourceMap, activeName, Number(row.dataset.line))
    if (entries.length > 0) activate(entries)
  }

  // Arrow keys move between the block buttons (one tab stop for the whole file).
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement
    if (!target.matches('[data-block-button]')) return
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    const buttons = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-block-button]')]
    const at = buttons.indexOf(target)
    const to =
      e.key === 'ArrowDown'
        ? at + 1
        : e.key === 'ArrowUp'
          ? at - 1
          : e.key === 'Home'
            ? 0
            : Infinity
    const next = buttons[Math.max(0, Math.min(buttons.length - 1, to))]
    if (!next) return
    e.preventDefault()
    next.focus()
  }

  const copy = async () => {
    if (!active) return
    try {
      await navigator.clipboard.writeText(active.content)
      setCopied(true)
      toast.success(t('code.copied', 'Copied {{file}}', { file: active.path }))
      setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error(t('code.copyFailed', 'The browser blocked copying. Select the text and copy it.'))
    }
  }

  const activeStarts = starts.get(activeName)
  const firstStart = activeStarts ? Math.min(...activeStarts.keys()) : null
  const stop = tabStopLine !== null && activeStarts?.has(tabStopLine) ? tabStopLine : firstStart
  const activeHighlight = highlightedByFile.get(activeName) ?? NO_LINES

  return (
    <div ref={root} className="flex size-full min-h-0 flex-col">
      <Tabs
        value={activeName}
        onValueChange={(name) => {
          setFileName(name)
          setTabStopLine(null)
        }}
        className="min-h-0 flex-1"
      >
        <div className="flex shrink-0 items-center gap-1 border-b border-border p-2">
          <TabsList
            variant="pill"
            aria-label={t('code.files', 'Terraform files')}
            className="max-w-full min-w-0 flex-1 overflow-x-auto"
          >
            {result.files.map((file) => {
              const n = highlightedByFile.get(file.path)
                ? highlighted.filter((h) => h.file === file.path).length
                : 0
              return (
                <TabsTrigger key={file.path} value={file.path} className="font-mono text-xs">
                  {file.path}
                  {n > 0 ? (
                    <Badge tone="brand" data-testid="file-highlight-count">
                      {n}
                      <span className="sr-only">
                        {t('code.highlightedBlocks', ', {{count}} highlighted blocks', {
                          count: n,
                        })}
                      </span>
                    </Badge>
                  ) : null}
                </TabsTrigger>
              )
            })}
          </TabsList>
          <IconButton
            label={t('code.copy', 'Copy {{file}}', { file: activeName })}
            icon={copied ? <Check /> : <Copy />}
            size="sm"
            onClick={() => void copy()}
          />
        </div>
        <p
          className="shrink-0 border-b border-border px-3 py-1.5 text-xs text-fg-muted"
          aria-live="polite"
          data-testid="code-status"
        >
          {selectionStatus(design, selected, highlighted)}
        </p>
        {stale ? (
          <p className="shrink-0 border-b border-border px-3 py-1 text-xs text-fg-muted">
            {t('code.updating', 'Updating the code after your change…')}
          </p>
        ) : null}
        {result.files.map((file) => (
          <TabsContent
            key={file.path}
            value={file.path}
            forceMount
            tabIndex={-1}
            className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden"
          >
            {file.path === activeName ? (
              // The code is read-only text; mouse users click a block to select its component, keyboard users use the block buttons.
              <section
                aria-label={t('code.region', '{{file}} source, read only', { file: file.path })}
                // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be focusable
                tabIndex={0}
                data-code-scroller
                data-file={file.path}
                onClick={onClick}
                onKeyDown={onKeyDown}
                className="focus-ring min-h-0 flex-1 overflow-auto bg-surface-sunken py-2 font-mono text-xs leading-5"
              >
                {linesOf(file).map((tokens, i) => (
                  <CodeLine
                    // biome-ignore lint/suspicious/noArrayIndexKey: a line is identified by its number
                    key={i}
                    n={i + 1}
                    tokens={tokens}
                    block={activeStarts?.get(i + 1)}
                    highlighted={activeHighlight.has(i + 1)}
                    tabStop={stop === i + 1}
                    onStop={setTabStopLine}
                  />
                ))}
              </section>
            ) : null}
          </TabsContent>
        ))}
      </Tabs>
    </div>
  )
}

/**
 * The code view (REQ-010.7): the generated files with line numbers and syntax colour, the blocks
 * of the selected component highlighted, a click on a block selecting its component. It computes
 * only while it is the open panel, after the design has been quiet for a moment.
 */
export function CodeView({ active }: { active: boolean }) {
  const state = useTerraformExport(active, 300)

  if (!state) {
    return active ? (
      <div className="flex items-center gap-2 p-4 text-sm text-fg-muted">
        <Spinner size="sm" label={null} />
        <span role="status">{t('code.preparing', 'Generating Terraform…')}</span>
      </div>
    ) : null
  }
  const { result, design, error } = state
  if (error || !result) {
    return (
      <div className="p-3">
        <Callout tone="block" title={t('code.failed', 'The export failed')}>
          {error}
        </Callout>
      </div>
    )
  }
  if (design.nodes.length === 0) {
    return (
      <EmptyState
        icon={<Code />}
        title={t('code.empty.title', 'Nothing to export yet')}
        description={t(
          'code.empty.body',
          'Add components to the canvas or start from a template, and the Terraform appears here.',
        )}
      />
    )
  }
  if (!result.ok) {
    return (
      <div className="min-h-0 overflow-auto p-3" aria-busy={state.stale || undefined}>
        <ExportRefusal result={result} design={design} onSelectFinding={focusFinding} />
      </div>
    )
  }
  return <CodeBrowser result={result} design={design} stale={state.stale} />
}

/** The panel contribution: live only while it is the open panel of its region. */
export function TerraformPanel() {
  const active = useShellStore((s) => Object.values(s.openPanels).includes(TERRAFORM_PANEL))
  return <CodeView active={active} />
}
