---
id: nlb
title: Network Load Balancer
kind: component
scope: vpc
summary: A Network Load Balancer passes TCP, TLS and UDP connections to targets with very little processing and can offer static IP addresses.
related: [alb, api-gateway, compare-alb-nlb-api-gateway, ec2, auto-scaling-group, security-group, subnet, internet-gateway, vpc-endpoint, route53]
---
## What it is

A Network Load Balancer (NLB) is a load balancer that works on connections rather than on web requests. Clients connect to it, and it forwards each connection to a target in one or more {{AZ}}s ([NLB overview](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/network-load-balancers.html)).

Its {{listener}}s and {{target group}}s can speak TCP, TLS, UDP, TCP_UDP, QUIC and TCP_QUIC ([NLB target groups](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/load-balancer-target-groups.html#target-group-routing-configuration)).

In the playground an NLB sits in the VPC scope because you place it on subnets, one per enabled zone ([NLB availability zones](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/availability-zones.html)).

## How it works

For every zone you enable, you give one subnet. Elastic Load Balancing then creates a node there and a network interface ({{ENI}}) in that subnet that supplies the node's IPv4 address ([NLB availability zones](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/availability-zones.html)).

When a connection arrives, the node picks a target with a flow hash over the protocol, source and destination addresses and ports and the TCP sequence number, and keeps that one TCP connection on the same target for its whole life ([request routing](https://docs.aws.amazon.com/elasticloadbalancing/latest/userguide/how-elastic-load-balancing-works.html#request-routing)).

By default each node sends traffic only to targets in its own zone; turning on {{cross-zone load balancing}} lets every node use targets in all enabled zones ([NLB cross-zone](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/network-load-balancers.html#cross-zone-load-balancing)).

For an internet-facing NLB you can attach an {{Elastic IP address}} to each subnet, which gives the NLB static public addresses ([NLB IP management](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/network-load-balancers.html#ip-address-management)).

Active {{health check}}s decide which targets get traffic. If every target fails at once in every enabled zone, or a target group is empty, the NLB sends traffic to all targets anyway, which AWS calls {{fail open}} ([NLB health checks](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/target-group-health-checks.html)).

**Worked example.** A game server needs a fixed address for players over UDP:

- Create an internet-facing NLB with one public subnet in each of two zones and an Elastic IP in each ([NLB availability zones](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/availability-zones.html)).
- Add a UDP listener that forwards to a target group holding the game instances ([NLB target groups](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/load-balancer-target-groups.html#target-group-routing-configuration)).
- Because UDP has no connections, the NLB tracks a flow by addresses and ports and keeps it on one target until the idle period ends ([NLB idle timeout](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/network-load-balancers.html#connection-idle-timeout)).
- Players always connect to the same two public addresses, so a firewall can allow-list them ([NLB IP management](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/network-load-balancers.html#ip-address-management)).

## When to use

- Non-HTTP protocols (raw TCP, TLS passthrough, UDP, QUIC) that an ALB cannot carry ([NLB target groups](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/load-balancer-target-groups.html#target-group-routing-configuration)).
- Clients or firewalls that need fixed addresses, since an NLB can use your own Elastic IPs ([NLB IP management](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/network-load-balancers.html#ip-address-management)).
- Exposing a service privately to other VPCs: an NLB can back an AWS PrivateLink endpoint service ([NLB with ALB target, step 3](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/application-load-balancer-target.html#enable-privatelink)).
- Reaching your servers from an API Gateway private integration through a VPC link ([private integrations](https://docs.aws.amazon.com/apigateway/latest/developerguide/set-up-private-integration.html)).
- Static IPs plus request routing together: register an ALB as the NLB's target ([NLB with ALB target](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/application-load-balancer-target.html)).

## When not to use

- You want routing by path or host header, or Lambda functions as targets: that is an ALB job, because NLBs do not support the lambda target type ([NLB target types](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/load-balancer-target-groups.html#target-type)).
- You need web-aware features such as API keys and per-client throttling: use API Gateway instead ([REST or HTTP APIs](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-vs-rest.html)).
- Microservices on instances registered with the NLB that call each other through it: this fails unless the NLB is internet-facing or the instances are registered by IP address ([NLB target types](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/load-balancer-target-groups.html#target-type)).

## Compared with

- **Application Load Balancer.** An ALB reads HTTP requests and routes by rules, but its addresses are managed by the service and cannot be modified or released ([ALB IP management](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/application-load-balancers.html#w2aab7c21)).
- **API Gateway.** It is a Regional managed API front door with authorizers and throttling, not a load balancer in your subnets ([What is API Gateway](https://docs.aws.amazon.com/apigateway/latest/developerguide/welcome.html)).
- The comparison lesson "ALB vs NLB vs API Gateway" puts all three side by side.

## Limits and quotas

- **Subnets:** you enable one or more zones and give one subnet per zone ([NLB availability zones](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/availability-zones.html)).
- **Free addresses:** an internet-facing NLB needs subnets with at least 8 available IP addresses; an internal one needs them only when AWS picks the private address ([NLB availability zones](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/availability-zones.html)).
- **Target types:** instance, IP address and ALB, never Lambda, and the type cannot be changed after the target group exists ([NLB target types](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/load-balancer-target-groups.html#target-type)). Auto Scaling groups register instances for you ([NLB registered targets](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/load-balancer-target-groups.html#registered-targets)).
- **ALB as a target:** one ALB per target group, in the same VPC and account, behind a TCP listener, and each ALB lowers the per-zone target quota by 50 ([NLB with ALB target](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/application-load-balancer-target.html)).
- **Idle timeout:** TCP flows default to 350 seconds and can be set between 60 and 6000 seconds; TLS listeners are fixed at 350 seconds and UDP flows at 120 seconds ([NLB idle timeout](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/network-load-balancers.html#connection-idle-timeout)).
- **Health check defaults:** the protocol is TCP, the interval is 30 seconds, a target needs 5 passes to return to service and 2 failures to leave it ([NLB health checks](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/target-group-health-checks.html#health-check-settings)).
- **Fail open:** applies when all targets fail in all enabled zones, and also for an empty target group ([NLB health checks](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/target-group-health-checks.html)).
- **Cross-zone:** off by default at the load balancer level ([NLB cross-zone](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/network-load-balancers.html#cross-zone-load-balancing)).
- **Port allocation:** with client IP preservation off, about 55,000 connections per minute per NLB address and target; add targets when you see errors ([NLB target types](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/load-balancer-target-groups.html#target-type)).
- **Account quotas:** 50 NLBs per Region, 50 listeners per NLB, 500 targets per zone per NLB, 3,000 targets per NLB ([NLB quotas](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/load-balancer-limits.html)).

## Cost model

- **Per hour:** you pay for each hour or part of an hour the NLB runs ([price list](https://aws.amazon.com/elasticloadbalancing/pricing/)).
- **Per capacity-unit hour:** usage is measured in capacity units, and the busiest dimension sets the charge ([NLB metrics](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/load-balancer-cloudwatch-metrics.html#nlb-lcu-metric-table); [price list](https://aws.amazon.com/elasticloadbalancing/pricing/)). The dimensions are new flows, active flows and processed bytes ([NLB metrics](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/load-balancer-cloudwatch-metrics.html#nlb-flow-metric-table)).
- **Reservations:** capacity can be reserved per zone, with a request of at least 2,750 LCU per zone in the supported Regions ([NLB capacity reservation](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/capacity-unit-reservation.html)).

## Common mistakes

The canvas links refused actions to this section.

- **NLB in subnets with fewer than 8 free addresses (refused).** The playground applies the rule to every load balancer subnet; AWS states it for internet-facing NLBs and for internal ones where AWS chooses the address ([NLB availability zones](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/availability-zones.html)).
- **Internet-facing NLB in a VPC without an internet gateway (refused).** The console offers only VPCs with an internet gateway for this scheme ([NLB with ALB target](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/application-load-balancer-target.html)).
- **Forgetting security groups at creation.** If you attach none when you create the NLB, you cannot attach any later ([NLB with ALB target](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/application-load-balancer-target.html)).
- **Lambda or S3 as a target (refused).** NLB target types are instance, IP and ALB only ([NLB target types](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/load-balancer-target-groups.html#target-type)).
- **Instance-ID targets from a peered VPC.** Instances in another VPC cannot be registered by instance ID, so register them by IP address ([NLB registered targets](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/load-balancer-target-groups.html#registered-targets)).
- **Targets in a zone you did not enable.** The NLB routes only to enabled zones, so those targets are unused ([NLB registered targets](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/load-balancer-target-groups.html#registered-targets)).
- **Removing a subnet casually.** Its network interface is deleted and active connections in that zone are terminated ([NLB availability zones](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/availability-zones.html)).
- **API Gateway REST API to an NLB without a VPC link (refused).** A private integration must go through a VPC link ([private integrations](https://docs.aws.amazon.com/apigateway/latest/developerguide/set-up-private-integration.html)).

## Sources

- [Network Load Balancers](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/network-load-balancers.html) - addresses, idle timeout, cross-zone.
- [Update the Availability Zones for your NLB](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/availability-zones.html) - subnets and free addresses.
- [Target groups for NLBs](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/load-balancer-target-groups.html) - protocols and target types.
- [Health checks for NLB target groups](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/target-group-health-checks.html) - defaults and fail open.
- [Use an ALB as a target of an NLB](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/application-load-balancer-target.html) - ALB targets, PrivateLink.
- [Quotas for NLBs](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/load-balancer-limits.html) - account quotas.
- [How Elastic Load Balancing works](https://docs.aws.amazon.com/elasticloadbalancing/latest/userguide/how-elastic-load-balancing-works.html) - flow hash routing.
