---
id: k8s-probes
title: Readiness and liveness probes
kind: component
scope: vpc
summary: Probes are health checks the kubelet runs on a container; a failing readiness probe removes the pod from its Services, and a failing liveness probe restarts the container.
related: [k8s-deployment, k8s-service, k8s-hpa, vpc]
---
## What it is

A probe is a check the kubelet runs against a container on a schedule. Kubernetes has three kinds. A startup probe checks that the application has started, and until it succeeds the other probes do not run. A liveness probe decides when to restart a container, for example to recover from a deadlock. A readiness probe decides when the container can accept traffic ([probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)).

The playground's Deployment form sets a readiness probe and a liveness probe. Both belong to the pod's container, so they appear in the Deployment YAML, and they decide whether a {{Pod}} receives traffic from the Services that select it.

## How it works

1. The kubelet runs the check every `periodSeconds`, starting after `initialDelaySeconds`. An HTTP check succeeds on a response code from 200 up to, but not including, 400 ([probes task](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/)).
2. A check that fails `failureThreshold` times in a row marks the probe as failed. A readiness check that succeeds `successThreshold` times in a row marks the pod ready again ([probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)).
3. A failed readiness probe removes the pod's IP from the endpoints of every matching Service, and the container keeps running ([probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)).
4. A failed liveness probe makes the kubelet restart the container ([probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)).

That is why only ready pods receive traffic from a Service: the list of {{Endpoints}} holds the pods that pass their {{readiness probe}} ([probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)). If a container has no readiness probe, the kubelet always treats the result as a success, so traffic can reach the pod while the app is still starting ([probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)). In the load simulation the playground treats a pod that is not ready as receiving no requests.

A {{liveness probe}} can do harm. A container that is slow to start may fail its liveness checks before it is up, and the kubelet then restarts it again and again. The Kubernetes docs advise a {{startup probe}} for slow starts instead of a long initial delay, and advise keeping dependency checks out of liveness probes, because restarting an app does not repair a failing database ([probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)).

Example: the app needs `40` seconds to start. A liveness probe with `initialDelaySeconds: 0`, `periodSeconds: 10` and `failureThreshold: 3` gives up after `30` seconds, before the app is ready, so the container restarts in a loop. Setting `initialDelaySeconds: 40` fixes it, and the playground warns about the first version.

## When to use

- A readiness probe on every Deployment that sits behind a Service, so that traffic only reaches pods that can answer ([probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)).
- A liveness probe for a process that can hang while it still runs, which a restart cures ([probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)).
- A startup probe for an application that starts slowly ([probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)).

## When not to use

- A liveness probe that checks a database or another service. If that service is down, restarting your container does not help, so use the readiness probe for it ([probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)).
- A liveness probe copied from the readiness probe with a low failure threshold: a short blip then restarts containers and reduces capacity just when the load is high ([probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)).

## Compared with

- **Kubernetes readiness probe vs load balancer health check:** a load balancer health check decides whether the load balancer sends requests to a target ([target group health checks](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/target-group-health-checks.html)), and the readiness probe decides whether a pod is in the Service endpoints ([probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)).
- **Liveness probe vs ECS container health check:** an ECS service replaces tasks that fail a container or load balancer health check ([ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)).
- **Readiness vs liveness:** one steers traffic, the other restarts the container ([probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)).

## Limits and quotas

| Item | Value | Source |
|---|---|---|
| initialDelaySeconds | 0 by default | [probes task](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/) |
| periodSeconds | 10 by default, 1 at minimum | [probes task](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/) |
| timeoutSeconds | 1 by default, 1 at minimum | [probes task](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/) |
| successThreshold | 1 by default; it has to be 1 for liveness and startup probes | [probes task](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/) |
| failureThreshold | 3 by default, 1 at minimum | [probes task](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/) |
| HTTP success | A status code of 200 or more and less than 400 | [probes task](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/) |

## Cost model

Probes have no price of their own. Their cost is indirect: a restart loop wastes the compute that runs the container, and pods that are never ready add replicas that serve nothing ([probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/), [EKS pricing](https://aws.amazon.com/eks/pricing/)).

## Common mistakes

- **No readiness probe behind a Service.** The pod counts as ready as soon as the container runs, so requests can reach an app that has not finished starting ([probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)). The playground warns about it.
- **A liveness probe that gives up before the app has started.** The container restarts in a loop and never becomes ready ([probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)).
- **`successThreshold` above 1 on a liveness probe.** The value has to be 1 for liveness and startup probes, and the playground blocks the form ([probes task](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/)).
- **Probing a port the container does not serve.** The check fails every time, so the pod is never ready or is restarted; the playground warns when the port is not among the container ports ([probes task](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/)).
- **A period or timeout of 0.** These values are 1 at minimum, so the playground blocks them ([probes task](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/)).
- **Checking dependencies in the liveness probe.** An outage of the database then restarts every pod, which makes the outage worse ([probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)).

## Sources

- [Liveness, readiness and startup probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)
- [Configure liveness, readiness and startup probes](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/)
- [Service](https://kubernetes.io/docs/concepts/services-networking/service/)
- [Health checks for Application Load Balancer target groups](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/target-group-health-checks.html)
- [Amazon ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)
