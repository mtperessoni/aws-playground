---
id: ec2
title: EC2 instance
kind: component
scope: subnet
summary: An EC2 instance is a virtual server that you rent by the second, placed in one subnet and therefore in one Availability Zone.
related: [subnet, security-group, auto-scaling-group, lambda, compare-ec2-lambda, nat-gateway, vpc-endpoint]
---
## What it is

An Amazon EC2 instance is a virtual server that you launch from an image ([AMIs in Amazon EC2](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/AMIs.html)). You pick an instance type, which fixes the number of {{vCPU}}s, the memory and the network speed, and you pick an {{AMI}}, which is the image the server boots from. The AMI is specific to a Region, an operating system and a processor architecture, so you choose one that matches the instance you want ([AMIs in Amazon EC2](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/AMIs.html)).

You put an instance inside a subnet, because resources such as EC2 instances are created in specific subnets ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)). The instance receives a primary private IP address from that subnet's {{CIDR}} range ([IP addressing for VPCs and subnets](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-ip-addressing.html)). A subnet lives entirely in one {{AZ}} and cannot span zones, so the instance is pinned to that zone as well ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)).

## How it works

An instance moves through a small lifecycle: it starts in `pending`, runs in `running`, can be stopped and started again, and ends in `terminated`, which cannot be undone ([instance state changes](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-lifecycle.html)). Its network identity is an {{ENI}}, a virtual network card. Every instance has a primary network interface that cannot be detached ([elastic network interfaces](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-eni.html)).

Whether the instance can talk to the internet depends on the subnet, not on the instance. A public subnet has a direct route to an internet gateway, while a private subnet needs a NAT device to reach the public internet ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)).

**Burstable instances.** A T3 instance does not promise full CPU all the time ([burstable credits and baseline](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-credits-baseline-concepts.html)). It earns CPU credits at a steady rate and spends them when it works harder than its baseline. A `t3.micro` has 2 vCPUs, earns 12 credits per hour and has a baseline of 10% per vCPU ([burstable credits and baseline](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-credits-baseline-concepts.html)). T3 instances launch in unlimited mode by default, so they can keep bursting after credits run out and pay a flat extra rate per vCPU-hour for the surplus ([unlimited mode](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-performance-instances-unlimited-mode-concepts.html)). In standard mode an instance without credits gradually falls back to its baseline ([burstable credits and baseline](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-credits-baseline-concepts.html)).

