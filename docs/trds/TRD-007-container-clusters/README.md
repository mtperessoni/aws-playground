# TRD-007 Container clusters (domain half)

> Load this when you work on EKS or ECS on the canvas: components, config keys, rules, pod address maths, the load balancer plan, or when you build the simulation of pods, nodes and tasks on top of them.

status: draft · owner: Matheus · reviewed: 2026-12-16 · PRD: `../../product/prds/PRD-007-container-clusters/README.md` · ADR: `../../adr/0012-container-clusters.md` · code: `src/modules/containers/`

This round covers REQ-007.1 to REQ-007.5 and the data REQ-007.6 to .10 will need. The simulation half (scheduling, HPA, Cluster Autoscaler or Karpenter, ECS scaling, node failure) is a later round on `core/sim`.

## 1. What was built

| File | Role |
|---|---|
| `components.ts` | `ComponentDefinition[]` for `eks-cluster`, `eks-node-group`, `fargate-profile`, `ecs-cluster`, `ecs-service`, their zod schemas and settings forms |
| `ids.ts` | The five ids and `WORKLOADS_EXTENSION` |
| `rules.ts` | Aggregates the rules below, plus `ctr.conn.*` |
| `rulesEks.ts` | `ctr.eks.*`: placement, VPC and subnets, node groups, Fargate profiles, pod addresses |
| `rulesLb.ts` | `ctr.lb.*`: the load balancers the controller creates |
| `rulesEcs.ts` | `ctr.ecs.*`: placement, launch type, network mode, task size, subnets |
| `connections.ts` | The pairs the services matrix reads (`src/modules/<name>/connections.ts` convention) |
| `pods.ts` | Pure maths: pod cap, addresses per node, `placePods`, `placeFargatePods`, Fargate selectors |
| `workloads.ts` | Tolerant reader of `design.extensions.workloads` |
| `loadBalancers.ts` | `loadBalancersFor(design)`, `plannedDesign(design)`, `inTreeLoadBalancerServices(design)` |
| `analysis.ts` | `analyzeContainers(design)`: pods, nodes and subnet addresses per cluster, desired and peak |
| `topology.ts`, `kit.ts`, `fargateSizes.ts` | Subnet selection, rule helpers, the Fargate CPU and memory table |
| `examples.ts` | One minimal valid "Try it" design per component |
| `testing.ts` | Test support (real network and services modules through `core/bootstrap`) |
| `src/content/lessons/en/{eks-cluster,eks-node-group,fargate-profile,ecs-cluster,ecs-service,compare-eks-ecs}.md` | Lessons |

## 2. Components and config keys

Category `containers`, phase `next`, icon key = id. Keys are a contract for simulation, Terraform, templates and lessons: add keys, never rename or remove one; unknown keys survive. `subnetIds` is an array of subnet node ids, or comma separated text (the form has no node picker yet); **empty means automatic**.

| Id | Container | Parent | Config (default) |
|---|---|---|---|
| `eks-cluster` | yes | `vpc` | `subnetIds` ([]: every subnet of the VPC), `loadBalancerController` b (true), `nodeAutoscaler` `none`/`cluster-autoscaler`/`karpenter` (`cluster-autoscaler`), `privateEndpointOnly` b (false: the API is also public, the EKS default) |
| `eks-node-group` | no | `eks-cluster` | `subnetIds` ([]: the private subnets, else every subnet), `instanceType` s (`m5.large`, a row of `services/instanceTypes.ts`), `capacityType` `on-demand`/`spot`, `minSize` 1, `desiredSize` 2, `maxSize` 4 |
| `fargate-profile` | no | `eks-cluster` | `subnetIds` ([]: the private subnets only), `namespace` s (`default`, `*` and `?` wildcards), `labels` s (`app=web,tier=front`, empty = any) |
| `ecs-cluster` | yes | `vpc` | `subnetIds` (EC2 container instances), `launchType` `FARGATE`/`EC2`/`BOTH` (`FARGATE`; observability reads it), `ec2InstanceType` (`m5.large`), `ec2MinSize` 1, `ec2DesiredSize` 2, `ec2MaxSize` 4 |
| `ecs-service` | no | `ecs-cluster` | `launchType` `FARGATE`/`EC2`, `networkMode` `awsvpc`/`bridge`/`host`/`none` (`awsvpc`), `desiredCount` 2, `cpu` 256 (units), `memoryMiB` 512, `subnetIds`, `assignPublicIp` b (false), `scalingMetric` `none`/`cpu`/`memory` (`cpu`), `targetValue` 60, `minCount` 1, `maxCount` 10, `scaleOutCooldownSeconds` 60 and `scaleInCooldownSeconds` 300 (both assumed) |

