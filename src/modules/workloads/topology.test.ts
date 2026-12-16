import { describe, expect, it } from 'vitest'
import { addObject } from './edit'
import { clusterWorkloads } from './model'
import { add, scene, webApp } from './testing'
import {
  backendsOf,
  endpointsOf,
  matchingDeployments,
  podsOf,
  readiness,
  readyPods,
  selectorChoices,
  selectorMatches,
  targetOf,
} from './topology'

function setup() {
  const s = scene()
  const design = webApp(s.design, s.eks)
  const cluster = clusterWorkloads(design, s.eks)
  return {
    ...s,
    design,
    cluster,
    dep: cluster.deployments[0] as NonNullable<(typeof cluster.deployments)[0]>,
    svc: cluster.services[0] as NonNullable<(typeof cluster.services)[0]>,
  }
}

describe('REQ-008.2 pods drawn equal replicas', () => {
  it('one pod per replica, named after the Deployment, stable between calls', () => {
    const { design, dep } = setup()
    const pods = podsOf(design, dep)
    expect(pods).toHaveLength(3)
    expect(new Set(pods.map((p) => p.name)).size).toBe(3)
    for (const p of pods) expect(p.name.startsWith('web-')).toBe(true)
    expect(podsOf(design, dep).map((p) => p.name)).toEqual(pods.map((p) => p.name))
    expect(pods[0]).toMatchObject({
      deploymentId: dep.id,
      namespace: 'default',
      labels: dep.labels,
    })
  })

  it('follows the stored object, so a stale copy of the form cannot disagree with the canvas', () => {
    const { design, dep } = setup()
    expect(podsOf(design, { ...dep, replicas: 9 })).toHaveLength(3)
  })

  it('zero replicas draw no pods', () => {
    const s = scene()
    const design = add(s.design, s.eks, 'deployment', {
      id: 'd0',
      name: 'idle',
      image: 'x',
      replicas: 0,
      labels: { app: 'idle' },
    })
    const d = clusterWorkloads(design, s.eks).deployments[0]
    expect(d && podsOf(design, d)).toEqual([])
  })
})

describe('REQ-008.3 selecting pods', () => {
  it('a selector matches labels that contain every pair', () => {
    expect(selectorMatches({ app: 'web' }, { app: 'web', tier: 'frontend' })).toBe(true)
    expect(selectorMatches({ app: 'web', tier: 'backend' }, { app: 'web', tier: 'frontend' })).toBe(
      false,
    )
    expect(selectorMatches({ app: 'other' }, { app: 'web' })).toBe(false)
    expect(selectorMatches({}, { app: 'web' })).toBe(false)
  })

  it('offers the labels of the existing Deployments as selector choices', () => {
    const { cluster } = setup()
    expect(selectorChoices(cluster, 'default')).toEqual([
      { key: 'app', value: 'web', deployments: ['web'] },
      { key: 'tier', value: 'frontend', deployments: ['web'] },
    ])
    expect(selectorChoices(cluster, 'other')).toEqual([])
  })

  it('endpointsOf lists the pods of the matching Deployments and no others', () => {
    const { design, svc, dep } = setup()
    const e = endpointsOf(design, svc)
    expect(e.deployments.map((d) => d.id)).toEqual([dep.id])
    expect(e.pods).toHaveLength(3)
    expect(e.ready).toHaveLength(3)
    expect(e.notReady).toHaveLength(0)
  })

  it('REQ-008.4 a selector that matches nothing has no endpoints', () => {
    const s = scene()
    const design = add(webApp(s.design, s.eks), s.eks, 'service', {
      id: 'svc-wrong',
      name: 'wrong',
      selector: { app: 'wrong' },
      ports: [{ port: 80, targetPort: 8080 }],
    })
    const svc = clusterWorkloads(design, s.eks).services.find((x) => x.id === 'svc-wrong')
    expect(svc && endpointsOf(design, svc).pods).toEqual([])
    expect(svc && matchingDeployments(clusterWorkloads(design, s.eks), svc)).toEqual([])
  })

  it('a Service only selects pods of its own namespace', () => {
    const s = scene()
    let design = add(s.design, s.eks, 'deployment', {
      id: 'd-shop',
      name: 'web',
      namespace: 'shop',
      image: 'x',
      labels: { app: 'web' },
    })
    design = add(design, s.eks, 'service', {
      id: 's-default',
      name: 'web',
      selector: { app: 'web' },
      ports: [{ port: 80, targetPort: 80 }],
    })
    const svc = clusterWorkloads(design, s.eks).services[0]
    expect(svc && endpointsOf(design, svc).pods).toEqual([])
  })

  it('an Ingress resolves its backends and an HPA its target', () => {
    const { cluster } = setup()
    const ing = cluster.ingresses[0]
    const backends = ing ? backendsOf(cluster, ing) : []
    expect(backends).toHaveLength(1)
    expect(backends[0]).toMatchObject({ host: 'shop.example.com', path: '/', serviceName: 'web' })
    expect(backends[0]?.service?.id).toBe('svc-web')
    const hpa = cluster.hpas[0]
    expect(hpa && targetOf(cluster, hpa)?.id).toBe('dep-web')
  })
})

