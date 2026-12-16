---
id: route-table
title: Route table
kind: component
scope: vpc
summary: A route table is the list of "for this destination, go there" rules that decides where a subnet's traffic can leave to, and so whether the subnet is public or private.
related: [subnet, internet-gateway, nat-gateway, vpc-endpoint, vpc-peering]
---
## What it is
A {{Route table}} is a short list of rules called routes. Each route pairs a destination range with a target, such as an internet gateway, a NAT gateway or a peering connection, and tells the VPC where to send matching traffic ([Configure route tables](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Route_Tables.html)).

Think of it as the road signs of your VPC. A [subnet](lesson:subnet) follows the signs of the one table it is attached to.

## How it works
- Every subnet is associated with exactly one route table. Without an explicit choice it uses the {{Main route table}} of the VPC ([Subnet route tables](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-route-tables.html)).
- Many subnets can share one table, but one subnet can use only one table at a time ([Subnet route tables](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-route-tables.html)).
- Every table starts with a {{Local route}} that covers the VPC's own range, which keeps traffic between resources in the VPC inside the VPC ([Subnet route tables](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-route-tables.html)).
- When several routes match, AWS uses the most specific one, the {{Longest prefix match}}. A route to a /16 range wins over `0.0.0.0/0` ([Route priority](https://docs.aws.amazon.com/vpc/latest/userguide/route-tables-priority.html)).
- `0.0.0.0/0` means "every IPv4 address not matched by a more specific route". Pointing it at an internet gateway makes the subnet public; pointing it at a NAT gateway keeps the subnet private but lets it reach out ([Internet gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html), [NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)).
- A {{Gateway endpoint}} appears in a table as a route whose destination is the service's {{Prefix list}} ([Gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html)).

Example: the private table has two routes, `10.0.0.0/16 -> local` and `0.0.0.0/0 -> nat-gateway`. A server sending to a database in the VPC takes the first; a server downloading an update takes the second.

## When to use
- Create a custom table for each different kind of subnet, for example one for public subnets and one for private subnets ([Subnet route tables](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-route-tables.html)).
- Leave the main table with only its local route and associate each new subnet with a table on purpose, so a forgotten subnet does not silently get internet access ([Subnet route tables](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-route-tables.html)).
- Use one table per Availability Zone for private subnets when each zone has its own NAT gateway, so each zone sends traffic to the gateway in its own zone ([NAT gateway basics](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-basics.html)).

## When not to use
A route table does not filter traffic by port or by who is calling: it picks the next hop for a destination ([Configure route tables](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Route_Tables.html)). Use a [security group](lesson:security-group) to allow or refuse traffic itself.

## Compared with
The [security group](lesson:security-group) answers "may this traffic enter or leave this resource?", the route table answers "where does this traffic go?". A [subnet](lesson:subnet) uses a route table; the table's targets, such as the [internet gateway](lesson:internet-gateway) and the [NAT gateway](lesson:nat-gateway), do the actual carrying.

## Limits and quotas
- A VPC can have 200 route tables by default, and the main table counts toward that ([Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html)).
- A table holds 500 routes that you added by default, counted separately for IPv4 and IPv6, and the limit can be raised to a maximum of 1,000 ([Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html)).
- You cannot delete the main route table, and you can delete a custom table only when no subnet is associated with it ([Subnet route tables](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-route-tables.html)).

## Cost model
Route tables and routes are part of the VPC, which has no additional charge of its own ([What is Amazon VPC](https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html)). The cost shows up in the target you route to, for instance the hourly and per-gigabyte charges of a NAT gateway ([NAT gateway pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html)).

## Common mistakes
- Treating the local route as an ordinary route. AWS adds it to every table by default, and the playground refuses to delete it so that traffic inside the VPC always has a path ([Subnet route tables](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-route-tables.html)). AWS lets you replace its target and restore it later ([Replace or restore the target for a local route](https://docs.aws.amazon.com/vpc/latest/userguide/replace-local-route-target.html)); that advanced case is not drawn here.
- Believing a subnet is "private" because you labelled it so. A subnet with any route to an internet gateway is public, even if that route is narrower than `0.0.0.0/0` ([Internet gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html)).
- Expecting a private server to reach the internet when its table has no route to a NAT gateway or an internet gateway. The traffic has nowhere to go, and the playground's reachability trace names the route table as the hop that blocks it ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)).
- Forgetting the return route on the other side of a peering connection. Both VPCs must have a route to the other's range ([How VPC peering works](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)).
- Associating a subnet with two tables. A subnet can use only one at a time; to change it you replace the association ([Subnet route tables](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-route-tables.html)).
- Expecting a route change to be harmless. Changing a subnet's table drops its existing connections unless the new table has a route for the same traffic and target ([Manage subnet route tables](https://docs.aws.amazon.com/vpc/latest/userguide/WorkWithRouteTables.html)).

## Sources
- [Configure route tables](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Route_Tables.html)
- [Subnet route tables](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-route-tables.html)
- [Route priority](https://docs.aws.amazon.com/vpc/latest/userguide/route-tables-priority.html)
- [Manage subnet route tables](https://docs.aws.amazon.com/vpc/latest/userguide/WorkWithRouteTables.html)
- [Replace or restore the target for a local route](https://docs.aws.amazon.com/vpc/latest/userguide/replace-local-route-target.html)
- [What is Amazon VPC](https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html)
- [NAT gateway pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html)
- [Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)
- [How VPC peering works](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)
- [Internet gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html)
- [NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)
- [NAT gateway basics](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-basics.html)
- [Gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html)
- [Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html)
