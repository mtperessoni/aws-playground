import { describe, expect, it } from 'vitest'
import { designBuilder } from '@/core/design/builder'
import { explain } from '@/core/i18n'
import { evaluateChange, evaluateDesign } from '@/core/rules/engine'
import type { Rule } from '@/core/rules/types'
import { addObject } from './edit'
import { WORKLOADS_KEY } from './ids'
import rules from './rules'
import { add, blocks, ecsApp, force, forceAdd, run, scene, warns, webApp } from './testing'

const rule = (id: string): Rule => {
  const r = rules.find((x) => x.id === id)
  if (!r) throw new Error(`no rule ${id}`)
  return r
}

describe('rule catalogue', () => {
  it('has unique ids, a documentation URL (or assumed), an explanation and a lesson of this module', () => {
    const ids = rules.map((r) => r.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const r of rules) {
      expect(r.id.startsWith('wl.'), r.id).toBe(true)
      expect(r.docUrl.startsWith('https://'), r.id).toBe(true)
      expect(r.req, r.id).toMatch(/^REQ-008\.\d+$/)
      expect(r.lesson?.lessonId, r.id).toMatch(
        /^(k8s-(deployment|service|ingress|hpa|probes)|ecs-task)$/,
      )
      expect(r.title.length, r.id).toBeGreaterThan(10)
    }
  })

  it('the app as the forms build it has no findings at all', () => {
    const s = scene()
    const design = ecsApp(webApp(s.design, s.eks), s.ecs)
    expect(evaluateDesign(design, rules).map((f) => f.ruleId)).toEqual([])
  })

  it('every finding carries what, why, the doc URL and a lesson (principle 2)', () => {
    const s = scene()
    let design = webApp(s.design, s.eks)
    design = force(design, s.eks, 'services', 'svc-web', { selector: { app: 'nope' } })
    design = force(design, s.eks, 'hpas', 'hpa-web', { minReplicas: 5, maxReplicas: 2 })
    const findings = evaluateDesign(design, rules)
    expect(findings.length).toBeGreaterThan(1)
    for (const f of findings) {
      expect(explain(f.what).length).toBeGreaterThan(10)
      expect(f.why && explain(f.why).length).toBeGreaterThan(20)
      expect(f.docUrl.startsWith('https://')).toBe(true)
      expect(f.lesson).toBeDefined()
      expect(f.nodeIds).toEqual([s.eks])
    }
  })
})

describe('REQ-008.4 a Service whose selector matches no pod', () => {
  it('warns that the Service has no endpoints', () => {
    const s = scene()
    const design = force(webApp(s.design, s.eks), s.eks, 'services', 'svc-web', {
      selector: { app: 'wrong' },
    })
    const found = run(design, rule('wl.service.no-endpoints'))
    expect(found).toHaveLength(1)
    expect(found[0]?.severity).toBe('warn')
    expect(explain(found[0]?.what as never)).toContain('app=wrong')
    expect(found[0]?.lesson?.lessonId).toBe('k8s-service')
  })

  it('stays quiet when the selector matches, even through a subset of the pod labels', () => {
    const s = scene()
    const design = webApp(s.design, s.eks)
    expect(run(design, rule('wl.service.no-endpoints'))).toEqual([])
    const subset = force(design, s.eks, 'services', 'svc-web', { selector: { tier: 'frontend' } })
    expect(run(subset, rule('wl.service.no-endpoints'))).toEqual([])
  })

  it('does not select across namespaces', () => {
    const s = scene()
    const design = force(webApp(s.design, s.eks), s.eks, 'services', 'svc-web', {
      namespace: 'other',
    })
    expect(run(design, rule('wl.service.no-endpoints'))).toHaveLength(1)
  })

  it('is raised as an added warning, not a block, when a form adds that Service (evaluateChange)', () => {
    const s = scene()
    const before = webApp(s.design, s.eks)
    const r = addObject(before, s.eks, 'service', {
      name: 'broken',
      selector: { app: 'wrong' },
      ports: [{ port: 80, targetPort: 80 }],
    })
    if (!r.ok) throw new Error('refused')
    const verdict = evaluateChange(before, r.design, rules)
    expect(verdict.allowed).toBe(true)
    expect(verdict.warnings.map((f) => f.ruleId)).toEqual(['wl.service.no-endpoints'])
  })

  it('REQ-008.7 warns when the selected pods are none ready (zero replicas or failing probe)', () => {
    const s = scene()
    const design = webApp(s.design, s.eks)
    const zero = force(design, s.eks, 'deployments', 'dep-web', { replicas: 0 })
    expect(run(zero, rule('wl.service.no-ready-endpoints'))).toHaveLength(1)
    const failing = force(design, s.eks, 'deployments', 'dep-web', {
      behavior: { healthy: false, startupSeconds: 0 },
    })
    expect(run(failing, rule('wl.service.no-ready-endpoints'))).toHaveLength(1)
    expect(run(design, rule('wl.service.no-ready-endpoints'))).toEqual([])
  })
})