describe('REQ-008.7 only ready pods receive traffic', () => {
  const base = { id: 'd', name: 'app', image: 'x', replicas: 3, labels: { app: 'app' } }
  const probe = {
    kind: 'http' as const,
    path: '/ready',
    port: 80,
    initialDelaySeconds: 5,
    periodSeconds: 10,
    timeoutSeconds: 1,
    successThreshold: 1,
    failureThreshold: 3,
  }

  function dep(extra: Record<string, unknown>) {
    const s = scene()
    const r = addObject(s.design, s.eks, 'deployment', {
      ...base,
      ports: [{ containerPort: 80 }],
      ...extra,
    })
    if (!r.ok) throw new Error(r.issues.map((i) => i.detail).join())
    const d = clusterWorkloads(r.design, s.eks).deployments[0]
    if (!d) throw new Error('no deployment')
    return { design: r.design, d, eks: s.eks }
  }

  it('a pod that is not ready receives 0 requests: an unhealthy app behind a readiness probe', () => {
    const { design, d } = dep({ readinessProbe: probe, behavior: { healthy: false } })
    const pods = podsOf(design, d)
    expect(pods).toHaveLength(3)
    expect(pods.every((p) => !p.ready)).toBe(true)
    expect(pods[0]?.reason).toBe('readiness-probe-failing')
    expect(readyPods(design, d)).toHaveLength(0)
  })

  it('without a readiness probe a pod is ready at once, even when the app is broken', () => {
    const { design, d } = dep({ behavior: { healthy: false } })
    const [pod] = podsOf(design, d)
    expect(pod).toMatchObject({ ready: true, serving: false })
  })

  it('a slow app turns ready at the first probe after it has started', () => {
    const { design, d } = dep({ readinessProbe: probe, behavior: { startupSeconds: 12 } })
    // first probe at 5 s, then every 10 s: 5, 15 -> ready at 15 s
    expect(readiness(d).readyAtSeconds).toBe(15)
    expect(readyPods(design, d, { ageSeconds: 14 })).toHaveLength(0)
    expect(podsOf(design, d, { ageSeconds: 14 })[0]?.reason).toBe('starting')
    expect(readyPods(design, d, { ageSeconds: 15 })).toHaveLength(3)
    expect(readyPods(design, d)).toHaveLength(3)
  })

  it('successThreshold delays readiness by further probe periods', () => {
    const { d } = dep({ readinessProbe: { ...probe, successThreshold: 3 } })
    expect(readiness(d).readyAtSeconds).toBe(5 + 2 * 10)
  })

  it('a liveness probe that gives up before the app starts ends in a restart loop: never ready', () => {
    const { design, d } = dep({
      readinessProbe: probe,
      livenessProbe: {
        ...probe,
        path: '/healthz',
        initialDelaySeconds: 0,
        failureThreshold: 2,
        periodSeconds: 5,
      },
      behavior: { startupSeconds: 30 },
    })
    const [pod] = podsOf(design, d)
    expect(pod).toMatchObject({
      phase: 'CrashLoopBackOff',
      ready: false,
      serving: false,
      reason: 'restart-loop',
    })
    expect(readyPods(design, d)).toHaveLength(0)
  })

  it('endpointsOf keeps not-ready pods out of the ready list', () => {
    const s = scene()
    let design = add(s.design, s.eks, 'deployment', {
      ...base,
      ports: [{ containerPort: 80 }],
      readinessProbe: probe,
      behavior: { healthy: false },
    })
    design = add(design, s.eks, 'service', {
      id: 's',
      name: 'app',
      selector: { app: 'app' },
      ports: [{ port: 80, targetPort: 80 }],
    })
    const svc = clusterWorkloads(design, s.eks).services[0]
    const e = svc ? endpointsOf(design, svc) : undefined
    expect(e?.pods).toHaveLength(3)
    expect(e?.ready).toHaveLength(0)
    expect(e?.notReady).toHaveLength(3)
  })
})
