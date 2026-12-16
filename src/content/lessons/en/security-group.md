---
id: security-group
title: Security group
kind: component
scope: vpc
summary: A security group is a stateful allow-list firewall attached to a resource's network interface; traffic must be allowed by the sender's and the receiver's groups.
related: [vpc, subnet, nat-gateway, vpc-endpoint, vpc-peering]
---
## What it is
A {{SG|security group}} is a virtual firewall that controls which traffic may reach a resource and which traffic may leave it. Attach one to an EC2 instance and the only traffic that reaches the instance is what the group's rules allow ([Security groups](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html)).

It guards the resource itself, not the subnet around it. Two servers in the same subnet can have completely different groups.

## How it works
- A group has only allow rules; you cannot write a deny rule ([Security group rules](https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html)).
- A new group has no inbound rules, so no inbound traffic is allowed until you add some. It starts with one outbound rule that allows everything out; remove it and nothing can leave ([Security group rules](https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html)).
- Groups are {{Stateful}}. A request that is allowed out brings its response back in whatever the inbound rules say, and a reply to an allowed inbound request may leave whatever the outbound rules say ([Security groups](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html)).
- A rule names a protocol, a port range, and a source (inbound) or destination (outbound): a single IP, a {{CIDR}} block, a {{Prefix list}}, or another security group ([Security group rules](https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html)).
- When you name another group as the source, the rule applies to the private IP addresses of the resources in that group. It does not copy the other group's rules ([Security group rules](https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html)).
- When a resource has several groups, their rules are combined into one set ([Security group rules](https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html)).
- A rule can refer to a group in a peered VPC, in the same Region, both inbound and outbound ([How VPC peering works](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html), [Security group rules](https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html)).

Example: the load balancer's group allows HTTPS from `0.0.0.0/0`. The web servers' group allows HTTP only from the load balancer's group. The database group allows the database port only from the web servers' group ([Security group rules](https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html)). The chain of references lets each tier talk to the next and to nothing else.

For a request from A to B to work in the playground, A's groups must allow it outbound and B's groups must allow it inbound; the reply is automatic because of statefulness ([Security groups](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html)).

## When to use
- On every resource that has a network interface: every instance, load balancer, database and interface endpoint needs a group, because the group is how access is granted ([Security groups](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html)).
- Give each tier its own group and let tiers refer to each other by group instead of by address, so scaling out needs no rule changes ([Security group rules](https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html)).

## When not to use
- A security group cannot deny a specific address. Use a network ACL for subnet-level deny rules ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)).
- You cannot attach one to a NAT gateway ([NAT gateway basics](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-basics.html)). Control that traffic on the instances.
- It does not filter every flow: DNS to the Amazon resolver, DHCP, instance metadata and the Amazon Time Sync Service bypass it ([Security groups](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html)).

## Compared with
A [route table](lesson:route-table) decides where traffic is sent; a security group decides whether it is allowed. Traffic needs both: a route to the destination and an allow rule at each end. A {{NACL}} works on the whole subnet, can allow or deny, and is stateless, so replies need their own rule ([Network ACLs](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-network-acls.html)); AWS says security groups meet most needs ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)).

## Limits and quotas
- The default is 2,500 security groups per Region ([Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html)).
- A group can hold 60 inbound and 60 outbound rules by default, counted separately for IPv4 and IPv6 ([Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html)).
- A network interface can have 5 groups by default, up to a maximum of 16. The groups per interface multiplied by the rules per group cannot exceed 1,000 ([Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html)).
- A rule that names a customer-managed prefix list counts as many rules as the list's maximum size, while a rule that names a group counts as one ([Security group rules](https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html)).

## Cost model
Security groups cost nothing ([Security groups](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html)). A mistake in one costs time or exposure, not money, so use the least access that works.

## Common mistakes
- Forgetting the inbound rule on the destination. A new group allows no inbound traffic, so the request is blocked and the playground's trace names the destination's group ([Security group rules](https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html)).
- Removing the default outbound rule and not adding a specific one. With no outbound rules nothing can leave, so the source's group blocks the request ([Security group rules](https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html)).
- Opening SSH or RDP to `0.0.0.0/0`. That lets anyone on the internet try to connect; allow only the address ranges that need it ([Security groups](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html)).
- Opening large port ranges. Each port should be limited to the sources that need it ([Security groups](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html)).
- Expecting the reply to need its own rule. Groups are stateful, so the response to an allowed request is allowed back ([Security groups](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html)).
- Writing a deny rule. There is no such thing in a security group ([Security group rules](https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html)).
- Referring to a group in another VPC that is not peered or otherwise connected. A rule can refer to a group in the same VPC, in a peered VPC (same Region), or behind a transit gateway for inbound rules ([Security group rules](https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html)).

## Sources
- [Control traffic to your AWS resources using security groups](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html)
- [Security group rules](https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html)
- [Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html)
- [Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)
- [Control subnet traffic with network access control lists](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-network-acls.html)
- [NAT gateway basics](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-basics.html)
- [How VPC peering connections work](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)
