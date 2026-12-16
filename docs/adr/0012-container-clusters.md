# ADR-0012 Container clusters: containers in a VPC, pod addresses as maths, load balancers as a plan

status: accepted · date: 2026-12-16 · deciders: Matheus · PRD: PRD-007 · TRD: `../trds/TRD-007-container-clusters/README.md`

## Context

Kubernetes on AWS adds a second layer of rules on top of the VPC: pods take VPC addresses, a controller creates load balancers from objects in the cluster, and nodes are separate from pods. ECS has a different shape (task definitions, services, launch types). The playground must show both layers with the same rule engine, before the simulation engine exists, and PRD-008 (workload forms) will later own the Kubernetes objects.

## Decision

1. **Clusters are containers in a VPC.** `eks-cluster` and `ecs-cluster` are canvas containers placed in a `vpc`; `eks-node-group` and `fargate-profile` sit in an `eks-cluster`; `ecs-service` sits in an `ecs-cluster`. Subnets are listed in `config.subnetIds` with the services-module contract (empty means automatic). An ECS cluster is regional in AWS and its services pick the subnets, but the ECS documentation lists "the network (VPC and subnet) where your tasks and services run" as a component of the cluster, and a tree needs one VPC ancestor to judge subnets, so the playground draws the cluster where its tasks live.
2. **Pod addresses are pure maths in `pods.ts`.** The cap per node (ENIs x (IPv4 per ENI - 1) + 2, capped at 110 or 250 on managed node groups), the addresses a node takes, and the placement of pods by address are functions with no design in them. The design-level warning (`ctr.eks.pods`) and the later simulation call the same functions.
3. **Workload objects are read, not owned.** The rules read `design.extensions.workloads` (deployments, services, ingresses) through a tolerant reader that fills defaults and ignores what it does not understand. PRD-008 owns the writing side. Nothing here fails when the extension is absent.
4. **Load balancers are a plan.** `loadBalancersFor(design)` is a pure function that returns the ALBs and NLBs the AWS Load Balancer Controller would create (kind, scheme, subnets, target type). `plannedDesign` adds them to the design as `alb` and `nlb` nodes so the services module's own rules judge them; the findings come back on the cluster as warnings, because Kubernetes accepts the object and the controller fails later.
5. **Severity follows the documentation.** A requirement the docs state as "must" but whose failure is a cluster that does not work (VPC DNS attributes) is a `warn`; what the API rejects (a cluster with subnets in one AZ, Fargate bridge mode, a public subnet in a Fargate profile) is a `block`.
6. **Connections.** The containers module lists its pairs in `connections.ts` and edges end at `eks-cluster` or `ecs-service`; node groups and Fargate profiles are capacity and take no traffic edge.

## Consequences

- The simulation round starts from `PodNode`, `placePods`, `placeFargatePods` and `analyzeContainers`; it adds time, CPU and memory.
- PRD-008 can change its forms without touching any rule, as long as it keeps the field names in the TRD (or adds fields).
- A learner who draws an ECS cluster for services in two VPCs needs two clusters; AWS would allow one.
- Findings produced from planned load balancers carry the id of the cluster, so fixing them means editing the Ingress or the VPC, which the UI of PRD-008 must make visible.

## Alternatives considered

| Option | Why not |
|---|---|
| Pods as canvas nodes | Hundreds of nodes per design; replicas are a number, not a drawing, and the inside-cluster view is PRD-008's |
| Cluster-level config for pod counts | Duplicates the Deployment form and hides where the pods come from |
| Blocking rules for load balancer problems in an Ingress | The Kubernetes API accepts the object, so AWS does not refuse it at that moment; the learner must be able to add the Ingress before fixing the subnets |
| Writing the planned load balancers into the design | Would make them editable, saved and counted twice; they are derived |
| ECS cluster at the Region with services anywhere | The subnets of a service would have no VPC ancestor, so automatic subnet selection and the address rules could not run |
