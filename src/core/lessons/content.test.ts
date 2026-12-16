import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { glossaryLibrary, lessonLibrary } from './index'
import {
  checkStructure,
  checkTranslationParity,
  findUnsourcedClaims,
  inlineRuns,
  isSourceLink,
  lessonLinks,
  lessonTerms,
} from './lint'
import { inlineText } from './parse'
import { DEFAULT_LANGUAGE, type Lesson } from './types'

/*
 * The content suite (ADR-0009, TRD-005): runs over every lesson file under src/content/lessons,
 * whoever wrote it. A failure message names the file, the section and the offending text.
 *
 * STRICT_LESSON_COVERAGE=1 additionally demands a lesson for every PRD-003 and PRD-004 component id
 * and for all six comparisons. It is off by default because those lessons are written in parallel and
 * only complete once everything is merged.
 */

const strict = process.env.STRICT_LESSON_COVERAGE === '1'

const COMPARISONS = [
  'compare-alb-nlb-api-gateway',
  'compare-rds-dynamodb',
  'compare-nat-gateway-vpc-endpoint',
  'compare-ec2-lambda',
  'compare-sqs-direct-call',
  'compare-cloudfront-origin',
]
/** The comparison owned by the network lessons: must exist even when coverage is not strict. */
const NETWORK_COMPARISONS = ['compare-nat-gateway-vpc-endpoint']

// Vitest runs from the repository root (import.meta.url is not a file URL under happy-dom).
const guide = readFileSync(join(process.cwd(), 'docs', 'engineering', 'README.md'), 'utf8')

/** Component ids of the section "7. Component ids", grouped by the PRD number in the last column. */
function componentIdsByPrd(): Map<string, string[]> {
  const section = /## 7\.[\s\S]*?(?=\n## 8\.)/.exec(guide)?.[0] ?? ''
  const byPrd = new Map<string, string[]>()
  for (const line of section.split('\n')) {
    const cells = line.split('|').map((c) => c.trim())
    const ids = [...(cells[2] ?? '').matchAll(/`([a-z0-9-]+)`/g)].map((m) => m[1] as string)
    const prd = cells[3]
    if (ids.length > 0 && prd) byPrd.set(prd, [...(byPrd.get(prd) ?? []), ...ids])
  }
  return byPrd
}

const lessonIds = new Set(lessonLibrary.lessonsIn(DEFAULT_LANGUAGE).map((l) => l.id))
const allLessons: Lesson[] = lessonLibrary
  .languages()
  .flatMap((lng) => lessonLibrary.lessonsIn(lng))
const glossary = glossaryLibrary.getGlossary(DEFAULT_LANGUAGE)

const where = (l: Lesson) => `${l.lng}/${l.id}`

describe('content loading', () => {
  it('every lesson file parses without problems', () => {
    expect(lessonLibrary.problems.map((p) => `${p.path}: ${p.message}`)).toEqual([])
  })

  it('has English lessons (the fallback language of every other language)', () => {
    expect(lessonIds.size).toBeGreaterThan(0)
  })
})

describe('glossary', () => {
  it('loads without problems', () => {
    expect(glossaryLibrary.problems).toEqual([])
  })

  it('has at least 40 terms, each with a definition and an AWS documentation link', () => {
    const terms = glossary.list()
    expect(terms.length).toBeGreaterThanOrEqual(40)
    for (const t of terms) {
      expect(t.definition.length, `definition of ${t.term}`).toBeGreaterThan(20)
      expect(isSourceLink(t.url), `${t.term}: ${t.url}`).toBe(true)
    }
  })

  it('contains the terms the lessons are known to use', () => {
    for (const t of [
      'CIDR',
      'AZ',
      'ENI',
      'LCU',
      'NAT',
      'IGW',
      'SG',
      'ALB',
      'NLB',
      'RDS',
      'Multi-AZ',
      'ARN',
      'VPC endpoint',
      'PrivateLink',
      'EIP',
      'p99',
    ]) {
      expect(glossary.lookup(t), t).toBeDefined()
    }
  })
})

