---
id: vpc
title: VPC
kind: component
scope: region
summary: A VPC is your own private, isolated network inside one Region, with an address range you choose.
related: [region, subnet, route-table, internet-gateway]
---
## What it is
A {{VPC}} (Virtual Private Cloud) is a virtual network that only you can use, closely resembling a network you would run in your own data center ([What is Amazon VPC](https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html)). It gets one address range, written as a {{CIDR}} block such as `10.0.0.0/16`, and you then cut that range into [subnets](lesson:subnet).

A VPC has no servers of its own. It is the boundary and the address plan; servers, load balancers and databases are launched into its subnets.

## How it works
- A VPC belongs to one {{Region}} and its subnets can spread over the Availability Zones of that Region ([What is Amazon VPC](https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html)).
- The primary IPv4 block must be between a /16 and a /28 netmask, which is from 65,536 down to 16 addresses ([VPC CIDR blocks](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-cidr-blocks.html)).
- Resources inside a VPC talk to each other over private addresses without any gateway, because every route table has a local route for the VPC's own range ([Subnet route tables](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-route-tables.html)).
- Nothing reaches the internet until you add a gateway and a route: the VPC does not support direct internet access from its own range ([IP addressing](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-ip-addressing.html)).
- Each account already has a {{Default VPC}} in every Region, ready for first experiments ([What is Amazon VPC](https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html)).

Example: a shop uses `10.0.0.0/16`. It splits it into a public subnet for the load balancer and two private subnets, one in each zone, for the servers and the database.

## When to use
- Every design that runs servers, containers or databases needs a VPC; start by deciding its range before you create any subnet.
- Use a separate VPC for each environment (for example production and test) to keep their networks apart, and join them with [peering](lesson:vpc-peering) when they do need to talk.

## When not to use
Services that do not run in your network, such as an S3 bucket or a DynamoDB table, sit outside any VPC. You reach them over the AWS network, optionally through a [VPC endpoint](lesson:vpc-endpoint), and you do not need to put them inside a VPC.

## Compared with
The [Region](lesson:region) holds the VPC; a [subnet](lesson:subnet) is a slice of it that lives in one Availability Zone. A [security group](lesson:security-group) belongs to a VPC but guards individual resources, while the VPC itself is the outer wall.

## Limits and quotas
- The default is 5 VPCs per Region, and you can ask for more ([Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html)).
- A VPC can hold 200 subnets by default and 5 IPv4 CIDR blocks, including the primary one ([Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html)).
- You cannot use 0.0.0.0/8, 127.0.0.0/8, 169.254.0.0/16 or 224.0.0.0/4 as a VPC range ([VPC CIDR blocks](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-cidr-blocks.html)).
- You cannot resize an existing CIDR block; you can only add more blocks to the VPC ([VPC CIDR blocks](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-cidr-blocks.html)).
- Two VPCs whose ranges overlap cannot be joined by {{VPC peering}} ([VPC peering basics](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)).

## Cost model
- A VPC itself is free. Some parts you add cost money, such as NAT gateways ([What is Amazon VPC](https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html)).
- Public IPv4 addresses are charged, while private IPv4 addresses are not ([What is Amazon VPC](https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html)).

## Common mistakes
- Choosing a range that is too small or that overlaps another network. A CIDR block cannot be resized later, and peered VPCs cannot overlap ([VPC CIDR blocks](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-cidr-blocks.html)). The playground refuses a block smaller than /28 or larger than /16.
- Using a reserved range such as 127.0.0.0/8. AWS rejects those ranges, and so does the playground ([VPC CIDR blocks](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-cidr-blocks.html)).
- Using `172.17.0.0/16`. AWS allows it, but some services such as AWS Cloud9 and Amazon SageMaker AI use that range, so the playground warns about it ([VPC CIDR blocks](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-cidr-blocks.html)).
- Picking a public, non-RFC 1918 range. AWS allows it but recommends the private ranges from {{RFC 1918}}, so the playground warns ([VPC CIDR blocks](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-cidr-blocks.html)).
- Expecting internet access just because a VPC exists. An internet gateway and a route are also required ([Internet gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html)).

## Sources
- [What is Amazon VPC](https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html)
- [VPC CIDR blocks](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-cidr-blocks.html)
- [Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html)
- [IP addressing for your VPCs and subnets](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-ip-addressing.html)
- [Subnet route tables](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-route-tables.html)
- [VPC peering basics](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)
- [Internet gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html)
