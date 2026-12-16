import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getComponent } from '@/core/catalog/registry'
import { checkIntegrity } from '@/core/design/design'
import type { Design, DesignNode } from '@/core/design/schema'
import { diffTemplates, labelOfComponent } from './diff'
import { NEXT_STEP_PAIRS } from './nextSteps'
import { checkOutcome, runSuggestedLoad } from './suggestedLoad'
import { allTemplates, findingsOf } from './testkit'
import type { Template } from './types'
import { TEMPLATE_EXTENSION_KEY } from './types'

const byId = (id: string): Template => {
  const t = allTemplates.find((x) => x.id === id)
  if (!t) throw new Error(`no template ${id}`)
  return t
}

const LESSONS = new Set(
  readdirSync(join(process.cwd(), 'src/content/lessons/en')).map((f) => f.replace(/\.md$/, '')),
)

describe('the catalog of templates (REQ-006.1)', () => {
  it('REQ-006.1 ships the five templates of the PRD in learning-path order', () => {
    expect(allTemplates.map((t) => t.id)).toEqual([
      'single-ec2',
      'ha-web',
      'serverless-api',
      'static-site',
      'async-worker',
    ])
    expect(new Set(allTemplates.map((t) => t.id)).size).toBe(allTemplates.length)
  })

  it('REQ-006.1 is discovered by convention from src/modules/*/templates.ts', async () => {
    const found = import.meta.glob<{ default: Template[] }>('/src/modules/*/templates.ts', {
      eager: true,
    })
    const all = Object.values(found).flatMap((m) => m.default)
    expect(all.map((t) => t.id)).toEqual(allTemplates.map((t) => t.id))
  })

  it('REQ-006.2 gives every template a name, a level and a one-paragraph description', () => {
    for (const t of allTemplates) {
      expect(t.name.length, t.id).toBeGreaterThan(3)
      expect(['beginner', 'intermediate'], t.id).toContain(t.level)
      expect(t.description.length, t.id).toBeGreaterThan(80)
      expect(t.description, t.id).not.toContain('\n')
    }
    const levels = new Set(allTemplates.map((t) => t.level))
    expect(levels).toEqual(new Set(['beginner', 'intermediate']))
  })

  it('REQ-006.2 derives componentsUsed from the design', () => {
    for (const t of allTemplates) {
      const types = new Set(t.build().nodes.map((n) => n.type))
      for (const id of t.componentsUsed) expect(types.has(id), `${t.id}: ${id}`).toBe(true)
      expect(t.componentsUsed.length, t.id).toBeGreaterThan(0)
      // Boundaries, route tables and the traffic source are not listed.
      for (const hidden of ['region', 'az', 'vpc', 'subnet', 'route-table', 'clients'])
        expect(t.componentsUsed, t.id).not.toContain(hidden)
      // Everything else the design uses is listed.
      for (const type of types) {
        const listed = t.componentsUsed.includes(type)
        const skipped = ['region', 'az', 'vpc', 'subnet', 'route-table', 'clients'].includes(type)
        expect(listed || skipped, `${t.id}: ${type} is neither listed nor skipped`).toBe(true)
      }
    }
    expect(byId('ha-web').componentsUsed).toEqual(
      expect.arrayContaining([
        'route53',
        'alb',
        'auto-scaling-group',
        'elasticache',
        'rds',
        'nat-gateway',
      ]),
    )
    expect(byId('static-site').componentsUsed).toEqual(['route53', 'cloudfront', 's3'])
    expect(byId('serverless-api').componentsUsed).toEqual(['api-gateway', 'lambda', 'dynamodb'])
    expect(byId('async-worker').componentsUsed).toEqual([
      'api-gateway',
      'sqs',
      'lambda',
      'dynamodb',
    ])
    expect(byId('single-ec2').componentsUsed).toContain('ec2')
  })

  it('REQ-006.2 uses only registered components', () => {
    for (const t of allTemplates)
      for (const node of t.build().nodes)
        expect(getComponent(node.type), `${t.id}: ${node.type}`).toBeDefined()
  })

  it('REQ-006.3 gives every template a fresh, editable copy on each build', () => {
    for (const t of allTemplates) {
      const a = t.build()
      const b = t.build()
      expect(a.id).not.toBe(b.id)
      expect(a.nodes.map((n) => n.id)).toEqual(b.nodes.map((n) => n.id))
      expect(a.name).toBe(t.name)
      expect(a.extensions[TEMPLATE_EXTENSION_KEY]).toEqual({ id: t.id })
      const first = a.nodes[0]
      if (first) first.name = 'changed'
      expect(t.build().nodes[0]?.name).not.toBe('changed')
    }
  })
})

