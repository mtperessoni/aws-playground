import type { JsonValue } from '../json'

/**
 * Typed HCL document model and a deterministic pretty-printer whose output is already what
 * `terraform fmt` would produce (two-space indent, `=` aligned across runs of one-line attributes).
 *
 * Mappers build `TfBlock`s with the helpers below and never concatenate HCL by hand, so escaping
 * (including `${` and `%{`), identifiers and layout are handled in one place.
 */

// ---------------------------------------------------------------------------------------------
// Expressions
// ---------------------------------------------------------------------------------------------

export type HclExpr =
  | { kind: 'string'; value: string }
  | { kind: 'number'; value: number }
  | { kind: 'bool'; value: boolean }
  | { kind: 'null' }
  /** A traversal such as `aws_vpc.main.id`, `var.region` or `aws_subnet.private[0].id`. */
  | { kind: 'ref'; path: string }
  | { kind: 'list'; items: HclExpr[] }
  /** An object constructor; entries keep the order they were given. */
  | { kind: 'object'; entries: [key: string, value: HclExpr][] }
  /** A quoted template mixing literal text and interpolations: `"${var.name}-web"`. */
  | { kind: 'template'; parts: (string | HclExpr)[] }
  /** A function call such as `jsonencode({...})` or `cidrsubnet(var.cidr, 8, 0)`. */
  | { kind: 'call'; fn: string; args: HclExpr[] }
  /** A heredoc; `text` is literal (interpolation sequences are escaped). */
  | { kind: 'heredoc'; text: string }
  /** Unquoted keyword-like text such as a type constraint: `string`, `list(string)`. */
  | { kind: 'type'; text: string }

export const str = (value: string): HclExpr => ({ kind: 'string', value })

export function num(value: number): HclExpr {
  if (!Number.isFinite(value)) throw new Error(`HCL numbers must be finite, got ${value}`)
  return { kind: 'number', value }
}

export const bool = (value: boolean): HclExpr => ({ kind: 'bool', value })
export const nul = (): HclExpr => ({ kind: 'null' })
export const list = (...items: HclExpr[]): HclExpr => ({ kind: 'list', items })
export const heredoc = (text: string): HclExpr => ({ kind: 'heredoc', text })
export const call = (fn: string, ...args: HclExpr[]): HclExpr => {
  if (!IDENT.test(fn)) throw new Error(`Invalid HCL function name "${fn}"`)
  return { kind: 'call', fn, args }
}

export function obj(entries: Record<string, HclExpr | undefined> | [string, HclExpr][]): HclExpr {
  const pairs = Array.isArray(entries) ? entries : Object.entries(entries)
  return {
    kind: 'object',
    entries: pairs.filter((e): e is [string, HclExpr] => e[1] !== undefined),
  }
}

export function tpl(...parts: (string | HclExpr)[]): HclExpr {
  return { kind: 'template', parts }
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_-]*$/
const SEGMENT = /^(?:[A-Za-z_][A-Za-z0-9_-]*)(?:\.[A-Za-z0-9_-]+|\[\d+\]|\[\*\]|\.\*)*$/
const TYPE = /^[a-z]+(?:\([a-z(), ]*\))?$/

/** A reference such as `aws_vpc.main.id`. The path is validated, never trusted. */
export function ref(path: string): HclExpr {
  if (!SEGMENT.test(path)) throw new Error(`Invalid HCL reference "${path}"`)
  return { kind: 'ref', path }
}

/** A type constraint for a `variable` block, e.g. `string` or `list(string)`. */
export function typeExpr(text: string): HclExpr {
  if (!TYPE.test(text)) throw new Error(`Invalid HCL type constraint "${text}"`)
  return { kind: 'type', text }
}

/** Convert plain JSON to HCL. Object keys are sorted so the output is deterministic. */
export function fromJson(value: JsonValue): HclExpr {
  if (value === null) return nul()
  if (typeof value === 'string') return str(value)
  if (typeof value === 'number') return num(value)
  if (typeof value === 'boolean') return bool(value)
  if (Array.isArray(value)) return list(...value.map(fromJson))
  return obj(
    Object.keys(value)
      .sort()
      .map((k) => [k, fromJson(value[k] as JsonValue)] as [string, HclExpr]),
  )
}

