import { describe, expect, it } from 'vitest'
import {
  checkStructure,
  checkTranslationParity,
  claimReason,
  findUnsourcedClaims,
  hasClaimWord,
  hasQuantity,
  isSourceLink,
} from './lint'
import { parseInline, parseLesson } from './parse'
import type { Lesson } from './types'

const nine = [
  'What it is',
  'How it works',
  'When to use',
  'When not to use',
  'Compared with',
  'Limits and quotas',
  'Cost model',
  'Common mistakes',
  'Sources',
]

function lesson(
  sections: Record<string, string>,
  kind: 'component' | 'comparison' = 'component',
  id = 'x',
) {
  const fm = `---\nid: ${id}\ntitle: X\nkind: ${kind}\n${kind === 'component' ? 'scope: vpc\n' : ''}summary: s\n---\n`
  const body = Object.entries(sections)
    .map(([h, t]) => `## ${h}\n${t}`)
    .join('\n')
  const parsed = parseLesson(`/c/lessons/en/${id}.md`, fm + body)
  if (!parsed.lesson) throw new Error(parsed.problems.join())
  return parsed.lesson
}

const ok = Object.fromEntries(
  nine.map((h) => [h, h === 'Sources' ? '- [A](https://docs.aws.amazon.com/a)' : 'Plain words.']),
)

describe('REQ-005.3 heuristic', () => {
  it('flags numbers but not names that contain digits', () => {
    for (const t of ['5 per Region', 'a /16 block', 'up to 100 Gbps', '99.9%'])
      expect(hasQuantity(t), t).toBe(true)
    for (const t of [
      'EC2 and S3',
      'IPv4 and IPv6',
      'Route 53',
      'p99 latency',
      'us-east-1a and eu-west-2',
      'RFC 1918',
      'use1-az1',
    ]) {
      expect(hasQuantity(t), t).toBe(false)
    }
  })

  it('flags behavioural claim words as whole words only', () => {
    for (const w of [
      'must',
      'cannot',
      'can not',
      "can't",
      'never',
      'always',
      'only',
      'limit',
      'per',
      'maximum',
      'minimum',
      'default',
      'at most',
      'up to',
    ]) {
      expect(hasClaimWord(`it ${w} work`), w).toBeDefined()
    }
    for (const t of ['permission', 'perfect', 'onlyness', 'alimit', 'defaulting']) {
      expect(hasClaimWord(t), t).toBeUndefined()
    }
  })

  it('ignores claim words and not digits inside code spans', () => {
    const u = { kind: 'paragraph' as const, children: parseInline('Use `only` here') }
    expect(claimReason(u)).toBeUndefined()
    expect(
      claimReason({ kind: 'paragraph', children: parseInline('Use `10.0.0.0/16` here') }),
    ).toBe('contains a number')
  })

  it('lets an "Example:" unit use invented addresses in code spans, but nothing else', () => {
    const unit = (md: string) => ({ kind: 'paragraph' as const, children: parseInline(md) })
    expect(
      claimReason(unit('Example: a shop uses `10.0.0.0/16` and `10.0.1.0/24`.')),
    ).toBeUndefined()
    expect(claimReason(unit('Example: a shop uses 3 subnets.'))).toBe('contains a number')
    expect(claimReason(unit('Example: the subnet must be `10.0.0.0/16`.'))).toBe(
      'contains the claim word "must"',
    )
    expect(claimReason(unit('A shop uses `10.0.0.0/16`.'))).toBe('contains a number')
  })

  it('accepts only AWS and vendor documentation hosts over https', () => {
    expect(isSourceLink('https://docs.aws.amazon.com/vpc/latest/userguide/x.html')).toBe(true)
    expect(isSourceLink('https://aws.amazon.com/vpc/pricing/')).toBe(true)
    expect(isSourceLink('http://docs.aws.amazon.com/x')).toBe(false)
    expect(isSourceLink('https://example.com/docs.aws.amazon.com')).toBe(false)
    expect(isSourceLink('https://docs.aws.amazon.com.evil.test/x')).toBe(false)
  })

  it('fails a paragraph, a list item and a table row that state a claim without a source', () => {
    const l = lesson({
      ...ok,
      'Limits and quotas':
        'The quota is 5 per Region.\n\n- Each AZ holds one.\n- It must be unique.\n\n| a | b |\n| --- | --- |\n| 5 | x |',
    })
    const claims = findUnsourcedClaims(l)
    expect(claims.map((c) => c.reason)).toEqual([
      'contains a number',
      'contains the claim word "must"',
      'contains a number',
    ])
  })

  it('passes when the same unit links to the docs, and checks list items one by one', () => {
    const l = lesson({
      ...ok,
      'Limits and quotas':
        '- Five per Region ([quotas](https://docs.aws.amazon.com/q)).\n- Must be unique.',
    })
    expect(findUnsourcedClaims(l).map((c) => c.text)).toEqual(['Must be unique.'])
  })

  it('does not count a link to another site or to another lesson as a source', () => {
    const l = lesson({
      ...ok,
      'Cost model': 'Costs 5 dollars ([blog](https://example.com/a), [more](lesson:y)).',
    })
    expect(findUnsourcedClaims(l)).toHaveLength(1)
  })

  it('lets a linked Sources entry pass by itself but checks prose placed in Sources', () => {
    const linked = lesson({
      ...ok,
      Sources: '- [Quotas, 5 per Region](https://docs.aws.amazon.com/a)',
    })
    expect(findUnsourcedClaims(linked)).toEqual([])
    const prose = lesson({
      ...ok,
      Sources: '- [A](https://docs.aws.amazon.com/a)\n\nAt most 5 of them.',
    })
    expect(findUnsourcedClaims(prose)).toHaveLength(1)
  })

  it('does not accept an AWS blog or announcement as a source', () => {
    expect(isSourceLink('https://aws.amazon.com/blogs/networking-and-content-delivery/x/')).toBe(
      false,
    )
    expect(isSourceLink('https://aws.amazon.com/new/')).toBe(false)
    expect(isSourceLink('https://aws.amazon.com/privatelink/pricing/')).toBe(true)
  })

  it('treats a typographic apostrophe like the plain one', () => {
    expect(hasClaimWord('it can’t work')).toBe("can't")
  })

  it('checks table header cells and does not hide numbers in hyphenated phrases', () => {
    const l = lesson({ ...ok, 'Cost model': '| Max 5 per Region | b |\n| --- | --- |\n| x | y |' })
    expect(findUnsourcedClaims(l)).toHaveLength(1)
    expect(hasQuantity('limit up-to-5 zones')).toBe(true)
    expect(hasQuantity('ap-southeast-4 and us-gov-west-1')).toBe(false)
  })

  it('applies the Example exemption to paragraphs only, not to list items or table rows', () => {
    const l = lesson({
      ...ok,
      'Cost model': '- Example: costs `100` Gbps.\n\nExample: costs `100` Gbps.',
    })
    expect(findUnsourcedClaims(l)).toHaveLength(1)
  })
})

