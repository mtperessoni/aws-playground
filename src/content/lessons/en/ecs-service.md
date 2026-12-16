---
id: ecs-service
title: ECS service
kind: component
scope: vpc
summary: An ECS service keeps a set number of tasks running in a cluster; Fargate tasks need the awsvpc network mode and take one subnet address each.
related: [ecs-cluster, fargate-profile, alb, nlb, auto-scaling-group, subnet, nat-gateway, compare-eks-ecs]
---
## What it is

An {{ECS service}} runs and maintains a specified number of instances of a {{Task definition|task definition}} at the same time in an ECS cluster ([Amazon ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)). If a task fails or stops, the service scheduler starts another one to replace it ([Amazon ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)). A service can run behind a load balancer that spreads traffic over its tasks ([Amazon ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)).

On the canvas the service sits inside its [ECS cluster](lesson:ecs-cluster) and carries the settings of the task definition that matter for the network: launch type, network mode, CPU and memory, and the subnets.

## How it works

**Launch type.** A service launches its tasks on Fargate or on the EC2 instances registered to the cluster ([Amazon ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)).

**Network mode.** The task definition sets the network mode. The EC2 launch type supports {{awsvpc}}, bridge, host and none, while Fargate tasks must use awsvpc ([EC2 task networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-networking.html), [Task definition parameters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html)). In awsvpc mode each task gets its own network interface and a private address, with the networking properties of an EC2 instance ([EC2 task networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-networking.html)). Bridge mode uses Docker's virtual network on the instance and host mode maps container ports to the instance interface ([EC2 task networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-networking.html)).

**Subnets.** The awsvpc configuration of a service lists subnets of one VPC, and a service can list 16 subnets and 5 security groups ([AwsVpcConfiguration](https://docs.aws.amazon.com/AmazonECS/latest/APIReference/API_AwsVpcConfiguration.html)). By default the service starts in the subnets of its cluster VPC ([Amazon ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)). Bridge, host and none modes use the network of the instance, so the subnet list does not apply.

**Pulling the image.** A Fargate task needs a route to the internet to pull its image: a public IP in a public subnet, a NAT gateway in a private subnet, or an ECR interface endpoint ([Fargate task networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html)).

**Task size.** Fargate sizes a task by a CPU value and a memory range that goes with it; 256 CPU units take 512, 1024 or 2048 MiB, and 1024 units take 2048 to 8192 MiB ([Task definition parameters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html)).

**Load balancing.** A service on Fargate can use an Application Load Balancer or a Network Load Balancer, and the target group must use the `ip` target type ([Service load balancing](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/service-load-balancing.html), [Fargate task networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html)).

**Scaling.** Service auto scaling uses Application Auto Scaling to raise or lower the desired count, with scale-out and scale-in cooldowns ([Service auto scaling](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/service-auto-scaling.html)). Scale-in is conservative and waits for the cooldown to end ([Service auto scaling](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/service-auto-scaling.html)).

**Worked example.** A Fargate service of 2 tasks uses 256 CPU units and 512 MiB, awsvpc mode and two private subnets. The scheduler starts one task per subnet, each with its own network interface ([Fargate task networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html)). Switching the service to bridge mode is refused, because Fargate requires awsvpc ([Task definition parameters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html)). Switching the launch type to EC2 first makes bridge mode legal.

## When to use

- A long-running stateless application such as a web service or an API ([Amazon ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)).
- A workload that should be replaced automatically when a task fails or its health check fails ([Amazon ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)).
- Containers behind an Application Load Balancer with path-based routing, on Fargate or on EC2 ([Service load balancing](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/service-load-balancing.html)).

## When not to use

- A batch job that does its work and stops: ECS calls that a task, not a service ([What is Amazon ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/Welcome.html)).
- Work that needs the Kubernetes API or its objects ([Choosing an AWS container service](https://docs.aws.amazon.com/decision-guides/latest/containers-on-aws-how-to-choose/choosing-aws-container-service.html)). See [EKS cluster](lesson:eks-cluster).

## Compared with

- **EKS Deployment on Fargate.** A pod on Fargate also has its own microVM and address, but its selectors live in a [Fargate profile](lesson:fargate-profile) ([EKS Fargate](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)).
- **Auto Scaling group of EC2 instances.** A group keeps instances alive, while a service keeps tasks alive on instances or Fargate ([Amazon ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)). See [Auto Scaling group](lesson:auto-scaling-group).

## Limits and quotas

| Item | Value | Source |
|---|---|---|
| Tasks per service | 5,000 | [ECS quotas](https://docs.aws.amazon.com/general/latest/gr/ecs-service.html) |
| Subnets per awsvpc configuration | 16 | [ECS quotas](https://docs.aws.amazon.com/general/latest/gr/ecs-service.html) |
| Security groups per awsvpc configuration | 5 | [ECS quotas](https://docs.aws.amazon.com/general/latest/gr/ecs-service.html) |
| Target groups per service | 5 | [ECS quotas](https://docs.aws.amazon.com/general/latest/gr/ecs-service.html) |
| Tasks launched per RunTask call | 10 | [ECS quotas](https://docs.aws.amazon.com/general/latest/gr/ecs-service.html) |
| Fargate CPU values | 256, 512, 1024, 2048, 4096, 8192 and 16384 units in the playground | [Task definition parameters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html) |

## Cost model

- A service adds no ECS charge: you pay for the Fargate vCPU and memory, or for the EC2 instances ([ECS pricing](https://aws.amazon.com/ecs/pricing/)).
- Fargate bills each task from the start of its image download until it stops, rounded up to the second, with a one-minute minimum ([ECS pricing](https://aws.amazon.com/ecs/pricing/)).
- The load balancer in front is billed separately ([Service load balancing](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/service-load-balancing.html)).

## Common mistakes

- **Fargate in bridge mode.** Fargate requires awsvpc, and the canvas refuses any other mode ([Task definition parameters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html)).
- **A CPU and memory pair Fargate does not offer.** The pair must come from the Fargate table, so 256 units with 4096 MiB is refused ([Task definition parameters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html)).
- **A Fargate service in a public subnet with no public IP.** The task cannot reach the internet to pull its image ([Fargate task networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html)).
- **Subnets of two VPCs.** All the subnets of an awsvpc configuration must come from the same VPC ([AwsVpcConfiguration](https://docs.aws.amazon.com/AmazonECS/latest/APIReference/API_AwsVpcConfiguration.html)).
- **Instance targets for awsvpc tasks.** Target groups of services on Fargate must use IP targets ([Fargate task networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html)).

## Sources

- [Amazon ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)
- [Amazon ECS task definition parameters for Fargate](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html)
- [Amazon ECS task networking options for EC2](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-networking.html)
- [Amazon ECS task networking options for Fargate](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html)
- [AwsVpcConfiguration API reference](https://docs.aws.amazon.com/AmazonECS/latest/APIReference/API_AwsVpcConfiguration.html)
- [Use load balancing to distribute Amazon ECS service traffic](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/service-load-balancing.html)
- [Automatically scale your Amazon ECS service](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/service-auto-scaling.html)
- [What is Amazon Elastic Container Service](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/Welcome.html)
- [Amazon ECS endpoints and quotas](https://docs.aws.amazon.com/general/latest/gr/ecs-service.html)
- [Amazon ECS pricing](https://aws.amazon.com/ecs/pricing/)
- [Simplify compute management with AWS Fargate](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)
- [Choosing an AWS container service](https://docs.aws.amazon.com/decision-guides/latest/containers-on-aws-how-to-choose/choosing-aws-container-service.html)
