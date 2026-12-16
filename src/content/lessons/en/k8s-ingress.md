---
id: k8s-ingress
title: Kubernetes Ingress
kind: component
scope: vpc
summary: An Ingress describes HTTP routes by host and path to Services, and on EKS the AWS Load Balancer Controller turns it into an Application Load Balancer.
related: [k8s-service, k8s-deployment, alb, subnet, vpc]
---
## What it is

An Ingress exposes HTTP and HTTPS routes from outside the cluster to Services inside it. Routing is controlled by the rules you write on the Ingress object ([Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/)). The object alone does nothing: an Ingress controller has to be running in the cluster to act on it ([Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/)).

On EKS that controller is the AWS Load Balancer Controller. When you create an Ingress for it, an Application Load Balancer is provisioned, and it can send traffic to pods running on nodes or on Fargate, in public or private subnets ([ALB on EKS](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)). The load balancer is a normal {{ALB}}, so the rules for placing one in your VPC apply (see the ALB lesson).

## How it works

1. You write rules. Each rule has an optional host and a list of paths, and each path points at a Service name and a Service port ([Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/)).
2. A request is routed only when both the host and the path match the rule ([Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/)).
3. The Ingress selects its controller with `ingressClassName: alb` ([ALB on EKS](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)).
4. The controller creates the load balancer and the supporting AWS resources it needs, and keeps them in step with the Ingress ([ALB on EKS](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)).

Two annotations decide where the load balancer sits and where it sends traffic. The `scheme` annotation chooses `internal` or `internet-facing`, and the controller's default is `internal` ([Ingress annotations](https://kubernetes-sigs.github.io/aws-load-balancer-controller/latest/guide/ingress/annotations/)). The `target-type` annotation chooses `instance`, which sends traffic to the nodes' node ports, or `ip`, which sends it straight to pod IPs. IP mode is required when the pods run on Fargate ([ALB on EKS](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)). The playground writes `ip`.

The subnets matter. The controller needs at least two subnets in different Availability Zones, each with at least eight free IP addresses ([ALB on EKS](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)). Public subnets carry the tag `kubernetes.io/role/elb` and private ones `kubernetes.io/role/internal-elb`, which tell the controller where internet-facing and internal load balancers may go ([ALB on EKS](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)).

Example: the Ingress `web` has a rule for the host `shop.example.com` with the path `/` of type Prefix, pointing at the Service `web` on port `80`. With the scheme set to `internet-facing`, the controller places the {{ALB}} in public subnets. If the Service `web` did not exist, the playground would block the route.

## When to use

- To route several HTTP hosts and paths to different Services through one entry point ([Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/)).
- To share one Application Load Balancer between many rules instead of paying for one load balancer per Service ([ALB on EKS](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)).
- When the traffic is HTTP or HTTPS at layer 7 ([ALB on EKS](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)).

## When not to use

- For other protocols or arbitrary ports. Ingress handles HTTP and HTTPS, and for the rest the Kubernetes docs point to NodePort or LoadBalancer Services ([Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/)).
- For new designs that need more than Ingress offers: the Kubernetes project recommends the Gateway API, and the Ingress API is no longer developed, although it stays available and stable ([Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/)). The playground models Ingress because it is what the AWS Load Balancer Controller and most examples use.

## Compared with

- **Ingress vs Service of type LoadBalancer:** an Ingress provisions an Application Load Balancer for HTTP at layer 7, and a LoadBalancer Service provisions a Network Load Balancer for layer 4 ([ALB on EKS](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)).
- **Ingress vs an ALB you create yourself:** the controller keeps the load balancer in step with the objects in the cluster, so you do not edit listener rules by hand ([ALB on EKS](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)).
- **Ingress vs ECS service behind an ALB:** on ECS you attach a target group to the service yourself, and path routing is a listener rule on the load balancer ([ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)).

## Limits and quotas

| Item | Value | Source |
|---|---|---|
| Subnets for the load balancer | At least two, in different Availability Zones | [ALB on EKS](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html) |
| Free IP addresses | At least eight in each subnet | [ALB on EKS](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html) |
| Scheme | Internal by default; internet-facing has to be set | [ALB on EKS](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html), [Ingress annotations](https://kubernetes-sigs.github.io/aws-load-balancer-controller/latest/guide/ingress/annotations/) |
| Target type for Fargate pods | IP mode is required | [ALB on EKS](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html) |
| Path types | Prefix, Exact and ImplementationSpecific | [Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/) |
| Ingress name | A DNS subdomain of at most 253 characters | [Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/) |

## Cost model

The Ingress object is free. The Application Load Balancer it creates is billed by AWS ([Elastic Load Balancing pricing](https://aws.amazon.com/elasticloadbalancing/pricing/)).

- **Sharing lowers the bill:** several Ingresses can join one group and share a single load balancer, but only when the people who can edit them trust each other ([ALB on EKS](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)).
- **One Ingress, one load balancer by default:** an Ingress that is not in a group gets its own ALB ([ALB on EKS](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)).
- **Rates:** the hourly and usage rates of an Application Load Balancer are on the pricing page and vary by Region ([Elastic Load Balancing pricing](https://aws.amazon.com/elasticloadbalancing/pricing/)).

## Common mistakes

- **Routing to a Service that does not exist.** Each path points at a Service by name, so a name with no Service behind it gives the load balancer nothing to send traffic to, and the playground blocks it ([Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/)).
- **Naming a Service port the Service does not expose.** The backend names a Service port, not a pod port, so the route fails; the playground warns ([Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/)).
- **Expecting a public site from the default scheme.** The default is internal, so a load balancer for the internet needs the scheme annotation set to `internet-facing`, and public subnets ([ALB on EKS](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)).
- **Forgetting the controller.** Without a running Ingress controller, creating the Ingress has no effect ([Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/)).
- **Instance mode with Fargate pods.** The IP target type is required when the target pods run on Fargate ([ALB on EKS](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)).
- **A path without a leading slash.** Prefix and Exact paths begin with "/", and the playground blocks others ([Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/)).

## Sources

- [Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/)
- [Route application and HTTP traffic with Application Load Balancers (EKS)](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)
- [AWS Load Balancer Controller ingress annotations](https://kubernetes-sigs.github.io/aws-load-balancer-controller/latest/guide/ingress/annotations/)
- [Elastic Load Balancing pricing](https://aws.amazon.com/elasticloadbalancing/pricing/)
- [Amazon ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_services.html)