Schemas refuse `minSize > desiredSize` or `desiredSize > maxSize` (node group, ECS instances) and a desired count outside min and max when ECS scaling is on.

### Edges

Edges end at `eks-cluster` or `ecs-service` (the workloads run inside them). Node groups and Fargate profiles are capacity and take no traffic edge (`ctr.conn.pair`). Listed pairs (`connections.ts`): `alb`/`nlb` to either end; either end to `rds`, `elasticache`, `dynamodb`, `s3`, `sqs`, `lambda`, `api-gateway`, `alb`, `nlb`; `sqs` to either end (the consumer polls). A line to a security group is the network module's. `clients` to a cluster is refused: put a load balancer in front.

## 3. Rules (REQ coverage)

| Rule id | Sev | REQ | What it says |
|---|---|---|---|
| `ctr.eks.in-vpc` | block | 007.1 | an EKS cluster sits in a VPC |
| `ctr.eks.two-azs` | block | 007.1 | subnets in at least two AZs; listed subnets exist and belong to the VPC |
| `ctr.eks.vpc-dns` | **warn** | 007.1 | the VPC has DNS hostnames and DNS resolution on (see section 8) |
| `ctr.eks.subnet-addresses` | block under 6, warn under 16 | 007.1 | free addresses in each cluster subnet |
| `ctr.eks.compute` | warn | 007.2 | the cluster has a node group or a Fargate profile |
| `ctr.eks.nodegroup.in-cluster`, `ctr.eks.fargate.in-cluster` | block | 007.2 | placement inside a cluster |
| `ctr.eks.nodegroup.subnets` | block | 007.2 | subnets of the cluster VPC |
| `ctr.eks.nodegroup.public-subnet` | warn | 007.2 | nodes in a public subnet; again when it gives no public IPv4 |
| `ctr.eks.nodegroup.instance-type` | warn (assumed) | 007.3 | the playground table knows the type |
| `ctr.eks.fargate.subnets` | block / warn | 007.2 | subnets of the VPC; warn when the VPC has no private subnet |
| `ctr.eks.fargate.private-only` | block | 007.2 | a Fargate profile accepts private subnets only |
| `ctr.eks.pods` | warn | 007.3 | pods stay Pending (node cap, subnet addresses, node cannot start, Fargate subnets full), desired and peak |
| `ctr.lb.controller` | warn | 007.4 | an Ingress needs the controller |
| `ctr.lb.in-tree-service` | warn | 007.4 | a Service of type LoadBalancer without the controller gets a Classic Load Balancer |
| `ctr.lb.subnets` | warn | 007.4 | the controller finds a subnet (right scheme, 8 free addresses) |
| `ctr.lb.fargate-ip-targets` | warn | 007.4 | pods on Fargate need IP targets |
| `ctr.lb.services-rules` | warn | 007.4 | the planned load balancer passes `svc.alb.*` and `svc.nlb.*` (two AZs, gateway, public subnets, free addresses) |
| `ctr.ecs.in-vpc`, `ctr.ecs.service.in-cluster` | block | 007.5 | placement |
| `ctr.ecs.fargate-awsvpc` | block | 007.5 | Fargate tasks use awsvpc |
| `ctr.ecs.fargate-size` | block | 007.5 | a CPU and memory pair Fargate offers |
| `ctr.ecs.capacity` | warn | 007.5 | an EC2 service needs EC2 capacity in its cluster; a Fargate service in an EC2-only cluster |
| `ctr.ecs.instance-type` | warn (assumed) | 007.5 | the playground table knows the type |
| `ctr.ecs.subnets` | block | 007.5 | awsvpc services use at most 16 existing subnets of one VPC |
| `ctr.ecs.public-ip` | warn | 007.5 | Fargate in public subnets needs a public IP; a public IP in a private subnet does nothing |
| `ctr.ecs.subnet-addresses` | warn | 007.5 | awsvpc tasks and container instances fit the free addresses |
| `ctr.conn.pair` | block | 007.4 | no line between two container components or to a Region, AZ, VPC or subnet |
| `ctr.conn.same-vpc` | warn | 007.4 | a load balancer and its container targets are in one VPC |