describe('validity (REQ-006.3, REQ-006.7)', () => {
  it.each(allTemplates.map((t) => [t.id, t] as const))(
    'REQ-006.3 / REQ-006.7 %s has zero blocking findings under the full rule set',
    (_id, t) => {
      const blocking = findingsOf(t.build())
        .filter((f) => f.severity === 'block')
        .map((f) => `${f.ruleId}: ${f.what.fallback}`)
      expect(blocking).toEqual([])
    },
  )

  it.each(allTemplates.map((t) => [t.id, t] as const))(
    'REQ-006.7 %s has no warnings either: a beginner should copy good practice',
    (_id, t) => {
      const all = findingsOf(t.build()).map((f) => `${f.severity} ${f.ruleId}: ${f.what.fallback}`)
      expect(all).toEqual([])
    },
  )

  it.each(allTemplates.map((t) => [t.id, t] as const))(
    'REQ-006.7 %s passes the integrity check',
    (_id, t) => {
      expect(checkIntegrity(t.build())).toEqual([])
    },
  )

  it('REQ-006.7 would fail the build on a broken template', () => {
    const broken = structuredClone(byId('single-ec2').build())
    // The instance leaves its subnet: a hard rule must now fire.
    const web = broken.nodes.find((n) => n.id === 'web') as DesignNode
    web.parentId = 'vpc'
    const blocking = findingsOf(broken).filter((f) => f.severity === 'block')
    expect(blocking.map((f) => f.ruleId)).toContain('svc.ec2.in-subnet')
  })
})

interface Box {
  x: number
  y: number
  w: number
  h: number
}

function boxOf(n: DesignNode): Box {
  return { x: n.position.x, y: n.position.y, w: n.size?.width ?? 160, h: n.size?.height ?? 72 }
}

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

function tidy(design: Design): string[] {
  const problems: string[] = []
  const byParent = new Map<string | null, DesignNode[]>()
  for (const n of design.nodes) byParent.set(n.parentId, [...(byParent.get(n.parentId) ?? []), n])
  const byId = new Map(design.nodes.map((n) => [n.id, n]))
  for (const [parentId, kids] of byParent) {
    for (let i = 0; i < kids.length; i++)
      for (let j = i + 1; j < kids.length; j++)
        if (overlaps(boxOf(kids[i] as DesignNode), boxOf(kids[j] as DesignNode)))
          problems.push(`${kids[i]?.id} overlaps ${kids[j]?.id}`)
    const parent = parentId ? byId.get(parentId) : undefined
    if (!parent) continue
    const p = boxOf(parent)
    for (const k of kids) {
      const b = boxOf(k)
      if (b.x < 0 || b.y < 0 || b.x + b.w > p.w || b.y + b.h > p.h)
        problems.push(`${k.id} sticks out of ${parent.id}`)
    }
  }
  return problems
}

describe('layout', () => {
  it.each(allTemplates.map((t) => [t.id, t] as const))(
    'REQ-006.3 %s is laid out: no overlapping siblings, children inside their container',
    (_id, t) => {
      expect(tidy(t.build())).toEqual([])
    },
  )
})

describe('tour data (REQ-006.4)', () => {
  it.each(allTemplates.map((t) => [t.id, t] as const))(
    'REQ-006.4 %s tour points at real nodes, with one sentence and an existing lesson each',
    (_id, t) => {
      const ids = new Set(t.build().nodes.map((n) => n.id))
      expect(t.tour.length).toBeGreaterThanOrEqual(3)
      expect(new Set(t.tour.map((s) => s.nodeId)).size).toBe(t.tour.length)
      for (const step of t.tour) {
        expect(ids.has(step.nodeId), `${t.id}: ${step.nodeId}`).toBe(true)
        // One sentence: it ends with a full stop and has no other sentence break.
        expect(step.why, step.nodeId).toMatch(/^[^.!?]+(?:[,:;][^.!?]+)*\.$/)
        expect(LESSONS.has(step.lesson.lessonId), `${t.id}: lesson ${step.lesson.lessonId}`).toBe(
          true,
        )
      }
    },
  )

  it('REQ-006.4 the HA web tour follows the path of a request: Route 53, ALB, ASG, ElastiCache, RDS', () => {
    const t = byId('ha-web')
    const design = t.build()
    const types = t.tour.map((s) => design.nodes.find((n) => n.id === s.nodeId)?.type)
    expect(types).toEqual(['route53', 'alb', 'auto-scaling-group', 'elasticache', 'rds'])
  })

  it('REQ-006.4 every tour is ordered along the traffic edges of the design', () => {
    for (const t of allTemplates) {
      const design = t.build()
      // For each pair of consecutive steps that are joined by an edge, the edge points forward.
      for (let i = 1; i < t.tour.length; i++) {
        const a = t.tour[i - 1]?.nodeId
        const b = t.tour[i]?.nodeId
        const backwards = design.edges.some(
          (e) => e.type === 'traffic' && e.source === b && e.target === a,
        )
        expect(backwards, `${t.id}: ${b} -> ${a} runs against the tour`).toBe(false)
      }
    }
  })
})

