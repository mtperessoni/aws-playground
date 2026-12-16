---
id: k8s-deployment
title: Kubernetes Deployment
kind: component
scope: vpc
summary: A Deployment tells Kubernetes which container image to run, how many identical pods to keep alive and how to replace them when you change the image.
related: [k8s-service, k8s-probes, k8s-hpa, k8s-ingress, vpc, subnet]
---
## What it is

A Deployment is the Kubernetes object you write to say "run this container image, and keep this many copies of it running". It manages a set of {{Pod}}s and the ReplicaSets behind them, and it moves the cluster from its current state to the state you declared at a controlled rate ([Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)).

A Deployment is not an AWS resource. It is an object of the Kubernetes API, so it lives inside an EKS cluster, and the pods it creates take their network addresses from the subnets of the cluster's {{VPC}} ([EKS compute](https://docs.aws.amazon.com/eks/latest/userguide/eks-compute.html)). On the canvas you open an EKS cluster, pick a {{Namespace}} and fill in a form; the playground draws one pod for each replica and shows the YAML the form produces.

The manifests the playground writes target Kubernetes 1.37, the newest version in EKS standard support when this lesson was written ([EKS Kubernetes versions](https://docs.aws.amazon.com/eks/latest/userguide/kubernetes-versions.html)).

## How it works

1. You declare the Deployment with a name, an image, a replica count, resource requests and limits, container ports and labels ([Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)).
2. The Deployment controller creates a {{ReplicaSet}}, and the ReplicaSet creates the pods until the number of replicas matches ([Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)).
3. The scheduler places each pod on a node that has room for its resource requests, and the container runtime pulls the image ([resource management](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/)).
4. When you change the pod template, for example the image, the Deployment starts a new ReplicaSet and scales it up while it scales the old one down ([Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)).

The Deployment finds its pods with a {{label selector}}. The selector must select a label defined in the pod template, which is why the playground writes the same labels into both ([Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)). In `apps/v1` the selector is immutable after creation, so a different selector means deleting and creating the Deployment again ([Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)).

Resource requests and limits do different jobs. The request is what the scheduler reserves for the container, and the limit is the ceiling the container may use ([resource management](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/)). A {{Horizontal Pod Autoscaler}} measures CPU use against the request, so a Deployment that is autoscaled needs one ([autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)).

Example: a Deployment `web` runs the image `nginx` with three replicas, the label `app=web`, a CPU request of `250m` and a memory ceiling of `512Mi`. The playground draws three pods in the cluster view, and the YAML beside the form shows `replicas: 3` and the same label in the selector and in the pod template.

## When to use

- For a stateless service that has to keep a fixed number of identical copies running, such as a web front end or an API ([Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)).
- When you want rolling updates, so a new image replaces the old pods step by step instead of all at once ([Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)).
- Together with a Service for stable access and an autoscaler for load ([Service](https://kubernetes.io/docs/concepts/services-networking/service/), [autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)).

## When not to use

- For an application that keeps its own state on disk or needs a stable identity per pod. A Deployment is meant for workloads that usually do not maintain state ([Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)); the playground does not model StatefulSets yet.
- For a task that runs once and finishes. Jobs and CronJobs exist for that, and the playground does not model them yet ([Kubernetes workloads](https://kubernetes.io/docs/concepts/workloads/)).
- When you do not run Kubernetes at all: on ECS the matching idea is a task definition and a service (see the ECS task lesson).

## Compared with

- **Deployment vs ECS service:** both keep a desired number of copies running and replace failed ones. A Deployment is a Kubernetes object scheduled onto nodes of an EKS cluster, while an ECS service runs tasks from a task definition ([ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)).
- **Deployment vs bare pod:** Kubernetes advises against creating pods directly, because pods are disposable, and points to workload resources such as a Deployment that create and manage them ([Pods](https://kubernetes.io/docs/concepts/workloads/pods/)).
- **Deployment vs EC2 Auto Scaling group:** the group keeps a number of instances running, a Deployment keeps a number of containers running on those instances ([Auto Scaling groups](https://docs.aws.amazon.com/autoscaling/ec2/userguide/auto-scaling-groups.html)).

## Limits and quotas

| Item | Value | Source |
|---|---|---|
| Rolling update surge and unavailability | Both default to 25% of the replicas | [Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/) |
| Old ReplicaSets kept for rollback | 10 by default | [Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/) |
| Progress deadline | 600 seconds by default | [Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/) |
| Object name | Lowercase letters, digits, `-` and `.`, at most 253 characters; the playground uses the stricter label form of at most 63 characters | [Object names](https://kubernetes.io/docs/concepts/overview/working-with-objects/names/) |
| Label key and value | Name part at most 63 characters; values at most 63 characters | [Labels](https://kubernetes.io/docs/concepts/overview/working-with-objects/labels/) |
| Pods per node on EKS | Depends on the instance type, so a large replica count may stay Pending | [Choosing an instance type](https://docs.aws.amazon.com/eks/latest/userguide/choosing-instance-type.html) |

## Cost model

A Deployment costs nothing by itself. You pay for the compute that runs its pods, which means the EC2 nodes or the Fargate capacity, and for the EKS cluster ([EKS pricing](https://aws.amazon.com/eks/pricing/), [Fargate pricing](https://aws.amazon.com/fargate/pricing/)).

- **Requests drive the bill:** the scheduler reserves the requested CPU and memory on a node whether or not the container uses it, so oversized requests need more nodes ([resource management](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/)).
- **Replicas multiply it:** each replica reserves its own requests, so the cost of the workload grows with the replica count ([Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)).
- **Rolling updates:** the surge setting lets a rollout run more pods than the replica count for a while, so nodes need room for them ([Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)).

## Common mistakes

- **A selector that does not match the template labels.** The selector must select a label defined in the pod template, otherwise the API server refuses the Deployment ([Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)).
- **A limit below the request.** The kubelet reserves at least the request for the container and also enforces the limit, so a limit under the request contradicts itself and the playground blocks it ([resource management](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/)).
- **A name Kubernetes does not accept.** Names are lowercase and start with a letter in the playground, so `Web_App` is blocked ([object names](https://kubernetes.io/docs/concepts/overview/working-with-objects/names/)).
- **Overlapping selectors.** Kubernetes does not stop two controllers from selecting the same pods, and they may then conflict ([Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)).
- **Keeping `replicas` in the manifest while an autoscaler manages it.** Applying the manifest again can reset the count and cause flapping, and Kubernetes advises removing the field in that case ([autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)). The playground always shows `replicas` so you can read the form values, and its autoscaler lesson explains the trade-off.
- **A replica count the nodes cannot hold.** Pods that do not fit stay Pending until a node has room ([resource management](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/)).

## Sources

- [Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)
- [Resource management for pods and containers](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/)
- [Object names and IDs](https://kubernetes.io/docs/concepts/overview/working-with-objects/names/)
- [Labels and selectors](https://kubernetes.io/docs/concepts/overview/working-with-objects/labels/)
- [Horizontal Pod Autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)
- [Amazon EKS Kubernetes versions](https://docs.aws.amazon.com/eks/latest/userguide/kubernetes-versions.html)
- [Amazon EKS pricing](https://aws.amazon.com/eks/pricing/)
