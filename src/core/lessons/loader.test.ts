import { describe, expect, it } from 'vitest'
import { createGlossaryLibrary } from './glossary'
import { createLessonLibrary } from './library'
import { classifyHref, inlineText, parseInline, parseLesson, parseMarkdown, slugify } from './parse'

const fixtures = import.meta.glob<string>('./__fixtures__/lessons/*/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
})

describe('inline parsing', () => {
  it('parses code, strong, em, links and glossary markers', () => {
    const nodes = parseInline(
      'A **bold** and *soft* `x{{y}}` [doc](https://docs.aws.amazon.com/a) {{CIDR}} {{AZ|zone}}',
    )
    expect(nodes.map((n) => n.type)).toEqual([
      'text',
      'strong',
      'text',
      'em',
      'text',
      'code',
      'text',
      'link',
      'text',
      'term',
      'text',
      'term',
    ])
    expect(nodes[5]).toEqual({ type: 'code', text: 'x{{y}}' })
    expect(nodes[11]).toEqual({ type: 'term', term: 'AZ', text: 'zone' })
  })

  it('classifies links and drops unsafe targets to plain text', () => {
    expect(classifyHref('lesson:vpc#how-it-works')).toEqual({
      kind: 'lesson',
      lessonId: 'vpc',
      section: 'how-it-works',
    })
    expect(classifyHref('https://docs.aws.amazon.com/x')).toEqual({
      kind: 'external',
      host: 'docs.aws.amazon.com',
    })
    expect(classifyHref('javascript:alert(1)')).toBeNull()
    expect(classifyHref('data:text/html,hi')).toBeNull()
    const nodes = parseInline('[click](javascript:alert(1))')
    expect(nodes).toEqual([{ type: 'text', text: 'click' }])
  })

  it('keeps raw HTML as text and honours escapes', () => {
    expect(inlineText(parseInline('<script>x</script> \\*not em\\*'))).toBe(
      '<script>x</script> *not em*',
    )
  })

  it('keeps snake_case words intact', () => {
    expect(inlineText(parseInline('use my_var_name here'))).toBe('use my_var_name here')
  })
})

describe('block parsing', () => {
  it('parses lists, nesting, tables, code fences and quotes', () => {
    const blocks = parseMarkdown(
      [
        '- a',
        '- b',
        '  - nested',
        '',
        '1. one',
        '2. two',
        '',
        '| h1 | h2 |',
        '| --- | --- |',
        '| x | `a|b` |',
        '',
        '```ts',
        '## no',
        '```',
        '',
        '> quoted',
      ].join('\n'),
    )
    expect(blocks.map((b) => b.type)).toEqual(['list', 'list', 'table', 'code', 'quote'])
    const first = blocks[0]
    expect(first?.type === 'list' && first.items[1]?.map((b) => b.type)).toEqual([
      'paragraph',
      'list',
    ])
    const table = blocks[2]
    expect(table?.type === 'table' && table.rows[0]?.length).toBe(2)
    expect(blocks[3]).toEqual({ type: 'code', lang: 'ts', text: '## no' })
  })

  it('joins wrapped paragraph lines and splits on blank lines', () => {
    const blocks = parseMarkdown('line one\nline two\n\nsecond')
    expect(blocks).toHaveLength(2)
    expect(blocks[0]?.type === 'paragraph' && inlineText(blocks[0].children)).toBe(
      'line one line two',
    )
  })
})

