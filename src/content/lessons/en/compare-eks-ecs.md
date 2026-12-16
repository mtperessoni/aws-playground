---
id: compare-eks-ecs
title: EKS or ECS
kind: comparison
summary: Compare running containers on Kubernetes with EKS or on AWS-native ECS, by control plane, objects, networking, exposure, scaling, portability and price.
related: [eks-cluster, eks-node-group, fargate-profile, ecs-cluster, ecs-service, alb, nlb]
---
## Summary

Both services run your containers on AWS, and both can run them on Fargate, where AWS owns the servers ([Choosing an AWS container service](https://docs.aws.amazon.com/decision-guides/latest/containers-on-aws-how-to-choose/choosing-aws-container-service.html)). The choice is an operating model: a Kubernetes model with EKS, or an AWS-native model with ECS ([Choosing an AWS container service](https://docs.aws.amazon.com/decision-guides/latest/containers-on-aws-how-to-choose/choosing-aws-container-service.html)). Pick EKS for the Kubernetes API, its ecosystem and portability. Pick ECS for lower operational overhead and no Kubernetes control plane to learn. Many teams use both to varying degrees ([Choosing an AWS container service](https://docs.aws.amazon.com/decision-guides/latest/containers-on-aws-how-to-choose/choosing-aws-container-service.html)).

## Decision table

| Criterion | [EKS](https://docs.aws.amazon.com/eks/latest/userguide/what-is-eks.html) | [ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/Welcome.html) |
|---|---|---|
| Control plane | AWS manages the Kubernetes control plane for you ([What is Amazon EKS](https://docs.aws.amazon.com/eks/latest/userguide/what-is-eks.html)) | A fully managed orchestrator with no control plane to manage ([What is Amazon ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/Welcome.html)) |
| What you describe | Kubernetes objects for pods, with the Kubernetes API and ecosystem ([Choosing an AWS container service](https://docs.aws.amazon.com/decision-guides/latest/containers-on-aws-how-to-choose/choosing-aws-container-service.html)) | A task definition and a service that keeps a number of tasks running ([Amazon ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)) |
| Where it sits | A cluster is created on a VPC with subnets in at least two Availability Zones ([Networking requirements](https://docs.aws.amazon.com/eks/latest/userguide/network-reqs.html)) | A cluster is regional, and each service picks the subnets of its VPC ([Amazon ECS clusters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/clusters.html)) |
| Addresses | Each pod takes an address from the VPC, so pods per node follow the network interfaces of the instance ([Choose an instance type](https://docs.aws.amazon.com/eks/latest/userguide/choosing-instance-type.html)) | In awsvpc mode each task gets its own network interface and address ([Fargate task networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html)) |
| Serverless compute | Pods run on Fargate through a Fargate profile, in private subnets ([Fargate profile](https://docs.aws.amazon.com/eks/latest/userguide/fargate-profile.html)) | Tasks run on Fargate and the network mode must be awsvpc ([Task definition parameters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html)) |
| Exposing it | The AWS Load Balancer Controller creates an ALB for an Ingress and an NLB for a Service ([AWS Load Balancer Controller](https://docs.aws.amazon.com/eks/latest/userguide/aws-load-balancer-controller.html)) | A service registers its tasks with an Application or Network Load Balancer target group ([Service load balancing](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/service-load-balancing.html)) |
| Scaling | You scale pods and nodes, with Karpenter or Cluster Autoscaler for node groups ([Choosing an AWS container service](https://docs.aws.amazon.com/decision-guides/latest/containers-on-aws-how-to-choose/choosing-aws-container-service.html)) | Service auto scaling changes the task count through Application Auto Scaling ([Service auto scaling](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/service-auto-scaling.html)) |
| Portability | Standard Kubernetes APIs move across clouds and on premises ([Choosing an AWS container service](https://docs.aws.amazon.com/decision-guides/latest/containers-on-aws-how-to-choose/choosing-aws-container-service.html)) | AWS-native objects, with ECS Anywhere for your own servers ([Choosing an AWS container service](https://docs.aws.amazon.com/decision-guides/latest/containers-on-aws-how-to-choose/choosing-aws-container-service.html)) |
| Orchestration price | $0.10 per cluster per hour on standard support ([EKS pricing](https://aws.amazon.com/eks/pricing/)) | No extra charge for ECS orchestration ([ECS pricing](https://aws.amazon.com/ecs/pricing/)) |

## Choose EKS when

- You need the Kubernetes API and its ecosystem, or portability across clouds and on-premises environments ([Choosing an AWS container service](https://docs.aws.amazon.com/decision-guides/latest/containers-on-aws-how-to-choose/choosing-aws-container-service.html)).
- Your team already has Kubernetes skills and tooling and can take about three minor releases a year ([Choosing an AWS container service](https://docs.aws.amazon.com/decision-guides/latest/containers-on-aws-how-to-choose/choosing-aws-container-service.html)).
- You want to mix nodes and Fargate in one cluster, choosing per workload ([Manage compute resources by using nodes](https://docs.aws.amazon.com/eks/latest/userguide/eks-compute.html)).
- Pods must share a node to use its resources well, or need DaemonSets, which Fargate does not support ([EKS Fargate](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)). See [EKS managed node group](lesson:eks-node-group).

## Choose ECS when

- You prefer not to manage a Kubernetes control plane and want a simpler, serverless-oriented model ([Choosing an AWS container service](https://docs.aws.amazon.com/decision-guides/latest/containers-on-aws-how-to-choose/choosing-aws-container-service.html)).
- You want the lowest cost of orchestration, because ECS adds no charge of its own ([ECS pricing](https://aws.amazon.com/ecs/pricing/)).
- You want deployment strategies such as blue/green built into the service ([Choosing an AWS container service](https://docs.aws.amazon.com/decision-guides/latest/containers-on-aws-how-to-choose/choosing-aws-container-service.html)).
- Each task should have its own network interface, address and security groups without learning pod networking ([Fargate task networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html)). See [ECS service](lesson:ecs-service).

## Sources

- [Choosing an AWS container service](https://docs.aws.amazon.com/decision-guides/latest/containers-on-aws-how-to-choose/choosing-aws-container-service.html)
- [What is Amazon EKS](https://docs.aws.amazon.com/eks/latest/userguide/what-is-eks.html)
- [What is Amazon Elastic Container Service](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/Welcome.html)
- [Networking requirements for VPC and subnets](https://docs.aws.amazon.com/eks/latest/userguide/network-reqs.html)
- [Amazon ECS clusters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/clusters.html)
- [Amazon ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)
- [Amazon EKS pricing](https://aws.amazon.com/eks/pricing/)
- [Amazon ECS pricing](https://aws.amazon.com/ecs/pricing/)
