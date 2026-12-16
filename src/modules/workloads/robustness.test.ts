import { beforeEach, describe, expect, it } from 'vitest'
import { useDesignStore } from '@/core/store/designStore'
import {
  addNamespace,
  addObject,
  asRecipe,
  checkObject,
  removeCluster,
  removeNamespace,
  removeNamespaceChecked,
  removeObject,
  removeObjectChecked,
  updateObject,
} from './edit'
import { WORKLOADS_KEY } from './ids'
import { ingressManifest, manifestText } from './manifests'
import { clusterWorkloads, IngressSchema, readWorkloadsSafe } from './model'
import workloadRules from './rules'
import { add, forceAdd, run, scene, schemaErrors, webApp } from './testing'
import { ingressIssues } from './validate'

const dep = { name: 'web', image: 'nginx', labels: { app: 'web' } }

describe('REQ-008.5 an Ingress rule needs at least one path', () => {
  const rule = (
    paths: { path: string; pathType?: 'Prefix'; serviceName: string; servicePort: number }[],
  ) => ({ host: 'a.example.com', paths })

  it('validation names the rule without paths, not only an Ingress without any path', () => {
    const i = IngressSchema.parse({
      id: 'i',
      name: 'web',
      rules: [
        rule([{ path: '/', serviceName: 'web', servicePort: 80 }]),
        { host: 'empty.example.com', paths: [] },
      ],
    })
    expect(ingressIssues(i).map((x) => x.code)).toEqual(['ingress-rule-no-paths'])
  })

  it('the form refuses it and the rule blocks a saved one', () => {
    const s = scene()
    const base = webApp(s.design, s.eks)
    const input = {
      name: 'x',
      rules: [
        rule([{ path: '/', pathType: 'Prefix' as const, serviceName: 'web', servicePort: 80 }]),
        { host: 'empty.example.com', paths: [] },
      ],
    }
    expect(checkObject(base, s.eks, 'ingress', input).map((i) => i.code)).toContain(
      'ingress-rule-no-paths',
    )
    expect(addObject(base, s.eks, 'ingress', input).ok).toBe(false)
    const saved = forceAdd(base, s.eks, 'ingresses', { id: 'i2', ...input, name: 'saved' })
    const found = run(saved, workloadRules.find((r) => r.id === 'wl.ingress.spec') as never)
    expect(found.filter((f) => f.severity === 'block')).toHaveLength(1)
  })

  it('the manifest omits rules without paths and still validates against the 1.37 schema', () => {
    const i = IngressSchema.parse({
      id: 'i',
      name: 'web',
      rules: [
        rule([{ path: '/', serviceName: 'web', servicePort: 80 }]),
        { host: 'empty.example.com', paths: [] },
      ],
    })
    const m = ingressManifest(i)
    expect((m.spec as { rules: unknown[] }).rules).toHaveLength(1)
    expect(schemaErrors(m)).toEqual([])
    // The schema check flags the old output (a rule with an empty path list).
    const old = {
      ...m,
      spec: { ...(m.spec as object), rules: [{ host: 'x.example.com', http: { paths: [] } }] },
    }
    expect(schemaErrors(old)).toEqual(['/spec/rules/0/http/paths must have at least 1 item'])
    expect(manifestText('ingress', i).text).not.toContain('empty.example.com')
  })
})

describe('REQ-008.1 no-op edits return the same design (no undo step, not dirty)', () => {
  it('adding an existing namespace, removing a missing one, removing a missing object', () => {
    const s = scene()
    const design = webApp(s.design, s.eks)
    const again = addNamespace(design, s.eks, 'default')
    expect(again.ok && again.design === design).toBe(true)
    expect(removeNamespace(design, s.eks, 'ghost')).toBe(design)
    expect(removeObject(design, s.eks, 'deployment', 'nope')).toBe(design)
    expect(removeCluster(design, 'no-such-cluster')).toBe(design)
    const same = updateObject(design, s.eks, 'deployment', 'dep-web', { replicas: 3 })
    expect(same.ok && same.design === design).toBe(true)
  })

  it('the store records nothing and stays clean for a no-op', () => {
    const s = scene()
    useDesignStore.getState().load(webApp(s.design, s.eks))
    const before = useDesignStore.getState().design
    useDesignStore.getState().commit(asRecipe((d) => addNamespace(d, s.eks, 'default')))
    useDesignStore.getState().commit(asRecipe((d) => removeObject(d, s.eks, 'service', 'nope')))
    expect(useDesignStore.getState().design).toBe(before)
    expect(useDesignStore.getState().dirty).toBe(false)
    useDesignStore.getState().commit(asRecipe((d) => addNamespace(d, s.eks, 'shop')))
    expect(useDesignStore.getState().dirty).toBe(true)
  })
})

