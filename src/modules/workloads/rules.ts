/**
 * Rules of the workload editor (REQ-008.3, .4, .5, .7 and the validity of every object).
 * Ids are `wl.<topic>.<rule>`. Findings are attached to the cluster node the workloads belong to;
 * the `discriminator` tells which object (and which problem) a finding is about.
 */
import type { DesignNode } from '@/core/design/schema'
import type {
  Explanation,
  LessonRef,
  Rule,
  RuleContext,
  Severity,
  Violation,
} from '@/core/rules/types'
import { DEFAULT_NAMESPACE, ECS_CLUSTER_ID, EKS_CLUSTER_ID, LESSON_IDS } from './ids'
import {
  type ClusterWorkloads,
  type Deployment,
  readWorkloadsSafe,
  workloadsProblem,
} from './model'
import { backendsOf, matchingDeployments, podsOfDeployment, targetOf } from './topology'
import {
  deploymentIssues,
  duplicateNames,
  ecsServiceIssues,
  hpaIssues,
  type Issue,
  type IssueCode,
  ingressIssues,
  serviceIssues,
  taskDefinitionIssues,
} from './validate'

const K8S = 'https://kubernetes.io/docs'
const ECS = 'https://docs.aws.amazon.com/AmazonECS/latest/developerguide'
const EKS = 'https://docs.aws.amazon.com/eks/latest/userguide'

const DOC = {
  deployment: `${K8S}/concepts/workloads/controllers/deployment/`,
  names: `${K8S}/concepts/overview/working-with-objects/names/`,
  labels: `${K8S}/concepts/overview/working-with-objects/labels/`,
  namespaces: `${K8S}/concepts/overview/working-with-objects/namespaces/`,
  resources: `${K8S}/concepts/configuration/manage-resources-containers/`,
  service: `${K8S}/concepts/services-networking/service/`,
  ingress: `${K8S}/concepts/services-networking/ingress/`,
  hpa: `${K8S}/tasks/run-application/horizontal-pod-autoscale/`,
  probes: `${K8S}/concepts/configuration/liveness-readiness-startup-probes/`,
  probesTask: `${K8S}/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/`,
  taskDefinitions: `${ECS}/task_definitions.html`,
  taskParameters: `${ECS}/task_definition_parameters.html`,
  taskNetworking: `${ECS}/task-networking.html`,
  services: `${ECS}/ecs_services.html`,
  eksCompute: `${EKS}/eks-compute.html`,
} as const

const ex = (key: string, fallback: string, params?: Explanation['params']): Explanation => ({
  key,
  fallback,
  ...(params ? { params } : {}),
})

const lesson = (
  lessonId: string,
  section: LessonRef['section'] = 'common-mistakes',
): LessonRef => ({
  lessonId,
  section,
})

interface ClusterCtx {
  clusterId: string
  cluster: ClusterWorkloads
  node: DesignNode | undefined
  nodeIds: string[]
}

/** Run `fn` for every cluster that has workloads, handing it the cluster node (when it exists). */
function eachCluster(ctx: RuleContext, fn: (c: ClusterCtx) => Violation[]): Violation[] {
  const state = readWorkloadsSafe(ctx.design)
  return Object.entries(state.clusters).flatMap(([clusterId, cluster]) => {
    const node = ctx.index.node(clusterId)
    return fn({ clusterId, cluster, node, nodeIds: node ? [node.id] : [] })
  })
}

interface Spec {
  id: string
  title: string
  severity: Severity
  docUrl: string
  req: string
  lesson: LessonRef
  assumed?: boolean
  pillar?: Rule['pillar']
  evaluate: (ctx: RuleContext) => Violation[]
}

const rule = (spec: Spec): Rule => spec

// ----------------------------------------------------------------------------- validity rules

