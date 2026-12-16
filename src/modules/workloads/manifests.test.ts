import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { KUBERNETES_SCHEMA_VERSION, KUBERNETES_VERSION } from './ids'
import {
  clusterManifests,
  clusterYaml,
  deploymentManifest,
  ecsServiceJson,
  hpaManifest,
  ingressManifest,
  manifestText,
  serviceManifest,
  taskDefinitionJson,
  toYaml,
} from './manifests'
import {
  clusterWorkloads,
  DeploymentSchema,
  EcsServiceSchema,
  EcsTaskDefinitionSchema,
  HpaSchema,
  IngressSchema,
  ServiceSchema,
} from './model'
import {
  add,
  ECS_SERVICE_JSON,
  ecsApp,
  scene,
  schemaErrors,
  TASK_DEFINITION_JSON,
  webApp,
} from './testing'
import {
  blockingIssues,
  deploymentIssues,
  ecsServiceIssues,
  FARGATE_SIZES,
  hpaIssues,
  ingressIssues,
  serviceIssues,
  taskDefinitionIssues,
} from './validate'

function fixture() {
  const s = scene()
  const design = ecsApp(webApp(s.design, s.eks), s.ecs)
  return {
    ...s,
    design,
    k8s: clusterWorkloads(design, s.eks),
    ecsCluster: clusterWorkloads(design, s.ecs),
  }
}

describe('target version', () => {
  it('REQ-008.8 targets Kubernetes 1.37 and pins the API versions of that release', () => {
    expect(KUBERNETES_VERSION).toBe('1.37')
    expect(KUBERNETES_SCHEMA_VERSION.startsWith(`${KUBERNETES_VERSION}.`)).toBe(true)
    const { k8s } = fixture()
    const apis = clusterManifests(k8s).map((m) => `${m.kind}:${m.apiVersion}`)
    expect(apis).toEqual([
      'Deployment:apps/v1',
      'Service:v1',
      'Ingress:networking.k8s.io/v1',
      'HorizontalPodAutoscaler:autoscaling/v2',
    ])
  })
})

describe('REQ-008.8 generated YAML is valid against the Kubernetes 1.37 JSON schemas', () => {
  const { k8s } = fixture()

  it.each([
    ['Deployment', deploymentManifest(k8s.deployments[0] as never)],
    ['Service', serviceManifest(k8s.services[0] as never)],
    ['Ingress', ingressManifest(k8s.ingresses[0] as never)],
    ['HorizontalPodAutoscaler', hpaManifest(k8s.hpas[0] as never)],
  ])('%s', (_kind, manifest) => {
    expect(schemaErrors(manifest)).toEqual([])
    // What kubectl reads is the parsed text, so validate that, with a 1.1 and a 1.2 parser.
    const text = toYaml(manifest)
    expect(schemaErrors(parse(text, { version: '1.1' }))).toEqual([])
    expect(parse(text, { version: '1.2' })).toEqual(manifest)
  })

  it('every kind is also valid in its other variants (NodePort, LoadBalancer, tcp probe, no limits)', () => {
    const base = ServiceSchema.parse({
      id: 's',
      name: 'svc',
      selector: { app: 'a' },
      ports: [{ port: 80, targetPort: 8080 }],
    })
    for (const type of ['ClusterIP', 'NodePort', 'LoadBalancer'] as const)
      for (const scheme of ['internal', 'internet-facing'] as const)
        expect(schemaErrors(serviceManifest({ ...base, type, scheme }))).toEqual([])
    const nodePort = {
      ...base,
      type: 'NodePort' as const,
      ports: [{ ...base.ports[0], nodePort: 30080 }] as never,
    }
    expect(schemaErrors(serviceManifest(nodePort))).toEqual([])

    const d = DeploymentSchema.parse({
      id: 'd',
      name: 'app',
      image: 'redis',
      labels: { app: 'a' },
      readinessProbe: { kind: 'tcp', port: 6379 },
    })
    expect(schemaErrors(deploymentManifest(d))).toEqual([])
  })

  it('the Namespace manifests of a bundle are valid too', () => {
    const s = scene()
    const design = add(s.design, s.eks, 'deployment', {
      name: 'a',
      namespace: 'shop',
      image: 'nginx',
      labels: { app: 'a' },
    })
    const manifests = clusterManifests(clusterWorkloads(design, s.eks))
    expect(manifests[0]?.kind).toBe('Namespace')
    for (const m of manifests) expect(schemaErrors(m)).toEqual([])
  })

  it('the schema check really rejects: an unknown field and a wrong type fail', () => {
    const m = deploymentManifest(k8s.deployments[0] as never) as Record<string, unknown>
    expect(schemaErrors({ ...m, extra: 1 }).length).toBeGreaterThan(0)
    const spec = m.spec as Record<string, unknown>
    expect(schemaErrors({ ...m, spec: { ...spec, replicas: 'three' } }).length).toBeGreaterThan(0)
    expect(schemaErrors({ apiVersion: 'v9', kind: 'Pod' })).toEqual(['no schema for Pod:v9'])
  })
})