describe('REQ-008.1 editing never throws on corrupt stored data', () => {
  const corrupt = (design: ReturnType<typeof scene>['design'], value: unknown) =>
    ({ ...design, extensions: { ...design.extensions, [WORKLOADS_KEY]: value } }) as typeof design

  beforeEach(() => {
    useDesignStore.getState().load(scene().design)
  })

  it('a corrupt cluster entry is replaced by an empty one; other clusters and unknown keys survive', () => {
    const s = scene()
    const good = webApp(s.design, s.eks)
    const raw = good.extensions[WORKLOADS_KEY] as { clusters: Record<string, unknown> }
    const broken = corrupt(good, {
      ...raw,
      future: { keep: 1 },
      clusters: { ...raw.clusters, [s.ecs]: { deployments: 'nonsense' } },
    })
    expect(readWorkloadsSafe(broken).clusters[s.eks]?.deployments).toHaveLength(1)
    const r = addNamespace(broken, s.ecs, 'shop')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const out = r.design.extensions[WORKLOADS_KEY] as Record<string, unknown>
    expect(out.future).toEqual({ keep: 1 })
    expect(clusterWorkloads(r.design, s.ecs).namespaces).toEqual(['default', 'shop'])
    expect(clusterWorkloads(r.design, s.eks).deployments).toHaveLength(1)
  })

  it('a corrupt clusters value is edited as empty, inside commit, without throwing', () => {
    const s = scene()
    useDesignStore.getState().load(corrupt(s.design, { version: 1, clusters: 7 }))
    expect(() =>
      useDesignStore.getState().commit(asRecipe((d) => addNamespace(d, s.eks, 'shop'))),
    ).not.toThrow()
    expect(clusterWorkloads(useDesignStore.getState().design, s.eks).namespaces).toEqual([
      'default',
      'shop',
    ])
    expect(() =>
      useDesignStore.getState().commit(asRecipe((d) => removeNamespace(d, s.eks, 'shop'))),
    ).not.toThrow()
  })

  it('data of a newer version or of the wrong type is left untouched: edits refuse or do nothing', () => {
    const s = scene()
    for (const value of [{ version: 99, clusters: {} }, 'text', [1, 2]]) {
      const design = corrupt(s.design, value)
      expect(addObject(design, s.eks, 'deployment', dep).ok).toBe(false)
      expect(addNamespace(design, s.eks, 'shop').ok).toBe(false)
      expect(updateObject(design, s.eks, 'deployment', 'x', {}).ok).toBe(false)
      expect(removeObject(design, s.eks, 'deployment', 'x')).toBe(design)
      expect(removeNamespace(design, s.eks, 'shop')).toBe(design)
      expect(removeCluster(design, s.eks)).toBe(design)
      expect(checkObject(design, s.eks, 'deployment', dep).length).toBeGreaterThan(0)
      useDesignStore.getState().load(design)
      expect(() =>
        useDesignStore.getState().commit(asRecipe((d) => addObject(d, s.eks, 'deployment', dep))),
      ).not.toThrow()
      expect(useDesignStore.getState().design.extensions[WORKLOADS_KEY]).toEqual(value)
    }
  })
})

describe('REQ-008.5 removing what others depend on reports what breaks', () => {
  it('deleting a Service an Ingress routes to introduces the blocking finding, before commit', () => {
    const s = scene()
    const design = webApp(s.design, s.eks)
    const r = removeObjectChecked(design, s.eks, 'service', 'svc-web')
    expect(clusterWorkloads(r.design, s.eks).services).toEqual([])
    expect(r.introduces.map((f) => f.ruleId)).toEqual(['wl.ingress.missing-service'])
    expect(r.introduces[0]?.severity).toBe('block')
    // The Deployment now has no Service in front of it, and nothing warns about that: no extra finding.
    expect(r.warnings.map((f) => f.ruleId)).toEqual([])
  })

  it('deleting a Deployment introduces the HPA block and the Service no-endpoints warning', () => {
    const s = scene()
    const r = removeObjectChecked(webApp(s.design, s.eks), s.eks, 'deployment', 'dep-web')
    expect(r.introduces.map((f) => f.ruleId)).toEqual(['wl.hpa.target-missing'])
    expect(r.warnings.map((f) => f.ruleId)).toEqual(['wl.service.no-endpoints'])
  })

  it('removing something nothing depends on, or nothing at all, introduces nothing', () => {
    const s = scene()
    const design = webApp(s.design, s.eks)
    expect(removeObjectChecked(design, s.eks, 'hpa', 'hpa-web').introduces).toEqual([])
    expect(removeObjectChecked(design, s.eks, 'hpa', 'ghost')).toMatchObject({
      design,
      introduces: [],
    })
  })

  it('removing a namespace removes its objects together, so it introduces nothing; default is kept', () => {
    const s = scene()
    let design = add(s.design, s.eks, 'deployment', { ...dep, namespace: 'shop' })
    design = add(design, s.eks, 'hpa', { name: 'h', namespace: 'shop', targetDeployment: 'web' })
    const r = removeNamespaceChecked(design, s.eks, 'shop')
    expect(clusterWorkloads(r.design, s.eks).namespaces).toEqual(['default'])
    expect(r.design).not.toBe(design)
    expect(r.introduces).toEqual([])
    expect(removeNamespaceChecked(design, s.eks, 'default').design).toBe(design)
  })
})