/** Why Kubernetes (or ECS) refuses an invalid field, per issue code. Plain words, no jargon first. */
const WHY: Partial<Record<IssueCode, string>> = {
  'name-invalid':
    'Kubernetes uses object names in DNS names and in labels, so the API server only accepts lowercase letters, digits and hyphens, starting with a letter. ECS names are looser: letters, digits, hyphens and underscores.',
  'namespace-invalid':
    'A namespace name becomes part of the DNS name of every Service in it, so it must be a valid DNS label.',
  'image-empty':
    'A container cannot start without an image to pull, and an image reference has no spaces.',
  'labels-empty':
    'A Deployment finds its pods through its selector, and the API refuses an empty selector, so give it at least one label.',
  'label-invalid':
    'Label keys and values are limited to 63 characters of letters, digits, "-", "_" and ".", beginning and ending with a letter or digit.',
  'replicas-range': 'Replicas is a count of pods: a whole number, zero or more.',
  'port-invalid': 'A TCP or UDP port is a whole number from 1 to 65535.',
  'port-duplicate':
    'Two entries for the same port and protocol are ambiguous, so the API refuses them.',
  'port-name-invalid':
    'A named port is used in Service target ports, so it must be a short DNS-style name of at most 15 characters.',
  'resources-invalid': 'CPU and memory are quantities: a request or limit below 1 means nothing.',
  'service-port-name-required':
    'When a Service has several ports, each needs a unique name so that the ports are unambiguous.',
  'service-no-ports': 'A Service without a port exposes nothing.',
  'nodeport-invalid':
    'A node port is opened on every node, so it must fall in the cluster node-port range (30000 to 32767 by default), and a ClusterIP Service has none.',
  'ingress-no-rules': 'An Ingress without a rule routes nothing.',
  'ingress-rule-no-paths':
    'The API requires every HTTP rule to list at least one path, so a rule with a host and no path is rejected.',
  'ingress-path-invalid':
    'A Prefix or Exact path is matched against the URL path, which begins with "/".',
  'ingress-host-invalid':
    'A host is matched against the HTTP Host header, so it must be a DNS name.',
  'hpa-range': 'Replica bounds are counts of pods: whole numbers, at least 1.',
  'hpa-target-range':
    'The target is a percentage of the CPU request, so it must be a positive number.',
  'ecs-family-invalid':
    'A task definition family is its name; ECS accepts letters, digits, hyphens and underscores.',
  'ecs-desired-count': 'Desired count is a number of tasks: zero or more.',
}

function issueViolations(
  c: ClusterCtx,
  kind: string,
  objectId: string,
  name: string,
  issues: Issue[],
  codes: readonly IssueCode[] | 'all',
  ruleId: string,
): Violation[] {
  return issues
    .filter((i) => codes === 'all' || codes.includes(i.code))
    .map((i) => {
      const why = WHY[i.code]
      return {
        nodeIds: c.nodeIds,
        discriminator: `${kind}:${objectId}:${i.code}:${i.field}`,
        what: ex(ruleId, '{{kind}} "{{name}}" is not valid: {{detail}}.', {
          kind,
          name,
          detail: i.detail,
        }),
        ...(why ? { why: ex(`${ruleId}.${i.code}`, why) } : {}),
      }
    })
}

const NOT_VALID_DEPLOYMENT = [
  'name-invalid',
  'namespace-invalid',
  'image-empty',
  'labels-empty',
  'label-invalid',
  'replicas-range',
  'port-invalid',
  'port-duplicate',
  'port-name-invalid',
  'resources-invalid',
] as const

const deploymentSpec = rule({
  id: 'wl.deployment.spec',
  title: 'A Deployment is a valid Kubernetes object',
  severity: 'block',
  docUrl: DOC.deployment,
  req: 'REQ-008.2',
  lesson: lesson(LESSON_IDS.deployment),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) =>
      c.cluster.deployments.flatMap((d) =>
        issueViolations(
          c,
          'Deployment',
          d.id,
          d.name,
          deploymentIssues(d),
          NOT_VALID_DEPLOYMENT,
          'wl.deployment.spec',
        ),
      ),
    ),
})

const limitBelowRequest = rule({
  id: 'wl.deployment.limit-below-request',
  title: 'A resource limit is not below its request',
  severity: 'block',
  docUrl: DOC.resources,
  req: 'REQ-008.2',
  lesson: lesson(LESSON_IDS.deployment),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) =>
      c.cluster.deployments.flatMap((d) =>
        deploymentIssues(d)
          .filter((i) => i.code === 'limit-below-request')
          .map((i) => ({
            nodeIds: c.nodeIds,
            discriminator: `deployment:${d.id}:${i.detail}`,
            what: ex(
              'wl.deployment.limit-below-request',
              'Deployment "{{name}}": {{detail}}; a limit cannot be lower than the request.',
              { name: d.name, detail: i.detail },
            ),
            why: ex(
              'wl.deployment.limit-below-request.why',
              'The request is what the scheduler reserves for the pod and the limit is the ceiling it may reach, so a ceiling under the reservation is contradictory and the API server rejects the pod.',
            ),
          })),
      ),
    ),
})

