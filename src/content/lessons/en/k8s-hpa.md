---
id: k8s-hpa
title: Horizontal Pod Autoscaler
kind: component
scope: vpc
summary: A Horizontal Pod Autoscaler changes the replica count of a Deployment between a minimum and a maximum so that average CPU use stays near a target.
related: [k8s-deployment, k8s-probes, auto-scaling-group, vpc]
---
## What it is

A {{Horizontal Pod Autoscaler}} watches a metric of the pods of a workload and changes the number of replicas to keep the metric near a target. On EKS it automatically scales the number of pods in a deployment or replica set based on CPU utilization ([EKS autoscaler](https://docs.aws.amazon.com/eks/latest/userguide/horizontal-pod-autoscaler.html)).

The autoscaler is a standard Kubernetes API object, so you do not install it, but it needs a metrics source such as the Kubernetes Metrics Server running in the cluster ([EKS autoscaler](https://docs.aws.amazon.com/eks/latest/userguide/horizontal-pod-autoscaler.html)). The playground form asks for the Deployment to scale, the minimum and maximum replicas and a CPU target in percent.

It adds pods, not nodes. When the new pods do not fit on the existing nodes they stay Pending until a node-scaling mechanism adds capacity (see the container cluster lessons).

## How it works

1. About every 15 seconds the control loop reads the metrics, as long as the cluster keeps the default sync period ([autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)).
2. It computes the desired count as `ceil[currentReplicas * (currentMetricValue / desiredMetricValue)]` ([autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)).
3. It skips the change when the ratio is close to 1.0, within a tolerance that is 0.1 by default ([autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)).
4. It clamps the result between `minReplicas` and `maxReplicas` and writes the new replica count to the target ([autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)).

CPU utilization is a percentage of the CPU request of each container. If some container of a pod has no CPU request, the pod's utilization is undefined and the autoscaler takes no action for that metric ([autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)). That is why every Deployment in the playground has a CPU request.

Scaling down is deliberately slower than scaling up. The controller keeps the highest recommendation of a stabilization window that lasts 300 seconds by default, so the replica count falls gradually ([autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)). Pods that are not ready yet are treated conservatively when the autoscaler scales up, as if they used none of the target ([autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)).

Example: a Deployment of `2` pods has a CPU request of `250m` each, and the autoscaler targets `70` percent. When the pods average `140` percent of their request, the formula asks for `4` pods, so two more start.

## When to use

- When load changes during the day and a fixed replica count either wastes capacity or falls short ([autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)).
- For stateless workloads that can run more copies of themselves, such as a web or API Deployment ([Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)).
- Together with a node-scaling mechanism, so that new pods find room ([EKS autoscaler](https://docs.aws.amazon.com/eks/latest/userguide/horizontal-pod-autoscaler.html)).

## When not to use

- For objects that cannot be scaled, such as DaemonSets ([autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)).
- When the Deployment has no CPU request, because the utilization target then has nothing to compare with ([autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)).
- When the metrics source is missing: without a Metrics Server the autoscaler has no numbers to act on ([EKS autoscaler](https://docs.aws.amazon.com/eks/latest/userguide/horizontal-pod-autoscaler.html)).

## Compared with

- **HPA vs EC2 Auto Scaling group:** the autoscaler changes the number of pods, while an Auto Scaling group changes the number of instances ([Auto Scaling groups](https://docs.aws.amazon.com/autoscaling/ec2/userguide/auto-scaling-groups.html)).
- **HPA vs ECS service auto scaling:** ECS changes the desired count of tasks through Application Auto Scaling, which plays the same role for tasks ([ECS service auto scaling](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/service-auto-scaling.html)).
- **HPA vs a fixed replica count:** a fixed count is simpler and predictable, and the autoscaler trades that for capacity that follows load ([autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)).

## Limits and quotas

| Item | Value | Source |
|---|---|---|
| Sync period | 15 seconds by default | [autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/) |
| Tolerance | 0.1 by default, so changes smaller than 10% are skipped | [autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/) |
| Scale-down stabilization window | 300 seconds by default | [autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/) |
| CPU readiness delay for new pods | 30 seconds initial readiness delay and a 5 minute CPU initialization period by default | [autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/) |
| Metrics source | The Kubernetes Metrics Server has to be installed for resource metrics | [EKS autoscaler](https://docs.aws.amazon.com/eks/latest/userguide/horizontal-pod-autoscaler.html) |
| API version | `autoscaling/v2` carries the CPU target the playground writes | [autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/) |

## Cost model

The autoscaler is free, and its effect is on the compute bill: more replicas need more node or Fargate capacity ([EKS pricing](https://aws.amazon.com/eks/pricing/), [Fargate pricing](https://aws.amazon.com/fargate/pricing/)).

- **Maximum replicas is a cost ceiling:** the autoscaler never goes above `maxReplicas`, so that number bounds the pods you pay for ([autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)).
- **Slow scale-down keeps capacity longer:** the stabilization window holds replicas for minutes after load falls ([autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)).

## Common mistakes

- **Minimum above maximum.** The autoscaler keeps the count between `minReplicas` and `maxReplicas`, so a maximum below the minimum leaves no valid count, and the playground blocks it ([autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)).
- **Targeting a Deployment that does not exist.** The autoscaler names its target by name and namespace, so a wrong name scales nothing, and the playground blocks it ([autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)).
- **No CPU request on the pods.** Utilization is a percentage of the request, so without one the autoscaler takes no action ([autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)).
- **Keeping `replicas` in the Deployment manifest.** Kubernetes recommends removing the field when an autoscaler manages the workload, because applying the manifest again can reset the count and cause flapping ([autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)). The playground still shows `replicas` so that the form values stay visible.
- **Expecting an instant reaction.** The loop runs every 15 seconds and scale-down waits for the 300 second window, so a spike is not answered at once ([autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)).
- **Forgetting the nodes.** More pods need room on nodes, so a low node count caps what the autoscaler can achieve ([EKS autoscaler](https://docs.aws.amazon.com/eks/latest/userguide/horizontal-pod-autoscaler.html)).

## Sources

- [Horizontal Pod Autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)
- [Horizontal Pod Autoscaler walkthrough](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale-walkthrough/)
- [Scale pod deployments with Horizontal Pod Autoscaler (EKS)](https://docs.aws.amazon.com/eks/latest/userguide/horizontal-pod-autoscaler.html)
- [Automatically scale your Amazon ECS service](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/service-auto-scaling.html)
- [Amazon EKS pricing](https://aws.amazon.com/eks/pricing/)
