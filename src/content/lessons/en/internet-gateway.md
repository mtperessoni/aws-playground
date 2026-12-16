---
id: internet-gateway
title: Internet gateway
kind: component
scope: vpc
summary: The internet gateway is the VPC's door to the internet; a route to it is what makes a subnet public.
related: [vpc, subnet, route-table, nat-gateway]
---
## What it is
An {{IGW|internet gateway}} is the component that connects a {{VPC}} to the internet. It is horizontally scaled, redundant and highly available, and it does not add availability risks or bandwidth limits to your traffic ([Internet gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html)).

You do not size it or run it. You attach it to the VPC and then point routes at it.

## How it works
- An internet gateway must be attached to a VPC, and routing must be configured before anything flows ([Internet gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html)).
- A subnet whose {{Route table}} has a route to the gateway is a public subnet; one without such a route is private ([Internet gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html)).
- The route can cover every destination (`0.0.0.0/0`) or only a narrower range, such as the addresses of your company's endpoints outside AWS ([Internet gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html)).
- For IPv4, a resource also needs a public IPv4 address or an {{EIP|Elastic IP address}}. The gateway performs one-to-one {{NAT}}, swapping the public address for the instance's private one in both directions ([Internet gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html)).
- Even with the gateway, the route and a public address, a {{SG|security group}} must still allow the traffic ([Security groups](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html)).

Example: a web server in a public subnet has a public IPv4 address. A visitor's request reaches the gateway, which translates the public address to the server's private address and hands it to the VPC. The reply goes back the same way.

## When to use
- Use an internet gateway when a resource must be reachable from the internet, such as a load balancer that faces visitors ([Internet gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html)).
- Use it as the exit for a public {{NAT gateway}}, which lets private servers go out to the internet without being reachable from it ([NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)).

## When not to use
Do not route a private subnet's servers straight to the gateway if they should never be reachable from the internet; send their outbound traffic through a [NAT gateway](lesson:nat-gateway) instead. To reach S3 or DynamoDB without any internet path, use a [VPC endpoint](lesson:vpc-endpoint) ([Gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html)).

## Compared with
The internet gateway allows traffic in both directions, if the resource has a public address. A [NAT gateway](lesson:nat-gateway) only lets private resources start connections outward ([NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)). For IPv6 outbound-only access AWS offers an egress-only internet gateway instead ([NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)).

## Limits and quotas
- Only one internet gateway can be attached to a VPC at a time ([Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html)).
- The default is 5 internet gateways per Region, raised by raising the VPC quota ([Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html)).
- A default VPC comes with an internet gateway and a route to it; a VPC you create yourself does not ([Internet gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html)).

## Cost model
- There is no charge for the gateway itself, but data transfer charges apply to EC2 instances that use it ([Internet gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html)).
- AWS charges for every public IPv4 address, whether attached to a running resource or an Elastic IP ([IP addressing](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-ip-addressing.html)). At $0.005 per hour per address, a public address that sits idle still costs money ([Amazon VPC pricing](https://aws.amazon.com/vpc/pricing/)).

## Common mistakes
- Attaching a second internet gateway to the same VPC. AWS allows only one, and the playground refuses the second ([Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html)).
- Attaching the gateway and stopping there. Without a route to it in the subnet's route table, nothing uses it and the subnet stays private ([Internet gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html)).
- Giving a server in a private subnet a public IP and expecting internet access. Without a route to the gateway the server cannot communicate with the internet, even with a public address ([Internet gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html)).
- Having the route but no public IPv4 address on the instance. The instance must have a public or Elastic IP address to talk through the gateway over IPv4 ([Internet gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html)).
- Reaching for the gateway to let a private server download updates. That would make the server reachable too; the usual answer is a NAT gateway ([NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)).

## Sources
- [Internet gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html)
- [Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html)
- [IP addressing for your VPCs and subnets](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-ip-addressing.html)
- [Amazon VPC pricing](https://aws.amazon.com/vpc/pricing/)
- [NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)
- [Security groups](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html)
- [Gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html)
