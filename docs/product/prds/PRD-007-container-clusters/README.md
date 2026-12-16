# PRD-007 Container clusters

> Load this when you work on EKS and ECS clusters on the canvas and in the simulation: cluster placement, node groups and Fargate, pod IP limits, load balancer controllers, pod scheduling and autoscaling.

status: in-review
owner: Matheus · approver: Matheus · reviewed: 2026-12-16 · vision: ../../vision.md · TRD: none yet (../../trds/TRD-007-container-clusters/README.md)

## Problem and evidence

Kubernetes on AWS adds a second layer of rules on top of the VPC (pods take VPC IPs, load balancers are created by a controller, nodes scale separately from pods) and learners also face the EKS vs ECS choice. A playground that teaches clusters must show both layers and both options. Evidence: the owner's narration ("simular clusters Kubernetes", "escolher tanto Kubernetes quanto…", second option assumed ECS).

## Users and scenarios

| Who | Triggers or does | Gets |
|---|---|---|
| Learner | Places an EKS or ECS cluster in a VPC | A cluster AWS would accept, with its nodes or Fargate in subnets |
| Learner | Runs load at a cluster | Pods and nodes scaling, pending pods, IP exhaustion when it happens |

Journey: 1. Place the cluster 2. Expose it 3. Run load and watch it scale

## Goals and metrics

| Goal | Metric |
|---|---|
| Cluster rules match AWS | 100 % of rules cite an AWS doc URL with allowed and refused tests |
| Scaling behaves like the real controllers | Golden scenario: a CPU spike shows HPA adding pods within 15 s sync periods, pods going Pending when nodes are full, and new nodes serving only after launch time |

## Non-goals

| Not doing | Why |
|---|---|
| Self-managed Kubernetes on EC2 | EKS and ECS are the AWS-managed paths learners meet first |
| Service mesh, operators, CRDs | Beyond a first cluster lesson |
| Editing workload objects | PRD-008 owns the Deployment, Service and task forms |

## Requirements

| ID | Requirement (EARS) | Acceptance check | Phase | Evidence |
|---|---|---|---|---|
| REQ-007.1 | The playground shall accept an EKS cluster only in a VPC that meets the EKS network requirements: subnets in at least two AZs, and DNS hostnames and DNS resolution enabled. | rule test: EKS with subnets in one AZ refused; VPC with DNS hostnames off refused | next | docs.aws.amazon.com/eks/latest/userguide/network-reqs.html |
| REQ-007.2 | The playground shall place EKS managed node groups and Fargate profiles in subnets of the cluster's VPC, refuse Fargate profiles in public subnets, and warn on node groups in public subnets. | rule test: Fargate profile in a public subnet refused | next | docs.aws.amazon.com/eks/latest/userguide/fargate-profile.html |
| REQ-007.3 | The playground shall give each pod an IP from its node's subnet and cap pods per node at ENIs × (IPv4 addresses per ENI − 1) + 2 for the instance type, marking pods Pending when the node or subnet runs out of addresses. | unit: m5.large cap is 29; a /28 subnet exhausts and pods go Pending | next | docs.aws.amazon.com/eks/latest/userguide/choosing-instance-type.html |
| REQ-007.4 | When the learner adds an Ingress or a Service of type LoadBalancer, the playground shall show the AWS Load Balancer Controller creating an ALB or an NLB respectively, internal in private subnets by default and internet-facing in public subnets only when the scheme annotation says so, with IP targets for pods on Fargate, and placed under the rules of PRD-003. | e2e: add Ingress, assert an internal ALB across two private subnets; set scheme internet-facing, assert it moves to public subnets | next | kubernetes-sigs.github.io/aws-load-balancer-controller/latest/guide/ingress/annotations/ |
| REQ-007.5 | The playground shall accept an ECS cluster with the EC2 or Fargate launch type, and require the awsvpc network mode for Fargate tasks. | rule test: Fargate task with bridge mode refused | next | docs.aws.amazon.com/AmazonECS/latest/developerguide/task-networking.html |
| REQ-007.6 | The simulation shall schedule pods on nodes by their CPU and memory requests and keep a pod Pending when no node has room. | unit: 3 nodes full, 4th pod Pending | next | kubernetes.io/docs/concepts/scheduling-eviction/kube-scheduler/ |
| REQ-007.7 | When average pod CPU exceeds the HPA target, the simulation shall add pods on 15 s sync periods and remove them only after a 300 s scale-down stabilization window. | unit: spike at t = 0, pods rise from t = 15 s; drop at t = 600 s, pods fall from t ≥ 900 s | next | kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/ |
| REQ-007.8 | When pods stay Pending for lack of capacity, the simulation shall add nodes through Cluster Autoscaler or Karpenter, serving only after node launch time. | unit: Pending pods trigger a node that becomes Ready after launch time | next | docs.aws.amazon.com/eks/latest/best-practices/cas.html; karpenter.sh/docs/concepts/ |
| REQ-007.9 | When an ECS service's target metric is breached, the simulation shall add tasks through Application Auto Scaling with its cooldown. | unit: CPU target breached, task count rises after cooldown | next | docs.aws.amazon.com/AmazonECS/latest/developerguide/service-auto-scaling.html |
| REQ-007.10 | When a node fails, the simulation shall reschedule its pods on remaining nodes or leave them Pending, and show the lost capacity on the charts. | unit: kill a node, pods reschedule or go Pending | next | kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/ |

## Open questions

| # | Question | REQ | Owner | Due | Adopted default |
|---|---|---|---|---|---|
| 1 | Is the second cluster option ECS? (The narration was cut off after "tanto Kubernetes quanto".) | REQ-007.5 | Matheus | before TRD-007 | ECS with EC2 and Fargate launch types |

## Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-12-16 | EKS VPC needs DNS settings; Ingress ALBs are internal by default; Fargate pods use IP targets | Independent fact-check against the EKS and controller docs |
| 2026-12-16 | Clusters are in the `next` phase | The skeleton already holds the end-to-end path; owner's earlier word was "seria interessante" |

## Dependencies

- PRD-002 and PRD-003 (network and load balancer rules), PRD-004 (simulation engine), PRD-008 (workload objects), PRD-005 (an EKS vs ECS comparison lesson is added with this PRD).
