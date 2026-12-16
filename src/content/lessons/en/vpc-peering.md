---
id: vpc-peering
title: VPC peering
kind: component
scope: region
summary: A peering connection joins exactly two VPCs privately; it is one-to-one and never passes traffic on to a third network.
related: [vpc, route-table, security-group, nat-gateway, vpc-endpoint]
---
## What it is
{{VPC peering}} is a networking connection between two VPCs that lets them exchange traffic using private IPv4 or IPv6 addresses, as if they were on the same network. The VPCs can belong to different accounts and even different Regions ([What is VPC peering](https://docs.aws.amazon.com/vpc/latest/peering/what-is-vpc-peering.html)).

It is not a gateway or a VPN and does not need a separate piece of hardware: AWS builds it on the existing VPC infrastructure, so it has no single point of failure and no bandwidth bottleneck ([What is VPC peering](https://docs.aws.amazon.com/vpc/latest/peering/what-is-vpc-peering.html)).

## How it works
1. The owner of the requester VPC sends a request to the owner of the accepter VPC, whose {{CIDR}} block must not overlap the requester's ([How VPC peering works](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)).
2. The accepter accepts, and the connection becomes active. A request nobody answers expires after 7 days ([How VPC peering works](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)).
3. Each owner adds a route in their own route tables that points the other VPC's range at the peering connection. Without both routes no traffic flows ([How VPC peering works](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)).
4. Security groups must still allow the traffic. In the same Region a group can name a peer VPC's group as a source or destination ([How VPC peering works](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)).

A peering connection is a one-to-one relationship between two VPCs. Peering is not transitive: if A is peered with B and B with C, traffic cannot go from A to C through B ([How VPC peering works](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)). To connect A and C you need a third connection between them.

Example: a production VPC (`10.0.0.0/16`) and a shared-tools VPC (`10.1.0.0/16`) are peered. A route to `10.1.0.0/16` through the peering connection is added in production, and a route to `10.0.0.0/16` in the tools VPC.

## When to use
- Use it to join a small number of VPCs, such as production and shared tools, or two accounts' VPCs that must share a service privately ([What is VPC peering](https://docs.aws.amazon.com/vpc/latest/peering/what-is-vpc-peering.html)).
- Use inter-Region peering to replicate data between Regions privately; the traffic stays on the AWS backbone and is encrypted ([What is VPC peering](https://docs.aws.amazon.com/vpc/latest/peering/what-is-vpc-peering.html)).

## When not to use
- Do not use it as a hub for many VPCs. It does not pass traffic through, so every pair needs its own connection; AWS points to a transit gateway for cases where that grows unwieldy ([How VPC peering works](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)).
- Do not use it to share one VPC's internet access. Resources in a peered VPC cannot use the other VPC's internet gateway, NAT device, VPN connection, Direct Connect connection or gateway endpoint ([How VPC peering works](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)).
- Do not use it between VPCs whose ranges overlap; AWS does not create the connection ([How VPC peering works](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)).

## Compared with
A [VPC endpoint](lesson:vpc-endpoint) gives one VPC private access to a service, while peering connects whole networks. A [NAT gateway](lesson:nat-gateway) cannot be reached across a peering for internet access ([How VPC peering works](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)). A transit gateway is the hub-style alternative for many VPCs ([How VPC peering works](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)).

## Limits and quotas
- A VPC can have 50 active peering connections by default, up to a maximum of 125 ([VPC peering quotas](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-connection-quotas.html)).
- An account can have 25 outstanding peering requests by default, and an unaccepted request expires after one week, which you cannot change ([VPC peering quotas](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-connection-quotas.html)).
- Two VPCs can have only one peering connection between them at a time ([How VPC peering works](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)).
- The MTU is 9001 bytes within a Region and 8500 bytes between Regions ([How VPC peering works](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)).

## Cost model
- Creating a peering connection is free. Data that stays inside one Availability Zone over the connection is free too, even between accounts ([What is VPC peering](https://docs.aws.amazon.com/vpc/latest/peering/what-is-vpc-peering.html)).
- Data that crosses Availability Zones or Regions is charged ([What is VPC peering](https://docs.aws.amazon.com/vpc/latest/peering/what-is-vpc-peering.html)). Within a Region the VPC pricing page lists $0.01 per GB in each direction for traffic crossing Availability Zones ([Amazon VPC pricing](https://aws.amazon.com/vpc/pricing/)).

## Common mistakes
- Peering VPCs with overlapping CIDR blocks. AWS cannot create the connection, even if you only intend to use the non-overlapping blocks, and the playground refuses it ([How VPC peering works](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)).
- Expecting transitive routing. With A-B and B-C peered, A cannot reach C, and the playground's trace reports it as unreachable ([How VPC peering works](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)).
- Adding a route on one side only. Both owners must add a route to the other's range ([How VPC peering works](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)).
- Trying to send internet traffic through the peer's NAT gateway or internet gateway. It is not supported ([How VPC peering works](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)).
- Forgetting security groups. An active connection with routes still carries nothing if the groups do not allow it ([How VPC peering works](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)).
- Expecting to reach the Amazon DNS server of the peer VPC. You cannot connect to or query it ([How VPC peering works](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)).

## Sources
- [What is VPC peering](https://docs.aws.amazon.com/vpc/latest/peering/what-is-vpc-peering.html)
- [How VPC peering connections work](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)
- [VPC peering connection quotas](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-connection-quotas.html)
- [Amazon VPC pricing](https://aws.amazon.com/vpc/pricing/)
