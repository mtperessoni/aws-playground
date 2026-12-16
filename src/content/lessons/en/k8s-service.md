---
id: k8s-service
title: Kubernetes Service
kind: component
scope: vpc
summary: A Service gives a changing set of pods one stable name and address, and sends traffic to the pods whose labels match its selector and that are ready.
related: [k8s-deployment, k8s-probes, k8s-ingress, nlb, vpc]
---
## What it is

A Service exposes a group of pods over the network. It defines a logical set of endpoints, usually pods, and a policy for reaching them ([Service](https://kubernetes.io/docs/concepts/services-networking/service/)). Pods come and go, so their addresses change; the Service keeps one stable name and cluster address in front of them.

A Service is a Kubernetes object, not an AWS resource. Inside an EKS cluster it is a stable address for other pods. One of the three types, `LoadBalancer`, also asks AWS for a load balancer, which the AWS Load Balancer Controller creates as a Network Load Balancer ([Network load balancing on EKS](https://docs.aws.amazon.com/eks/latest/userguide/network-load-balancing.html)).

## How it works

1. The Service names its pods with a {{label selector}}, a set of label pairs. The Service controller keeps scanning for pods that match and updates the list of {{Endpoints}} ([Service](https://kubernetes.io/docs/concepts/services-networking/service/)).
2. A request to the Service goes to one of the ready endpoints, and the Service can map its own `port` to a different `targetPort` on the pod ([Service](https://kubernetes.io/docs/concepts/services-networking/service/)).
3. A pod that fails its {{readiness probe}} is taken out of the endpoints while its container keeps running ([probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)).

A selector matches a pod when every label pair of the selector is present on the pod ([labels](https://kubernetes.io/docs/concepts/overview/working-with-objects/labels/)). Kubernetes accepts a selector that matches nothing. The Service then exists but has no endpoints, and every request to it fails, which is why the playground warns "no endpoints" and shows which labels the Deployments really carry.

The three types differ in who can reach the Service:

- **ClusterIP:** reachable from inside the cluster only. This is the type a Service has when you do not choose one ([Service](https://kubernetes.io/docs/concepts/services-networking/service/)).
- **NodePort:** also opens a port on every node. Kubernetes picks it from the node port range, which is 30000 to 32767 by default ([Service](https://kubernetes.io/docs/concepts/services-networking/service/)).
- **LoadBalancer:** provisions a load balancer through the cloud provider ([Service](https://kubernetes.io/docs/concepts/services-networking/service/)). On EKS, with the AWS Load Balancer Controller, the annotation `service.beta.kubernetes.io/aws-load-balancer-type: external` makes it a Network Load Balancer, and IP targets also serve pods on Fargate ([Network load balancing on EKS](https://docs.aws.amazon.com/eks/latest/userguide/network-load-balancing.html)).

Example: a Service `web` of type ClusterIP has the selector `app=web`, port `80` and target port `8080`. A Deployment whose pods carry the label `app=web` is drawn as its endpoints. If the selector said `app=wrong`, the playground would warn that the Service has no endpoints.

## When to use

- To give clients inside the cluster one stable name for a set of pods, whatever their number or addresses ([Service](https://kubernetes.io/docs/concepts/services-networking/service/)).
- To expose a TCP or UDP port to the outside through a Network Load Balancer, with a Service of type LoadBalancer ([Network load balancing on EKS](https://docs.aws.amazon.com/eks/latest/userguide/network-load-balancing.html)).
- As the backend of an Ingress, which sends HTTP routes to Services ([Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/)).

## When not to use

- For HTTP routing by host and path to many Services, an Ingress behind one Application Load Balancer fits better than one Network Load Balancer for each Service ([Network load balancing on EKS](https://docs.aws.amazon.com/eks/latest/userguide/network-load-balancing.html)).
- When you do not want a port opened on every node: a NodePort Service does that, while a load balancer with IP targets reaches the pods directly ([ALB on EKS](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)).

## Compared with

- **Service vs Ingress:** a Service routes at layer 4 to pods, and an Ingress routes HTTP by host and path to Services ([Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/)). See the Ingress lesson.
- **LoadBalancer Service vs Application Load Balancer:** the first provisions a Network Load Balancer for TCP and UDP, and the second is provisioned by an Ingress for HTTP ([Network load balancing on EKS](https://docs.aws.amazon.com/eks/latest/userguide/network-load-balancing.html), [ALB on EKS](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)).
- **Service vs ECS service:** an ECS service keeps a number of tasks running behind an optional load balancer, whereas a Kubernetes Service only routes to pods that a Deployment keeps running ([ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)).

## Limits and quotas

| Item | Value | Source |
|---|---|---|
| Node port range | 30000 to 32767 by default | [Service](https://kubernetes.io/docs/concepts/services-networking/service/) |
| Several ports | Each port needs a unique name | [Service](https://kubernetes.io/docs/concepts/services-networking/service/) |
| Service name | A DNS label: lowercase letters, digits and `-`, at most 63 characters | [Object names](https://kubernetes.io/docs/concepts/overview/working-with-objects/names/) |
| Load balancer subnets | At least eight free IP addresses in each subnet the controller picks | [Network load balancing on EKS](https://docs.aws.amazon.com/eks/latest/userguide/network-load-balancing.html) |
| Network Load Balancer scheme | Internal by default; `internet-facing` has to be requested | [Network load balancing on EKS](https://docs.aws.amazon.com/eks/latest/userguide/network-load-balancing.html), [Service annotations](https://kubernetes-sigs.github.io/aws-load-balancer-controller/latest/guide/service/annotations/) |

## Cost model

A ClusterIP or NodePort Service adds no AWS charge. A Service of type LoadBalancer provisions a Network Load Balancer, which AWS bills for ([Elastic Load Balancing pricing](https://aws.amazon.com/elasticloadbalancing/pricing/)).

- **One load balancer for each LoadBalancer Service:** a Network Load Balancer cannot be shared across Services, so many such Services mean many load balancers ([Network load balancing on EKS](https://docs.aws.amazon.com/eks/latest/userguide/network-load-balancing.html)).
- **Sharing:** an Ingress can share one Application Load Balancer across several rules ([ALB on EKS](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)).

## Common mistakes

- **A selector that matches no pod.** The Service exists but has no endpoints, so every call fails; compare the selector with the Deployment labels ([Service](https://kubernetes.io/docs/concepts/services-networking/service/)).
- **Pods that are never ready.** Only ready pods are served, so a failing readiness probe leaves the Service with nothing to call ([probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)).
- **Several ports without names.** The API requires a unique name on every port when a Service has more than one ([Service](https://kubernetes.io/docs/concepts/services-networking/service/)).
- **A `targetPort` the container does not listen on.** The Service accepts the object and traffic then fails at the pod, so check the container port ([Service](https://kubernetes.io/docs/concepts/services-networking/service/)).
- **A node port outside the range.** The playground blocks values outside 30000 to 32767, the default range ([Service](https://kubernetes.io/docs/concepts/services-networking/service/)).
- **Expecting the Service to be public.** The scheme of the load balancer is internal unless the annotation says `internet-facing` ([Network load balancing on EKS](https://docs.aws.amazon.com/eks/latest/userguide/network-load-balancing.html), [Service annotations](https://kubernetes-sigs.github.io/aws-load-balancer-controller/latest/guide/service/annotations/)).

## Sources

- [Service](https://kubernetes.io/docs/concepts/services-networking/service/)
- [Labels and selectors](https://kubernetes.io/docs/concepts/overview/working-with-objects/labels/)
- [Liveness, readiness and startup probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)
- [Route TCP and UDP traffic with Network Load Balancers (EKS)](https://docs.aws.amazon.com/eks/latest/userguide/network-load-balancing.html)
- [Route application traffic with Application Load Balancers (EKS)](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)
- [AWS Load Balancer Controller service annotations](https://kubernetes-sigs.github.io/aws-load-balancer-controller/latest/guide/service/annotations/)