// ---------------------------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------------------------

export interface HclBody {
  /** Printed first, in the order given. `undefined` values are skipped. */
  attributes: [name: string, value: HclExpr][]
  /** Nested blocks, printed after the attributes in the order given. */
  blocks: HclBlock[]
}

export interface HclBlock {
  type: string
  labels: string[]
  body: HclBody
}

/** A top-level block as emitted by a mapper, with the provenance the code view needs. */
export interface TfBlock extends HclBlock {
  /** Comment printed above the block (one line). The generator fills a default. */
  comment?: string
  /** Design nodes this block was produced from. The generator defaults it to the mapped node. */
  nodeIds?: string[]
  /** Design edge this block was produced from, when it comes from a connection. */
  edgeId?: string
}

export type AttrInput = Record<string, HclExpr | undefined> | [string, HclExpr | undefined][]

export function body(attrs: AttrInput = {}, blocks: HclBlock[] = []): HclBody {
  const pairs = Array.isArray(attrs) ? attrs : Object.entries(attrs)
  // Argument names in a block body are identifiers and are never quoted (object keys may be).
  for (const [name] of pairs) assertIdent(name, 'attribute name')
  return {
    attributes: pairs.filter((p): p is [string, HclExpr] => p[1] !== undefined),
    blocks,
  }
}

/** A nested block such as `ingress { ... }` or `root_block_device { ... }`. */
export function nested(type: string, attrs: AttrInput = {}, blocks: HclBlock[] = []): HclBlock {
  assertIdent(type, 'block type')
  return { type, labels: [], body: body(attrs, blocks) }
}

export function resource(
  type: string,
  name: string,
  attrs: AttrInput = {},
  blocks: HclBlock[] = [],
): TfBlock {
  assertIdent(type, 'resource type')
  assertIdent(name, 'resource name')
  return { type: 'resource', labels: [type, name], body: body(attrs, blocks) }
}

export function dataSource(
  type: string,
  name: string,
  attrs: AttrInput = {},
  blocks: HclBlock[] = [],
): TfBlock {
  assertIdent(type, 'data source type')
  assertIdent(name, 'data source name')
  return { type: 'data', labels: [type, name], body: body(attrs, blocks) }
}

export function outputBlock(name: string, value: HclExpr, description?: string): TfBlock {
  assertIdent(name, 'output name')
  return {
    type: 'output',
    labels: [name],
    body: body({ description: description === undefined ? undefined : str(description), value }),
  }
}

export function variableBlock(
  name: string,
  spec: { type: HclExpr; description?: string; default?: HclExpr; sensitive?: boolean },
): TfBlock {
  assertIdent(name, 'variable name')
  return {
    type: 'variable',
    labels: [name],
    body: body({
      type: spec.type,
      description: spec.description === undefined ? undefined : str(spec.description),
      default: spec.default,
      sensitive: spec.sensitive ? bool(true) : undefined,
    }),
  }
}

function assertIdent(text: string, what: string): void {
  if (!IDENT.test(text)) throw new Error(`Invalid HCL ${what} "${text}"`)
}

// ---------------------------------------------------------------------------------------------
// Printing
// ---------------------------------------------------------------------------------------------

const INDENT = '  '

/** Escape text for a quoted HCL string, template sequences included. */
export function escapeString(text: string): string {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i)
    const next = text.charAt(i + 1)
    if (ch === '\\') out += '\\\\'
    else if (ch === '"') out += '\\"'
    else if (ch === '\n') out += '\\n'
    else if (ch === '\r') out += '\\r'
    else if (ch === '\t') out += '\\t'
    else if ((ch === '$' || ch === '%') && next === '{') {
      out += `${ch}${ch}`
    } else if (ch < ' ' || ch === '\u007f' || ch === '\u2028' || ch === '\u2029') {
      out += `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`
    } else out += ch
  }
  return out
}