describe('REQ-008.2 the Deployment YAML shows the form fields', () => {
  it('carries name, image, replicas, requests, limits, ports, labels and probes', () => {
    const { k8s } = fixture()
    const text = toYaml(deploymentManifest(k8s.deployments[0] as never))
    expect(text).toContain('replicas: 3')
    expect(text).toContain('image: nginx:1.27')
    expect(text).toContain('cpu: 250m')
    expect(text).toContain('memory: 512Mi')
    expect(text).toContain('containerPort: 8080')
    expect(text).toContain('app: web')
    expect(text).toContain('readinessProbe:')
    expect(text).toContain('path: /healthz')
  })

  it('REQ-008.8 changing replicas changes the YAML', () => {
    const { k8s } = fixture()
    const dep = k8s.deployments[0] as never as { replicas: number }
    const a = manifestText('deployment', dep as never).text
    const b = manifestText('deployment', { ...dep, replicas: 7 } as never).text
    expect(a).not.toEqual(b)
    expect(b).toContain('replicas: 7')
  })
})

describe('determinism', () => {
  it('REQ-008.8 the same objects give byte-identical output whatever the insertion order', () => {
    const s = scene()
    const labels = { zeta: '1', alpha: '2', mid: '3' }
    const reversed = { mid: '3', alpha: '2', zeta: '1' }
    let a = add(s.design, s.eks, 'deployment', { name: 'b', image: 'x', labels })
    a = add(a, s.eks, 'deployment', { name: 'a', image: 'x', labels })
    let b = add(s.design, s.eks, 'deployment', { name: 'a', image: 'x', labels: reversed })
    b = add(b, s.eks, 'deployment', { name: 'b', image: 'x', labels: reversed })
    const yamlA = clusterYaml(clusterWorkloads(a, s.eks))
    const yamlB = clusterYaml(clusterWorkloads(b, s.eks))
    expect(yamlA).toEqual(yamlB)
    expect(yamlA.indexOf('name: a')).toBeLessThan(yamlA.indexOf('name: b'))
    expect(yamlA.indexOf('alpha:')).toBeLessThan(yamlA.indexOf('zeta:'))
  })

  it('a bundle lists kinds in order and separates documents', () => {
    const { k8s } = fixture()
    const docs = clusterYaml(k8s).split('---\n')
    expect(docs.map((d) => (parse(d) as { kind: string }).kind)).toEqual([
      'Deployment',
      'Service',
      'Ingress',
      'HorizontalPodAutoscaler',
    ])
  })

  it('YAML 1.1 hazards are quoted: a label value "yes" survives a 1.1 parser', () => {
    const d = DeploymentSchema.parse({
      id: 'd',
      name: 'app',
      image: 'x',
      labels: { enabled: 'yes', port: '8080', mode: 'on' },
    })
    const text = toYaml(deploymentManifest(d))
    const back = parse(text, { version: '1.1' }) as { metadata: { labels: Record<string, string> } }
    expect(back.metadata.labels).toEqual({ enabled: 'yes', mode: 'on', port: '8080' })
  })
})