const serviceSpec = rule({
  id: 'wl.service.spec',
  title: 'A Service is a valid Kubernetes object',
  severity: 'block',
  docUrl: DOC.service,
  req: 'REQ-008.3',
  lesson: lesson(LESSON_IDS.service),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) =>
      c.cluster.services.flatMap((s) =>
        issueViolations(c, 'Service', s.id, s.name, serviceIssues(s), 'all', 'wl.service.spec'),
      ),
    ),
})

const ingressSpec = rule({
  id: 'wl.ingress.spec',
  title: 'An Ingress is a valid Kubernetes object',
  severity: 'block',
  docUrl: DOC.ingress,
  req: 'REQ-008.5',
  lesson: lesson(LESSON_IDS.ingress),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) =>
      c.cluster.ingresses.flatMap((i) =>
        issueViolations(c, 'Ingress', i.id, i.name, ingressIssues(i), 'all', 'wl.ingress.spec'),
      ),
    ),
})

const hpaSpec = rule({
  id: 'wl.hpa.spec',
  title: 'A HorizontalPodAutoscaler is a valid Kubernetes object',
  severity: 'block',
  docUrl: DOC.hpa,
  req: 'REQ-008.6',
  lesson: lesson(LESSON_IDS.hpa),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) =>
      c.cluster.hpas.flatMap((h) =>
        issueViolations(
          c,
          'HorizontalPodAutoscaler',
          h.id,
          h.name,
          hpaIssues(h),
          ['name-invalid', 'namespace-invalid', 'hpa-range', 'hpa-target-range'],
          'wl.hpa.spec',
        ),
      ),
    ),
})

const taskSpec = rule({
  id: 'wl.ecs.task-spec',
  title: 'An ECS task definition is valid',
  severity: 'block',
  docUrl: DOC.taskParameters,
  req: 'REQ-008.9',
  lesson: lesson(LESSON_IDS.ecsTask),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) =>
      c.cluster.taskDefinitions.flatMap((t) =>
        issueViolations(
          c,
          'Task definition',
          t.id,
          t.family,
          taskDefinitionIssues(t),
          ['ecs-family-invalid', 'image-empty', 'port-invalid', 'resources-invalid'],
          'wl.ecs.task-spec',
        ),
      ),
    ),
})

const ecsServiceSpec = rule({
  id: 'wl.ecs.service-spec',
  title: 'An ECS service is valid',
  severity: 'block',
  docUrl: DOC.services,
  req: 'REQ-008.9',
  lesson: lesson(LESSON_IDS.ecsTask),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) =>
      c.cluster.ecsServices.flatMap((s) =>
        issueViolations(
          c,
          'ECS service',
          s.id,
          s.name,
          ecsServiceIssues(s),
          'all',
          'wl.ecs.service-spec',
        ),
      ),
    ),
})

// ----------------------------------------------------------------------------- placement

const clusterKind = rule({
  id: 'wl.cluster.kind',
  title: 'Kubernetes objects need an EKS cluster and ECS objects an ECS cluster',
  severity: 'block',
  docUrl: DOC.eksCompute,
  req: 'REQ-008.1',
  lesson: lesson(LESSON_IDS.deployment, 'what-it-is'),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) => {
      const { node, cluster } = c
      if (!node) return []
      const k8s =
        cluster.deployments.length +
        cluster.services.length +
        cluster.ingresses.length +
        cluster.hpas.length
      const ecs = cluster.taskDefinitions.length + cluster.ecsServices.length
      const out: Violation[] = []
      if (k8s > 0 && node.type !== EKS_CLUSTER_ID)
        out.push({
          nodeIds: [node.id],
          discriminator: 'k8s',
          what: ex(
            'wl.cluster.kind.k8s',
            'Kubernetes objects such as Deployments and Services run in an EKS cluster, not in "{{where}}".',
            { where: node.name || node.type },
          ),
          why: ex(
            'wl.cluster.kind.k8s.why',
            'Deployments, Services, Ingresses and autoscalers are objects of the Kubernetes API, which EKS serves. ECS has its own objects: task definitions and services.',
          ),
        })
      if (ecs > 0 && node.type !== ECS_CLUSTER_ID)
        out.push({
          nodeIds: [node.id],
          discriminator: 'ecs',
          what: ex(
            'wl.cluster.kind.ecs',
            'ECS task definitions and services run in an ECS cluster, not in "{{where}}".',
            { where: node.name || node.type },
          ),
          why: ex(
            'wl.cluster.kind.ecs.why',
            'An ECS service starts tasks from a task definition inside an ECS cluster. A Kubernetes cluster has no such objects.',
          ),
        })
      return out
    }),
})

