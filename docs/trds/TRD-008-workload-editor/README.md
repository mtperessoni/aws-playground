# TRD-008 Workload editor (domain layer)

> Load this when you build the workload forms, the cluster view or the YAML pane, or when the simulation needs pods, endpoints or readiness.

status: draft · owner: Matheus · reviewed: 2026-12-16 · PRD: ../../product/prds/PRD-008-workload-editor/README.md · ADR: ../../adr/0013-workload-model.md

## 1. What exists

`src/modules/workloads/` is the domain half of PRD-008. There is no React code yet; the forms, cluster view and YAML pane reuse this API through `index.ts`.

| File | Role |
|---|---|
| `ids.ts` | `WORKLOADS_KEY`, versions, `KUBERNETES_VERSION`, `API_VERSIONS`, lesson ids |
| `model.ts` | zod schemas and types, `readWorkloads` / `readWorkloadsSafe` / `clusterWorkloads`, `MIGRATIONS` |
| `validate.ts` | semantic checks per object (`issuesOf`, `blockingIssues`), name, label, port and Fargate-size predicates |
| `edit.ts` | pure patches: `addObject`, `updateObject`, `removeObject`, `addNamespace`, `removeNamespace`, `removeCluster`, `checkObject` (form validation), `removeObjectChecked`, `removeNamespaceChecked` (removal plus `introduces`), `asRecipe` |
| `manifests.ts` | `deploymentManifest` and siblings, `clusterYaml`, `taskDefinitionJson`, `ecsServiceJson`, `manifestText` (the text beside a form) |
| `topology.ts` | `podsOf`, `readyPods`, `endpointsOf`, `selectorChoices`, `backendsOf`, `targetOf`, `readiness` |
| `rules.ts` | 26 rules `wl.*` (discovered by `core/bootstrap.ts`) |
| `testing.ts` | test support (ajv schema check, scene, fixtures); never import from production code |
| `__schemas__/` | committed Kubernetes JSON schemas, see its README |

## 2. Data shape (`design.extensions.workloads`)

```
{ version: 1, clusters: { [eksOrEcsClusterNodeId]: {
    namespaces: string[],                       // always contains "default"
    deployments: { id, namespace, name, image, replicas, labels, resources{requests{cpuMillis,memoryMiB},limits{...}},
                   ports[{name?,containerPort,protocol}], readinessProbe?, livenessProbe?, behavior{startupSeconds,healthy} }[],
    services:    { id, namespace, name, type, selector, ports[{name?,port,targetPort,protocol,nodePort?}], scheme }[],
    ingresses:   { id, namespace, name, scheme, rules[{host?, paths[{path,pathType,serviceName,servicePort}]}] }[],
    hpas:        { id, namespace, name, targetDeployment, minReplicas, maxReplicas, cpuTargetPercent }[],
    taskDefinitions: { id, family, image, cpu, memory, containerPort, networkMode, compatibility, behavior }[],
    ecsServices: { id, name, taskDefinitionId, desiredCount, launchType }[] } } }
```

## 2b. Edit policy (final)

Creating and editing is allowed incrementally, with the findings shown before submit. Removing something that other objects depend on reports what breaks. Concretely: `checkObject` returns the form's own issues, the rules return the referential findings, and `removeObjectChecked(design, clusterId, kind, id)` returns `{ design, introduces, warnings, resolved }` where `introduces` holds the blocking findings the removal creates (for example `wl.ingress.missing-service` when the Service an Ingress uses is deleted). The UI shows them before it commits; the removal itself is not refused. No-op edits return the same design object; editing never throws on corrupt stored data (ADR-0013 items 3, 6 and 7). Rule `wl.ingress.spec` also covers a rule with a host and no path, and the manifest omits such a rule.

## 3. Requirement trace (domain side)

| REQ | Where proven |
|---|---|
| REQ-008.1 | `edit.test.ts` namespaces; `rules.test.ts` where workloads may live |
| REQ-008.2 | `edit.test.ts`, `topology.test.ts` (one pod per replica), `manifests.test.ts` (Deployment YAML shows the fields), `rules.test.ts` Deployment validity |
| REQ-008.3 | `topology.test.ts` (selector choices, endpoints), `rules.test.ts` Service validity |
| REQ-008.4 | `rules.test.ts` `wl.service.no-endpoints` |
| REQ-008.5 | `robustness.test.ts` (rule without paths, removal `introduces`), `rules.test.ts` `wl.ingress.missing-service` blocks; port mismatch warns |
| REQ-008.6 | `rules.test.ts` HPA target missing and min > max block |
| REQ-008.7 | `topology.test.ts` (not-ready pod receives 0 requests, `readyPods`), `rules.test.ts` probes |
| REQ-008.8 | `manifests.test.ts`: schema validation of every kind, determinism, property tests of "any valid form input yields valid YAML" |
| REQ-008.9 | `manifests.test.ts` ECS JSON, `rules.test.ts` ECS rules (Fargate size, network mode, launch type) |
| REQ-008.10 | lessons `k8s-deployment`, `k8s-service`, `k8s-ingress`, `k8s-hpa`, `k8s-probes`, `ecs-task`; every rule carries a `lesson` ref |
| REQ-008.1 (view), UI of .2 .3 .5 .6 .8 .9 .10 | UI round |

