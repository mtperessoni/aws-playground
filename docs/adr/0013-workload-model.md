# ADR-0013 Workload objects live in `extensions.workloads`, per cluster node

status: accepted · date: 2026-12-16 · PRD: ../product/prds/PRD-008-workload-editor/README.md · TRD: ../trds/TRD-008-workload-editor/README.md

## Context

Kubernetes objects (Deployment, Service, Ingress, HPA) and ECS task definitions and services are not canvas components: a learner adds many of them inside one cluster node, edits them through forms, and reads them as YAML or JSON. The engineering guide says module data that is not a node goes in `design.extensions[<module>]`.

## Decision

1. One extension key, `workloads`, with `{ version, clusters: { [clusterNodeId]: { namespaces, deployments, services, ingresses, hpas, taskDefinitions, ecsServices } } }`. Objects have their own stable `id`; Kubernetes objects are also addressed by namespace and name, as Kubernetes does.
2. The data is validated structurally on read (zod, defaults filled, unknown keys kept) and semantically by pure functions and rules. A file with a bad value still opens; rules explain it. Only unreadable data (wrong shape, newer version) makes `readWorkloads` throw; `readWorkloadsSafe` reads it as empty and a rule reports it.
3. Edits are pure `(design) -> design` functions. `asRecipe` adapts one to `useDesignStore().commit`, so each form submit is one undo step and a refused edit records nothing.
4. Manifests are derived, never stored: YAML (YAML 1.1 quoting, stable key and object order) and ECS JSON are generated from the objects.
5. Simulation-only behaviour (`behavior.startupSeconds`, `behavior.healthy`) is stored on the object but never written to a manifest.
6. A `version` field and `MIGRATIONS` table make later shape changes safe, as the file format does.

## Consequences

- Deleting a cluster node leaves its workloads; the `wl.cluster.missing` rule warns and `removeCluster` cleans up. The UI round should call it on node deletion.
- The module has no component ids of its own; it references `eks-cluster` and `ecs-cluster` by string.
- Referential problems (selector matches nothing, Ingress to a missing Service) are rules, not edit refusals, because Kubernetes accepts them and the learner should see the consequence.