const clusterMissing = rule({
  id: 'wl.cluster.missing',
  title: 'Workloads belong to a cluster on the canvas',
  severity: 'warn',
  docUrl: DOC.eksCompute,
  assumed: true,
  req: 'REQ-008.1',
  lesson: lesson(LESSON_IDS.deployment, 'what-it-is'),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) =>
      c.node
        ? []
        : [
            {
              nodeIds: [],
              discriminator: c.clusterId,
              what: ex(
                'wl.cluster.missing',
                'Workloads are saved for the cluster "{{id}}", which is not on the canvas.',
                { id: c.clusterId },
              ),
              why: ex(
                'wl.cluster.missing.why',
                'Workloads run inside a cluster. If its node was deleted, the objects are kept but nothing runs them; add the cluster again or remove the objects.',
              ),
            },
          ],
    ),
})

const dataUnreadable = rule({
  id: 'wl.data.unreadable',
  title: 'The saved workloads can be read',
  severity: 'warn',
  docUrl: DOC.deployment,
  assumed: true,
  req: 'REQ-008.2',
  lesson: lesson(LESSON_IDS.deployment, 'what-it-is'),
  evaluate: ({ design }) => {
    const problem = workloadsProblem(design)
    return problem
      ? [
          {
            nodeIds: [],
            what: ex(
              'wl.data.unreadable',
              'The workloads saved in this file cannot be read: {{problem}}.',
              { problem },
            ),
            why: ex(
              'wl.data.unreadable.why',
              'The file was written by another version or edited by hand. The workloads are kept untouched in the file but not shown or checked.',
            ),
          },
        ]
      : []
  },
})

const namespaceMissing = rule({
  id: 'wl.namespace.missing',
  title: 'An object lives in a namespace of its cluster',
  severity: 'block',
  docUrl: DOC.namespaces,
  req: 'REQ-008.1',
  lesson: lesson(LESSON_IDS.deployment, 'how-it-works'),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) => {
      const known = new Set([DEFAULT_NAMESPACE, ...c.cluster.namespaces])
      const objects = [
        ...c.cluster.deployments.map((o) => ['Deployment', o] as const),
        ...c.cluster.services.map((o) => ['Service', o] as const),
        ...c.cluster.ingresses.map((o) => ['Ingress', o] as const),
        ...c.cluster.hpas.map((o) => ['HorizontalPodAutoscaler', o] as const),
      ]
      return objects
        .filter(([, o]) => !known.has(o.namespace))
        .map(([kind, o]) => ({
          nodeIds: c.nodeIds,
          discriminator: `${kind}:${o.id}`,
          what: ex(
            'wl.namespace.missing',
            '{{kind}} "{{name}}" is in the namespace "{{namespace}}", which the cluster does not have.',
            { kind, name: o.name, namespace: o.namespace },
          ),
          why: ex(
            'wl.namespace.missing.why',
            'Kubernetes refuses to create an object in a namespace that does not exist. Create the namespace first.',
          ),
        }))
    }),
})

