# ADR-0013 Workload objects live in `extensions.workloads`, per cluster node

status: accepted · date: 2026-12-16 · PRD: ../product/prds/PRD-008-workload-editor/README.md · TRD: ../trds/TRD-008-workload-editor/README.md

## Context

Kubernetes objects (Deployment, Service, Ingress, HPA) and ECS task definitions and services are not canvas components: a learner adds many of them inside one cluster node, edits them through forms, and reads them as YAML or JSON. The engineering guide says module data that is not a node goes in `design.extensions[<module>]`.

## Decision

1. One extension key, `workloads`, with `{ version, clusters: { [clusterNodeId]: { namespaces, deployments, services, ingresses, hpas, taskDefinitions, ecsServices } } }`. Objects have their own stable `id`; Kubernetes objects are also addressed by namespace and name, as Kubernetes does.
2. The data is validated structurally on read (zod, defaults filled, unknown keys kept) and semantically by pure functions and rules. A file with a bad value still opens; rules explain it. Only unreadable data (wrong shape, newer version) makes `readWorkloads` throw; `readWorkloadsSafe` reads it as empty and a rule reports it.
3. Edits are pure `(design) -> design` functions. `asRecipe` adapts one to `useDesignStore().commit`, so each form submit is one undo step. A refused edit and a no-op (adding an existing namespace, removing something that is not there, an update that changes nothing) return the same design object, so the store records no undo step and does not mark the design dirty. Editing is total: it never throws, whatever is stored (see 7).
4. Manifests are derived, never stored: YAML (YAML 1.1 quoting, stable key and object order) and ECS JSON are generated from the objects.
5. Simulation-only behaviour (`behavior.startupSeconds`, `behavior.healthy`) is stored on the object but never written to a manifest.
6. **Edit policy.** Creating and editing is allowed incrementally: a Service may be saved before its Deployment exists, and the findings (`checkObject` for the form's own errors, the rules for the referential ones) are shown before the learner submits. Only values Kubernetes or ECS can never accept (an invalid name, a rule without a path, min above max) are refused by the form. Removing something that other objects depend on is allowed too, and reports what breaks: `removeObjectChecked` and `removeNamespaceChecked` return `introduces` (blocking findings the removal creates, from `evaluateChange`), `warnings` and `resolved`, so the UI shows them before it commits. Dependent objects stay; the rules keep flagging them.
7. **Corrupt data.** Edits read the stored extension per cluster: an unreadable cluster entry is treated as empty and replaced on the next edit of that cluster, other clusters and unknown keys are kept as stored, and data that cannot be edited safely (not an object, or written by a newer version) is left untouched (edits refuse or do nothing). `readWorkloads` still throws for the rare caller that wants to know; `readWorkloadsSafe` salvages readable clusters.
8. A `version` field and `MIGRATIONS` table make later shape changes safe, as the file format does.

## Consequences

- Deleting a cluster node leaves its workloads; the `wl.cluster.missing` rule warns and `removeCluster` cleans up. The UI round should call it on node deletion.
- The module has no component ids of its own; it references `eks-cluster` and `ecs-cluster` by string.
- Referential problems (selector matches nothing, Ingress to a missing Service) are rules, not edit refusals, because Kubernetes accepts them and the learner should see the consequence.
