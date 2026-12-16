---
id: az
title: Availability Zone
kind: component
scope: region
summary: An Availability Zone is an isolated location inside a Region; spreading across two or more is how you survive a data-center failure.
related: [region, subnet]
---
## What it is
An {{AZ|Availability Zone}} is one or more separate data centers inside a {{Region}}, each with redundant power, networking and connectivity ([AWS Regions and Availability Zones](https://aws.amazon.com/about-aws/global-infrastructure/regions_az/)). Its name is the Region code plus a letter, like `us-east-1a`.

On the canvas an Availability Zone is a column inside the Region. Your [subnets](lesson:subnet) sit in those columns, so the column decides which Availability Zone, and therefore which data centers, your servers run in.

## How it works
- The zones of a Region are separate locations, so a problem in one is not meant to take down the others ([Regions and Zones](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-regions-availability-zones.html)).
- Every Region has at least three Availability Zones ([AWS Availability Zones](https://docs.aws.amazon.com/global-infrastructure/latest/regions/aws-availability-zones.html)).
- The zones are far enough apart to be independent yet close enough, within about 100 km of each other, to be linked by fast, low-latency networking ([AWS Regions and Availability Zones](https://aws.amazon.com/about-aws/global-infrastructure/regions_az/)).
- You choose a zone indirectly: a subnet lives in one zone, and anything you launch into the subnet runs there ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)).
- The letter in a zone's name is a label that older accounts see mapped differently; the {{AZ ID}} (for example `use1-az1`) names the same physical location in every account ([AWS Availability Zones](https://docs.aws.amazon.com/global-infrastructure/latest/regions/aws-availability-zones.html)).

Example: put one web server in `us-east-1a` and a second in `us-east-1b`. If the first zone has an outage, the second keeps answering.

## When to use
- Use at least two zones for anything that must stay up. Launching in several zones protects an application from the failure of a single location ([Regions and Zones](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-regions-availability-zones.html)).
- Put a resource in a specific zone only when it must sit close to, or apart from, other instances; otherwise let AWS pick a zone based on health and capacity ([Regions and Zones](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-regions-availability-zones.html)).

## When not to use
A single zone is fine for a throwaway lab or a cache that can be rebuilt, because you accept that an outage takes it down. Do not call a design highly available when everything sits in one zone.

## Compared with
A [Region](lesson:region) is the whole geographic area and holds the zones. A [subnet](lesson:subnet) is a slice of address space that lives in exactly one zone, so the zone is chosen by the subnet and not by the server.

## Limits and quotas
- A subnet must fit entirely inside one zone and cannot span zones ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)).
- Per-zone quotas exist: for example, the default is 5 NAT gateways per Availability Zone ([Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html)).
- AWS can restrict new resources in a zone it has marked as constrained, so two accounts may see a different number of zones in a Region ([AWS Availability Zones](https://docs.aws.amazon.com/global-infrastructure/latest/regions/aws-availability-zones.html)).

## Cost model
- A zone has no price of its own. You pay for what runs in it, and for data that crosses between zones.
- Traffic between zones is billed per gigabyte. On the VPC pricing page, data that crosses Availability Zones over a peering connection within a Region costs $0.01 per GB in each direction ([Amazon VPC pricing](https://aws.amazon.com/vpc/pricing/)).
- AWS advises keeping resources in the same zone as the NAT gateway they use, to avoid cross-zone data charges ([NAT gateway pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html)).

## Common mistakes
- Trying to stretch one subnet over two zones. AWS does not allow it; make one subnet per zone ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)).
- Putting a whole application in one zone and calling it highly available. When that zone fails, every part fails together ([Regions and Zones](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-regions-availability-zones.html)).
- Comparing zone names between accounts. Use the AZ ID, since the lettered name may point at a different physical location in another account ([AWS Availability Zones](https://docs.aws.amazon.com/global-infrastructure/latest/regions/aws-availability-zones.html)).

## Sources
- [AWS Availability Zones](https://docs.aws.amazon.com/global-infrastructure/latest/regions/aws-availability-zones.html)
- [Regions and Zones (Amazon EC2)](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-regions-availability-zones.html)
- [AWS Regions and Availability Zones](https://aws.amazon.com/about-aws/global-infrastructure/regions_az/)
- [Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)
- [Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html)
- [Amazon VPC pricing](https://aws.amazon.com/vpc/pricing/)
