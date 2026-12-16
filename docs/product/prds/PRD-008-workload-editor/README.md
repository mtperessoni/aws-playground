# PRD-008 Workload editor

> Load this when you work on the friendly forms that create Kubernetes objects (Deployment, Service, Ingress, HPA, probes) and ECS task definitions and services, the inside-cluster view, and the generated YAML or JSON.

status: in-review
owner: Matheus · approver: Matheus · reviewed: 2026-12-16 · vision: ../../vision.md · TRD: none yet (../../trds/TRD-008-workload-editor/README.md)

## Problem and evidence

Writing Kubernetes YAML by hand is the first wall learners hit, and a typo in a label selector silently leaves a Service with no endpoints. Forms that build the objects visually, while showing the YAML they produce, teach the model without the wall. Evidence: the owner's narration ("criar um service e um deployment, ter uma configuração mais user-friendly através de layout").

## Users and scenarios

| Who | Triggers or does | Gets |
|---|---|---|
| Learner | Opens a cluster and adds workloads through forms | Objects drawn inside the cluster, with their YAML beside them |
| Learner | Wires a Service to a Deployment | A visible selector match, or a warning when nothing matches |

Journey: 1. Open the cluster view 2. Create workloads 3. Expose them 4. Read the generated YAML

## Goals and metrics

| Goal | Metric |
|---|---|
| Generated objects are valid | 100 % of generated YAML passes kubeconform against the targeted Kubernetes version in CI |
| Forms are enough | Every object in the HA-on-EKS template can be created through forms alone, with no YAML typed |

## Non-goals

| Not doing | Why |
|---|---|
| Editing YAML by hand in the skeleton of this PRD | The forms are the teaching path; YAML is shown read-only |
| StatefulSets, Jobs, CronJobs, ConfigMaps, Secrets | Added on demand after the first workload lesson |
| Helm charts | Packaging is beyond a first cluster lesson |

## Requirements

| ID | Requirement (EARS) | Acceptance check | Phase | Evidence |
|---|---|---|---|---|
| REQ-008.1 | When the learner opens a cluster node, the playground shall show an inside-cluster view with namespaces, nodes and pods. | e2e: double-click EKS, assert nodes and namespace "default" shown | next | narration |
| REQ-008.2 | The playground shall create a Deployment from a form with name, image, replicas, CPU and memory requests and limits, container ports and labels. | e2e: submit the form, assert N pods drawn and YAML shows the fields | next | narration |
| REQ-008.3 | The playground shall create a Service of type ClusterIP, NodePort or LoadBalancer from a form whose selector is picked from existing Deployment labels. | e2e: create Service selecting app=web, assert edge to the Deployment's pods | next | narration |
| REQ-008.4 | If a Service's selector matches no pod, then the playground shall warn that the Service has no endpoints. | e2e: selector app=wrong, assert warning | next | kubernetes.io/docs/concepts/services-networking/service/ |
| REQ-008.5 | The playground shall create an Ingress from a form routing hosts and paths to Services. | e2e: route /api to service api, assert rule drawn | next | kubernetes.io/docs/concepts/services-networking/ingress/ |
| REQ-008.6 | The playground shall create a HorizontalPodAutoscaler from a form with min and max replicas and a CPU target. | e2e: HPA 2–10 at 70 %, assert YAML and link to the Deployment | next | kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/ |
| REQ-008.7 | The playground shall set readiness and liveness probes in the Deployment form, and the simulation shall send traffic only to ready pods. | unit: pod not ready receives 0 requests | next | kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/ |
| REQ-008.8 | While the learner edits any workload form, the playground shall show the generated manifest read-only beside the form, updated on each change. | e2e: change replicas, assert YAML updates | next | narration |
| REQ-008.9 | The playground shall create an ECS task definition and service from forms with image, CPU, memory, port, desired count and launch type. | e2e: submit, assert tasks drawn and task-definition JSON shown | next | docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definitions.html |
| REQ-008.10 | The playground shall link each object form to a lesson on that object kind (Deployment, Service, Ingress, HPA, probes, ECS task). | e2e: info on the Service form opens the Service lesson | next | PRD-005 |

## Open questions

| # | Question | REQ | Owner | Due | Adopted default |
|---|---|---|---|---|---|
| 1 | Which Kubernetes version do the forms and the schema check target? | REQ-008.2 | Matheus | before TRD-008 | The newest version EKS supports in standard support at design time |

## Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-12-16 | YAML is shown read-only beside the forms | Learners see the real manifest without having to type it |

## Dependencies

- PRD-007 (clusters this editor works inside), PRD-004 (simulation of the workloads), PRD-005 (object lessons).