describe('REQ-008.9 ECS JSON', () => {
  it('the task definition body has the documented shape and the form values', () => {
    const { ecsCluster } = fixture()
    const json = taskDefinitionJson(ecsCluster.taskDefinitions[0] as never)
    expect(TASK_DEFINITION_JSON.parse(json)).toEqual(json)
    expect(json).toMatchObject({
      family: 'api',
      networkMode: 'awsvpc',
      requiresCompatibilities: ['FARGATE'],
      cpu: '512',
      memory: '1024',
    })
    const text = manifestText('taskDefinition', ecsCluster.taskDefinitions[0] as never)
    expect(text.format).toBe('json')
    expect(JSON.parse(text.text)).toEqual(json)
  })

  it('the service body names its task definition family, desired count and launch type', () => {
    const { ecsCluster } = fixture()
    const svc = ecsCluster.ecsServices[0] as never
    const json = ecsServiceJson(svc, ecsCluster.taskDefinitions[0], 'prod-ecs')
    expect(ECS_SERVICE_JSON.parse(json)).toEqual(json)
    expect(json).toMatchObject({
      serviceName: 'api',
      taskDefinition: 'api',
      desiredCount: 2,
      launchType: 'FARGATE',
    })
  })

  it('bridge mode leaves the host port dynamic, awsvpc ignores it and host mode sets it', () => {
    const td = EcsTaskDefinitionSchema.parse({
      id: 't',
      family: 'f',
      image: 'x',
      compatibility: 'EC2',
      networkMode: 'bridge',
    })
    const bridge = taskDefinitionJson(td) as { containerDefinitions: { portMappings: object[] }[] }
    expect(bridge.containerDefinitions[0]?.portMappings[0]).toEqual({
      containerPort: 80,
      protocol: 'tcp',
    })
    const vpc = taskDefinitionJson({ ...td, networkMode: 'awsvpc' }) as typeof bridge
    expect(vpc.containerDefinitions[0]?.portMappings[0]).toEqual({
      containerPort: 80,
      protocol: 'tcp',
    })
    const host = taskDefinitionJson({ ...td, networkMode: 'host' }) as typeof bridge
    expect(host.containerDefinitions[0]?.portMappings[0]).toMatchObject({ hostPort: 80 })
  })
})

// ----------------------------------------------------------------------------- property tests

const word = (max: number) => fc.stringMatching(new RegExp(`^[a-z]([-a-z0-9]{0,${max}}[a-z0-9])?$`))
const labelName = fc.stringMatching(/^[A-Za-z0-9]([-A-Za-z0-9_.]{0,10}[A-Za-z0-9])?$/)
const labelKey = fc.oneof(
  labelName,
  fc
    .tuple(fc.stringMatching(/^[a-z][a-z0-9]{0,6}(\.[a-z][a-z0-9]{0,6}){0,2}$/), labelName)
    .map(([prefix, name]) => `${prefix}/${name}`),
)
const labelValue = fc.oneof(
  fc.constant(''),
  labelName,
  fc.constantFrom('yes', 'on', 'true', '8080'),
)
const labels = fc.dictionary(labelKey, labelValue, { minKeys: 1, maxKeys: 4 })
const image = fc.stringMatching(/^[a-z][a-z0-9.-]{0,14}(:[a-z0-9.-]{1,6})?$/)
const port = fc.integer({ min: 1, max: 65535 })

const probeShape = fc.record({
  kind: fc.constantFrom('http' as const, 'tcp' as const),
  path: fc.stringMatching(/^\/[a-z]{0,8}$/),
  portIndex: fc.nat(2),
  initialDelaySeconds: fc.integer({ min: 0, max: 120 }),
  periodSeconds: fc.integer({ min: 1, max: 60 }),
  timeoutSeconds: fc.integer({ min: 1, max: 30 }),
  successThreshold: fc.integer({ min: 1, max: 3 }),
  failureThreshold: fc.integer({ min: 1, max: 10 }),
})

const resourcesShape = fc.record({
  cpu: fc.integer({ min: 1, max: 4000 }),
  mem: fc.integer({ min: 1, max: 16384 }),
  cpuExtra: fc.option(fc.integer({ min: 0, max: 4000 }), { nil: undefined }),
  memExtra: fc.option(fc.integer({ min: 0, max: 16384 }), { nil: undefined }),
})