Every rule has a verified `docUrl` (read on 2026-12-16), a `req`, a lesson reference, and an allowed and a refused or warned test in `rules.test.ts` or `loadBalancers.test.ts`.

## 4. Pod addresses (REQ-007.3)

`pods.ts` holds the maths; `analysis.ts` applies it to a design.

- `maxPodsPerNode(spec, { managed })` = ENIs x (IPv4 per ENI - 1) + 2 (an `m5.large` holds 29); a managed node group also caps it at 110 below 30 vCPUs and at 250 from 30 vCPUs. `appPodCapacity` is that minus the two host-network pods (27 for an `m5.large`): those two take no pod address.
- `ipsConsumedByNode(spec, pods, { warmEnis })`: one address per attached ENI plus one per pod (the tenth pod of an `m5.large` needs a second ENI, which costs two addresses). `warmEnis` models the VPC CNI's spare ENIs and is 0 until the simulation decides.
- `placePods(count, nodes, freeIps)`: spreads pods over nodes (fewest first); a pod stays Pending for `node-cap` (every node full) or `subnet-ips` (a node with room sits in a subnet with no address). A node whose subnet has no address does not start (`nodesWithoutIp`).
- `placeFargatePods(count, subnetIds, freeIps)`: one address per pod, spread over the profile subnets.
- `analyzeContainers(design)`: per cluster, two scenarios. **desired**: replicas on desired nodes. **peak**: every HPA at its maximum, node groups at their maximum unless `nodeAutoscaler` is `none`. Free addresses start from the services module's count (`usedAddresses`) minus ECS awsvpc tasks and EC2 container instances, and clusters in one VPC compete in id order. A pod goes to the first Fargate profile (by name) whose namespace and labels match, else to the nodes.

## 5. The `workloads` extension (read only)

PRD-008 writes `design.extensions.workloads`; this module reads it with defaults (`workloads.ts`):

| Object | Fields read (all optional but `id` and `clusterId`) |
|---|---|
| `deployments[]` | `id`, `name`, `clusterId` (an `eks-cluster` node id), `namespace` (`default`), `replicas` (1), `labels`, `hpa.maxReplicas` or `maxReplicas` |
| `services[]` | `id`, `name`, `clusterId`, `namespace`, `type` (`ClusterIP`/`NodePort`/`LoadBalancer`), `selector`, `loadBalancerClass`, `scheme`, `targetType`, `subnets`, `annotations` |
| `ingresses[]` | `id`, `name`, `clusterId`, `namespace`, `className` (`alb`), `groupName`, `scheme`, `targetType`, `subnets`, `annotations`, `serviceIds` |

A named field wins over the same setting as an annotation (`alb.ingress.kubernetes.io/scheme`, `.../target-type`, `.../subnets`, `.../group.name`, `service.beta.kubernetes.io/aws-load-balancer-scheme`, `-nlb-target-type`, `-subnets`, `-type`). PRD-008 may add fields; it should keep these names.

## 6. Load balancers (REQ-007.4)

`loadBalancersFor(design)` returns `PlannedLoadBalancer[]`: `id` (`lb:<cluster>:<ingress or group or service>`), `clusterId`, `kind` (`alb`/`nlb`), `scheme`, `subnetIds`, `subnetsFrom` (`discovery` or `annotation`), `targetType`, `fargateTargets`, `sources`.