function quoted(text: string): string {
  return `"${escapeString(text)}"`
}

function printKey(key: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) ? key : quoted(key)
}

/** Text of an expression as lines; the first line continues the caller's line. */
function exprLines(expr: HclExpr, depth: number): string[] {
  switch (expr.kind) {
    case 'string':
      return [quoted(expr.value)]
    case 'number':
      return [String(expr.value)]
    case 'bool':
      return [String(expr.value)]
    case 'null':
      return ['null']
    case 'ref':
      // Re-checked here so a hand-built `{ kind: 'ref' }` cannot smuggle in code.
      ref(expr.path)
      return [expr.path]
    case 'type':
      typeExpr(expr.text)
      return [expr.text]
    case 'template':
      return [
        `"${expr.parts
          .map((p) => (typeof p === 'string' ? escapeString(p) : `\${${inlineExpr(p)}}`))
          .join('')}"`,
      ]
    case 'list':
      return listLines(expr.items, depth)
    case 'object':
      return objectLines(expr.entries, depth)
    case 'call':
      return callLines(expr, depth)
    case 'heredoc':
      return heredocLines(expr.text)
  }
}

/** Single-line rendering used inside `${...}`; objects and lists collapse onto one line. */
function inlineExpr(expr: HclExpr): string {
  switch (expr.kind) {
    case 'list':
      return `[${expr.items.map(inlineExpr).join(', ')}]`
    case 'object':
      return `{${expr.entries.map(([k, v]) => `${printKey(k)} = ${inlineExpr(v)}`).join(', ')}}`
    case 'call':
      return `${expr.fn}(${expr.args.map(inlineExpr).join(', ')})`
    case 'heredoc':
      return quoted(expr.text)
    default:
      return (exprLines(expr, 0)[0] ?? '') as string
  }
}

function isSimple(expr: HclExpr): boolean {
  return (
    expr.kind === 'string' ||
    expr.kind === 'number' ||
    expr.kind === 'bool' ||
    expr.kind === 'null' ||
    expr.kind === 'ref' ||
    expr.kind === 'template'
  )
}

function listLines(items: HclExpr[], depth: number): string[] {
  if (items.length === 0) return ['[]']
  if (items.some((i) => i.kind === 'heredoc')) throw new Error('A heredoc cannot be a list item')
  if (items.every(isSimple)) {
    const inline = `[${items.map(inlineExpr).join(', ')}]`
    if (inline.length <= 60) return [inline]
  }
  const pad = INDENT.repeat(depth + 1)
  const lines = ['[']
  for (const item of items) {
    const sub = exprLines(item, depth + 1)
    lines.push(`${pad}${sub[0]}${sub.length === 1 ? ',' : ''}`)
    for (let i = 1; i < sub.length; i++) {
      lines.push((sub[i] as string) + (i === sub.length - 1 ? ',' : ''))
    }
  }
  lines.push(`${INDENT.repeat(depth)}]`)
  return lines
}

function objectLines(entries: [string, HclExpr][], depth: number): string[] {
  if (entries.length === 0) return ['{}']
  return ['{', ...attributeLines(entries, depth + 1), `${INDENT.repeat(depth)}}`]
}

function callLines(expr: Extract<HclExpr, { kind: 'call' }>, depth: number): string[] {
  // Arguments that are multi-line (an object) are hugged to the parentheses: fn({ ... }).
  if (expr.args.some((a) => a.kind === 'heredoc'))
    throw new Error('A heredoc cannot be a call argument')
  if (!IDENT.test(expr.fn)) throw new Error(`Invalid HCL function name "${expr.fn}"`)
  const rendered = expr.args.map((a) => exprLines(a, depth))
  // `terraform fmt` re-indents the text between two multi-line arguments in a way that is not
  // worth reproducing: keep to one multi-line argument (build the others with `locals`).
  if (rendered.filter((lines) => lines.length > 1).length > 1) {
    throw new Error(`${expr.fn}() takes at most one multi-line argument`)
  }
  const out: string[] = []
  let current = `${expr.fn}(`
  rendered.forEach((lines, i) => {
    current += (i > 0 ? ', ' : '') + (lines[0] as string)
    for (let j = 1; j < lines.length; j++) {
      out.push(current)
      current = lines[j] as string
    }
  })
  out.push(`${current})`)
  return out
}