const duplicateName = rule({
  id: 'wl.name.duplicate',
  title: 'Names are unique per kind and namespace',
  severity: 'block',
  docUrl: DOC.names,
  req: 'REQ-008.2',
  lesson: lesson(LESSON_IDS.deployment),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) =>
      duplicateNames(c.cluster).map((d) => ({
        nodeIds: c.nodeIds,
        discriminator: `${d.kind}:${d.name}`,
        what: ex(
          'wl.name.duplicate',
          'Two objects of the same kind are named "{{name}}"{{where}}.',
          {
            name: d.name,
            where:
              d.kind === 'taskDefinition' || d.kind === 'ecsService' ? '' : ' in one namespace',
          },
        ),
        why: ex(
          'wl.name.duplicate.why',
          'A name identifies an object among those of its kind in a namespace, so a second object with the same name would replace the first when applied.',
        ),
      })),
    ),
})

// ----------------------------------------------------------------------------- probes

const probeInvalid = rule({
  id: 'wl.probe.invalid',
  title: 'Probe settings are valid',
  severity: 'block',
  docUrl: DOC.probesTask,
  req: 'REQ-008.7',
  lesson: lesson(LESSON_IDS.probes),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) =>
      c.cluster.deployments.flatMap((d) =>
        deploymentIssues(d)
          .filter((i) => i.code === 'probe-invalid' || i.code === 'probe-success-threshold')
          .map((i) => ({
            nodeIds: c.nodeIds,
            discriminator: `deployment:${d.id}:${i.field}:${i.detail}`,
            what: ex('wl.probe.invalid', 'Deployment "{{name}}": {{detail}}.', {
              name: d.name,
              detail: i.detail,
            }),
            why: ex(
              'wl.probe.invalid.why',
              'The kubelet runs a probe every few seconds with these timings, so they must be whole numbers of at least 1 (the first delay may be 0). A liveness probe cannot need several successes, because one success is all it takes to stay alive.',
            ),
          })),
      ),
    ),
})

const probePortUndeclared = rule({
  id: 'wl.probe.port-undeclared',
  title: 'A probe checks a port the container declares',
  severity: 'warn',
  docUrl: DOC.probes,
  req: 'REQ-008.7',
  lesson: lesson(LESSON_IDS.probes),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) =>
      c.cluster.deployments.flatMap((d) =>
        deploymentIssues(d)
          .filter((i) => i.code === 'probe-port-undeclared')
          .map((i) => ({
            nodeIds: c.nodeIds,
            discriminator: `deployment:${d.id}:${i.field}`,
            what: ex('wl.probe.port-undeclared', 'Deployment "{{name}}": {{detail}}.', {
              name: d.name,
              detail: i.detail,
            }),
            why: ex(
              'wl.probe.port-undeclared.why',
              'Kubernetes lets a probe reach any port, but the list of container ports is the documentation of what the container serves. A probe on another port usually means a typo, and a failing probe either keeps the pod out of the Service or restarts it.',
            ),
          })),
      ),
    ),
})

/** A liveness probe that gives up before the app has finished starting restarts it forever. */
function livenessGivesUp(d: Deployment): number | undefined {
  const live = d.livenessProbe
  if (!live) return undefined
  const at = live.initialDelaySeconds + live.failureThreshold * live.periodSeconds
  return at < d.behavior.startupSeconds ? at : undefined
}

const livenessKillsStartup = rule({
  id: 'wl.probe.liveness-kills-startup',
  title: 'A liveness probe leaves the app time to start',
  severity: 'warn',
  docUrl: DOC.probes,
  req: 'REQ-008.7',
  lesson: lesson(LESSON_IDS.probes),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) =>
      c.cluster.deployments.flatMap((d) => {
        const at = livenessGivesUp(d)
        return at === undefined
          ? []
          : [
              {
                nodeIds: c.nodeIds,
                discriminator: `deployment:${d.id}`,
                what: ex(
                  'wl.probe.liveness-kills-startup',
                  'Deployment "{{name}}": the liveness probe gives up after {{at}} s but the app needs {{startup}} s to start, so the container is restarted again and again.',
                  { name: d.name, at, startup: d.behavior.startupSeconds },
                ),
                why: ex(
                  'wl.probe.liveness-kills-startup.why',
                  'The kubelet restarts a container that fails its liveness probe failureThreshold times. For a slow start, raise initialDelaySeconds or use a startup probe, which holds the liveness and readiness probes back until it succeeds.',
                ),
              },
            ]
      }),
    ),
})

