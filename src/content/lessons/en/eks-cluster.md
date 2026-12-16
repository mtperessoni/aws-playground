---
id: eks-cluster
title: EKS cluster
kind: component
scope: vpc
summary: An EKS cluster is a managed Kubernetes control plane that lives on your VPC subnets; pods take addresses from those subnets and run on node groups or Fargate.
related: [eks-node-group, fargate-profile, ecs-cluster, compare-eks-ecs, vpc, subnet, alb, nlb]
---
## What it is

Amazon Elastic Kubernetes Service ({{EKS}}) is a managed {{Kubernetes}} service: when you create a cluster, AWS runs the Kubernetes {{control plane}} for you, including the parts that schedule workloads, manage nodes and store cluster state ([What is Amazon EKS](https://docs.aws.amazon.com/eks/latest/userguide/what-is-eks.html)). The control plane only holds the desired state. Your application containers run in {{Pod|pods}} on nodes or on Fargate, and a cluster can mix the two ([Manage compute resources by using nodes](https://docs.aws.amazon.com/eks/latest/userguide/eks-compute.html)).

On the canvas an EKS cluster is a box inside a {{VPC}}. You drop managed node groups and Fargate profiles into it, and the rules check them against the VPC subnets ([Networking requirements for VPC and subnets](https://docs.aws.amazon.com/eks/latest/userguide/network-reqs.html)).

## How it works

**Network.** When you create a cluster you give EKS a VPC and at least two subnets in different {{AZ|Availability Zones}} ([Networking requirements](https://docs.aws.amazon.com/eks/latest/userguide/network-reqs.html)). EKS creates 2 to 4 network interfaces in those subnets, and they carry traffic between the control plane and your nodes ([Networking requirements](https://docs.aws.amazon.com/eks/latest/userguide/network-reqs.html)). The subnets can be public or private, and AWS recommends private ones ([Networking requirements](https://docs.aws.amazon.com/eks/latest/userguide/network-reqs.html)).

**DNS.** The VPC needs both DNS hostnames and DNS resolution, otherwise nodes cannot register with the cluster ([Networking requirements](https://docs.aws.amazon.com/eks/latest/userguide/network-reqs.html)). The documentation describes a cluster that does not work, not a request that AWS rejects, so the canvas warns instead of refusing.

**Pods take VPC addresses.** With the Amazon VPC CNI plugin every pod gets its own address from the VPC ([Networking requirements](https://docs.aws.amazon.com/eks/latest/userguide/network-reqs.html)), so the number of pods on a node depends on the network interfaces of its instance type ([Choose an instance type](https://docs.aws.amazon.com/eks/latest/userguide/choosing-instance-type.html)). The default formula is network interfaces times (addresses per interface minus 1), plus 2, and the 2 are the VPC CNI and kube-proxy pods, which take no pod address ([Choose an instance type](https://docs.aws.amazon.com/eks/latest/userguide/choosing-instance-type.html)).

**Load balancers.** The {{AWS Load Balancer Controller}} watches Ingress and Service objects. It creates an Application Load Balancer for an Ingress and a Network Load Balancer for a Service of type LoadBalancer ([AWS Load Balancer Controller](https://docs.aws.amazon.com/eks/latest/userguide/aws-load-balancer-controller.html)). A Network Load Balancer is internal unless the scheme annotation says internet-facing ([Network load balancing](https://docs.aws.amazon.com/eks/latest/userguide/network-load-balancing.html)). The same switch picks the subnets of an Application Load Balancer: the sample manifest names `internet-facing` for public subnets and `internal` for private ones ([Application load balancing](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html), [annotations reference](https://kubernetes-sigs.github.io/aws-load-balancer-controller/latest/guide/ingress/annotations/)).

**Subnet discovery.** The controller picks one subnet from each Availability Zone, the one whose id comes first, and each subnet needs at least eight free addresses ([Application load balancing](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)). Real clusters mark subnets with role tags; the playground has no tags and reads public or private from the route tables instead.

**Worked example.** A cluster sits on two private subnets in two zones, with one managed node group of two `m5.large` nodes. An `m5.large` has 3 network interfaces with 10 addresses each ([General purpose instance types](https://docs.aws.amazon.com/ec2/latest/instancetypes/gp.html)), so each node holds 3 x (10 - 1) + 2 = 29 pods ([Choose an instance type](https://docs.aws.amazon.com/eks/latest/userguide/choosing-instance-type.html)). Two of those pods are the VPC CNI and kube-proxy, which leaves 27 application pods per node. An Ingress with no scheme annotation then creates an internal ALB across both private subnets ([Application load balancing](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)).

## When to use

- You want the Kubernetes API and its ecosystem, portability through standard Kubernetes APIs, or you already have Kubernetes skills and tooling ([Choosing an AWS container service](https://docs.aws.amazon.com/decision-guides/latest/containers-on-aws-how-to-choose/choosing-aws-container-service.html)).
- You want AWS to run the control plane while you keep the choice of nodes, from managed node groups to Fargate ([Manage compute resources by using nodes](https://docs.aws.amazon.com/eks/latest/userguide/eks-compute.html)).
- Several teams share one platform and want namespaces, Ingress and autoscaling in one place ([What is Amazon EKS](https://docs.aws.amazon.com/eks/latest/userguide/what-is-eks.html)).

## When not to use

- A small team that wants less operational overhead and no Kubernetes control plane to think about. The decision guide points those teams to ECS ([Choosing an AWS container service](https://docs.aws.amazon.com/decision-guides/latest/containers-on-aws-how-to-choose/choosing-aws-container-service.html)).
- Teams that cannot absorb Kubernetes upgrades: Kubernetes has about three minor releases a year and deprecates old versions ([Choosing an AWS container service](https://docs.aws.amazon.com/decision-guides/latest/containers-on-aws-how-to-choose/choosing-aws-container-service.html)).

## Compared with

- **ECS cluster.** ECS orchestrates containers with AWS-native objects (task definitions and services) and has no control plane to manage ([What is Amazon ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/Welcome.html)). See [ECS cluster](lesson:ecs-cluster) and [EKS or ECS](lesson:compare-eks-ecs).
- **EKS Auto Mode.** Auto Mode extends EKS to manage the nodes as well, so you no longer pick instances ([What is Amazon EKS](https://docs.aws.amazon.com/eks/latest/userguide/what-is-eks.html)). The playground does not model it.
- **Managed node groups and Fargate.** These are the two compute options the canvas draws inside a cluster. See [EKS managed node group](lesson:eks-node-group) and [Fargate profile](lesson:fargate-profile).

## Limits and quotas

| Item | Value | Source |
|---|---|---|
| Clusters per Region | 100, adjustable | [EKS quotas](https://docs.aws.amazon.com/general/latest/gr/eks.html) |
| Managed node groups per cluster | 30, adjustable | [EKS quotas](https://docs.aws.amazon.com/general/latest/gr/eks.html) |
| Nodes per managed node group | 450, adjustable | [EKS quotas](https://docs.aws.amazon.com/general/latest/gr/eks.html) |
| Fargate profiles per cluster | 10, adjustable | [EKS quotas](https://docs.aws.amazon.com/general/latest/gr/eks.html) |
| Subnets of the cluster | at least 2, in different Availability Zones | [Networking requirements](https://docs.aws.amazon.com/eks/latest/userguide/network-reqs.html) |
| Free addresses in each cluster subnet | at least 6, and 16 recommended | [Networking requirements](https://docs.aws.amazon.com/eks/latest/userguide/network-reqs.html) |
| Pods per managed node | 110 below 30 vCPUs and 250 from 30 vCPUs, when the formula allows it | [Choose an instance type](https://docs.aws.amazon.com/eks/latest/userguide/choosing-instance-type.html) |

## Cost model

- A cluster costs $0.10 per hour on standard Kubernetes support and $0.60 per hour on extended support ([EKS pricing](https://aws.amazon.com/eks/pricing/)).
- Worker nodes are billed separately: EC2 instances, EBS volumes and public IPv4 addresses each appear on their own bill ([What is Amazon EKS](https://docs.aws.amazon.com/eks/latest/userguide/what-is-eks.html)).
- Traffic between the control plane and your nodes is charged at standard data transfer rates on your side, while EKS absorbs its own side ([Networking requirements](https://docs.aws.amazon.com/eks/latest/userguide/network-reqs.html)).
- Fargate pods are billed for the vCPU and memory they use ([EKS pricing](https://aws.amazon.com/eks/pricing/)).

## Common mistakes

- **Subnets in one zone.** EKS needs subnets in at least two Availability Zones, and the canvas refuses a cluster whose subnets share one ([Networking requirements](https://docs.aws.amazon.com/eks/latest/userguide/network-reqs.html)).
- **DNS switched off.** Without DNS hostnames and DNS resolution on the VPC, nodes cannot register ([Networking requirements](https://docs.aws.amazon.com/eks/latest/userguide/network-reqs.html)).
- **Tiny subnets.** Every pod and every node takes an address, so a small subnet runs out before the node runs out of pod slots, and the extra pods stay Pending ([Choose an instance type](https://docs.aws.amazon.com/eks/latest/userguide/choosing-instance-type.html)).
- **Expecting an internet-facing load balancer by default.** The controller makes an NLB internal unless you ask otherwise ([Network load balancing](https://docs.aws.amazon.com/eks/latest/userguide/network-load-balancing.html)).
- **No controller.** Without the AWS Load Balancer Controller, Kubernetes falls back to the legacy cloud provider, which creates Classic Load Balancers ([AWS Load Balancer Controller](https://docs.aws.amazon.com/eks/latest/userguide/aws-load-balancer-controller.html)).
- **Instance targets for pods on Fargate.** The IP target type is required when pods run on Fargate ([Application load balancing](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)).

## Sources

- [What is Amazon EKS](https://docs.aws.amazon.com/eks/latest/userguide/what-is-eks.html)
- [Networking requirements for VPC and subnets](https://docs.aws.amazon.com/eks/latest/userguide/network-reqs.html)
- [Manage compute resources by using nodes](https://docs.aws.amazon.com/eks/latest/userguide/eks-compute.html)
- [Choose an optimal Amazon EC2 node instance type](https://docs.aws.amazon.com/eks/latest/userguide/choosing-instance-type.html)
- [Route internet traffic with AWS Load Balancer Controller](https://docs.aws.amazon.com/eks/latest/userguide/aws-load-balancer-controller.html)
- [Route application and HTTP traffic with Application Load Balancers](https://docs.aws.amazon.com/eks/latest/userguide/alb-ingress.html)
- [Route TCP and UDP traffic with Network Load Balancers](https://docs.aws.amazon.com/eks/latest/userguide/network-load-balancing.html)
- [Amazon EKS endpoints and quotas](https://docs.aws.amazon.com/general/latest/gr/eks.html)
- [Amazon EKS pricing](https://aws.amazon.com/eks/pricing/)
- [Choosing an AWS container service](https://docs.aws.amazon.com/decision-guides/latest/containers-on-aws-how-to-choose/choosing-aws-container-service.html)
