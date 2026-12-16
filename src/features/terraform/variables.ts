import type { TfFile } from '@/core/terraform'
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
 * The variables of an export (REQ-010.5: region, CIDRs and instance types with their defaults),
 * read back from the generated `variables.tf`. Reading the text the learner will download keeps
 * the dialog honest: what it lists is what the zip holds, including variables the source map has
 * no entry for (`var.region` of a design without a Region node).
 */
export function readVariables(files: readonly TfFile[]): VariableInfo[] {
  const file = files.find((f) => f.path === 'variables.tf')
  if (!file) return []
  const lines = splitLines(file.content)
  const out: VariableInfo[] = []
  for (let i = 0; i < lines.length; i++) {
    const header = /^variable\s+"([^"]+)"\s*\{/.exec(lines[i] as string)
    if (!header) continue
    let end = i + 1
    while (end < lines.length && !/^\}/.test(lines[end] as string)) end++
    const body = lines.slice(i + 1, end)
    out.push({
      name: header[1] as string,
      type: attribute(body, 'type'),
      defaultValue: unquote(attribute(body, 'default')),
      description: unquote(attribute(body, 'description')),
    })
    i = end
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