- An Ingress of class `alb` makes an ALB; Ingresses of one group share it. A Service of type LoadBalancer makes an NLB. With the controller off (`loadBalancerController: false`) nothing is created, and a Service of type LoadBalancer falls to the in-tree provider (a Classic Load Balancer).
- Scheme `internal` by default; `internet-facing` only when the object says so. Discovery: the public (internet-facing) or private (internal) subnets of the cluster VPC, one per AZ, lowest id, at least 8 free addresses; a `subnets` annotation overrides. Public or private comes from the routes (`isPublicSubnet`), the controller's own fallback when no role tags exist.
- Target type `instance` by default, `ip` when asked; `fargateTargets` is true when a pod behind it matches a Fargate profile.
- `plannedDesign(design)` adds each plan as an `alb` or `nlb` node (parent: the VPC, `subnetIds`: the plan) so `ctr.lb.services-rules` can run `svc.alb.in-vpc`, `.two-azs`, `.internet-gateway`, `.public-subnets`, `.subnet-size` and `svc.nlb.in-vpc`, `.subnets` over it. The findings are warnings on the cluster.

## 7. Tests

`pods.test.ts` (unit and fast-check properties: pods conserved, caps respected, subnets never overdrawn, more addresses never place fewer pods, `distribute`, wildcard matching), `rules.test.ts` (REQ-007.1 to .5, one allowed and one refused or warned case per rule, palette drops through `proposePlacement` and `proposeConfig`), `loadBalancers.test.ts` (REQ-007.4), `connections.test.ts` (every ordered pair between a container component and a service or `clients` is listed or refused naming the pair), `components.test.ts`, `examples.test.ts` (no finding at all under every registered rule), and `src/integration/examples.test.ts`. The e2e of REQ-007.4 (an Ingress in the UI) waits for PRD-008's forms.

## 8. Differences between the PRD and the AWS documentation

| PRD | The documentation says | Handling |
|---|---|---|
| REQ-007.1 "DNS hostnames off: refused" | The VPC must have DNS hostnames and DNS resolution, "otherwise, nodes can't register". It describes a cluster that does not work, not a rejected request | `ctr.eks.vpc-dns` is a `warn`; the change to `block` is one line if the owner wants the PRD wording |
| REQ-007.1 (subnets) | At least 6 free addresses in each subnet, 16 recommended; subnets can be public or private, private recommended | Added `ctr.eks.subnet-addresses` |
| REQ-007.3 formula | The `+ 2` is the VPC CNI and kube-proxy pods, which "don't consume a Pod IP address"; managed node groups (no custom AMI) cap `maxPods` at 110 below 30 vCPUs and 250 above, "which takes precedence" | `maxPodsPerNode` takes `managed`; `appPodCapacity` subtracts the two host-network pods; nodes also take one address per ENI |
| REQ-007.4 "a Service of type LoadBalancer creates an NLB" | Only with the AWS Load Balancer Controller (it claims such Services by default from version 2.5); without it the in-tree provider creates a Classic Load Balancer | `loadBalancerController` setting; `ctr.lb.in-tree-service` |
| REQ-007.4 "internal by default" | True for NLB (EKS guide) and for the ALB annotation (`scheme` default `internal`, controller documentation). Discovery needs role tags, 8 free addresses per subnet, one subnet per AZ | Modelled; the playground derives public or private from routes instead of tags |
| REQ-007.4 "IP targets for pods on Fargate" | "The IP target type is required when target Pods are running on Fargate"; the default is `instance` | The plan shows the configured type and `ctr.lb.fargate-ip-targets` warns |
| REQ-007.5 evidence URL `task-networking.html` | That page now describes the EC2 launch type only; the awsvpc requirement for Fargate is on `task_definition_parameters.html` and `fargate-task-networking.html` | Rules cite those pages |
| REQ-007.2 | Nodes must be in the VPC of the cluster subnets but not in the same subnets; Fargate profiles accept private subnets only | As the PRD |

