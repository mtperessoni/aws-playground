# Architecture decision records

> Load this to find why the technical stack and structure are what they are.

Format: context, decision, consequences, alternatives. Status `accepted` unless stated. Numbers are never reused.

| ADR | Decision |
|---|---|
| [0001](0001-stack.md) | React 19 + TypeScript 7 + Vite 8, client only |
| [0002](0002-state-and-undo.md) | zustand + immer + zundo; one commit is one undo step |
| [0003](0003-persistence-and-export.md) | Local project library, autosave and a versioned JSON file as the export |
| [0004](0004-rules-engine.md) | Rules are pure functions over the whole design; a change is refused only if it adds a blocking finding |
| [0005](0005-connection-matrix.md) | Default-deny connection matrix |
| [0006](0006-simulation-engine.md) | Flow and queueing model in a Web Worker |
| [0007](0007-design-system.md) | Owned design system on Radix and Tailwind 4 tokens |
| [0008](0008-terraform-export.md) | Terraform generated from mapper registry with provenance |
| [0009](0009-lessons-content.md) | Lessons as sourced Markdown with a content lint |
| [0010](0010-module-architecture.md) | Convention-based module discovery instead of a central registry |
| [0011](0011-testing-strategy.md) | Testing pyramid and what each layer proves |
| [0014](0014-observability-agents.md) | Observability agents attach to their host with an edge |
| [0015](0015-canvas-architecture.md) | The design store is the truth; React Flow is a controlled view; drops are validated by the rules engine |
| [0012](0012-container-clusters.md) | EKS and ECS as rules over the VPC; pod IP accounting |
| [0013](0013-workload-model.md) | Workload objects live in `design.extensions.workloads`; manifests validated against Kubernetes schemas |
| [0016](0016-best-practices.md) | AWS best practices are `advice` rules, filtered by a level saved in the design |