function heredocLines(text: string): string[] {
  const lines = text
    .replace(/\r\n?|\u2028|\u2029/g, '\n')
    .replace(/\n$/, '')
    .split('\n')
    .map((l) => l.replace(/\$\{/g, () => '$${').replace(/%\{/g, () => '%%{'))
  let tag = 'EOT'
  while (lines.some((l) => l.trim() === tag)) tag += '_'
  return [`<<${tag}`, ...lines, tag]
}

/**
 * Attribute lines at `depth`. `terraform fmt` aligns the `=` of consecutive one-line attributes
 * and leaves attributes whose value spans lines on their own.
 */
function attributeLines(attrs: [string, HclExpr][], depth: number): string[] {
  const pad = INDENT.repeat(depth)
  const rendered = attrs.map(([key, value]) => ({
    key: printKey(key),
    lines: exprLines(value, depth),
    // A heredoc opens on its own line like a one-line value, so fmt keeps it in the run.
    inline: value.kind === 'heredoc',
  }))
  const out: string[] = []
  let run: { key: string; lines: string[] }[] = []
  const flush = () => {
    const width = Math.max(0, ...run.map((r) => r.key.length))
    for (const r of run) {
      out.push(`${pad}${r.key.padEnd(width)} = ${r.lines[0]}`)
      for (let i = 1; i < r.lines.length; i++) out.push(r.lines[i] as string)
    }
    run = []
  }
  for (const r of rendered) {
    if (r.lines.length === 1 || r.inline) {
      run.push(r)
      continue
    }
    flush()
    out.push(`${pad}${r.key} = ${r.lines[0]}`)
    for (let i = 1; i < r.lines.length; i++) out.push(r.lines[i] as string)
  }
  flush()
  return out
}

function blockLines(block: HclBlock, depth: number): string[] {
  const pad = INDENT.repeat(depth)
  const head = [block.type, ...block.labels.map(quoted)].join(' ')
  const inner: string[] = attributeLines(block.body.attributes, depth + 1)
  block.body.blocks.forEach((child, i) => {
    if (inner.length > 0 || i > 0) inner.push('')
    inner.push(...blockLines(child, depth + 1))
  })
  if (inner.length === 0) return [`${pad}${head} {}`]
  return [`${pad}${head} {`, ...inner, `${pad}}`]
}

export function printBlock(block: HclBlock): string {
  return blockLines(block, 0).join('\n')
}

export function printExpr(expr: HclExpr): string {
  return exprLines(expr, 0).join('\n')
}

export interface PrintedRange {
  /** Index into the `blocks` array given to `printFile`. */
  index: number
  /** 1-based, inclusive, covering the block itself (not its comment). */
  startLine: number
  endLine: number
}

export interface PrintedFile {
  text: string
  ranges: PrintedRange[]
}

/**
 * Print top-level blocks separated by one blank line, with an optional `# comment` above each,
 * and report where each block landed (REQ-010.7 provenance).
 */
export function printFile(blocks: readonly TfBlock[]): PrintedFile {
  const lines: string[] = []
  const ranges: PrintedRange[] = []
  blocks.forEach((block, index) => {
    if (lines.length > 0) lines.push('')
    if (block.comment) {
      for (const c of block.comment.split(/\r\n?|\n|\u2028|\u2029/)) lines.push(`# ${c}`.trimEnd())
    }
    const printed = blockLines(block, 0)
    ranges.push({
      index,
      startLine: lines.length + 1,
      endLine: lines.length + printed.length,
    })
    lines.push(...printed)
  })
  return { text: lines.length === 0 ? '' : `${lines.join('\n')}\n`, ranges }
}
