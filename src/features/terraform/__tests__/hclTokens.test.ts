import './support'
import { describe, expect, it } from 'vitest'
import { exportDesign } from '@/core/terraform'
import { splitLines, tokenizeHcl } from '../hclTokens'
import { haWebDesign } from './support'

const kinds = (line: string) => tokenizeHcl(line)[0]?.map((t) => [t.kind, t.text])

describe('REQ-010.7 HCL tokenizer for the code view', () => {
  it('REQ-010.7 gives back every line unchanged when its tokens are joined (HA web export)', () => {
    const result = exportDesign(haWebDesign())
    expect(result.ok).toBe(true)
    for (const file of result.files.filter((f) => f.path.endsWith('.tf'))) {
      const lines = splitLines(file.content)
      const tokens = tokenizeHcl(file.content)
      expect(tokens).toHaveLength(lines.length)
      tokens.forEach((line, i) => {
        expect(line.map((t) => t.text).join('')).toBe(lines[i])
      })
    }
  })

  it('REQ-010.7 colours a block header, an attribute and a reference', () => {
    expect(kinds('resource "aws_lb" "web" {')).toEqual([
      ['keyword', 'resource'],
      ['plain', ' '],
      ['string', '"aws_lb"'],
      ['plain', ' '],
      ['string', '"web"'],
      ['plain', ' '],
      ['punct', '{'],
    ])
    expect(kinds('  vpc_id = aws_vpc.main.id')).toEqual([
      ['plain', '  '],
      ['attribute', 'vpc_id'],
      ['plain', ' '],
      ['punct', '='],
      ['plain', ' '],
      ['reference', 'aws_vpc.main.id'],
    ])
    expect(kinds('  count = 2')?.at(-1)).toEqual(['number', '2'])
    expect(kinds('  enabled = true')?.at(-1)).toEqual(['constant', 'true'])
    expect(kinds('  # a note')?.at(-1)).toEqual(['comment', '# a note'])
  })

  it('REQ-010.7 keeps a string with an interpolation and nested quotes as one token', () => {
    const call = `$${'{'}lookup(var.tags, "name")}` // an interpolation, built so no lint rule reads it as a template
    expect(kinds(`  name = "${call}-x" # tail`)).toEqual([
      ['plain', '  '],
      ['attribute', 'name'],
      ['plain', ' '],
      ['punct', '='],
      ['plain', ' '],
      ['string', `"${call}-x"`],
      ['plain', ' '],
      ['comment', '# tail'],
    ])
  })

  it('REQ-010.7 treats a heredoc body as a string until its terminator', () => {
    const lines = tokenizeHcl(
      ['policy = <<-EOT', '  { "a": 1 } # not a comment', 'EOT', 'x = 1'].join('\n'),
    )
    expect(lines[1]?.map((t) => t.kind)).toEqual(['string'])
    expect(lines[2]?.map((t) => t.kind)).toEqual(['string'])
    expect(lines[3]?.[0]?.kind).toBe('attribute')
  })

  it('REQ-010.7 counts lines the way the source map does (no phantom line after a final newline)', () => {
    expect(splitLines('a\nb\n')).toEqual(['a', 'b'])
    expect(splitLines('a\r\nb')).toEqual(['a', 'b'])
  })
})
