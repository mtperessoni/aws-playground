---
id: subnet
title: Subnet
kind: component
scope: az
summary: A subnet is a slice of a VPC's address range that lives in exactly one Availability Zone; its routes decide whether it is public or private.
related: [vpc, az, route-table, internet-gateway]
---
## What it is
A {{Subnet}} is a range of IP addresses inside your {{VPC}}. Servers, databases and load balancers are launched into a subnet and take their private address from its range ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)).

Each subnet sits entirely inside one {{AZ|Availability Zone}}. That is how you decide where things run: to spread an application over two zones you create two subnets, one in each zone.

## How it works
- A subnet resides entirely within one Availability Zone and cannot span zones ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)).
- Its {{CIDR}} block is a part of the VPC's block, between a /28 and a /16 netmask, and the blocks of two subnets in a VPC cannot overlap ([Subnet CIDR blocks](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html)).
- In every subnet the first four addresses and the last one are reserved by AWS, so a /24 block of 256 addresses leaves 251 for your use ([Subnet CIDR blocks](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html)).
- Each subnet is associated with one {{Route table}}: the main one unless you choose another ([Subnet route tables](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-route-tables.html)).
- A subnet is public when its route table has a route to an {{IGW|internet gateway}}, and private when it does not ([Internet gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html)). Public or private is therefore a result of routing, not a setting you tick.
- Every subnet also has a setting that decides whether new network interfaces get a public IPv4 address automatically ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)).

Example: the VPC `10.0.0.0/16` has `10.0.1.0/24` in zone a and `10.0.2.0/24` in zone b, both private, and `10.0.101.0/24` in zone a, public, for the load balancer.

## When to use
- Make one subnet per Availability Zone for each tier (web, app, data) so every tier can survive a zone failure ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)).
- Keep servers in private subnets and put only what must face the internet in public ones; AWS recommends private subnets for protection ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)).
- Use an isolated subnet, one with no routes outside the VPC, for data that nothing outside should reach ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)).

## When not to use
Do not create many tiny subnets "just in case": each one loses five addresses to AWS ([Subnet CIDR blocks](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html)) and each needs a route table association. Do not use a subnet to separate access rules between servers; a [security group](lesson:security-group) does that more precisely.

## Compared with
A [VPC](lesson:vpc) is the whole network and a subnet is a slice in one [Availability Zone](lesson:az). The [route table](lesson:route-table) attached to the subnet decides where its traffic can go, while a [security group](lesson:security-group) guards individual resources inside it. Network ACLs also exist at subnet level; AWS says security groups meet most needs ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)).

## Limits and quotas
- A VPC holds up to 200 subnets by default, and you can ask for more ([Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html)).
- The smallest subnet is a /28 with 16 addresses, 11 of them usable after the five reserved ones ([Subnet CIDR blocks](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html)).
- A subnet can be associated with only one route table at a time, although many subnets can share the same table ([Subnet route tables](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-route-tables.html)).

## Cost model
- Subnets cost nothing; the VPC has no additional charge ([What is Amazon VPC](https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html)).
- What you launch in them is billed, and so is every public IPv4 address, in use or idle ([IP addressing](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-ip-addressing.html)).

## Common mistakes
- Spanning two zones with one subnet. AWS does not allow it, and the playground refuses a subnet that is not inside exactly one zone ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)).
- Choosing a block outside the VPC range, or one that overlaps another subnet. Both are refused ([Subnet CIDR blocks](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html)).
- Calling a subnet "public" because of its name. If its route table has no route to an internet gateway it is private, whatever you named it ([Internet gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html)).
- Putting a server in a public subnet without a public IPv4 address. It still cannot use the internet gateway; for IPv4, instances need a public or Elastic IP address as well ([Internet gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html)).
- Expecting a server in a private subnet to reach the internet by itself. It needs a NAT device to reach the public internet ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)).

## Sources
- [Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)
- [Subnet CIDR blocks](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html)
- [Subnet route tables](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-route-tables.html)
- [Internet gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html)
- [Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html)
- [What is Amazon VPC](https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html)
- [IP addressing for your VPCs and subnets](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-ip-addressing.html)