**Worked example.** You drop one `t3.micro` into a private subnet in the first {{AZ}} of a Region, so it stays in that zone ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)). It gets 2 vCPUs and 1 GiB of memory ([general purpose instance types](https://docs.aws.amazon.com/ec2/latest/instancetypes/gp.html)). If your app averages 10% CPU per vCPU, the credits it earns cover the work and the bill stays at the hourly price ([burstable credits and baseline](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-credits-baseline-concepts.html)). If it averages more than that for long, the extra CPU is charged as surplus credits in unlimited mode ([unlimited mode](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-performance-instances-unlimited-mode-concepts.html)).

## When to use

- You need a long-running process, a specific operating system, or software that does not fit a short function.
- You want full control of the machine: the OS, the agents, the network settings.
- Your load is steady enough that a fixed fleet, or a fleet that an Auto Scaling group resizes, is cheaper than paying request by request.
- You want to run a database, a cache or a legacy app that you manage yourself.

Put instances behind a load balancer and in an Auto Scaling group when you need more than one copy.

## When not to use

- The work is short, event-driven and spiky. Lambda creates and destroys execution environments as traffic changes and manages the servers for you ([What is AWS Lambda](https://docs.aws.amazon.com/lambda/latest/dg/welcome.html)). The comparison lesson for servers versus functions has a side-by-side table.
- You do not want to manage operating system patches, capacity or scaling.
- You want a managed database. Use RDS or DynamoDB instead of running your own on an instance.
- You need to survive the loss of an Availability Zone with one instance. A subnet is confined to one zone, so spread across zones by using subnets in separate zones ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)).

## Compared with

- **Auto Scaling group.** An ASG launches and replaces instances for you from a template, and can spread them over several subnets and zones ([Auto Scaling benefits](https://docs.aws.amazon.com/autoscaling/ec2/userguide/auto-scaling-benefits.html)).
- **Lambda.** Lambda runs your code per request with no server to manage, but each invocation is limited to 30 minutes ([Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html)).
- **Containers.** ECS and EKS run containers on instances or on managed capacity. They are covered in their own lessons.

## Limits and quotas

| Item | Value | Source |
|---|---|---|
| `t3.micro` size | 2 vCPUs and 1 GiB of memory | [instance types](https://docs.aws.amazon.com/ec2/latest/instancetypes/gp.html) |
| `t3.micro` network | 0.064 Gbps baseline, up to 5.0 Gbps burst | [instance types](https://docs.aws.amazon.com/ec2/latest/instancetypes/gp.html) |
| `t3.micro` CPU | baseline 10% per vCPU, 12 credits earned per hour, at most 288 earned credits kept | [credit table](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-credits-baseline-concepts.html) |
| `m5.large` size | 2 vCPUs, 8 GiB, network 0.75 Gbps baseline and up to 10.0 Gbps burst | [instance types](https://docs.aws.amazon.com/ec2/latest/instancetypes/gp.html) |
| T3 credit mode | unlimited is the default, standard is optional | [credit modes](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-credits-baseline-concepts.html) |
| Credits after a stop | kept for 7 days, then lost | [credit lifespan](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-credits-baseline-concepts.html) |
| Instance count | limited by a vCPU quota per Region, which you can ask to raise | [EC2 service quotas](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-resource-limits.html) |

The number of network interfaces you can attach also depends on the instance type. For example, an `m5.large` supports 3 ([instance types](https://docs.aws.amazon.com/ec2/latest/instancetypes/gp.html)).

## Cost model

- You pay for each second an instance is running, with a one-minute minimum each time it starts ([instance lifecycle](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-lifecycle.html)).
- A stopped instance has no instance charge, but its EBS volumes still cost money for storage ([instance lifecycle](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-lifecycle.html)).
- The price depends on how you buy: On-Demand by the second, Savings Plans or Reserved Instances for a commitment, Spot for spare capacity that can be interrupted ([billing and purchasing options](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/instance-purchasing-options.html)).
- In unlimited mode, surplus CPU credits are charged at a flat rate per vCPU-hour ([unlimited mode](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-performance-instances-unlimited-mode-concepts.html)).
- Every public IPv4 address is charged, including the one attached to a running instance ([IP addressing](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-ip-addressing.html)).

## Common mistakes

- **Dropping an instance on a VPC instead of a subnet.** An instance needs a subnet because the private IP address comes from the subnet's range and the subnet fixes the zone ([IP addressing](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-ip-addressing.html)). The canvas refuses the drop for this reason.
- **Expecting a private instance to reach the internet or a regional service by itself.** A private subnet has no direct route to an internet gateway, so it needs a NAT device ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)). A NAT gateway lets instances connect out while outside hosts cannot start connections to them ([NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)). For S3 you can instead add a gateway endpoint, which needs no internet gateway or NAT device and has no extra charge ([gateway endpoints for S3](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html)). The canvas names both options when this path is missing.
- **Assuming a public subnet is enough.** A public subnet only means a route to an internet gateway, and a public IPv4 address is assigned according to a subnet setting that you can override at launch ([IP addressing](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-ip-addressing.html)).
- **Treating a T3 as full-speed forever.** In standard mode it falls to its baseline when credits run out, and in unlimited mode you pay for the surplus ([burstable credits and baseline](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-credits-baseline-concepts.html)).
- **Expecting a stopped instance to keep its public IP.** The public IPv4 address is released on stop and a new one is assigned on start, unless an Elastic IP is attached ([elastic network interfaces](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-eni.html)).

## Sources

- [Amazon EC2 instance state changes](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-lifecycle.html)
- [General purpose instance types](https://docs.aws.amazon.com/ec2/latest/instancetypes/gp.html)
- [Key concepts for burstable performance instances](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-credits-baseline-concepts.html)
- [Unlimited mode concepts](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-performance-instances-unlimited-mode-concepts.html)
- [Amazon EC2 billing and purchasing options](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/instance-purchasing-options.html)
- [Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)
- [IP addressing for your VPCs and subnets](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-ip-addressing.html)
- [Elastic network interfaces](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-eni.html)
- [Amazon EC2 service quotas](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-resource-limits.html)
- [Gateway endpoints for Amazon S3](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html)