describe('translations keep the evidence', () => {
  const english = lesson({
    ...ok,
    'Limits and quotas': 'Five ([q](https://docs.aws.amazon.com/q)).',
  })
  const translated = (extra: string) =>
    parseLesson(
      '/c/lessons/pt/x.md',
      `---\nid: x\ntitle: X\nkind: component\nscope: vpc\nsummary: s\n---\n## Limites {#limits-and-quotas}\n${extra}`,
    ).lesson as Lesson

  it('reports a source link the translation dropped', () => {
    expect(checkTranslationParity(translated('Cinco.'), english)).toContain(
      '[limits-and-quotas] missing source https://docs.aws.amazon.com/q',
    )
    expect(
      checkTranslationParity(
        translated('Cinco ([q](https://docs.aws.amazon.com/q)).'),
        english,
      ).filter((p) => p.startsWith('[limits-and-quotas]')),
    ).toEqual([])
  })
})

describe('REQ-005.2 / REQ-005.4 structure', () => {
  it('accepts the nine headings in order', () => {
    expect(checkStructure(lesson(ok))).toEqual([])
  })

  it('rejects a missing, extra or reordered heading', () => {
    const { 'Cost model': _drop, ...missing } = ok
    expect(checkStructure(lesson(missing)).join()).toMatch(/sections must be exactly/)
    expect(checkStructure(lesson({ ...ok, Extra: 'x' })).join()).toMatch(/sections must be exactly/)
    const swapped = { ...ok }
    const entries = Object.entries(swapped)
    ;[entries[0], entries[1]] = [entries[1] as [string, string], entries[0] as [string, string]]
    expect(checkStructure(lesson(Object.fromEntries(entries))).join()).toMatch(
      /sections must be exactly/,
    )
  })

  it('rejects a heading with the right slug but other words in English', () => {
    const l = lesson({ ...ok, 'What it is': 'x' })
    l.sections[0] = {
      ...(l.sections[0] as NonNullable<(typeof l.sections)[0]>),
      heading: 'What is it',
    }
    expect(checkStructure(l).join()).toMatch(/must read "What it is"/)
  })

  it('rejects empty sections and a Sources section without a documentation link', () => {
    expect(checkStructure(lesson({ ...ok, 'Cost model': '' })).join()).toMatch(
      /section "cost-model" is empty/,
    )
    expect(checkStructure(lesson({ ...ok, Sources: '- [x](https://example.com)' })).join()).toMatch(
      /lists no AWS/,
    )
  })

  const table =
    '| Question | A | B |\n| --- | --- | --- |\n| q1 | a | b |\n| q2 | a | b |\n| q3 | a | b |'
  const cmp = (over: Record<string, string> = {}) =>
    lesson(
      {
        Summary: 'Two things.',
        'Decision table': table,
        'Choose A when': 'a.',
        'Choose B when': 'b.',
        Sources: '- [A](https://docs.aws.amazon.com/a)',
        ...over,
      },
      'comparison',
      'compare-x-y',
    )

  it('accepts a comparison with a decision table and one Choose section per option', () => {
    expect(checkStructure(cmp())).toEqual([])
  })

  it('rejects a comparison without a real decision table or without Choose sections', () => {
    expect(checkStructure(cmp({ 'Decision table': 'Just prose.' })).join()).toMatch(
      /holds no table/,
    )
    expect(
      checkStructure(cmp({ 'Decision table': '| a | b |\n| --- | --- |\n| 1 | 2 |' })).join(),
    ).toMatch(/criterion column/)
    expect(checkStructure(cmp({ 'Choose B when': '' })).join()).toMatch(/is empty/)
    const only = lesson(
      {
        Summary: 's',
        'Decision table': table,
        'Choose A when': 'a',
        Sources: '- [A](https://docs.aws.amazon.com/a)',
      },
      'comparison',
      'compare-x-y',
    )
    expect(checkStructure(only).join()).toMatch(/Choose <option> when/)
  })
})