const noReadiness = rule({
  id: 'wl.probe.no-readiness',
  title: 'Pods behind a Service have a readiness probe',
  severity: 'warn',
  pillar: 'reliability',
  docUrl: DOC.probes,
  req: 'REQ-008.7',
  lesson: lesson(LESSON_IDS.probes),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) => {
      const served = new Set(
        c.cluster.services.flatMap((s) => matchingDeployments(c.cluster, s).map((d) => d.id)),
      )
      return c.cluster.deployments
        .filter((d) => served.has(d.id) && !d.readinessProbe)
        .map((d) => ({
          nodeIds: c.nodeIds,
          discriminator: `deployment:${d.id}`,
          what: ex(
            'wl.probe.no-readiness',
            'Deployment "{{name}}" receives Service traffic but has no readiness probe.',
            { name: d.name },
          ),
          why: ex(
            'wl.probe.no-readiness.why',
            'Without a readiness probe a pod counts as ready as soon as its container runs, so a Service can send requests to a pod whose app is still starting or has stopped answering.',
          ),
        }))
    }),
})

// ----------------------------------------------------------------------------- services

const noEndpoints = rule({
  id: 'wl.service.no-endpoints',
  title: 'A Service selects at least one pod',
  severity: 'warn',
  docUrl: DOC.service,
  req: 'REQ-008.4',
  lesson: lesson(LESSON_IDS.service),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) =>
      c.cluster.services
        .filter((s) => matchingDeployments(c.cluster, s).length === 0)
        .map((s) => ({
          nodeIds: c.nodeIds,
          discriminator: `service:${s.id}`,
          what: ex(
            'wl.service.no-endpoints',
            'Service "{{name}}" has no endpoints: its selector {{selector}} matches the labels of no Deployment in namespace "{{namespace}}".',
            {
              name: s.name,
              namespace: s.namespace,
              selector:
                Object.entries(s.selector)
                  .sort(([a], [b]) => a.localeCompare(b, 'en'))
                  .map(([k, v]) => `${k}=${v}`)
                  .join(',') || '(empty)',
            },
          ),
          why: ex(
            'wl.service.no-endpoints.why',
            'A Service sends traffic to the pods whose labels contain every pair of its selector. Kubernetes accepts a selector that matches nothing, so the Service exists but every request to it fails. Compare the selector with the labels of the Deployment.',
          ),
        })),
    ),
})

const noReadyEndpoints = rule({
  id: 'wl.service.no-ready-endpoints',
  title: 'A Service has ready pods behind it',
  severity: 'warn',
  docUrl: DOC.probes,
  req: 'REQ-008.7',
  lesson: lesson(LESSON_IDS.service),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) =>
      c.cluster.services.flatMap((s) => {
        const matched = matchingDeployments(c.cluster, s)
        if (matched.length === 0) return []
        const pods = matched.flatMap((d) => podsOfDeployment(d))
        if (pods.some((p) => p.ready)) return []
        return [
          {
            nodeIds: c.nodeIds,
            discriminator: `service:${s.id}`,
            what: ex(
              'wl.service.no-ready-endpoints',
              'Service "{{name}}" selects {{count}} pod(s) but none is ready, so it has no endpoints to send traffic to.',
              { name: s.name, count: pods.length },
            ),
            why: ex(
              'wl.service.no-ready-endpoints.why',
              'Only pods whose readiness probe passes are listed as endpoints. Zero replicas, a failing readiness probe or a restart loop all leave the Service with nothing to call.',
            ),
          },
        ]
      }),
    ),
})

// ----------------------------------------------------------------------------- ingress

const ingressMissingService = rule({
  id: 'wl.ingress.missing-service',
  title: 'An Ingress routes to a Service that exists',
  severity: 'block',
  docUrl: DOC.ingress,
  req: 'REQ-008.5',
  lesson: lesson(LESSON_IDS.ingress),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) =>
      c.cluster.ingresses.flatMap((i) =>
        backendsOf(c.cluster, i)
          .filter((b) => !b.service)
          .map((b) => ({
            nodeIds: c.nodeIds,
            discriminator: `ingress:${i.id}:${b.host ?? ''}${b.path}:${b.serviceName}`,
            what: ex(
              'wl.ingress.missing-service',
              'Ingress "{{name}}" routes "{{path}}" to the Service "{{service}}", which does not exist in namespace "{{namespace}}".',
              { name: i.name, path: b.path, service: b.serviceName, namespace: i.namespace },
            ),
            why: ex(
              'wl.ingress.missing-service.why',
              'An Ingress rule points at a Service in its own namespace by name. With no such Service the load balancer has no target group to send the path to, and requests get an error response.',
            ),
          })),
      ),
    ),
})

