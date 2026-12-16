---
id: alb
title: Application Load Balancer
kind: component
scope: vpc
summary: An Application Load Balancer receives HTTP and HTTPS requests and spreads them across healthy targets in several Availability Zones.
related: [nlb, api-gateway, compare-alb-nlb-api-gateway, ec2, auto-scaling-group, lambda, security-group, subnet, internet-gateway, route53, cloudfront]
---
## What it is

An Application Load Balancer (ALB) is the front door for web traffic inside a {{VPC}}. Clients talk to the ALB, and the ALB hands each request to a healthy target that you registered in a {{target group}} ([ALB overview](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/application-load-balancers.html)).

It understands requests, not just connections: its {{listener}} speaks HTTP or HTTPS, and listener rules (a priority, one or more conditions and an action) decide which target group gets each request ([ALB listeners](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-listeners.html)).

In the playground an ALB sits in the VPC scope because you place it on subnets, one per {{AZ}} ([ALB subnets](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/application-load-balancers.html#subnets-load-balancer)).

## How it works

When you enable an {{AZ}} for the ALB, you pick a subnet there and Elastic Load Balancing creates a load balancer node in that zone ([how Elastic Load Balancing works](https://docs.aws.amazon.com/elasticloadbalancing/latest/userguide/how-elastic-load-balancing-works.html)). The ALB has one IP address per enabled zone, and its DNS name resolves to those addresses ([ALB DNS name](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/application-load-balancers.html#dns-name)).

A node that receives a request checks the listener rules in priority order, then picks a target using the target group's routing algorithm, which is round robin by default ([request routing](https://docs.aws.amazon.com/elasticloadbalancing/latest/userguide/how-elastic-load-balancing-works.html#request-routing)).

The scheme decides who can reach the ALB. The nodes of an internet-facing ALB have public IP addresses, while an internal ALB has only private ones, yet both talk to targets over private addresses ([load balancer scheme](https://docs.aws.amazon.com/elasticloadbalancing/latest/userguide/how-elastic-load-balancing-works.html#load-balancer-scheme)).

Each target group runs a {{health check}} against its targets and routes to the healthy ones ([target health](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/target-group-health-checks.html#target-health-states)). If every target is unhealthy at once, the ALB sends traffic to all of them anyway, which AWS calls {{fail open}} ([ALB health checks](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/target-group-health-checks.html)).

A {{security group}} on the ALB must allow traffic both ways on the listener port and the health check port ([ALB security groups](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/application-load-balancers.html#load-balancer-security-groups)).

**Worked example.** A small web shop runs two servers behind one ALB:

- Create a VPC with a public subnet in each of two {{AZ}}s, for example a /24 {{CIDR}} block each; any block of at least /27 leaves the ALB room to scale ([ALB subnet size](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/application-load-balancers.html#availability-zones)).
- Put an internet-facing ALB on both subnets and attach the VPC's {{internet gateway}} so the public addresses are reachable ([create an ALB](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/create-application-load-balancer.html)).
- Register one EC2 instance per zone in a target group, with an HTTP listener forwarding to it ([ALB target groups](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-target-groups.html)).
- Send traffic: requests alternate between the two servers, and if one fails its health checks the ALB stops using it ([ALB health checks](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/target-group-health-checks.html)).

## When to use

- Web applications and APIs spoken over HTTP or HTTPS, where one entry point should fan out to several services by request content ([ALB listeners](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-listeners.html)).
- HTTPS termination: an HTTPS listener takes over encryption work from your servers, but it must hold at least one SSL server certificate ([ALB listeners](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-listeners.html)).
- A fleet that grows and shrinks: attach the target group to an {{Auto Scaling group}} and new instances register themselves ([ALB target groups](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-target-groups.html#registered-targets)).
- A Lambda function behind a normal URL, because an ALB can invoke Lambda as a target ([Lambda targets](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/lambda-functions.html)).

## When not to use

- You need non-HTTP traffic such as raw TCP or UDP: an ALB listener supports only HTTP and HTTPS, so use a Network Load Balancer ([ALB listeners](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-listeners.html)).
- The targets must decrypt TLS themselves: a Network Load Balancer with a TCP listener passes encrypted traffic through untouched ([ALB listeners](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-listeners.html)).
- You need addresses you can allow-list: ALB addresses are managed by the service and cannot be modified or released, while an NLB accepts an {{Elastic IP address}} per subnet ([ALB IP management](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/application-load-balancers.html#w2aab7c21), [NLB IP management](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/network-load-balancers.html#ip-address-management)).
- You need API keys and per-client rate limits: choose API Gateway REST APIs for those ([REST or HTTP APIs](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-vs-rest.html)).

## Compared with

- **Network Load Balancer.** An NLB forwards connections (TCP, TLS, UDP and more) rather than reading requests, and it can even sit in front of an ALB to add static IPs ([NLB with an ALB target](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/application-load-balancer-target.html)).
- **API Gateway.** It is a Regional managed service with its own throttling, authorizers and API types, whereas an ALB lives in your subnets ([What is API Gateway](https://docs.aws.amazon.com/apigateway/latest/developerguide/welcome.html)).
- The comparison lesson "ALB vs NLB vs API Gateway" puts all three side by side.

## Limits and quotas

These are the numbers the simulation uses, so the lesson and the load model agree.

- **Subnets:** you must pick subnets from at least two Availability Zones, each from a different zone ([ALB subnets](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/application-load-balancers.html#availability-zones)).
- **Free addresses:** each subnet should have a CIDR block of at least /27 and at least 8 free IP addresses so the ALB can scale; without them it may run with too little capacity and return 5xx errors or timeouts ([ALB subnets](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/application-load-balancers.html#availability-zones)).
- **Idle timeout:** the connection {{idle timeout}} is 60 seconds by default and can be set from 1 to 4000 seconds ([ALB attributes](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/edit-load-balancer-attributes.html#connection-idle-timeout)). It measures inactivity on a connection, so the simulation treats it as a simplified request deadline.
- **Health check defaults:** for instance and IP targets the interval is 30 seconds, the timeout is 5 seconds, a target needs 5 passes to return to service and 2 consecutive failures to leave it ([ALB health checks](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/target-group-health-checks.html#health-check-settings)).
- **Fail open:** when a target group holds only unhealthy targets, the ALB routes to all of them regardless of health ([ALB health checks](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/target-group-health-checks.html)).
- **Target types:** instance, IP address and Lambda function, and a target group's type cannot be changed after creation ([ALB target types](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-target-groups.html#target-type)). Auto Scaling groups register instances for you ([ALB target groups](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-target-groups.html#registered-targets)).
- **Lambda targets:** one function per target group, with request and response bodies of at most 1 MB ([Lambda targets](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/lambda-functions.html)).
- **Cross-zone balancing:** on by default at the load balancer level and it cannot be changed there ([ALB cross-zone](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/application-load-balancers.html#cross-zone-load-balancing)).
- **Account quotas:** 50 ALBs per Region, 50 listeners and 100 rules per ALB, 1,000 targets per ALB; most can be raised ([ALB quotas](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-limits.html)).

## Cost model

You pay for the time the ALB runs plus the capacity it uses, never a flat fee per request ([ELB pricing overview](https://docs.aws.amazon.com/elasticloadbalancing/latest/userguide/what-is-load-balancing.html#load-balancer-pricing); [price list](https://aws.amazon.com/elasticloadbalancing/pricing/)).

- **Per hour:** every hour or part of an hour that the ALB exists is charged ([price list](https://aws.amazon.com/elasticloadbalancing/pricing/)).
- **Per {{LCU}}-hour:** capacity is measured in load balancer capacity units, and the dimension with the highest usage decides the bill ([price list](https://aws.amazon.com/elasticloadbalancing/pricing/)). The dimensions are new connections, active connections, processed bytes and rule evaluations ([ALB metrics](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-cloudwatch-metrics.html#lcu-metric-table)).
- **Reservations:** you may reserve capacity, with a request of at least 100 LCU, and then pay for the reserved amount plus any extra use ([LCU reservation](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/capacity-unit-reservation.html)).

## Common mistakes

The canvas links refused actions to this section.

- **ALB with subnets in one AZ (refused).** An ALB needs subnets in at least two zones, so that one zone failing does not take the entry point down ([how Elastic Load Balancing works](https://docs.aws.amazon.com/elasticloadbalancing/latest/userguide/how-elastic-load-balancing-works.html#availability-zones)).
- **Internet-facing ALB in a VPC without an internet gateway (refused).** The console offers only VPCs that already have an internet gateway for this scheme, because public nodes need a path to the internet ([create an ALB](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/create-application-load-balancer.html)).
- **Internet-facing ALB in private subnets (warning).** A private subnet has no direct route to an internet gateway, so the ALB's public addresses are unlikely to be reachable from the internet; use public subnets for the ALB and keep servers private ([subnet types](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html#subnet-types)).
- **A subnet with fewer than 8 free addresses (refused), or smaller than /27 (warning).** The ALB needs spare addresses to scale out and replace nodes, and without them it can enter a failed state ([ALB subnets](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/application-load-balancers.html#availability-zones)).
- **ALB to S3 as a target (refused).** S3 is not a target type, which are instance, IP and Lambda only; put the content behind a server or Lambda function instead ([ALB target types](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-target-groups.html#target-type)).
- **API Gateway REST API to an ALB without a VPC link (refused).** A private integration to an ALB must go through a VPC link ([private integrations](https://docs.aws.amazon.com/apigateway/latest/developerguide/set-up-private-integration.html)).
- **Targets in a zone you did not enable.** They receive no traffic from the ALB ([ALB subnets](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/application-load-balancers.html#subnets-load-balancer)).
- **Security groups that block the health check port.** Rules must allow the health check port as well as the listener port, or every target looks unhealthy ([ALB security groups](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/application-load-balancers.html#load-balancer-security-groups)).

## Sources

- [Application Load Balancers](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/application-load-balancers.html) - subnets, scheme, security groups, cross-zone.
- [How Elastic Load Balancing works](https://docs.aws.amazon.com/elasticloadbalancing/latest/userguide/how-elastic-load-balancing-works.html) - nodes, routing, schemes.
- [Target groups for ALBs](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-target-groups.html) - target types and attributes.
- [Health checks for ALB target groups](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/target-group-health-checks.html) - defaults and fail open.
- [Edit ALB attributes](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/edit-load-balancer-attributes.html) - idle timeout.
- [Quotas for ALBs](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-limits.html) - account quotas.
- [Create an ALB](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/create-application-load-balancer.html) - scheme and VPC requirements.
- [Lambda functions as ALB targets](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/lambda-functions.html) - size limits.
- [Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html) - public and private subnet definitions.
