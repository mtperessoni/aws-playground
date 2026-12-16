import type { SourceMapEntry, TfFile } from '@/core/terraform'
import { splitLines } from './hclTokens'

export interface VariableInfo {
  name: string
  type: string
  /** The default as written in the code (a string is shown without its quotes). */
  defaultValue: string
  description: string
}

const unquote = (value: string): string => {
  const m = /^"(.*)"$/.exec(value)
  return m ? (m[1] as string).replaceAll('\\"', '"') : value
}

/** Text of attribute `name` inside a block body, joining a value that spans several lines. */
function attribute(body: string[], name: string): string {
  const start = body.findIndex((l) => new RegExp(`^\\s{0,4}${name}\\s*=`).test(l))
  if (start < 0) return ''
  let value = (body[start] as string).replace(new RegExp(`^\\s*${name}\\s*=\\s*`), '')
  let depth = 0
  const count = (s: string) => {
    let inString = false
    for (let i = 0; i < s.length; i++) {
      const ch = s[i]
      if (ch === '\\') i++
      else if (ch === '"') inString = !inString
      else if (!inString && (ch === '[' || ch === '{' || ch === '(')) depth++
      else if (!inString && (ch === ']' || ch === '}' || ch === ')')) depth--
    }
  }
  count(value)
  for (let i = start + 1; depth > 0 && i < body.length; i++) {
    const next = (body[i] as string).trim()
    value += ` ${next}`
    count(next)
  }
  return value.trim()
}

/**
 * The variables of an export, read back from the generated `variables.tf` with the source map
 * (REQ-010.5 shows region, CIDRs and instance types with their defaults). Reading the text the
 * learner will download keeps the dialog honest: what it lists is what the zip holds.
 */
export function readVariables(
  files: readonly TfFile[],
  sourceMap: readonly SourceMapEntry[],
): VariableInfo[] {
  const seen = new Set<string>()
  const out: VariableInfo[] = []
  for (const entry of sourceMap) {
    if (entry.blockType !== 'variable' || seen.has(entry.address)) continue
    seen.add(entry.address)
    const file = files.find((f) => f.path === entry.file)
    if (!file) continue
    const body = splitLines(file.content).slice(entry.startLine, entry.endLine - 1)
    out.push({
      name: entry.address.replace(/^var\./, ''),
      type: attribute(body, 'type'),
      defaultValue: unquote(attribute(body, 'default')),
      description: unquote(attribute(body, 'description')),
    })
  }
  return out
}

/** Byte length of a file's text as it is zipped (UTF-8). */
export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  return `${(bytes / 1024).toFixed(1)} KB`
}
