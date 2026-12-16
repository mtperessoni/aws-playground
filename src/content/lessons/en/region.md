---
id: region
title: Region
kind: component
scope: global
summary: A Region is a separate geographic area of AWS; most of what you build lives in exactly one.
related: [az, vpc]
---
## What it is
A {{Region}} is a place in the world where AWS runs a cluster of data centers, named by a code such as `us-east-1` or `eu-west-1`. You pick one when you create a resource, and the resource stays there ([Regions and Zones](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-regions-availability-zones.html)).

Inside every Region sit several {{AZ|Availability Zones}}. The Region is the outer box on the canvas; everything else is drawn inside it.

## How it works
- Each Region is built to be isolated from the others, so a failure in one is not supposed to spread to the next ([Regions and Zones](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-regions-availability-zones.html)).
- AWS does not copy your resources between Regions on its own. When you look at your account you see only the resources of the Region you selected ([Regions and Zones](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-regions-availability-zones.html)).
- Every Region has at least three Availability Zones ([AWS Availability Zones](https://docs.aws.amazon.com/global-infrastructure/latest/regions/aws-availability-zones.html)).
- A {{VPC}} belongs to one Region and spreads across the Availability Zones of that Region, so it is a "regional" resource ([What is Amazon VPC](https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html)).
- A small set of services, such as IAM, Route 53 and CloudFront, are global: their resources are not tied to one Region ([Global services](https://docs.aws.amazon.com/whitepapers/latest/aws-fault-isolation-boundaries/global-services.html)).

Example: a learner launches a web server in `eu-west-1`. The server, its subnet and its VPC all live in Ireland; a second copy for a backup would have to be created on purpose in another Region.

## When to use
- Choose the Region closest to your users to cut latency ([Regions and Zones](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-regions-availability-zones.html)).
- Choose a Region that satisfies the legal or data-residency rules you must follow ([Regions and Zones](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-regions-availability-zones.html)).
- Use a second Region when you want the application to survive the loss of an entire Region; that is a deliberate design choice, not something you get for free.

## When not to use
Do not add a Region just to get more availability inside one geography: launching in several Availability Zones already protects you from the failure of a single location ([Regions and Zones](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-regions-availability-zones.html)), and it is simpler than running two Regions.

## Compared with
A Region is the whole geographic area; an [Availability Zone](lesson:az) is one isolated location inside it. A [VPC](lesson:vpc) is your private network inside one Region and does not stretch across Regions.

## Limits and quotas
- Most quotas apply per Region, so raising a limit in one Region does not raise it in another ([Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html)).
- Regions launched before March 20, 2019 are enabled by default; newer ones are opt-in and must be enabled in your account before you can create resources there ([Enable or disable AWS Regions](https://docs.aws.amazon.com/accounts/latest/reference/manage-acct-regions.html)).

## Cost model
- A Region itself costs nothing, and enabling an opt-in Region is free; you pay only for the resources you create in it ([Enable or disable AWS Regions](https://docs.aws.amazon.com/accounts/latest/reference/manage-acct-regions.html)).
- Moving data between Regions is billed. For example, data sent over a VPC peering connection that crosses Regions is charged ([What is VPC peering](https://docs.aws.amazon.com/vpc/latest/peering/what-is-vpc-peering.html)).

## Common mistakes
- Looking for a resource and not finding it: the console shows one Region at a time, so a resource created in another Region seems to have vanished ([Regions and Zones](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-regions-availability-zones.html)).
- Expecting a VPC to span two Regions. A VPC lives in one Region; to join two Regions you peer two VPCs ([What is VPC peering](https://docs.aws.amazon.com/vpc/latest/peering/what-is-vpc-peering.html)).
- Drawing a VPC outside any Region. The playground refuses it because in AWS a VPC is always created inside a Region ([What is Amazon VPC](https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html)).

## Sources
- [Regions and Zones (Amazon EC2)](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-regions-availability-zones.html)
- [AWS Availability Zones](https://docs.aws.amazon.com/global-infrastructure/latest/regions/aws-availability-zones.html)
- [Enable or disable AWS Regions in your account](https://docs.aws.amazon.com/accounts/latest/reference/manage-acct-regions.html)
- [Global services (fault isolation boundaries)](https://docs.aws.amazon.com/whitepapers/latest/aws-fault-isolation-boundaries/global-services.html)
- [What is Amazon VPC](https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html)