describe('suggested load and expected outcome (REQ-006.5, data side)', () => {
  it.each(allTemplates.map((t) => [t.id, t] as const))(
    'REQ-006.5 %s has a load profile within the PRD-004 bounds and an entry node',
    (_id, t) => {
      const design = t.build()
      const { load } = t
      expect(load.targetRps).toBeGreaterThanOrEqual(1)
      expect(load.targetRps).toBeLessThanOrEqual(10_000_000)
      expect(['constant', 'ramp', 'spike']).toContain(load.shape)
      expect(load.durationSeconds).toBeGreaterThan(0)
      expect(design.nodes.find((n) => n.id === load.entryNodeId)?.type).toBe('clients')
      expect(load.work.readRatio).toBeGreaterThanOrEqual(0)
      expect(load.work.readRatio).toBeLessThanOrEqual(1)
      expect(load.work.cacheHitRatio).toBeGreaterThanOrEqual(0)
      expect(load.work.cacheHitRatio).toBeLessThanOrEqual(1)
      expect(load.work.payloadKb).toBeGreaterThan(0)
      expect(load.work.cpuMs).toBeGreaterThanOrEqual(0)
      expect(load.work.dbQueries).toBeGreaterThanOrEqual(0)
      expect(load.rationale.length).toBeGreaterThan(20)
    },
  )

  it.each(allTemplates.map((t) => [t.id, t] as const))(
    'REQ-006.5 %s expected outcome names a component that exists in the design',
    (_id, t) => {
      expect(t.expected.summary.length).toBeGreaterThan(40)
      const ff = t.expected.firstFailure
      if (!ff) return
      const node = t.build().nodes.find((n) => n.id === ff.nodeId)
      expect(node?.type).toBe(ff.componentId)
      expect(ff.cause.length).toBeGreaterThan(20)
    },
  )

  it('REQ-006.5 single EC2 is expected to fail first at the EC2 instance', () => {
    expect(byId('single-ec2').expected.firstFailure).toMatchObject({
      nodeId: 'web',
      componentId: 'ec2',
    })
  })

  it('REQ-006.5 the cache hit ratio is 0 only where the design has no cache or CDN', () => {
    for (const t of allTemplates) {
      const hasCache = t
        .build()
        .nodes.some((n) => n.type === 'elasticache' || n.type === 'cloudfront')
      if (!hasCache) expect(t.load.work.cacheHitRatio, t.id).toBe(0)
    }
  })

  it('REQ-006.7 checkOutcome compares the first failure with the expected one', () => {
    const ec2 = byId('single-ec2').expected
    expect(checkOutcome(ec2, { firstFailure: { nodeId: 'web' } }).ok).toBe(true)
    const wrong = checkOutcome(ec2, { firstFailure: { nodeId: 'alb' } }, 'single-ec2')
    expect(wrong.ok).toBe(false)
    expect(wrong.problems[0]).toContain('web')
    expect(checkOutcome(ec2, { firstFailure: null }).ok).toBe(false)
    const holds = byId('static-site').expected
    expect(checkOutcome(holds, { firstFailure: null }).ok).toBe(true)
    expect(checkOutcome(holds, { firstFailure: { nodeId: 'cdn' } }).ok).toBe(false)
  })

  it('REQ-006.5 runSuggestedLoad is unavailable until the simulation engine is built', async () => {
    const run = await runSuggestedLoad(byId('single-ec2'))
    if (run.status === 'unavailable') expect(run.reason).toContain('simulation')
    else expect(run.status).toBe('ran')
  })

  it('REQ-006.5 runSuggestedLoad runs the engine with the template profile and checks the outcome', async () => {
    const t = byId('single-ec2')
    let seen: unknown
    const run = await runSuggestedLoad(t, t.build(), async () => ({
      async runLoad(_design, load) {
        seen = load
        return { firstFailure: { nodeId: 'web', cause: 'CPU' } }
      },
    }))
    expect(seen).toBe(t.load)
    expect(run).toMatchObject({ status: 'ran', check: { ok: true } })
  })
})

