---
id: nat-gateway
title: NAT gateway
kind: component
scope: subnet
summary: A NAT gateway lets servers in private subnets start connections to the internet while keeping them unreachable from it.
related: [internet-gateway, route-table, subnet, vpc-endpoint, compare-nat-gateway-vpc-endpoint]
---
## What it is
A {{NAT gateway}} is a managed service that translates addresses so that servers in a private subnet can connect out to services beyond the VPC, while those outside services cannot start a connection back to the servers ([NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)).

The classic use is software updates: a private server downloads a package through the NAT gateway, but nobody on the internet can open a connection to that server.

## How it works
- There are two connectivity types. A public NAT gateway reaches the internet; a private one reaches other VPCs or your on-premises network and cannot have an Elastic IP address ([NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)).
- A public NAT gateway is created in a public subnet and must be given an {{EIP|Elastic IP address}} at creation. Its traffic then goes on to the internet gateway of the VPC ([NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)).
- The private servers' route table sends `0.0.0.0/0` to the NAT gateway. The gateway swaps the server's private address for its own, and the internet gateway then maps that to the Elastic IP; replies are translated back ([NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)).
- Connections must always be started from inside the VPC that holds the NAT gateway ([NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)).
- In the classic (zonal) mode a NAT gateway belongs to one Availability Zone and is redundant inside it. If that zone fails, servers in other zones that share it lose internet access ([NAT gateway basics](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-basics.html)).
- In regional mode you create the gateway for the whole VPC. It needs no subnet of its own, and it expands to each zone where it sees workloads, so one route target serves every zone ([Regional NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateways-regional.html)).

Example: servers in two private subnets, one in each zone, each send `0.0.0.0/0` to the NAT gateway in their own zone. The gateway sits in a public subnet of the same zone, whose route table sends `0.0.0.0/0` to the internet gateway.

## When to use
- Use one when private servers must reach the internet, for example to fetch updates or call an external API, without being reachable from it ([NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)).
- For resilience, create a NAT gateway in each zone and route each zone's private subnets to the gateway in the same zone ([NAT gateway basics](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-basics.html)).
- Consider regional mode for everything except private connectivity: it removes the need for a host public subnet and for per-zone routes ([Regional NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateways-regional.html)).

## When not to use
- Do not use one for traffic to Amazon S3 or DynamoDB from inside the same Region. A gateway endpoint carries it with no hourly or data charge ([Gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html)), and AWS suggests endpoints when most NAT traffic goes to services that support them ([NAT gateway pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html)).
- Do not use one when the servers need to be reachable from the internet; that takes an [internet gateway](lesson:internet-gateway) and public addresses.
- Do not try to reach a NAT gateway through a VPC peering connection. Peered VPCs cannot use a NAT device in the other VPC to get to the internet ([VPC peering basics](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)).

## Compared with
An [internet gateway](lesson:internet-gateway) allows traffic in both directions for resources with public addresses; a NAT gateway serves connections that start inside the VPC ([NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)). A [VPC endpoint](lesson:vpc-endpoint) reaches one AWS service privately without leaving the AWS network, while a NAT gateway reaches anything on the internet; see [NAT gateway or VPC endpoint?](lesson:compare-nat-gateway-vpc-endpoint) for the decision.

## Limits and quotas
- A NAT gateway supports 5 Gbps of bandwidth and scales automatically up to 100 Gbps ([NAT gateway basics](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-basics.html)).
- It processes one million packets per second and scales to 10 million, and it drops packets beyond that ([NAT gateway basics](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-basics.html)).
- Each IPv4 address supports up to 55,000 simultaneous connections to each unique destination (destination address, port and protocol) ([NAT gateway basics](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-basics.html)).
- A public NAT gateway can have 2 Elastic IP addresses by default, which you can ask to raise up to 8, and a Region allows 5 Elastic IP addresses by default ([Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html)).
- The default is 5 zonal NAT gateways per Availability Zone ([Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html)).
- You cannot attach a security group to a NAT gateway. Use security groups on the instances, and, for a zonal gateway, a network ACL on the gateway's subnet ([NAT gateway basics](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-basics.html)).
- A regional NAT gateway supports up to 32 IP addresses per zone, against 8 for a zonal one, and it can take up to 60 minutes to expand to a new zone. It cannot be a private NAT gateway and is not supported in constrained Availability Zones ([Regional NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateways-regional.html)).

## Cost model
- You pay for each hour the NAT gateway is available and for each gigabyte it processes ([NAT gateway pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html)). On the VPC pricing page, US East (Ohio) lists $0.045 per hour and $0.045 per GB processed; other Regions differ ([Amazon VPC pricing](https://aws.amazon.com/vpc/pricing/)).
- The public IPv4 address of a public NAT gateway is charged too, at $0.005 per hour ([Amazon VPC pricing](https://aws.amazon.com/vpc/pricing/)).
- A regional NAT gateway is charged per hour in each zone it occupies, plus per GB processed ([Amazon VPC pricing](https://aws.amazon.com/vpc/pricing/)).
- Traffic that crosses zones to reach the gateway is billed as data transfer. Keep resources in the gateway's zone, or run one gateway per zone ([NAT gateway pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html)).

## Common mistakes
- Creating a public NAT gateway without an Elastic IP address. A public gateway must have one at creation, so the playground refuses it ([NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)).
- Placing a public NAT gateway in a private subnet. A public NAT gateway is created in a public subnet, so the playground warns when its subnet has no route to the internet gateway ([NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)).
- Forgetting the route in the private subnet's table. Without `0.0.0.0/0` pointing at the NAT gateway, the servers have nowhere to send internet traffic ([NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)).
- Routing a private subnet to a zonal NAT gateway in another zone. It works but adds cross-zone charges and ties the subnet to the other zone's health, so the playground warns ([NAT gateway basics](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-basics.html), [NAT gateway pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html)).
- Sharing one zonal gateway across all zones and calling it highly available. If its zone is down, resources in the other zones lose internet access ([NAT gateway basics](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-basics.html)).
- Expecting traffic from the internet to reach servers through the NAT gateway. External services cannot start connections to the servers behind it ([NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)).
- Sending S3 or DynamoDB traffic through the gateway and paying per gigabyte for it. A gateway endpoint has no additional charge ([Gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html)).

## Sources
- [NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)
- [NAT gateway basics](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-basics.html)
- [Regional NAT gateways for automatic multi-AZ expansion](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateways-regional.html)
- [Pricing for NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html)
- [Amazon VPC pricing](https://aws.amazon.com/vpc/pricing/)
- [Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html)
- [Gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html)
- [VPC peering basics](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)