const ingressPortMismatch = rule({
  id: 'wl.ingress.port-mismatch',
  title: 'An Ingress backend port is a port of its Service',
  severity: 'warn',
  docUrl: DOC.ingress,
  req: 'REQ-008.5',
  lesson: lesson(LESSON_IDS.ingress),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) =>
      c.cluster.ingresses.flatMap((i) =>
        backendsOf(c.cluster, i)
          .filter((b) => b.service && !b.service.ports.some((p) => p.port === b.servicePort))
          .map((b) => ({
            nodeIds: c.nodeIds,
            discriminator: `ingress:${i.id}:${b.host ?? ''}${b.path}:${b.serviceName}:${b.servicePort}`,
            what: ex(
              'wl.ingress.port-mismatch',
              'Ingress "{{name}}" sends "{{path}}" to port {{port}} of Service "{{service}}", which does not expose that port.',
              { name: i.name, path: b.path, port: b.servicePort, service: b.serviceName },
            ),
            why: ex(
              'wl.ingress.port-mismatch.why',
              'The backend names a Service port, not a pod port. Kubernetes accepts the Ingress, but the controller finds nothing to forward to and the route fails.',
            ),
          })),
      ),
    ),
})

// ----------------------------------------------------------------------------- HPA

const hpaMinMax = rule({
  id: 'wl.hpa.min-max',
  title: 'An autoscaler has min replicas at most max replicas',
  severity: 'block',
  docUrl: DOC.hpa,
  req: 'REQ-008.6',
  lesson: lesson(LESSON_IDS.hpa),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) =>
      c.cluster.hpas
        .filter((h) => h.maxReplicas < h.minReplicas)
        .map((h) => ({
          nodeIds: c.nodeIds,
          discriminator: `hpa:${h.id}`,
          what: ex(
            'wl.hpa.min-max',
            'Autoscaler "{{name}}" has max replicas ({{max}}) below min replicas ({{min}}).',
            { name: h.name, max: h.maxReplicas, min: h.minReplicas },
          ),
          why: ex(
            'wl.hpa.min-max.why',
            'The autoscaler keeps the replica count between the two bounds, so there is no valid count when the ceiling is under the floor. The API server rejects the object.',
          ),
        })),
    ),
})

const hpaTargetMissing = rule({
  id: 'wl.hpa.target-missing',
  title: 'An autoscaler targets a Deployment that exists',
  severity: 'block',
  docUrl: DOC.hpa,
  req: 'REQ-008.6',
  lesson: lesson(LESSON_IDS.hpa),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) =>
      c.cluster.hpas
        .filter((h) => !targetOf(c.cluster, h))
        .map((h) => ({
          nodeIds: c.nodeIds,
          discriminator: `hpa:${h.id}`,
          what: ex(
            'wl.hpa.target-missing',
            'Autoscaler "{{name}}" targets the Deployment "{{target}}", which does not exist in namespace "{{namespace}}".',
            { name: h.name, target: h.targetDeployment, namespace: h.namespace },
          ),
          why: ex(
            'wl.hpa.target-missing.why',
            'An autoscaler changes the replica count of the object named in its scale target, in its own namespace. With no such object there is nothing to measure or scale.',
          ),
        })),
    ),
})

// ----------------------------------------------------------------------------- ECS

const fargateSize = rule({
  id: 'wl.ecs.fargate-size',
  title: 'A Fargate task uses a valid CPU and memory size',
  severity: 'block',
  docUrl: DOC.taskParameters,
  req: 'REQ-008.9',
  lesson: lesson(LESSON_IDS.ecsTask),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) =>
      c.cluster.taskDefinitions.flatMap((t) =>
        taskDefinitionIssues(t)
          .filter((i) => i.code === 'ecs-fargate-size')
          .map((i) => ({
            nodeIds: c.nodeIds,
            discriminator: `task:${t.id}`,
            what: ex('wl.ecs.fargate-size', 'Task definition "{{family}}": {{detail}}.', {
              family: t.family,
              detail: i.detail,
            }),
            why: ex(
              'wl.ecs.fargate-size.why',
              'Fargate sells fixed task sizes, and each CPU size accepts only a range of memory. ECS refuses to register a Fargate task definition with any other pair.',
            ),
          })),
      ),
    ),
})