## 9. For the simulation round

- Data is ready: `PodNode` lists (instance type, subnet, managed) from `analyzeContainers(design).clusters[i].desired.nodes`; pod counts and HPA maxima from the `workloads` reader; node group min, desired and max; `nodeAutoscaler`; ECS `desiredCount`, `minCount`, `maxCount`, `scalingMetric`, `targetValue`, cooldowns, `launchType`, and the EC2 instance count of the cluster.
- Still to decide there: CPU and memory requests (REQ-007.6, the `Deployment` has no request fields yet), node launch time (REQ-007.8), Fargate task start time, the ECS cooldown defaults (assumed, not in the docs read), warm ENIs in `ipsConsumedByNode`, and where `src/modules/containers/sim.ts` hooks in.
- Pods and tasks are not canvas nodes, so charts should key on the cluster or service node id.

## 10. Not modelled, and open questions

Not modelled: ECS Managed Instances and Auto Mode (named in the lessons as outside the model), EKS endpoint access, IPv6 pods, custom networking, security groups for pods, secondary CIDR blocks for pods, `maxPodsExpression`, ECS task networking limits per instance (ENI trunking), Service Connect, egress rules for pods (a private node without NAT or endpoints cannot pull images: the services module's `svc.conn.egress-*` judge instances, not pods).

| # | Question | Adopted default |
|---|---|---|
| 1 | Is the `workloads` shape above what PRD-008 will write? | Read tolerantly; PRD-008 adapts or extends it |
| 2 | Should VPC DNS off refuse a cluster (PRD wording) or warn (docs wording)? | Warn |
| 3 | Should an ECS cluster also be allowed at the Region level? | No: it is drawn in the VPC of its tasks (ADR-0012) |
| 4 | ECS scaling cooldown defaults (60 s out, 300 s in) | Assumed, not from the docs |
| 5 | A Service in a private subnet reaching S3 needs NAT or an endpoint | Not judged yet for pods |

## 11. Terraform (PRD-010, `terraform.ts`)

One mapper per component (`STRICT_TF_COVERAGE=1` passes). Config keys are those of section 2.

| Component | Resources |
|---|---|
| `eks-cluster` | `aws_eks_cluster` (`vpc_config.subnet_ids` from the cluster subnets), cluster IAM role with `AmazonEKSClusterPolicy`, output with the cluster name |
| `eks-node-group` | `aws_eks_node_group` (instance type, min, desired and max are variables; `capacity_type`; `ami_type` follows the instance architecture; `ignore_changes` on `desired_size` when the cluster has a node autoscaler), node role with the three EKS node policies |
| `fargate-profile` | `aws_eks_fargate_profile` (private subnets, selector namespace is a variable, labels), pod execution role |
| `ecs-cluster` | `aws_ecs_cluster`; Fargate capacity: `aws_ecs_cluster_capacity_providers` with `FARGATE`; EC2 capacity adds the ECS-optimized AL2023 AMI (SSM parameter), role and instance profile, launch template (registers the instance with `ECS_CLUSTER`), `aws_autoscaling_group` and `aws_ecs_capacity_provider` |
| `ecs-service` | `aws_ecs_task_definition` (task CPU and memory, network mode, image and container port are variables), `aws_ecs_service` (awsvpc network configuration, security groups by edge, `ignore_changes` on `desired_count` when scaling), execution role on Fargate, a target group and an `aws_lb_listener_rule` (ALB) or `aws_lb_listener` (NLB) per drawn load balancer, `aws_appautoscaling_target` and a target tracking policy when `scalingMetric` is `cpu` or `memory` |

Not generated: the AWS Load Balancer Controller, Kubernetes objects, pods and the task IAM role (the design does not say what a task may call). The default image is `public.ecr.aws/nginx/nginx:1.23` (a variable). The ECS-optimized AMI parameter name is from `retrieve-ecs-optimized_AMI.html`. Observability reads `launchType` on `ecs-service` and `ecs-cluster` (`FARGATE`, `EC2`; a cluster may also say `BOTH`, which it treats as EC2).