describe('the path between templates (REQ-006.6)', () => {
  it('REQ-006.6 chains the templates through nextTemplateId, ending without one', () => {
    const ids = allTemplates.map((t) => t.id)
    expect(allTemplates.map((t) => t.nextTemplateId)).toEqual([...ids.slice(1), undefined])
  })

  it('REQ-006.6 authors the reasons for exactly the steps of the path', () => {
    const pairs = allTemplates.flatMap((t) =>
      t.nextTemplateId ? [`${t.id}>${t.nextTemplateId}`] : [],
    )
    expect([...NEXT_STEP_PAIRS].sort()).toEqual([...pairs].sort())
  })

  it('REQ-006.6 single EC2 to HA web lists the added ALB, ASG, second AZ and RDS with reasons', () => {
    const diff = diffTemplates(byId('single-ec2'), byId('ha-web'))
    const added = new Map(diff.added.map((c) => [c.componentId, c]))
    for (const id of ['alb', 'auto-scaling-group', 'az', 'rds'])
      expect(added.has(id), id).toBe(true)
    expect(added.get('az')?.count).toBe(1)
    expect(added.get('az')?.reason).toMatch(/second Availability Zone/)
    expect(added.get('alb')?.label).toBe('Application Load Balancer')
    expect(added.get('nat-gateway')?.count).toBe(2)
    expect(diff.removed.map((c) => c.componentId)).toEqual(['ec2'])
    // The four named in the PRD come first.
    expect(diff.added.slice(0, 4).map((c) => c.componentId)).toEqual([
      'alb',
      'auto-scaling-group',
      'az',
      'rds',
    ])
  })

  it('REQ-006.6 diff counts match the designs', () => {
    for (const t of allTemplates) {
      if (!t.nextTemplateId) continue
      const next = byId(t.nextTemplateId)
      const diff = diffTemplates(t, next)
      const count = (tpl: Template, type: string) =>
        tpl.build().nodes.filter((n) => n.type === type).length
      for (const c of diff.added)
        expect(
          count(next, c.componentId) - count(t, c.componentId),
          `${t.id}: +${c.componentId}`,
        ).toBe(c.count)
      for (const c of diff.removed)
        expect(
          count(t, c.componentId) - count(next, c.componentId),
          `${t.id}: -${c.componentId}`,
        ).toBe(c.count)
      // Nothing that changed is missing from the lists.
      const types = new Set([...t.build().nodes, ...next.build().nodes].map((n) => n.type))
      const listed = new Set([...diff.added, ...diff.removed].map((c) => c.componentId))
      for (const type of types) {
        const changed = count(t, type) !== count(next, type)
        expect(listed.has(type), `${t.id}: ${type}`).toBe(changed)
      }
    }
  })

  it('REQ-006.6 every change on the path has an authored reason, not the generic one', () => {
    for (const t of allTemplates) {
      if (!t.nextTemplateId) continue
      const diff = diffTemplates(t, byId(t.nextTemplateId))
      expect(diff.summary, t.id).not.toMatch(/^How /)
      for (const c of [...diff.added, ...diff.removed]) {
        expect(c.reason.length, `${t.id}: ${c.componentId}`).toBeGreaterThan(30)
        expect(c.reason, `${t.id}: ${c.componentId}`).not.toMatch(/uses it and/)
      }
    }
  })

  it('REQ-006.6 a pair that is not a step still diffs, with a generic reason', () => {
    const diff = diffTemplates(byId('static-site'), byId('single-ec2'))
    expect(diff.added.length).toBeGreaterThan(0)
    expect(diff.added[0]?.reason).toMatch(/uses it/)
  })

  it('labels components that are not registered by prettifying the id', () => {
    expect(labelOfComponent('some-new-thing')).toBe('Some new thing')
  })
})