describe('lesson files', () => {
  it('slugifies headings the way LessonSection expects', () => {
    expect(slugify('Limits and quotas')).toBe('limits-and-quotas')
    expect(slugify('When not to use')).toBe('when-not-to-use')
    expect(slugify('Choose a NAT gateway when')).toBe('choose-a-nat-gateway-when')
  })

  it('parses a fixture lesson into frontmatter and nine sections', () => {
    const path = '/src/content/lessons/en/sample-gateway.md'
    const { lesson, problems } = parseLesson(
      path,
      fixtures['./__fixtures__/lessons/en/sample-gateway.md'] as string,
    )
    expect(problems).toEqual([])
    expect(lesson?.scope).toBe('subnet')
    expect(lesson?.related).toEqual(['sample-peering'])
    expect(lesson?.sections.map((s) => s.slug)).toEqual([
      'what-it-is',
      'how-it-works',
      'when-to-use',
      'when-not-to-use',
      'compared-with',
      'limits-and-quotas',
      'cost-model',
      'common-mistakes',
      'sources',
    ])
    // a `## ` line inside a code fence is not a heading
    const mistakes = lesson?.sections.find((s) => s.slug === 'common-mistakes')
    expect(mistakes?.blocks.map((b) => b.type)).toEqual(['code', 'paragraph'])
  })

  it('reports bad frontmatter instead of throwing', () => {
    expect(parseLesson('/x/lessons/en/a.md', 'no frontmatter').problems[0]).toMatch(
      /missing frontmatter/,
    )
    const bad = '---\nid: a\ntitle: A\nkind: component\nsummary: s\n---\n## What it is\nx'
    expect(parseLesson('/x/lessons/en/a.md', bad).problems.join()).toMatch(/needs a `scope`/)
    const wrongId = '---\nid: b\ntitle: A\nkind: comparison\nsummary: s\n---\n## Summary\nx'
    expect(parseLesson('/x/lessons/en/a.md', wrongId).problems.join()).toMatch(
      /differs from file name/,
    )
    const dup =
      '---\nid: a\ntitle: A\nkind: comparison\nsummary: s\n---\n## Summary\nx\n## Summary\ny'
    expect(parseLesson('/x/lessons/en/a.md', dup).problems.join()).toMatch(/duplicate section/)
  })
})

describe('REQ-005.9 language folders', () => {
  const files = Object.fromEntries(
    Object.entries(fixtures).map(([k, v]) => [k.replace('./__fixtures__', '/src/content'), v]),
  )
  const library = createLessonLibrary(files)

  it('loads without problems and lists both languages, English first', () => {
    expect(library.problems).toEqual([])
    expect(library.languages()).toEqual(['en', 'pt-BR'])
  })

  it('shows the pt-BR text when it exists, with the same section slugs', () => {
    const pt = library.getLesson('sample-gateway', 'pt-BR')
    expect(pt?.title).toBe('Gateway de exemplo')
    expect(pt?.lng).toBe('pt-BR')
    expect(pt?.sections.map((s) => s.slug)).toEqual(
      library.getLesson('sample-gateway', 'en')?.sections.map((s) => s.slug),
    )
    expect(library.getSection('sample-gateway', 'how-it-works', 'pt-BR')?.heading).toBe(
      'Como funciona',
    )
  })

  it('falls back to English for a lesson that is not translated, and for unknown languages', () => {
    expect(library.getLesson('sample-peering', 'pt-BR')?.lng).toBe('en')
    expect(library.getLesson('sample-gateway', 'fr')?.lng).toBe('en')
    expect(library.getLesson('missing', 'en')).toBeUndefined()
  })

  it('lists every id once, preferring the requested language', () => {
    const list = library.listLessons('pt-BR')
    expect(list.map((l) => `${l.id}:${l.lng}`)).toEqual([
      'compare-sample:en',
      'sample-gateway:pt-BR',
      'sample-peering:en',
    ])
  })

  it('resolves a base language (pt-BR -> pt)', () => {
    const lib = createLessonLibrary({
      '/src/content/lessons/pt/sample-peering.md': fixtures[
        './__fixtures__/lessons/en/sample-peering.md'
      ] as string,
    })
    expect(lib.getLesson('sample-peering', 'pt-BR')?.lng).toBe('pt')
  })
})

