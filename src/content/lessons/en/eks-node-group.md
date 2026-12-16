---
id: eks-node-group
title: EKS managed node group
kind: component
scope: vpc
summary: A managed node group is a set of EC2 worker nodes that EKS creates and updates for you; it spreads over the subnets you pick and every pod takes an address from the subnet of its node.
related: [eks-cluster, fargate-profile, auto-scaling-group, ec2, subnet, nat-gateway, compare-eks-ecs]
---
## What it is

A {{Managed node group}} automates the provisioning and lifecycle of the EC2 instances that are the {{Node|nodes}} of an {{EKS}} cluster ([Managed node groups](https://docs.aws.amazon.com/eks/latest/userguide/managed-node-groups.html)). You create, update or terminate the nodes with a single operation, and EKS drains each node before it goes ([Managed node groups](https://docs.aws.amazon.com/eks/latest/userguide/managed-node-groups.html)). Every managed node runs in an {{Auto Scaling group}} that EKS manages for you, in your own account ([Managed node groups](https://docs.aws.amazon.com/eks/latest/userguide/managed-node-groups.html)).

On the canvas the node group sits inside its [EKS cluster](lesson:eks-cluster) and lists the subnets its nodes use.

## How it works

**Subnets.** The Auto Scaling group of a node group spans every subnet you choose, so a node group over two subnets in two zones keeps nodes in both ([Managed node groups](https://docs.aws.amazon.com/eks/latest/userguide/managed-node-groups.html)). Nodes must be in the same VPC as the cluster subnets, but they do not have to use the same subnets ([Manage compute resources by using nodes](https://docs.aws.amazon.com/eks/latest/userguide/eks-compute.html)).

**Public or private.** A managed node group can launch in public or private subnets, and AWS recommends private ones ([Managed node groups](https://docs.aws.amazon.com/eks/latest/userguide/managed-node-groups.html), [Networking requirements](https://docs.aws.amazon.com/eks/latest/userguide/network-reqs.html)). In a public subnet the subnet must hand out public IPv4 addresses for the instances to join the cluster ([Managed node groups](https://docs.aws.amazon.com/eks/latest/userguide/managed-node-groups.html)). In a private subnet the nodes need a path to Amazon ECR, through a NAT gateway or through VPC endpoints ([Managed node groups](https://docs.aws.amazon.com/eks/latest/userguide/managed-node-groups.html)).

**Pods and addresses.** Each pod gets its own address, so the instance type decides how many pods fit on a node ([Choose an instance type](https://docs.aws.amazon.com/eks/latest/userguide/choosing-instance-type.html)). The default is network interfaces times (addresses per interface minus 1), plus 2 ([Choose an instance type](https://docs.aws.amazon.com/eks/latest/userguide/choosing-instance-type.html)). A managed node group also caps the result at 110 pods below 30 vCPUs and at 250 from 30 vCPUs ([Choose an instance type](https://docs.aws.amazon.com/eks/latest/userguide/choosing-instance-type.html)). The addresses come from the subnet of the node, and every node takes one too, so a small subnet can leave pods Pending long before the node is full ([Networking requirements](https://docs.aws.amazon.com/eks/latest/userguide/network-reqs.html)).

**Capacity types.** A group is On-Demand by default, or Spot when you choose it ([Managed node groups](https://docs.aws.amazon.com/eks/latest/userguide/managed-node-groups.html)). Spot nodes can be interrupted with a two-minute notice ([Managed node groups](https://docs.aws.amazon.com/eks/latest/userguide/managed-node-groups.html)).

**Worked example.** A group of `m5.large` nodes spans two /24 subnets with desired size 2. An `m5.large` has 3 network interfaces with 10 addresses each ([General purpose instance types](https://docs.aws.amazon.com/ec2/latest/instancetypes/gp.html)), so a node holds 3 x (10 - 1) + 2 = 29 pods ([Choose an instance type](https://docs.aws.amazon.com/eks/latest/userguide/choosing-instance-type.html)). The 2 are the VPC CNI and kube-proxy pods, which need no pod address, so each node runs 27 application pods and the two nodes run 54. A deployment of 60 replicas leaves 6 Pending until the group grows.

## When to use

- The default way to run Kubernetes pods on EC2 without maintaining the instances yourself ([Manage compute resources by using nodes](https://docs.aws.amazon.com/eks/latest/userguide/eks-compute.html)).
- Workloads that need specific instance types, Graviton, GPUs, or pods that share a node to use its resources well ([Manage compute resources by using nodes](https://docs.aws.amazon.com/eks/latest/userguide/eks-compute.html)).
- Stateful or fault-intolerant pods on On-Demand nodes next to fault-tolerant pods on Spot nodes in another group ([Managed node groups](https://docs.aws.amazon.com/eks/latest/userguide/managed-node-groups.html)).

## When not to use

- Pods that need hardware isolation from each other, where each pod gets its own kernel: use a [Fargate profile](lesson:fargate-profile) ([EKS Fargate](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)).
- A team that wants AWS to pick and manage the instances as well: EKS Auto Mode does that ([Choosing an AWS container service](https://docs.aws.amazon.com/decision-guides/latest/containers-on-aws-how-to-choose/choosing-aws-container-service.html)).

## Compared with

- **Fargate profile.** Fargate runs each pod in its own microVM, with no nodes to patch, while a node group shares the node among pods and you choose the instance type ([Manage compute resources by using nodes](https://docs.aws.amazon.com/eks/latest/userguide/eks-compute.html), [EKS Fargate](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)).
- **A plain Auto Scaling group.** A managed node group is an Auto Scaling group that EKS creates, tags for the Cluster Autoscaler and drains for you ([Managed node groups](https://docs.aws.amazon.com/eks/latest/userguide/managed-node-groups.html)). See [Auto Scaling group](lesson:auto-scaling-group).
- **ECS container instances.** An [ECS cluster](lesson:ecs-cluster) on EC2 also runs on instances, but ECS places tasks on them instead of pods ([What is Amazon ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/Welcome.html)).

## Limits and quotas

| Item | Value | Source |
|---|---|---|
| Managed node groups per cluster | 30, adjustable | [EKS quotas](https://docs.aws.amazon.com/general/latest/gr/eks.html) |
| Nodes per managed node group | 450, adjustable | [EKS quotas](https://docs.aws.amazon.com/general/latest/gr/eks.html) |
| Pods per node | network interfaces x (addresses per interface - 1) + 2 | [Choose an instance type](https://docs.aws.amazon.com/eks/latest/userguide/choosing-instance-type.html) |
| Cap on pods per managed node | 110 below 30 vCPUs, 250 from 30 vCPUs | [Choose an instance type](https://docs.aws.amazon.com/eks/latest/userguide/choosing-instance-type.html) |
| Pod addresses of an `m5.large` | 27, with 3 interfaces of 10 addresses | [General purpose instance types](https://docs.aws.amazon.com/ec2/latest/instancetypes/gp.html) |

## Cost model

- There is no extra charge for managed node groups: you pay for the EC2 instances, volumes and other resources they use ([Managed node groups](https://docs.aws.amazon.com/eks/latest/userguide/managed-node-groups.html)).
- Spot capacity costs less than On-Demand for fault-tolerant pods, with the risk of interruption ([Managed node groups](https://docs.aws.amazon.com/eks/latest/userguide/managed-node-groups.html)).
- Fewer, larger instances are generally better, and more nodes put more load on the API server ([Choose an instance type](https://docs.aws.amazon.com/eks/latest/userguide/choosing-instance-type.html)).

## Common mistakes

- **Nodes in public subnets.** AWS allows it and recommends private subnets, so the canvas warns ([Networking requirements](https://docs.aws.amazon.com/eks/latest/userguide/network-reqs.html)). A public subnet that does not auto-assign public IPv4 addresses leaves the nodes unable to join ([Managed node groups](https://docs.aws.amazon.com/eks/latest/userguide/managed-node-groups.html)).
- **Subnets of another VPC.** Nodes must sit in the VPC of the cluster subnets ([Manage compute resources by using nodes](https://docs.aws.amazon.com/eks/latest/userguide/eks-compute.html)), so the canvas refuses subnets of a second VPC.
- **No way out from private subnets.** Without a NAT gateway or ECR endpoints, nodes cannot pull images ([Managed node groups](https://docs.aws.amazon.com/eks/latest/userguide/managed-node-groups.html)). See [NAT gateway](lesson:nat-gateway).
- **Counting 29 pods on an `m5.large`.** Two of them are host-network pods, so 27 application pods fit ([Choose an instance type](https://docs.aws.amazon.com/eks/latest/userguide/choosing-instance-type.html)).
- **Small subnets.** A /28 holds 16 addresses, and AWS keeps 5 of them ([Subnet CIDR blocks](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html)), so nodes and pods exhaust it fast.

## Sources

- [Simplify node lifecycle with managed node groups](https://docs.aws.amazon.com/eks/latest/userguide/managed-node-groups.html)
- [Manage compute resources by using nodes](https://docs.aws.amazon.com/eks/latest/userguide/eks-compute.html)
- [Choose an optimal Amazon EC2 node instance type](https://docs.aws.amazon.com/eks/latest/userguide/choosing-instance-type.html)
- [Networking requirements for VPC and subnets](https://docs.aws.amazon.com/eks/latest/userguide/network-reqs.html)
- [Simplify compute management with AWS Fargate](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)
- [General purpose instance types](https://docs.aws.amazon.com/ec2/latest/instancetypes/gp.html)
- [Amazon EKS endpoints and quotas](https://docs.aws.amazon.com/general/latest/gr/eks.html)
- [Subnet CIDR blocks](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html)