describe.each(allLessons.map((l) => [where(l), l] as const))('lesson %s', (_name, lesson) => {
  it('REQ-005.2 has the fixed section structure', () => {
    expect(checkStructure(lesson)).toEqual([])
  })

  it('REQ-005.3 every number and behavioural claim carries a documentation link', () => {
    const missing = findUnsourcedClaims(lesson).map(
      (c) => `[${c.section}] ${c.reason}: "${c.text}"`,
    )
    expect(missing).toEqual([])
  })

  it('a translation keeps every documentation link of its English original', () => {
    const original = lessonLibrary.getLesson(lesson.id, DEFAULT_LANGUAGE)
    if (lesson.lng === DEFAULT_LANGUAGE || !original) return
    expect(checkTranslationParity(lesson, original)).toEqual([])
  })

  it('REQ-005.8 every {{term}} resolves in the glossary', () => {
    const unknown = [...new Set(lessonTerms(lesson))].filter(
      (t) => !glossaryLibrary.getEntry(t, lesson.lng),
    )
    expect(unknown).toEqual([])
  })

  it('related ids and lesson: links point at lessons that exist', () => {
    const lessonLinkIds = lessonLinks(lesson).flatMap((l) =>
      l.target.kind === 'lesson' ? [l.target] : [],
    )
    const missing = [
      ...lesson.related.filter((id) => !lessonIds.has(id)).map((id) => `related: ${id}`),
      ...lessonLinkIds.filter((t) => !lessonIds.has(t.lessonId)).map((t) => `link: ${t.lessonId}`),
    ]
    expect(missing).toEqual([])
    for (const t of lessonLinkIds) {
      if (!t.section) continue
      const target = lessonLibrary.getLesson(t.lessonId, lesson.lng)
      expect(
        target?.sections.some((s) => s.slug === t.section),
        `${t.lessonId}#${t.section}`,
      ).toBe(true)
    }
  })

  it('does not relate to itself and uses its kind-appropriate id', () => {
    expect(lesson.related).not.toContain(lesson.id)
    expect(lesson.id.startsWith('compare-')).toBe(lesson.kind === 'comparison')
  })

  it('contains no raw HTML tags (the renderer would show them as text)', () => {
    const text = lesson.sections
      .flatMap((s) => inlineRuns(s.blocks))
      .flatMap((run) =>
        run.filter((n) => n.type === 'text').map((n) => (n.type === 'text' ? n.text : '')),
      )
    expect(text.filter((t) => /<\/?[a-z][^>]*>/i.test(t))).toEqual([])
  })
})

describe('the network lessons (PRD-002)', () => {
  const scopes: Record<string, string> = {
    region: 'global',
    az: 'region',
    vpc: 'region',
    subnet: 'az',
    'route-table': 'vpc',
    'internet-gateway': 'vpc',
    'nat-gateway': 'subnet',
    'security-group': 'vpc',
    'vpc-endpoint': 'vpc',
    'vpc-peering': 'region',
  }

  it('declare the scope their "where it sits" diagram is drawn at', () => {
    const actual = Object.fromEntries(
      Object.keys(scopes).map((id) => [id, lessonLibrary.getLesson(id, DEFAULT_LANGUAGE)?.scope]),
    )
    expect(actual).toEqual(scopes)
  })

  it('explain the refusals the PRD-002 rules make, in "Common mistakes"', () => {
    const mistakes = (id: string) => {
      const section = lessonLibrary.getSection(id, 'common-mistakes', DEFAULT_LANGUAGE)
      return section
        ? inlineRuns(section.blocks)
            .map((r) => inlineText(r))
            .join(' ')
            .toLowerCase()
        : ''
    }
    expect(mistakes('internet-gateway')).toContain('second internet gateway')
    expect(mistakes('subnet')).toContain('overlaps another subnet')
    expect(mistakes('vpc-peering')).toContain('overlapping')
    expect(mistakes('vpc-peering')).toContain('transitive')
    expect(mistakes('vpc-endpoint')).toContain('sqs')
    expect(mistakes('nat-gateway')).toContain('elastic ip')
    expect(mistakes('security-group')).toContain('inbound')
    expect(mistakes('route-table')).toContain('local route')
    expect(mistakes('vpc')).toContain('172.17.0.0/16')
  })
})

describe('coverage', () => {
  const byPrd = componentIdsByPrd()
  const network = byPrd.get('002') ?? []
  const services = [...(byPrd.get('003') ?? []), ...(byPrd.get('004') ?? [])]
  const missing = (ids: string[]) => ids.filter((id) => !lessonIds.has(id))

  it('reads the component ids from the engineering guide', () => {
    expect(network).toContain('nat-gateway')
    expect(services).toContain('ec2')
    expect(services).toContain('clients')
  })

  it('REQ-005.2 every PRD-002 network component has a lesson', () => {
    expect(missing(network)).toEqual([])
  })

  it('REQ-005.4 the network comparison exists', () => {
    expect(missing(NETWORK_COMPARISONS)).toEqual([])
  })

  it('reports what is still missing (informational unless STRICT_LESSON_COVERAGE=1)', () => {
    const todo = [...missing(services), ...missing(COMPARISONS)]
    if (todo.length > 0 && !strict)
      console.info(`lessons not written yet (${todo.length}): ${todo.join(', ')}`)
    expect(true).toBe(true)
  })

  it.runIf(strict)('REQ-005.2 every PRD-003 and PRD-004 component has a lesson', () => {
    expect(missing(services)).toEqual([])
  })

  it.runIf(strict)('REQ-005.4 all six comparison files exist', () => {
    expect(missing(COMPARISONS)).toEqual([])
  })
})
