# ADR-0014 · Observability agents attach to their host with an edge

status: accepted · date: 2026-12-16 · deciders: Matheus · PRD: PRD-009 · TRD: `../trds/TRD-009-observability-agents/README.md`

## Context

PRD-009 puts five agents (New Relic, Datadog, CloudWatch, OpenTelemetry, Fluent Bit) on compute: installed on EC2, a DaemonSet on EKS EC2 nodes, a sidecar on Fargate, a daemon on ECS EC2, an extension or layer on Lambda. The canvas is a tree of containers plus edges. The hosts are not containers (`ec2`, `lambda`, `eks-node-group`, `fargate-profile`, `ecs-service` hold nothing), and the agent has to be draggable from the palette, valid before it is wired, and readable by rules, the simulation and Terraform.

## Decision

1. **An agent is its own node, attached to its host by an edge drawn from the agent to the host** ("installed on"). The agent's parent is wherever the learner drops it (the host's subnet in the examples); the parent carries no meaning. The edge is the only fact the rules read, and its `type` is never read, so the plain `traffic` edge the canvas draws works.
2. **The destination is a second edge, from the agent to a `backend` node.** The backend is a node outside every Region (category `external`). CloudWatch is an AWS service, so the CloudWatch agent needs no backend node.
3. **One agent node is one installation.** An agent drawn on two hosts, or two agents of one kind on one host, is a warning; the simulation multiplies by the host's replica count (nodes, pods, tasks), not by nodes on the canvas.
4. **The form is derived, never stored.** Which form the agent takes (`host-agent`, `daemonset`, `daemon`, `sidecar`, `lambda-extension`, `lambda-layer`) comes from the host component and, for ECS, its `launchType`. `config.mode` is `auto` by default; a learner who sets it explicitly is refused when the vendor has no such form on that host (DaemonSet on Fargate, daemon on ECS Fargate, Fluent Bit on Lambda).
5. **Whether the data can leave is a warning, a fact derived from the network** (`canReach` from the host to the backend, or to the internet), never a stored flag. The warning names the hop that is missing, taken from the reachability trace or from the interface endpoint a path lacks.
6. **Edges between an agent and EC2, an Auto Scaling group or Lambda are listed in `src/modules/observability/connections.ts`**, so the services connection matrix (ADR-0005) accepts them; edges to other nodes are refused by this module's own rules.

## Consequences

- No change to the design schema, the canvas or the services module: everything is a node, an edge and rules.
- The palette can answer "what does New Relic become on Lambda?" with a pure function (`agentFormFor`) before any edge exists.
- The attachment is visible and removable (delete the edge), and an agent node survives when its host is deleted: it then shows the "not attached" warning.
- A host with many replicas (a DaemonSet on ten nodes) is one agent node; per-replica effects belong to the simulation.
- The services module counts every child of a subnet as one used address. An agent dropped into a subnet is counted too, which matters only for tiny subnets; dropping agents in the VPC avoids it.

## Alternatives considered

- **The agent as a child node of the host.** Rejected: hosts are not containers, and making them containers changes the services module and the layout for one feature.
- **A config key on the host** (`agents: ['datadog']`). Rejected: the agent could not show its own egress, signals or backend, and the palette form would have nowhere to be drawn.
- **A backend setting on the agent only.** Rejected: the flow to a vendor is the picture the learner should see (REQ-009.4), so the backend is a node.
