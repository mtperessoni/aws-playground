---
id: ecs-cluster
title: ECS cluster
kind: component
scope: vpc
summary: An ECS cluster groups the services and tasks that share capacity, on Fargate, on EC2 container instances or both; the playground draws it in the VPC its tasks run in.
related: [ecs-service, eks-cluster, compare-eks-ecs, vpc, subnet, auto-scaling-group, ec2]
---
## What it is

An {{ECS}} cluster is a logical grouping of tasks or services that provides the infrastructure capacity for your containerized applications ([Amazon ECS clusters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/clusters.html)). A cluster has no control plane for you to run: ECS is a fully managed orchestration service ([What is Amazon ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/Welcome.html)).

Clusters are specific to an AWS Region, and one of the components of a cluster is the network, a VPC and subnets, where its tasks and services run ([Amazon ECS clusters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/clusters.html)). The canvas draws the cluster inside that VPC so you can see which subnets its services use.

## How it works

**Capacity.** A cluster can hold tasks on AWS Fargate, on EC2 instances that you manage, on ECS Managed Instances, or on external instances, and it can mix them ([Amazon ECS clusters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/clusters.html)). The playground models Fargate and EC2: with Fargate AWS owns the servers, with EC2 you choose the instance type, the number of instances and the patching ([What is Amazon ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/Welcome.html)). Managed Instances are not drawn.

**Launch type.** A {{Launch type|launch type}} says where a service runs its tasks, on Fargate or on the EC2 instances registered to the cluster ([Amazon ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)). A service on the EC2 launch type finds no place for its tasks until container instances are registered with the cluster, so the canvas warns when the cluster has no EC2 capacity ([Amazon ECS clusters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/clusters.html)).

**Networking.** With EC2 capacity, ECS launches the instances in the subnet you specify and the tasks run in the instance subnet. With Fargate you give the subnet when you create the service ([What is Amazon ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/Welcome.html)). Container instances take an address each from their subnet, and in {{awsvpc}} mode so does every task ([EC2 task networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-networking.html)).

**Scaling capacity.** Service auto scaling changes the number of tasks, and for EC2 capacity an Auto Scaling group capacity provider changes the number of instances ([Amazon ECS clusters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/clusters.html)). The canvas keeps an EC2 minimum, desired and maximum for the instances.

**Worked example.** A cluster with Fargate capacity sits in a VPC with two private subnets. A service of two tasks runs on it; each task takes one address from a subnet, so the services use 2 of the 502 addresses that two /24 subnets offer ([Subnet CIDR blocks](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html), [Fargate task networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html)). Add EC2 capacity and two `m5.large` instances take 2 more.

## When to use

- You want a managed orchestrator with the lowest operational overhead and no Kubernetes control plane ([Choosing an AWS container service](https://docs.aws.amazon.com/decision-guides/latest/containers-on-aws-how-to-choose/choosing-aws-container-service.html)).
- You want to start on Fargate and move some services to EC2 later, in the same cluster ([Amazon ECS clusters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/clusters.html)).
- You want deployment strategies such as blue/green built in ([Choosing an AWS container service](https://docs.aws.amazon.com/decision-guides/latest/containers-on-aws-how-to-choose/choosing-aws-container-service.html)).

## When not to use

- You need the Kubernetes API, its ecosystem, or portability across clouds ([Choosing an AWS container service](https://docs.aws.amazon.com/decision-guides/latest/containers-on-aws-how-to-choose/choosing-aws-container-service.html)). See [EKS cluster](lesson:eks-cluster).
- You need GPUs on Fargate: Fargate has no GPU support, so use EC2 or Managed Instances ([Choosing an AWS container service](https://docs.aws.amazon.com/decision-guides/latest/containers-on-aws-how-to-choose/choosing-aws-container-service.html)).

## Compared with

- **EKS cluster.** EKS runs the Kubernetes control plane and you describe workloads as pods and deployments, while ECS uses task definitions and services ([What is Amazon EKS](https://docs.aws.amazon.com/eks/latest/userguide/what-is-eks.html), [What is Amazon ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/Welcome.html)). See [EKS or ECS](lesson:compare-eks-ecs).
- **Auto Scaling group.** A plain [Auto Scaling group](lesson:auto-scaling-group) only keeps instances; an ECS cluster also places containers on them ([Amazon ECS clusters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/clusters.html)).

## Limits and quotas

| Item | Value | Source |
|---|---|---|
| Clusters per account in a Region | 10,000, adjustable | [ECS quotas](https://docs.aws.amazon.com/general/latest/gr/ecs-service.html) |
| Services per cluster | 5,000 | [ECS quotas](https://docs.aws.amazon.com/general/latest/gr/ecs-service.html) |
| Container instances per cluster | 5,000 | [ECS quotas](https://docs.aws.amazon.com/general/latest/gr/ecs-service.html) |
| Capacity providers per cluster | 20 | [ECS quotas](https://docs.aws.amazon.com/general/latest/gr/ecs-service.html) |
| An instance registers with | one cluster at a time | [Amazon ECS clusters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/clusters.html) |

## Cost model

- ECS itself adds no charge for orchestration, so you pay for the capacity underneath ([ECS pricing](https://aws.amazon.com/ecs/pricing/)).
- With EC2 capacity you pay for the instances and volumes, billed per second with a one-minute minimum ([ECS pricing](https://aws.amazon.com/ecs/pricing/)).
- With Fargate you pay for the vCPU and memory each task requests, from the moment its image download starts ([Fargate pricing](https://aws.amazon.com/fargate/pricing/)).

## Common mistakes

- **EC2 services on a cluster without EC2 capacity.** The tasks have no instance to land on ([Amazon ECS clusters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/clusters.html)).
- **Believing the cluster lives in a subnet.** A cluster is regional, and its services pick the subnets ([Amazon ECS clusters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/clusters.html), [Amazon ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)).
- **Forgetting that awsvpc tasks use addresses.** Every task has its own network interface, so a small subnet limits the number of tasks ([Fargate task networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html)).
- **No capacity at all.** A cluster with neither Fargate nor EC2 capacity cannot run tasks ([Amazon ECS clusters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/clusters.html)).

## Sources

- [Amazon ECS clusters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/clusters.html)
- [What is Amazon Elastic Container Service](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/Welcome.html)
- [Amazon ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)
- [Amazon ECS task networking options for EC2](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-networking.html)
- [Amazon ECS task networking options for Fargate](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html)
- [Amazon ECS endpoints and quotas](https://docs.aws.amazon.com/general/latest/gr/ecs-service.html)
- [Amazon ECS pricing](https://aws.amazon.com/ecs/pricing/)
- [AWS Fargate pricing](https://aws.amazon.com/fargate/pricing/)
- [Choosing an AWS container service](https://docs.aws.amazon.com/decision-guides/latest/containers-on-aws-how-to-choose/choosing-aws-container-service.html)
- [Subnet CIDR blocks](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html)