const fargateNetworkMode = rule({
  id: 'wl.ecs.fargate-network-mode',
  title: 'A Fargate task uses the awsvpc network mode',
  severity: 'block',
  docUrl: DOC.taskNetworking,
  req: 'REQ-008.9',
  lesson: lesson(LESSON_IDS.ecsTask),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) =>
      c.cluster.taskDefinitions.flatMap((t) =>
        taskDefinitionIssues(t)
          .filter((i) => i.code === 'ecs-network-mode')
          .map((i) => ({
            nodeIds: c.nodeIds,
            discriminator: `task:${t.id}`,
            what: ex('wl.ecs.fargate-network-mode', 'Task definition "{{family}}": {{detail}}.', {
              family: t.family,
              detail: i.detail,
            }),
            why: ex(
              'wl.ecs.fargate-network-mode.why',
              'A Fargate task gets its own network interface in your subnet, which is exactly what awsvpc means. Bridge and host modes share the network of an EC2 instance, which Fargate does not give you.',
            ),
          })),
      ),
    ),
})

const serviceTaskMissing = rule({
  id: 'wl.ecs.service-task-missing',
  title: 'An ECS service runs a task definition that exists',
  severity: 'block',
  docUrl: DOC.services,
  req: 'REQ-008.9',
  lesson: lesson(LESSON_IDS.ecsTask),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) =>
      c.cluster.ecsServices
        .filter((s) => !c.cluster.taskDefinitions.some((t) => t.id === s.taskDefinitionId))
        .map((s) => ({
          nodeIds: c.nodeIds,
          discriminator: `ecs-service:${s.id}`,
          what: ex(
            'wl.ecs.service-task-missing',
            'ECS service "{{name}}" runs a task definition that does not exist.',
            { name: s.name },
          ),
          why: ex(
            'wl.ecs.service-task-missing.why',
            'A service keeps the desired number of tasks running from one task definition. Without it, the scheduler has no image, CPU or memory to start a task with.',
          ),
        })),
    ),
})

const launchTypeMismatch = rule({
  id: 'wl.ecs.launch-type-mismatch',
  title: 'An ECS service launch type matches its task definition',
  severity: 'block',
  docUrl: DOC.taskDefinitions,
  req: 'REQ-008.9',
  lesson: lesson(LESSON_IDS.ecsTask),
  evaluate: (ctx) =>
    eachCluster(ctx, (c) =>
      c.cluster.ecsServices.flatMap((s) => {
        const t = c.cluster.taskDefinitions.find((x) => x.id === s.taskDefinitionId)
        if (!t || t.compatibility === s.launchType) return []
        return [
          {
            nodeIds: c.nodeIds,
            discriminator: `ecs-service:${s.id}`,
            what: ex(
              'wl.ecs.launch-type-mismatch',
              'ECS service "{{name}}" launches on {{launch}}, but its task definition "{{family}}" is validated for {{compat}}.',
              { name: s.name, launch: s.launchType, family: t.family, compat: t.compatibility },
            ),
            why: ex(
              'wl.ecs.launch-type-mismatch.why',
              'A task definition lists the capacity it was checked against (requiresCompatibilities). ECS refuses to run it on a launch type that is not in that list.',
            ),
          },
        ]
      }),
    ),
})

const rules: Rule[] = [
  dataUnreadable,
  clusterKind,
  clusterMissing,
  namespaceMissing,
  duplicateName,
  deploymentSpec,
  limitBelowRequest,
  probeInvalid,
  probePortUndeclared,
  livenessKillsStartup,
  noReadiness,
  serviceSpec,
  noEndpoints,
  noReadyEndpoints,
  ingressSpec,
  ingressMissingService,
  ingressPortMismatch,
  hpaSpec,
  hpaMinMax,
  hpaTargetMissing,
  taskSpec,
  fargateSize,
  fargateNetworkMode,
  ecsServiceSpec,
  serviceTaskMissing,
  launchTypeMismatch,
]

export default rules