describe('REQ-008.5 an Ingress that routes to a Service', () => {
  it('is blocked when the Service does not exist', () => {
    const s = scene()
    const design = force(webApp(s.design, s.eks), s.eks, 'ingresses', 'ing-web', {
      rules: [
        {
          host: 'a.example.com',
          paths: [{ path: '/api', pathType: 'Prefix', serviceName: 'api', servicePort: 80 }],
        },
      ],
    })
    const found = run(design, rule('wl.ingress.missing-service'))
    expect(found).toHaveLength(1)
    expect(found[0]?.severity).toBe('block')
    expect(explain(found[0]?.what as never)).toContain('"api"')
  })

  it('is allowed when the Service exists in the same namespace, blocked from another namespace', () => {
    const s = scene()
    const design = webApp(s.design, s.eks)
    expect(run(design, rule('wl.ingress.missing-service'))).toEqual([])
    const moved = force(design, s.eks, 'ingresses', 'ing-web', { namespace: 'other' })
    expect(blocks(run(moved, rule('wl.ingress.missing-service')))).toHaveLength(1)
  })

  it('warns when the backend port is not a Service port', () => {
    const s = scene()
    const design = force(webApp(s.design, s.eks), s.eks, 'ingresses', 'ing-web', {
      rules: [
        { paths: [{ path: '/', pathType: 'Prefix', serviceName: 'web', servicePort: 9999 }] },
      ],
    })
    expect(warns(run(design, rule('wl.ingress.port-mismatch')))).toHaveLength(1)
    expect(run(webApp(s.design, s.eks), rule('wl.ingress.port-mismatch'))).toEqual([])
  })

  it('an Ingress with no rule, a bad host or a path without a slash is blocked', () => {
    const s = scene()
    const base = webApp(s.design, s.eks)
    for (const patch of [
      { rules: [] },
      {
        rules: [
          {
            host: 'Not A Host',
            paths: [{ path: '/', pathType: 'Prefix', serviceName: 'web', servicePort: 80 }],
          },
        ],
      },
      {
        rules: [
          { paths: [{ path: 'api', pathType: 'Prefix', serviceName: 'web', servicePort: 80 }] },
        ],
      },
    ])
      expect(
        blocks(run(force(base, s.eks, 'ingresses', 'ing-web', patch), rule('wl.ingress.spec'))),
      ).toHaveLength(1)
  })
})

describe('REQ-008.6 a HorizontalPodAutoscaler', () => {
  it('is blocked when its target Deployment is missing', () => {
    const s = scene()
    const design = force(webApp(s.design, s.eks), s.eks, 'hpas', 'hpa-web', {
      targetDeployment: 'ghost',
    })
    const found = run(design, rule('wl.hpa.target-missing'))
    expect(found).toHaveLength(1)
    expect(found[0]?.severity).toBe('block')
    expect(run(webApp(s.design, s.eks), rule('wl.hpa.target-missing'))).toEqual([])
  })

  it('is blocked when min replicas exceed max replicas, allowed when equal', () => {
    const s = scene()
    const design = webApp(s.design, s.eks)
    const bad = force(design, s.eks, 'hpas', 'hpa-web', { minReplicas: 6, maxReplicas: 5 })
    expect(blocks(run(bad, rule('wl.hpa.min-max')))).toHaveLength(1)
    const equal = force(design, s.eks, 'hpas', 'hpa-web', { minReplicas: 4, maxReplicas: 4 })
    expect(run(equal, rule('wl.hpa.min-max'))).toEqual([])
  })

  it('the form refuses min > max before it is stored', () => {
    const s = scene()
    const r = addObject(webApp(s.design, s.eks), s.eks, 'hpa', {
      name: 'x',
      targetDeployment: 'web',
      minReplicas: 6,
      maxReplicas: 5,
    })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.issues.map((i) => i.code)).toContain('hpa-min-max')
  })

  it('a zero or negative bound and an absurd target are blocked by the spec rule', () => {
    const s = scene()
    const d = force(webApp(s.design, s.eks), s.eks, 'hpas', 'hpa-web', {
      minReplicas: 0,
      cpuTargetPercent: 0,
    })
    expect(blocks(run(d, rule('wl.hpa.spec'))).length).toBe(2)
  })
})