describe('glossary loader', () => {
  const lib = createGlossaryLibrary({
    '/src/content/glossary/en.json': {
      CIDR: { definition: 'd', url: 'https://docs.aws.amazon.com/x', aliases: ['cidr block'] },
    },
    '/src/content/glossary/pt-BR.json': {
      AZ: { definition: 'zona', url: 'https://docs.aws.amazon.com/y' },
    },
  })

  it('looks terms up case-insensitively, by alias, with English fallback', () => {
    expect(lib.getEntry('cidr')?.term).toBe('CIDR')
    expect(lib.getEntry('CIDR  Block')?.term).toBe('CIDR')
    expect(lib.getEntry('AZ', 'pt-BR')?.definition).toBe('zona')
    expect(lib.getEntry('CIDR', 'pt-BR')?.term).toBe('CIDR')
    expect(lib.getEntry('nope')).toBeUndefined()
  })

  it('reports malformed and duplicate entries', () => {
    const bad = createGlossaryLibrary({
      '/g/en.json': { A: { definition: 'x', url: 'not a url' } },
      '/g/xx.json': { B: { definition: 'x', url: 'https://a.b/c', aliases: ['b'] } },
    })
    expect(bad.problems.some((p) => /\/g\/en\.json.*url/i.test(p))).toBe(true)
    expect(bad.problems.some((p) => /"b" is defined twice/.test(p))).toBe(true)
  })
})

describe('robustness', () => {
  const fm = (extra = '') => `---\nid: a\ntitle: A\nkind: comparison\nsummary: s\n${extra}---\n`

  it('treats a fence with an info string and a longer fence as one code block', () => {
    const blocks = parseMarkdown('````text title="x"\n## no\n```\nstill code\n````\n\nafter')
    expect(blocks.map((b) => b.type)).toEqual(['code', 'paragraph'])
    expect(blocks[0]).toEqual({ type: 'code', lang: 'text', text: '## no\n```\nstill code' })
    const split = parseLesson(
      '/x/lessons/en/a.md',
      `${fm()}## Summary\n\`\`\`text title="x"\n## no\n\`\`\`\ntail`,
    )
    expect(split.lesson?.sections.map((s) => s.slug)).toEqual(['summary'])
  })

  it('keeps a trailing # that belongs to the heading text', () => {
    const blocks = parseMarkdown('### Use C#\n\n### Closed ###')
    expect(blocks.map((b) => b.type === 'heading' && inlineText(b.children))).toEqual([
      'Use C#',
      'Closed',
    ])
  })

  it('skips a file whose frontmatter id differs from its file name', () => {
    const library = createLessonLibrary({
      '/src/content/lessons/en/a.md': `${fm().replace('id: a', 'id: other')}## Summary\nx`,
    })
    expect(library.getLesson('other')).toBeUndefined()
    expect(library.getLesson('a')).toBeUndefined()
    expect(library.problems[0]?.message).toMatch(/differs from file name/)
  })

  it('rejects a misspelt frontmatter key instead of defaulting', () => {
    const { lesson, problems } = parseLesson(
      '/x/lessons/en/a.md',
      `${fm('relatd: [b]\n')}## Summary\nx`,
    )
    expect(lesson).toBeUndefined()
    expect(problems.join()).toMatch(/relatd/)
  })

  it('matches language codes case-insensitively and falls back to English per section', () => {
    const library = createLessonLibrary({
      '/src/content/lessons/en/sample-gateway.md': fixtures[
        './__fixtures__/lessons/en/sample-gateway.md'
      ] as string,
      '/src/content/lessons/pt-BR/sample-gateway.md': (
        fixtures['./__fixtures__/lessons/pt-BR/sample-gateway.md'] as string
      ).replace('## Fontes {#sources}', '## Notas {#notes}'),
    })
    expect(library.getLesson('sample-gateway', 'pt-br')?.lng).toBe('pt-BR')
    expect(library.getLesson('sample-gateway', 'pt_BR')?.lng).toBe('pt-BR')
    expect(library.getSection('sample-gateway', 'sources', 'pt-BR')?.heading).toBe('Sources')
  })

  it('rejects a non-https glossary URL', () => {
    const lib = createGlossaryLibrary({
      '/g/en.json': { X: { definition: 'd', url: 'javascript:alert(1)' } },
    })
    expect(lib.problems.join()).toMatch(/URL|https/)
  })

  it('reports a duplicate lesson id inside one language', () => {
    const raw = fixtures['./__fixtures__/lessons/en/sample-peering.md'] as string
    const library = createLessonLibrary({
      '/src/content/lessons/en/sample-peering.md': raw,
      '/src/content/lessons/EN/sample-peering.md': raw,
    })
    expect(library.problems.some((p) => /defined twice/.test(p.message))).toBe(true)
  })
})