const deploymentInput = fc
  .record({
    ports: fc.uniqueArray(port, { minLength: 1, maxLength: 3 }),
    namespace: word(8),
    name: word(20),
    image,
    replicas: fc.integer({ min: 0, max: 50 }),
    labels,
    resources: resourcesShape,
    readiness: fc.option(probeShape, { nil: undefined }),
    liveness: fc.option(probeShape, { nil: undefined }),
  })
  .map((r) => {
    const probe = (p: typeof r.readiness) =>
      p && { ...p, port: r.ports[p.portIndex % r.ports.length] as number, portIndex: undefined }
    const live = probe(r.liveness)
    return {
      id: 'd1',
      namespace: r.namespace,
      name: r.name,
      image: r.image,
      replicas: r.replicas,
      labels: r.labels,
      resources: {
        requests: { cpuMillis: r.resources.cpu, memoryMiB: r.resources.mem },
        limits: {
          ...(r.resources.cpuExtra !== undefined
            ? { cpuMillis: r.resources.cpu + r.resources.cpuExtra }
            : {}),
          ...(r.resources.memExtra !== undefined
            ? { memoryMiB: r.resources.mem + r.resources.memExtra }
            : {}),
        },
      },
      ports: r.ports.map((p, i) => ({ name: `p${i}`, containerPort: p, protocol: 'TCP' as const })),
      readinessProbe: probe(r.readiness),
      livenessProbe: live && { ...live, successThreshold: 1 },
    }
  })

const serviceInput = fc
  .record({
    ports: fc.uniqueArray(port, { minLength: 1, maxLength: 3 }),
    targets: fc.array(fc.tuple(port, fc.boolean()), { minLength: 3, maxLength: 3 }),
    type: fc.constantFrom('ClusterIP' as const, 'NodePort' as const, 'LoadBalancer' as const),
    namespace: word(8),
    name: word(20),
    selector: labels,
    scheme: fc.constantFrom('internal' as const, 'internet-facing' as const),
  })
  .map((r) => ({
    id: 's1',
    namespace: r.namespace,
    name: r.name,
    type: r.type,
    selector: r.selector,
    scheme: r.scheme,
    ports: r.ports.map((p, i) => ({
      ...(r.ports.length > 1 ? { name: `p${i}` } : {}),
      port: p,
      targetPort: (r.targets[i] as [number, boolean])[0],
      protocol: 'TCP' as const,
      // Node ports are distinct (30000 + index) and only exist on NodePort and LoadBalancer.
      ...(r.type !== 'ClusterIP' && (r.targets[i] as [number, boolean])[1]
        ? { nodePort: 30000 + i }
        : {}),
    })),
  }))

const ingressInput = fc.record({
  id: fc.constant('i1'),
  namespace: word(8),
  name: word(20),
  scheme: fc.constantFrom('internal' as const, 'internet-facing' as const),
  rules: fc.array(
    fc.record({
      host: fc.option(
        fc.oneof(
          fc.stringMatching(/^[a-z][a-z0-9]{0,8}(\.[a-z][a-z0-9]{0,8}){1,3}$/),
          fc.stringMatching(/^[a-z][a-z0-9]{0,8}(\.[a-z][a-z0-9]{0,8}){1,3}$/).map((h) => `*.${h}`),
        ),
        { nil: undefined },
      ),
      paths: fc.array(
        fc.record({
          path: fc.stringMatching(/^\/[a-z0-9/]{0,12}$/),
          pathType: fc.constantFrom('Prefix' as const, 'Exact' as const),
          serviceName: word(20),
          servicePort: port,
        }),
        { minLength: 1, maxLength: 3 },
      ),
    }),
    { minLength: 1, maxLength: 3 },
  ),
})

const hpaInput = fc
  .record({
    namespace: word(8),
    name: word(20),
    targetDeployment: word(20),
    min: fc.integer({ min: 1, max: 20 }),
    extra: fc.integer({ min: 0, max: 80 }),
    cpuTargetPercent: fc.integer({ min: 1, max: 300 }),
  })
  .map((r) => ({
    id: 'h1',
    namespace: r.namespace,
    name: r.name,
    targetDeployment: r.targetDeployment,
    minReplicas: r.min,
    maxReplicas: r.min + r.extra,
    cpuTargetPercent: r.cpuTargetPercent,
  }))