describe('REQ-008.7 probes', () => {
  const live = {
    kind: 'http',
    path: '/healthz',
    port: 8080,
    initialDelaySeconds: 0,
    periodSeconds: 10,
    timeoutSeconds: 1,
    successThreshold: 1,
    failureThreshold: 3,
  }

  it('a liveness probe with successThreshold above 1 is blocked', () => {
    const s = scene()
    const d = force(webApp(s.design, s.eks), s.eks, 'deployments', 'dep-web', {
      livenessProbe: { ...live, successThreshold: 2 },
    })
    expect(blocks(run(d, rule('wl.probe.invalid')))).toHaveLength(1)
  })

  it('a readiness probe may need several successes', () => {
    const s = scene()
    const d = force(webApp(s.design, s.eks), s.eks, 'deployments', 'dep-web', {
      readinessProbe: { ...live, successThreshold: 2 },
    })
    expect(run(d, rule('wl.probe.invalid'))).toEqual([])
  })

  it('zero periods and a path without a slash are blocked', () => {
    const s = scene()
    const base = webApp(s.design, s.eks)
    for (const patch of [
      { periodSeconds: 0 },
      { timeoutSeconds: 0 },
      { failureThreshold: 0 },
      { path: 'x' },
      { initialDelaySeconds: -1 },
    ])
      expect(
        blocks(
          run(
            force(base, s.eks, 'deployments', 'dep-web', { readinessProbe: { ...live, ...patch } }),
            rule('wl.probe.invalid'),
          ),
        ),
      ).toHaveLength(1)
  })

  it('warns when a probe checks a port the container does not declare', () => {
    const s = scene()
    const d = force(webApp(s.design, s.eks), s.eks, 'deployments', 'dep-web', {
      readinessProbe: { ...live, port: 9090 },
    })
    expect(warns(run(d, rule('wl.probe.port-undeclared')))).toHaveLength(1)
    expect(run(webApp(s.design, s.eks), rule('wl.probe.port-undeclared'))).toEqual([])
  })

  it('warns when the liveness probe gives up before the app has started', () => {
    const s = scene()
    const base = webApp(s.design, s.eks)
    const slow = force(base, s.eks, 'deployments', 'dep-web', {
      livenessProbe: { ...live, initialDelaySeconds: 0, failureThreshold: 3, periodSeconds: 5 },
      behavior: { startupSeconds: 60, healthy: true },
    })
    expect(warns(run(slow, rule('wl.probe.liveness-kills-startup')))).toHaveLength(1)
    const patient = force(slow, s.eks, 'deployments', 'dep-web', {
      livenessProbe: { ...live, initialDelaySeconds: 60 },
    })
    expect(run(patient, rule('wl.probe.liveness-kills-startup'))).toEqual([])
  })

  it('warns about a Deployment behind a Service that has no readiness probe', () => {
    const s = scene()
    const base = webApp(s.design, s.eks)
    const none = force(base, s.eks, 'deployments', 'dep-web', { readinessProbe: undefined })
    expect(warns(run(none, rule('wl.probe.no-readiness')))).toHaveLength(1)
    expect(run(base, rule('wl.probe.no-readiness'))).toEqual([])
  })
})

