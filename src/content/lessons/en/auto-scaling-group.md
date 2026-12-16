---
id: auto-scaling-group
title: Auto Scaling group
kind: component
scope: vpc
summary: An Auto Scaling group keeps a fleet of EC2 instances at the right size, spreads them over the Availability Zones of its subnets and replaces the unhealthy ones.
related: [ec2, subnet, vpc, alb, nlb, nat-gateway, vpc-endpoint, compare-ec2-lambda]
---
## What it is

An Amazon EC2 Auto Scaling group (ASG) is a manager for a fleet of identical EC2 instances ([Auto Scaling benefits](https://docs.aws.amazon.com/autoscaling/ec2/userguide/auto-scaling-benefits.html)). You give it a launch template that describes one instance, a minimum, a maximum and a desired size, and it launches, replaces and removes instances to match ([CreateAutoScalingGroup](https://docs.aws.amazon.com/autoscaling/ec2/APIReference/API_CreateAutoScalingGroup.html)). It does three jobs: it replaces instances that fail health checks, it spreads instances across Availability Zones, and it changes capacity as demand changes ([Auto Scaling benefits](https://docs.aws.amazon.com/autoscaling/ec2/userguide/auto-scaling-benefits.html)).

The group lives in one VPC. When you create it you choose the VPC and the subnets where it will launch instances ([Auto Scaling benefits](https://docs.aws.amazon.com/autoscaling/ec2/userguide/auto-scaling-benefits.html)). Each subnet sits in one {{AZ}}, so the list of subnets also decides which zones the group uses ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)).

## How it works

Three size settings define the group: the minimum, the maximum and the desired capacity ([CreateAutoScalingGroup](https://docs.aws.amazon.com/autoscaling/ec2/APIReference/API_CreateAutoScalingGroup.html)). The desired capacity must stay between the other two, and if you leave it out it defaults to the minimum ([CreateAutoScalingGroup](https://docs.aws.amazon.com/autoscaling/ec2/APIReference/API_CreateAutoScalingGroup.html)).

**Spreading.** The group tries to keep the same number of instances in every enabled zone. A new instance goes to the zone with the fewest instances, and if a zone has several subnets, to the subnet with the most free IP addresses ([Auto Scaling benefits](https://docs.aws.amazon.com/autoscaling/ec2/userguide/auto-scaling-benefits.html)).

**Scaling.** A target tracking policy keeps a metric near a value you choose, for example 50 percent average CPU ([target tracking scaling policies](https://docs.aws.amazon.com/autoscaling/ec2/userguide/as-scaling-target-tracking.html)). The service creates and manages the {{CloudWatch}} alarms for you, so you should not edit them ([target tracking scaling policies](https://docs.aws.amazon.com/autoscaling/ec2/userguide/as-scaling-target-tracking.html)). Scale-out is quick and scale-in is deliberately slower, to protect availability ([target tracking scaling policies](https://docs.aws.amazon.com/autoscaling/ec2/userguide/as-scaling-target-tracking.html)). EC2 metrics arrive every 5 minutes by default and every minute with detailed monitoring, so detailed monitoring gives faster scaling ([target tracking scaling policies](https://docs.aws.amazon.com/autoscaling/ec2/userguide/as-scaling-target-tracking.html)).

**Warm-up and health.** A new instance should not distort the scaling metric while it starts. The default instance warm-up is the time after an instance is in service during which its metrics are left out of the group average ([default instance warmup](https://docs.aws.amazon.com/autoscaling/ec2/userguide/ec2-auto-scaling-default-instance-warmup.html)). Separately, the health check grace period is how long the group waits before it can replace a new instance that fails its health checks ([health check grace period](https://docs.aws.amazon.com/autoscaling/ec2/userguide/health-check-grace-period.html)). When the group is attached to a load balancer, instances are registered and deregistered automatically ([Elastic Load Balancing with Auto Scaling](https://docs.aws.amazon.com/autoscaling/ec2/userguide/autoscaling-load-balancer.html)). A load balancer sends requests only to targets that have passed their health check, so a new instance starts serving traffic only after it launches, boots and passes that first check ([ALB target group health checks](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/target-group-health-checks.html)). The warm-up only decides when its metrics count toward scaling, not when it receives traffic ([default instance warmup](https://docs.aws.amazon.com/autoscaling/ec2/userguide/ec2-auto-scaling-default-instance-warmup.html)).

**Worked example.** A group has a minimum of 2, a maximum of 4 and subnets in two zones, so it starts with one instance per zone ([Auto Scaling benefits](https://docs.aws.amazon.com/autoscaling/ec2/userguide/auto-scaling-benefits.html)). CPU rises above a 50 percent target, so the policy adds capacity to bring the average back toward the target ([target tracking scaling policies](https://docs.aws.amazon.com/autoscaling/ec2/userguide/as-scaling-target-tracking.html)). The group size is bounded by the maximum you set ([CreateAutoScalingGroup](https://docs.aws.amazon.com/autoscaling/ec2/APIReference/API_CreateAutoScalingGroup.html)). If one zone fails, the group launches replacements in the healthy zone ([Add an Availability Zone](https://docs.aws.amazon.com/autoscaling/ec2/userguide/as-add-az-console.html)).

## When to use

- A web or API tier on EC2 whose load changes during the day or the week, which is the demand pattern Auto Scaling was built to follow ([Auto Scaling benefits](https://docs.aws.amazon.com/autoscaling/ec2/userguide/auto-scaling-benefits.html)).
- Any fleet that must self-heal: a failed instance is replaced without a person in the loop ([Auto Scaling benefits](https://docs.aws.amazon.com/autoscaling/ec2/userguide/auto-scaling-benefits.html)).
- A fleet behind an Application Load Balancer or a Network Load Balancer that should grow with request count per target ([target tracking scaling policies](https://docs.aws.amazon.com/autoscaling/ec2/userguide/as-scaling-target-tracking.html)).
- Workers that read from a queue, scaled on a per-instance backlog metric ([target tracking scaling policies](https://docs.aws.amazon.com/autoscaling/ec2/userguide/as-scaling-target-tracking.html)).

## When not to use

- A single stateful server, such as a hand-managed database, that cannot be cloned. A group launches identical copies from one template ([CreateAutoScalingGroup](https://docs.aws.amazon.com/autoscaling/ec2/APIReference/API_CreateAutoScalingGroup.html)).
- A very spiky, short-lived workload where a new instance takes longer to start than the burst lasts, because new instances must launch, boot and pass health checks first. A Lambda function creates execution environments per request instead ([What is AWS Lambda](https://docs.aws.amazon.com/lambda/latest/dg/welcome.html)).
- Work that is already event driven and small. A function avoids running a fleet at all ([What is AWS Lambda](https://docs.aws.amazon.com/lambda/latest/dg/welcome.html)).

## Compared with

- **A lone EC2 instance.** The instance sits in one subnet and one zone and nobody replaces it if it fails. The group adds zone spread, self-healing and scaling on top ([Auto Scaling benefits](https://docs.aws.amazon.com/autoscaling/ec2/userguide/auto-scaling-benefits.html)).
- **Lambda.** Lambda scales per request with no fleet to size, within its concurrency quota ([Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html)).
- **Application Auto Scaling.** That service scales other resources, such as DynamoDB tables or ECS services, with the same target tracking idea ([how target tracking works](https://docs.aws.amazon.com/autoscaling/application/userguide/target-tracking-scaling-policy-overview.html)).

## Limits and quotas

| Item | Value | Source |
|---|---|---|
| Auto Scaling groups per Region | 500 by default, adjustable | [quotas for Auto Scaling](https://docs.aws.amazon.com/autoscaling/ec2/userguide/ec2-auto-scaling-quotas.html) |
| Scaling policies per group | 50, fixed | [quotas for Auto Scaling](https://docs.aws.amazon.com/autoscaling/ec2/userguide/ec2-auto-scaling-quotas.html) |
| Target groups per group | 50 Elastic Load Balancing target groups | [quotas for Auto Scaling](https://docs.aws.amazon.com/autoscaling/ec2/userguide/ec2-auto-scaling-quotas.html) |
| Health check grace period | 300 seconds by default in the console, 0 seconds by default in the CLI and SDKs | [health check grace period](https://docs.aws.amazon.com/autoscaling/ec2/userguide/health-check-grace-period.html) |
| Default instance warm-up | not set by default; the service suggests starting from 300 seconds | [default instance warmup](https://docs.aws.amazon.com/autoscaling/ec2/userguide/ec2-auto-scaling-default-instance-warmup.html) |
| Default cooldown | 300 seconds, used only by simple scaling policies | [scaling cooldowns](https://docs.aws.amazon.com/autoscaling/ec2/userguide/ec2-auto-scaling-scaling-cooldowns.html) |
| Load balancer deregistration | 300 seconds by default before a terminating instance is removed | [scaling cooldowns](https://docs.aws.amazon.com/autoscaling/ec2/userguide/ec2-auto-scaling-scaling-cooldowns.html) |
| EC2 metric interval | 5 minutes by default, 1 minute with detailed monitoring | [target tracking scaling policies](https://docs.aws.amazon.com/autoscaling/ec2/userguide/as-scaling-target-tracking.html) |
| Rebalancing overshoot | may exceed the maximum by 10 percent or one instance, whichever is greater | [Auto Scaling benefits](https://docs.aws.amazon.com/autoscaling/ec2/userguide/auto-scaling-benefits.html) |

The default health check is the EC2 status check and it cannot be turned off, while load balancer checks are optional ([CreateAutoScalingGroup](https://docs.aws.amazon.com/autoscaling/ec2/APIReference/API_CreateAutoScalingGroup.html)).

## Cost model

- The group itself has no additional fee, you pay for the resources it uses ([high-resolution target tracking](https://docs.aws.amazon.com/autoscaling/ec2/userguide/policy-creating-high-resolution-metrics.html)).
- Those resources are the EC2 instances, billed per second while they run ([instance lifecycle](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-lifecycle.html)), plus their volumes, load balancer and data transfer.
- CloudWatch metrics and alarms used for scaling are billed under CloudWatch, and high-resolution alarms are priced differently from standard ones ([high-resolution target tracking](https://docs.aws.amazon.com/autoscaling/ec2/userguide/policy-creating-high-resolution-metrics.html)).
- Scaling in saves money because you pay only for instances while they exist ([Auto Scaling benefits](https://docs.aws.amazon.com/autoscaling/ec2/userguide/auto-scaling-benefits.html)).

## Common mistakes

- **Spanning two VPCs.** A group is created in one VPC and takes a list of subnet IDs of that VPC ([CreateAutoScalingGroup](https://docs.aws.amazon.com/autoscaling/ec2/APIReference/API_CreateAutoScalingGroup.html)). The canvas refuses subnets from two VPCs because a subnet is a range of addresses inside one VPC and sits in one zone ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)).
- **Putting two subnets of the same zone and expecting more spread.** Spread is counted per zone, and within a zone the group simply picks the subnet with most free IP addresses ([Auto Scaling benefits](https://docs.aws.amazon.com/autoscaling/ec2/userguide/auto-scaling-benefits.html)).
- **A grace period that is too short or too long.** Too short and a slow-starting instance is killed before it is ready. Too long and real failures are noticed late ([health check grace period](https://docs.aws.amazon.com/autoscaling/ec2/userguide/health-check-grace-period.html)).
- **Skipping the warm-up.** Without a default instance warm-up, the time a new instance needs before it adds metrics varies, so scaling can behave unpredictably ([default instance warmup](https://docs.aws.amazon.com/autoscaling/ec2/userguide/ec2-auto-scaling-default-instance-warmup.html)).
- **Using a metric that does not move with group size.** The load balancer `RequestCount` and `Latency` metrics do not work for target tracking, but request count per target does ([target tracking scaling policies](https://docs.aws.amazon.com/autoscaling/ec2/userguide/as-scaling-target-tracking.html)).
- **Private subnets with no outbound path.** Instances in private subnets can reach the internet through a public NAT gateway ([VPC for Auto Scaling instances](https://docs.aws.amazon.com/autoscaling/ec2/userguide/asg-in-vpc.html)). For S3 a gateway endpoint works without a NAT device ([gateway endpoints for S3](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html)). The canvas names the missing hop when neither exists.

## Sources

- [Auto Scaling benefits for application architecture](https://docs.aws.amazon.com/autoscaling/ec2/userguide/auto-scaling-benefits.html)
- [CreateAutoScalingGroup API reference](https://docs.aws.amazon.com/autoscaling/ec2/APIReference/API_CreateAutoScalingGroup.html)
- [Target tracking scaling policies](https://docs.aws.amazon.com/autoscaling/ec2/userguide/as-scaling-target-tracking.html)
- [Default instance warmup](https://docs.aws.amazon.com/autoscaling/ec2/userguide/ec2-auto-scaling-default-instance-warmup.html)
- [Health check grace period](https://docs.aws.amazon.com/autoscaling/ec2/userguide/health-check-grace-period.html)
- [Scaling cooldowns](https://docs.aws.amazon.com/autoscaling/ec2/userguide/ec2-auto-scaling-scaling-cooldowns.html)
- [Quotas for Auto Scaling](https://docs.aws.amazon.com/autoscaling/ec2/userguide/ec2-auto-scaling-quotas.html)
- [Network connectivity for Auto Scaling instances](https://docs.aws.amazon.com/autoscaling/ec2/userguide/asg-in-vpc.html)
