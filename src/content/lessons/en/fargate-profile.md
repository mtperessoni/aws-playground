---
id: fargate-profile
title: Fargate profile
kind: component
scope: subnet
summary: A Fargate profile tells EKS which pods run on Fargate; each pod gets its own microVM and its own address in a private subnet, with no node of yours to manage.
related: [eks-cluster, eks-node-group, ecs-service, subnet, nat-gateway, alb]
---
## What it is

A {{Fargate profile}} declares which pods of an {{EKS}} cluster run on {{Fargate}}, through selectors that match a namespace and optional labels ([Fargate profile](https://docs.aws.amazon.com/eks/latest/userguide/fargate-profile.html)). A pod that matches a selector at the moment it is scheduled goes to Fargate instead of to a node ([Fargate profile](https://docs.aws.amazon.com/eks/latest/userguide/fargate-profile.html)). With Fargate you do not provision, configure or scale virtual machines for those pods ([EKS Fargate](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)).

On the canvas the profile sits inside its [EKS cluster](lesson:eks-cluster) and lists the private subnets its pods use.

## How it works

**Selectors.** A profile holds selectors, and each selector needs a namespace and can add labels ([Fargate profile](https://docs.aws.amazon.com/eks/latest/userguide/fargate-profile.html)). A pod must carry every label of the selector to match ([Fargate profile](https://docs.aws.amazon.com/eks/latest/userguide/fargate-profile.html)). The characters `*` and `?` work as wildcards in namespaces, label keys and label values ([Fargate profile](https://docs.aws.amazon.com/eks/latest/userguide/fargate-profile.html)). When several profiles match, Fargate picks the one whose name sorts first ([Fargate profile](https://docs.aws.amazon.com/eks/latest/userguide/fargate-profile.html)).

**Private subnets only.** Pods on Fargate get no public IP address, so a profile accepts only private subnets with no direct route to an internet gateway ([Fargate profile](https://docs.aws.amazon.com/eks/latest/userguide/fargate-profile.html)). The VPC therefore needs private subnets, and for outbound traffic a NAT gateway or VPC endpoints ([EKS Fargate](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)).

**One microVM and one address per pod.** Each Fargate pod has its own compute boundary and does not share a kernel, CPU, memory or network interface with another pod ([EKS Fargate](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)). The pod takes an address from a subnet of the profile, and Amazon EKS and Fargate spread pods over the subnets of the profile ([Fargate profile](https://docs.aws.amazon.com/eks/latest/userguide/fargate-profile.html)). When the subnets are full, new pods stay Pending.

**Load balancers.** Network Load Balancers and Application Load Balancers reach Fargate pods with IP targets only ([EKS Fargate](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)). On an Ingress that means setting the target type annotation to `ip` ([Application load balancing](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)).

**Worked example.** A profile selects the namespace `default` and lists two /24 private subnets in two zones. A deployment of 10 replicas in `default` runs as 10 microVMs, five in each subnet, and takes 10 addresses of the 502 that the two subnets offer after AWS keeps 5 of each ([Subnet CIDR blocks](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html), [Fargate profile](https://docs.aws.amazon.com/eks/latest/userguide/fargate-profile.html)).

## When to use

- Pods that should not share a kernel or node resources with other pods, because each runs in its own VM ([EKS Fargate](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)).
- A cluster where you do not want to choose instance types, scale node groups or patch node operating systems ([EKS Fargate](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)).
- Spiky or small workloads where paying per pod for its vCPU and memory is simpler than keeping nodes ([EKS pricing](https://aws.amazon.com/eks/pricing/)).

## When not to use

- Workloads that need DaemonSets, privileged containers, HostPort or HostNetwork, GPUs, or EBS volumes: Fargate does not support them ([EKS Fargate](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)).
- Pods that must run in a public subnet, which Fargate does not allow ([EKS Fargate](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)).
- Pods that need Spot capacity, which EKS does not offer on Fargate ([EKS Fargate](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)).

## Compared with

- **Managed node group.** A node group shares nodes among pods, lets you pick the instance type and needs you to update node images ([Manage compute resources by using nodes](https://docs.aws.amazon.com/eks/latest/userguide/eks-compute.html)). See [EKS managed node group](lesson:eks-node-group).
- **ECS on Fargate.** The same engine runs ECS tasks, with one network interface per task ([Fargate task networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html)). See [ECS service](lesson:ecs-service).

## Limits and quotas

| Item | Value | Source |
|---|---|---|
| Fargate profiles per cluster | 10, adjustable | [EKS quotas](https://docs.aws.amazon.com/general/latest/gr/eks.html) |
| Selectors per profile | 5, adjustable | [EKS quotas](https://docs.aws.amazon.com/general/latest/gr/eks.html) |
| Label pairs per selector | 5, adjustable | [EKS quotas](https://docs.aws.amazon.com/general/latest/gr/eks.html) |
| Fargate On-Demand vCPUs running at once | 6 by default, adjustable | [EKS quotas](https://docs.aws.amazon.com/general/latest/gr/eks.html) |
| Subnets | private only | [Fargate profile](https://docs.aws.amazon.com/eks/latest/userguide/fargate-profile.html) |
| Profiles | cannot be changed after creation: replace them | [Fargate profile](https://docs.aws.amazon.com/eks/latest/userguide/fargate-profile.html) |

## Cost model

- Fargate bills the vCPU and memory a pod uses, by the second with a one-minute minimum ([Fargate pricing](https://aws.amazon.com/fargate/pricing/)).
- The EKS cluster fee applies as for any cluster ([EKS pricing](https://aws.amazon.com/eks/pricing/)).
- Pods that finish still cost money until you delete them, so a Job needs a clean-up time ([EKS Fargate](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)).

## Common mistakes

- **Choosing a public subnet.** The canvas refuses it, because pods on Fargate get no public IP ([Fargate profile](https://docs.aws.amazon.com/eks/latest/userguide/fargate-profile.html)).
- **A VPC with no private subnet.** The profile has nowhere to place pods ([EKS Fargate](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)).
- **A selector that matches nothing.** Pods that do not match a profile at scheduling time can stay Pending ([EKS Fargate](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)).
- **Instance targets behind a load balancer.** Fargate pods have no node of yours, so use IP targets ([Application load balancing](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)).
- **No path out of the private subnets.** Pods need a NAT gateway for AWS services, or endpoints in a cluster without internet access ([EKS Fargate](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)). See [NAT gateway](lesson:nat-gateway).

## Sources

- [Define which Pods use AWS Fargate when launched](https://docs.aws.amazon.com/eks/latest/userguide/fargate-profile.html)
- [Simplify compute management with AWS Fargate](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)
- [Route application and HTTP traffic with Application Load Balancers](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)
- [Manage compute resources by using nodes](https://docs.aws.amazon.com/eks/latest/userguide/eks-compute.html)
- [Amazon ECS task networking options for Fargate](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html)
- [Amazon EKS endpoints and quotas](https://docs.aws.amazon.com/general/latest/gr/eks.html)
- [Subnet CIDR blocks](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html)
- [Amazon EKS pricing](https://aws.amazon.com/eks/pricing/)
- [AWS Fargate pricing](https://aws.amazon.com/fargate/pricing/)