describe('REQ-008.2 Deployment validity', () => {
  const cases: [string, Record<string, unknown>][] = [
    ['a name in capitals', { name: 'Web' }],
    ['a name starting with a digit', { name: '1web' }],
    ['a name over 63 characters', { name: `a${'b'.repeat(63)}` }],
    ['no image', { image: ' ' }],
    ['no labels', { labels: {} }],
    ['a label value with a space', { labels: { app: 'my web' } }],
    ['a label key with two slashes', { labels: { 'a/b/c': 'x' } }],
    ['negative replicas', { replicas: -1 }],
    ['a port above 65535', { ports: [{ containerPort: 70000, protocol: 'TCP' }] }],
    [
      'the same port twice',
      {
        ports: [
          { containerPort: 80, protocol: 'TCP' },
          { containerPort: 80, protocol: 'TCP' },
        ],
      },
    ],
    ['a zero CPU request', { resources: { requests: { cpuMillis: 0, memoryMiB: 1 }, limits: {} } }],
  ]
  it.each(cases)('blocks %s', (_name, patch) => {
    const s = scene()
    const d = force(webApp(s.design, s.eks), s.eks, 'deployments', 'dep-web', patch)
    expect(blocks(run(d, rule('wl.deployment.spec'))).length).toBeGreaterThanOrEqual(1)
  })

  it('a limit below its request is blocked, a limit equal to the request is fine', () => {
    const s = scene()
    const base = webApp(s.design, s.eks)
    const bad = force(base, s.eks, 'deployments', 'dep-web', {
      resources: {
        requests: { cpuMillis: 500, memoryMiB: 256 },
        limits: { cpuMillis: 250, memoryMiB: 128 },
      },
    })
    expect(blocks(run(bad, rule('wl.deployment.limit-below-request')))).toHaveLength(2)
    const equal = force(base, s.eks, 'deployments', 'dep-web', {
      resources: {
        requests: { cpuMillis: 500, memoryMiB: 256 },
        limits: { cpuMillis: 500, memoryMiB: 256 },
      },
    })
    expect(run(equal, rule('wl.deployment.limit-below-request'))).toEqual([])
  })

  it('accepts a prefixed label key and an empty label value', () => {
    const s = scene()
    const d = force(webApp(s.design, s.eks), s.eks, 'deployments', 'dep-web', {
      labels: { 'app.kubernetes.io/name': 'web', canary: '' },
    })
    expect(run(d, rule('wl.deployment.spec'))).toEqual([])
  })

  it('two Deployments with one name in one namespace are blocked', () => {
    const s = scene()
    const base = webApp(s.design, s.eks)
    const dup = forceAdd(base, s.eks, 'deployments', {
      ...(JSON.parse(
        JSON.stringify(
          (
            base.extensions[WORKLOADS_KEY] as {
              clusters: Record<string, { deployments: object[] }>
            }
          ).clusters[s.eks]?.deployments[0],
        ),
      ) as object),
      id: 'dep-copy',
    })
    expect(blocks(run(dup, rule('wl.name.duplicate')))).toHaveLength(1)
  })

  it('an object in a namespace the cluster does not have is blocked', () => {
    const s = scene()
    const d = force(webApp(s.design, s.eks), s.eks, 'deployments', 'dep-web', {
      namespace: 'ghost',
    })
    expect(blocks(run(d, rule('wl.namespace.missing')))).toHaveLength(1)
  })
})

describe('REQ-008.3 Service validity', () => {
  it.each([
    [
      'a ClusterIP with a nodePort',
      {
        type: 'ClusterIP',
        ports: [{ name: 'a', port: 80, targetPort: 80, protocol: 'TCP', nodePort: 30080 }],
      },
    ],
    [
      'a NodePort outside 30000-32767',
      {
        type: 'NodePort',
        ports: [{ name: 'a', port: 80, targetPort: 80, protocol: 'TCP', nodePort: 80 }],
      },
    ],
    [
      'several unnamed ports',
      {
        ports: [
          { port: 80, targetPort: 80, protocol: 'TCP' },
          { port: 81, targetPort: 81, protocol: 'TCP' },
        ],
      },
    ],
    ['no ports', { ports: [] }],
    ['a target port of 0', { ports: [{ port: 80, targetPort: 0, protocol: 'TCP' }] }],
  ])('blocks %s', (_n, patch) => {
    const s = scene()
    const d = force(webApp(s.design, s.eks), s.eks, 'services', 'svc-web', patch)
    expect(blocks(run(d, rule('wl.service.spec'))).length).toBeGreaterThanOrEqual(1)
  })

  it('accepts a NodePort in range and a LoadBalancer', () => {
    const s = scene()
    const base = webApp(s.design, s.eks)
    const np = force(base, s.eks, 'services', 'svc-web', {
      type: 'NodePort',
      ports: [{ name: 'http', port: 80, targetPort: 8080, protocol: 'TCP', nodePort: 30080 }],
    })
    expect(run(np, rule('wl.service.spec'))).toEqual([])
    const lb = force(base, s.eks, 'services', 'svc-web', { type: 'LoadBalancer' })
    expect(run(lb, rule('wl.service.spec'))).toEqual([])
  })
})

