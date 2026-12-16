/**
 * A small HCL tokenizer for the code view: enough to colour what the exporter prints (blocks,
 * attributes, strings with interpolation, heredocs, numbers, references, comments). It is not a
 * parser; anything it does not recognise stays plain text, so it can never lose characters:
 * joining the tokens of a line always gives the line back.
 */
export type TokenKind =
  | 'keyword'
  | 'attribute'
  | 'string'
  | 'number'
  | 'comment'
  | 'constant'
  | 'reference'
  | 'function'
  | 'punct'
  | 'plain'

export interface Token {
  kind: TokenKind
  text: string
}

const NUMBER = /^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/
const IDENT = /^[A-Za-z_][\w-]*(?:\.[A-Za-z_*][\w-]*)*/
const HEREDOC = /^<<-?([A-Za-z_][\w]*)/
const CONSTANTS = new Set(['true', 'false', 'null'])

/** Index just after the closing quote of the string that starts at `start` (a `"`), or the line end. */
function endOfString(line: string, start: number): number {
  let i = start + 1
  while (i < line.length) {
    const ch = line[i]
    if (ch === '\\') {
      i += 2
      continue
    }
    if (ch === '"') return i + 1
    if ((ch === '$' || ch === '%') && line[i + 1] === '{') {
      i = endOfInterpolation(line, i + 2)
      continue
    }
    i++
  }
  return line.length
}

/** Index just after the `}` that closes an interpolation opened before `from`. */
function endOfInterpolation(line: string, from: number): number {
  let depth = 1
  let i = from
  while (i < line.length) {
    const ch = line[i]
    if (ch === '"') {
      i = endOfString(line, i)
      continue
    }
    if (ch === '{') depth++
    if (ch === '}') {
      depth--
      if (depth === 0) return i + 1
    }
    i++
  }
  return line.length
}

interface State {
  heredoc: string | null
  blockComment: boolean
}

function push(out: Token[], kind: TokenKind, text: string): void {
  if (text === '') return
  const last = out[out.length - 1]
  if (last && last.kind === kind) last.text += text
  else out.push({ kind, text })
}

function tokenizeLine(line: string, state: State): Token[] {
  const out: Token[] = []
  if (state.heredoc !== null) {
    push(out, 'string', line)
    if (line.trim() === state.heredoc) state.heredoc = null
    return out
  }
  let i = 0
  if (state.blockComment) {
    const end = line.indexOf('*/')
    if (end < 0) {
      push(out, 'comment', line)
      return out
    }
    push(out, 'comment', line.slice(0, end + 2))
    state.blockComment = false
    i = end + 2
  }
  let first = true // no token other than indentation yet
  while (i < line.length) {
    const rest = line.slice(i)
    const ch = line[i] as string
    if (ch === ' ' || ch === '\t') {
      push(out, 'plain', ch)
      i++
      continue
    }
    if (ch === '#' || rest.startsWith('//')) {
      push(out, 'comment', rest)
      break
    }
    if (rest.startsWith('/*')) {
      const end = rest.indexOf('*/', 2)
      if (end < 0) {
        push(out, 'comment', rest)
        state.blockComment = true
        break
      }
      push(out, 'comment', rest.slice(0, end + 2))
      i += end + 2
      first = false
      continue
    }
    if (ch === '"') {
      const end = endOfString(line, i)
      push(out, 'string', line.slice(i, end))
      i = end
      first = false
      continue
    }
    const heredoc = HEREDOC.exec(rest)
    if (heredoc) {
      push(out, 'string', heredoc[0])
      state.heredoc = heredoc[1] as string
      i += heredoc[0].length
      first = false
      continue
    }
    const num = NUMBER.exec(rest)
    if (num) {
      push(out, 'number', num[0])
      i += num[0].length
      first = false
      continue
    }
    const id = IDENT.exec(rest)
    if (id) {
      const word = id[0]
      const after = rest.slice(word.length)
      let kind: TokenKind
      if (CONSTANTS.has(word)) kind = 'constant'
      else if (first && /^\s*=(?!=)/.test(after)) kind = 'attribute'
      else if (first && /^\s*(?:"|\{)/.test(after)) kind = 'keyword'
      else if (/^\s*\(/.test(after)) kind = 'function'
      else if (word.includes('.')) kind = 'reference'
      else kind = 'plain'
      push(out, kind, word)
      i += word.length
      first = false
      continue
    }
    push(out, 'punct', ch)
    i++
    first = false
  }
  return out
}

/** Tokens of every line of `source`, split on LF or CRLF; a final newline adds no empty line. */
export function tokenizeHcl(source: string): Token[][] {
  const state: State = { heredoc: null, blockComment: false }
  return splitLines(source).map((line) => tokenizeLine(line, state))
}

/** The lines of a file as the source map counts them (1-based, no phantom line after the last LF). */
export function splitLines(source: string): string[] {
  const lines = source.split('\n').map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l))
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop()
  return lines
}

/** Plain lines for files that are not HCL (README, .gitignore). */
export function plainLines(source: string): Token[][] {
  return splitLines(source).map((line) => (line === '' ? [] : [{ kind: 'plain', text: line }]))
}

export const isHclFile = (path: string) => path.endsWith('.tf') || path.endsWith('.tfvars')
