---
id: ecs-task
title: ECS task definition and service
kind: component
scope: vpc
summary: An ECS task definition is the JSON blueprint of a container workload, and an ECS service keeps a desired number of tasks running from it on Fargate or EC2.
related: [k8s-deployment, k8s-service, ec2, alb, nlb, security-group, vpc, subnet]
---
## What it is

A {{Task definition}} is a blueprint for an application: a JSON text file that describes the containers that form it ([task definitions](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definitions.html)). It sets, among other things, the image of each container, how much CPU and memory the task gets, the network mode, and the capacity it runs on ([task definitions](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definitions.html)). Only the family name and the container definitions are required ([task definition parameters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html)).

A task is one running instance of a task definition in a cluster. An {{ECS service}} runs and maintains the desired number of tasks, and when a task fails or stops, the service scheduler launches another one to replace it ([task definitions](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definitions.html)).

Tasks run on one of two kinds of capacity. The launch type is either {{Fargate}}, where AWS runs the containers for you, or EC2, where the tasks run on the instances registered to your cluster ([ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)). The playground forms ask for the image, the CPU, the memory, the container port, the desired count and the launch type, and show the task definition JSON beside them.

## How it works

1. You register a task definition under a family name. Registering the same family again creates a new numbered revision ([task definition parameters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html)).
2. You create a service that names the task definition, the desired count and the launch type ([ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)).
3. The service scheduler starts tasks until the count matches, and replaces tasks that fail or that a health check marks unhealthy ([ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)).
4. By default the service starts tasks in the subnets of the cluster's VPC ([ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)).

The network mode decides how a task is wired. In `awsvpc` mode the task gets its own elastic network interface and a private IP address, like an EC2 instance. In `bridge` mode, the Linux default on EC2, the task uses Docker's virtual network on the instance, and in `host` mode it uses the instance's own network ([task networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-networking.html)). On Fargate the `awsvpc` mode is required ([task definition parameters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html)).

Fargate also sells fixed task sizes. A task of `256` CPU units can have `512`, `1024` or `2048` MiB of memory, and each larger CPU size accepts its own memory range ([task definition parameters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html)). The playground blocks a pair that Fargate does not offer.

A service can sit behind a load balancer, which spreads traffic over the tasks of the service ([ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)). This is the counterpart of a Kubernetes Service and Ingress.

Example: a task definition `api` uses the image `nginx`, `512` CPU units, `1024` MiB, container port `80`, `awsvpc` mode and Fargate. A service `api` runs it with a desired count of `2`. The playground draws two tasks in the cluster.

## When to use

- For containers you want to run on AWS without operating Kubernetes, on Fargate or on your own EC2 instances ([ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)).
- For long-running stateless services behind a load balancer: the service scheduler is the recommended tool for them ([ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)).
- When you do not want to run instances yourself: the Fargate launch type starts tasks without EC2 instances registered to your cluster ([ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)).

## When not to use

- When you need the Kubernetes API, its tooling or its objects such as Ingress and HPA: use EKS and the Kubernetes lessons instead ([EKS compute](https://docs.aws.amazon.com/eks/latest/userguide/eks-compute.html)).
- A task definition that bakes in host networking when you want an isolated network interface for each task: choose `awsvpc` ([task networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-networking.html)).

## Compared with

- **ECS service vs Kubernetes Deployment:** both keep a number of copies running and replace failed ones. A service runs tasks from a task definition, and a Deployment manages pods on cluster nodes ([ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html), [Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)).
- **Fargate vs EC2 launch type:** Fargate needs `awsvpc` and fixed task sizes, while EC2 offers more network modes on instances you manage ([task networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-networking.html)).
- **ECS task vs EC2 instance:** a task in `awsvpc` mode has the same networking properties as an instance, with its own interface and address ([task networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-networking.html)).

## Limits and quotas

| Item | Value | Source |
|---|---|---|
| Task CPU on Fargate | 256, 512, 1024, 2048, 4096, 8192 or 16384 units in the sizes the playground offers | [task definition parameters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html) |
| Memory for 256 CPU units | 512, 1024 or 2048 MiB | [task definition parameters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html) |
| Memory for 1024 CPU units | 2048 up to 8192 MiB in steps of 1024 | [task definition parameters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html) |
| Network mode on Fargate | `awsvpc` is required | [task definition parameters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html) |
| Network modes on EC2 (Linux) | `awsvpc`, `bridge`, `host` and `none`; `bridge` is the default | [task networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-networking.html) |
| Protocol of a port mapping | `tcp` or `udp`, `tcp` by default | [task definition parameters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html) |
| Task CPU and memory in the JSON | Written as strings, in CPU units and MiB, as the documentation shows | [task definition parameters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html) |

## Cost model

With the Fargate launch type you pay for the vCPU and memory a task requests while it runs, and with the EC2 launch type you pay for the instances ([Fargate pricing](https://aws.amazon.com/fargate/pricing/), [ECS pricing](https://aws.amazon.com/ecs/pricing/)). Rates change and vary by Region, so read the pricing pages.

- **Task size drives the bill on Fargate:** a larger CPU and memory pair costs more for every task, and the desired count multiplies it ([Fargate pricing](https://aws.amazon.com/fargate/pricing/)).
- **Load balancer:** a service behind a load balancer pays for it separately ([Elastic Load Balancing pricing](https://aws.amazon.com/elasticloadbalancing/pricing/)).

## Common mistakes

- **A Fargate size AWS does not sell.** `256` CPU units with `4096` MiB is not offered, so registering it fails, and the playground blocks it ([task definition parameters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html)).
- **Fargate with `bridge` or `host` networking.** Fargate needs `awsvpc`, so the playground blocks other modes ([task definition parameters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html)).
- **A service launch type the task definition was not checked for.** A task definition lists the capacity it was validated against, so run a Fargate-checked definition on Fargate ([task definition parameters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html)).
- **A service that names no existing task definition.** The scheduler has no image, CPU or memory to start tasks with ([ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)).
- **Putting CPU and memory as numbers in the JSON.** The documentation writes the task CPU as a string, so the playground writes `"512"` and not a bare number ([task definition parameters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html)).
- **Expecting the task definition to choose subnets.** A service starts tasks in the subnets of the cluster VPC by default, and the subnets are a service setting, not part of the task definition ([ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)).

## Sources

- [Amazon ECS task definitions](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definitions.html)
- [Task definition parameters for Fargate](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html)
- [Task networking options for EC2](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-networking.html)
- [Amazon ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)
- [AWS Fargate pricing](https://aws.amazon.com/fargate/pricing/)
- [Amazon ECS pricing](https://aws.amazon.com/ecs/pricing/)