## 4. Kubernetes version (PRD-008 open question 1)

Target: **Kubernetes 1.37**, the newest version in EKS standard support on 2026-12-16 (EKS release 2026-10-01, end of standard support 2027-12-01; 1.36 and 1.35 are also in standard support). Source: https://docs.aws.amazon.com/eks/latest/userguide/kubernetes-versions.html. API versions: `apps/v1` Deployment, `v1` Service and Namespace, `networking.k8s.io/v1` Ingress, `autoscaling/v2` HPA. Schemas: yannh/kubernetes-json-schema `v1.37.4-standalone-strict` (see `__schemas__/README.md`); `ajv` is a dev dependency. Moving the target is a change of `ids.ts` plus fetching new schema files.

Generated YAML is written as YAML 1.1 so that values such as `yes` or `on` are quoted; the tests parse the output with both a 1.1 and a 1.2 parser.

## 5. Manifest choices

- Deployment, Service and Ingress labels are sorted by key; a bundle orders Namespaces, Deployments, Services, Ingresses, HPAs by namespace and name.
- Ingress: `ingressClassName: alb`, annotations `alb.ingress.kubernetes.io/scheme` and `target-type: ip` (required for Fargate pods). Service `LoadBalancer`: `aws-load-balancer-type: external`, `nlb-target-type: ip`, `scheme`. Sources are in the lessons and `rules.ts`.
- HPA: one Resource CPU `Utilization` metric. The Deployment manifest keeps `replicas` so the form value is visible (the HPA lesson explains the real-world advice).
- ECS: `register-task-definition` body with `cpu` and `memory` as strings; one container named after the family; `hostPort` only in `host` mode. The service body omits `networkConfiguration` (subnets come from the canvas).
- Fargate sizes are the documented combinations up to 16 vCPU.

## 6. Pods and readiness (for the cluster view and the simulation)

`podsOf(design, deployment, {ageSeconds?})` returns one pod per replica with a stable name. `readiness(deployment)` gives `readyAtSeconds` and `servingAtSeconds`:

- no readiness probe: ready at 0 s, even if the app is broken (the kubelet treats a missing probe as success);
- a probe: ready at the first probe at or after the app has started (`initialDelaySeconds`, then every `periodSeconds`), plus `successThreshold - 1` periods; never when `behavior.healthy` is false;
- a liveness probe that gives up (`initialDelaySeconds + failureThreshold * periodSeconds`) before `startupSeconds`, or an unhealthy app with a liveness probe: restart loop, never ready.

`endpointsOf(design, service)` returns `{deployments, pods, ready, notReady}`; only `ready` receive traffic. `readyPods(design, deployment)` is the same for a Deployment.

## 7. Needs of the next rounds

- **UI round:** forms call `checkObject` for inline issues and `manifestText` for the read-only pane; submit with `useDesignStore().commit(asRecipe((d) => addObject(d, clusterId, kind, input)))`. Call `removeCluster` when a cluster node is deleted. Use `selectorChoices` for the Service selector picker. Show findings with `rules.ts` ids.
- **Simulation round:** route requests across `endpointsOf(...).ready`; model HPA (`hpas[]`: min, max, `cpuTargetPercent`, 15 s sync, 300 s scale-down window) by changing the pod count, which is `replicas` clamped to the HPA bounds; start-up delay from `readiness`. Pod resource requests are in `deployments[].resources`. The scheduler needs node capacity from the containers module.
- **Containers module (PRD-007):** nothing required; it may read `clusterWorkloads(design, clusterId)` to size nodes.

## 8. Open questions and adopted defaults

| # | Question | Adopted default |
|---|---|---|
| 1 | Is a Service's namespace its Deployments' namespace only? | Yes, selection never crosses namespaces (as in Kubernetes) |
| 2 | Should `replicas` be omitted from a Deployment that an HPA targets? | No, kept visible; the lesson explains the advice |
| 3 | Container name in the Deployment | The Deployment name; one container per Deployment |
| 4 | Several ECS containers or a task role | Out of scope for this PRD round |