describe('REQ-008.1 where workloads may live', () => {
  it('Kubernetes objects on an ECS cluster node, and ECS objects on an EKS node, are blocked', () => {
    const s = scene()
    const wrongK8s = webApp(s.design, s.ecs)
    expect(blocks(run(wrongK8s, rule('wl.cluster.kind'))).map((f) => f.nodeIds)).toEqual([[s.ecs]])
    const wrongEcs = ecsApp(s.design, s.eks)
    expect(blocks(run(wrongEcs, rule('wl.cluster.kind')))).toHaveLength(1)
    const right = ecsApp(webApp(s.design, s.eks), s.ecs)
    expect(run(right, rule('wl.cluster.kind'))).toEqual([])
  })

  it('workloads left behind by a deleted cluster node are a warning, not a crash', () => {
    const s = scene()
    const design = webApp(s.design, s.eks)
    const gone = { ...design, nodes: design.nodes.filter((n) => n.id !== s.eks) }
    const found = run(gone, rule('wl.cluster.missing'))
    expect(found).toHaveLength(1)
    expect(found[0]?.severity).toBe('warn')
    expect(evaluateDesign(gone, rules).every((f) => f.nodeIds.length === 0)).toBe(true)
  })

  it('unreadable saved workloads are reported, not thrown', () => {
    const b = designBuilder('x')
    const design = { ...b.build(), extensions: { [WORKLOADS_KEY]: { version: 99, clusters: {} } } }
    const found = run(design, rule('wl.data.unreadable'))
    expect(found).toHaveLength(1)
    expect(() => evaluateDesign(design, rules)).not.toThrow()
  })
})

describe('REQ-008.9 ECS rules', () => {
  it('a Fargate size that AWS does not sell is blocked, a valid one is allowed', () => {
    const s = scene()
    const base = ecsApp(s.design, s.ecs)
    const bad = force(base, s.ecs, 'taskDefinitions', 'td-api', { cpu: 256, memory: 4096 })
    expect(blocks(run(bad, rule('wl.ecs.fargate-size')))).toHaveLength(1)
    const odd = force(base, s.ecs, 'taskDefinitions', 'td-api', { cpu: 300, memory: 512 })
    expect(blocks(run(odd, rule('wl.ecs.fargate-size')))).toHaveLength(1)
    expect(run(base, rule('wl.ecs.fargate-size'))).toEqual([])
    const ec2 = force(base, s.ecs, 'taskDefinitions', 'td-api', {
      compatibility: 'EC2',
      cpu: 300,
      memory: 700,
    })
    expect(run(ec2, rule('wl.ecs.fargate-size'))).toEqual([])
  })

  it('Fargate with bridge networking is blocked; EC2 with bridge is allowed', () => {
    const s = scene()
    const base = ecsApp(s.design, s.ecs)
    const bad = force(base, s.ecs, 'taskDefinitions', 'td-api', { networkMode: 'bridge' })
    expect(blocks(run(bad, rule('wl.ecs.fargate-network-mode')))).toHaveLength(1)
    const ec2 = force(base, s.ecs, 'taskDefinitions', 'td-api', {
      networkMode: 'bridge',
      compatibility: 'EC2',
    })
    expect(run(ec2, rule('wl.ecs.fargate-network-mode'))).toEqual([])
  })

  it('a service must name an existing task definition and a launch type that definition allows', () => {
    const s = scene()
    const base = ecsApp(s.design, s.ecs)
    const missing = force(base, s.ecs, 'ecsServices', 'ecs-api', { taskDefinitionId: 'nope' })
    expect(blocks(run(missing, rule('wl.ecs.service-task-missing')))).toHaveLength(1)
    const mismatch = force(base, s.ecs, 'ecsServices', 'ecs-api', { launchType: 'EC2' })
    expect(blocks(run(mismatch, rule('wl.ecs.launch-type-mismatch')))).toHaveLength(1)
    expect(run(base, rule('wl.ecs.launch-type-mismatch'))).toEqual([])
    expect(run(missing, rule('wl.ecs.launch-type-mismatch'))).toEqual([])
  })

  it('bad names, ports and counts are blocked', () => {
    const s = scene()
    const base = ecsApp(s.design, s.ecs)
    expect(
      blocks(
        run(
          force(base, s.ecs, 'taskDefinitions', 'td-api', { family: 'has space' }),
          rule('wl.ecs.task-spec'),
        ),
      ),
    ).toHaveLength(1)
    expect(
      blocks(
        run(
          force(base, s.ecs, 'taskDefinitions', 'td-api', { containerPort: 0 }),
          rule('wl.ecs.task-spec'),
        ),
      ),
    ).toHaveLength(1)
    expect(
      blocks(
        run(
          force(base, s.ecs, 'ecsServices', 'ecs-api', { desiredCount: -1 }),
          rule('wl.ecs.service-spec'),
        ),
      ),
    ).toHaveLength(1)
    expect(
      run(
        add(base, s.ecs, 'ecsService', {
          name: 'zero',
          taskDefinitionId: 'td-api',
          desiredCount: 0,
        }),
        rule('wl.ecs.service-spec'),
      ),
    ).toEqual([])
  })
})