describe('REQ-008.8 any valid form input yields valid YAML (property tests)', {
  timeout: 60_000,
}, () => {
  it('Deployment', () => {
    fc.assert(
      fc.property(deploymentInput, (input) => {
        const d = DeploymentSchema.parse(input)
        expect(blockingIssues(deploymentIssues(d))).toEqual([])
        const m = deploymentManifest(d)
        expect(schemaErrors(m)).toEqual([])
        expect(schemaErrors(parse(toYaml(m), { version: '1.1' }))).toEqual([])
        expect(parse(toYaml(m), { version: '1.1' })).toEqual(m)
      }),
      { numRuns: 200 },
    )
  })

  it('Service', () => {
    fc.assert(
      fc.property(serviceInput, (input) => {
        const s = ServiceSchema.parse(input)
        expect(blockingIssues(serviceIssues(s))).toEqual([])
        const m = serviceManifest(s)
        expect(schemaErrors(m)).toEqual([])
        expect(schemaErrors(parse(toYaml(m), { version: '1.1' }))).toEqual([])
      }),
      { numRuns: 200 },
    )
  })

  it('Ingress', () => {
    fc.assert(
      fc.property(ingressInput, (input) => {
        const i = IngressSchema.parse(input)
        expect(blockingIssues(ingressIssues(i))).toEqual([])
        const m = ingressManifest(i)
        expect(schemaErrors(m)).toEqual([])
        expect(schemaErrors(parse(toYaml(m), { version: '1.1' }))).toEqual([])
      }),
      { numRuns: 200 },
    )
  })

  it('HorizontalPodAutoscaler', () => {
    fc.assert(
      fc.property(hpaInput, (input) => {
        const h = HpaSchema.parse(input)
        expect(blockingIssues(hpaIssues(h))).toEqual([])
        const m = hpaManifest(h)
        expect(schemaErrors(m)).toEqual([])
        expect(schemaErrors(parse(toYaml(m), { version: '1.1' }))).toEqual([])
      }),
      { numRuns: 200 },
    )
  })

  it('REQ-008.9 ECS task definitions and services', () => {
    const sizes = Object.entries(FARGATE_SIZES).flatMap(([cpu, mems]) =>
      mems.map((m) => [Number(cpu), m] as const),
    )
    const taskInput = fc.record({
      id: fc.constant('t1'),
      family: fc.stringMatching(/^[A-Za-z0-9_-]{1,40}$/),
      image,
      size: fc.constantFrom(...sizes),
      containerPort: port,
      launch: fc.constantFrom('FARGATE' as const, 'EC2' as const),
      mode: fc.constantFrom('awsvpc' as const, 'bridge' as const, 'host' as const),
    })
    fc.assert(
      fc.property(
        taskInput,
        fc.integer({ min: 0, max: 100 }),
        fc.stringMatching(/^[A-Za-z0-9_-]{1,40}$/),
        (t, count, name) => {
          const td = EcsTaskDefinitionSchema.parse({
            id: t.id,
            family: t.family,
            image: t.image,
            cpu: t.size[0],
            memory: t.size[1],
            containerPort: t.containerPort,
            compatibility: t.launch,
            networkMode: t.launch === 'FARGATE' ? 'awsvpc' : t.mode,
          })
          expect(taskDefinitionIssues(td)).toEqual([])
          const json = taskDefinitionJson(td)
          expect(TASK_DEFINITION_JSON.parse(json)).toEqual(json)
          const svc = EcsServiceSchema.parse({
            id: 'e1',
            name,
            taskDefinitionId: td.id,
            desiredCount: count,
            launchType: t.launch,
          })
          expect(ecsServiceIssues(svc)).toEqual([])
          const sj = ecsServiceJson(svc, td, 'c')
          expect(ECS_SERVICE_JSON.parse(sj)).toEqual(sj)
        },
      ),
      { numRuns: 200 },
    )
  })
})
