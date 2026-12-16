---
id: compare-nat-gateway-vpc-endpoint
title: NAT gateway or VPC endpoint?
kind: comparison
summary: Both let private servers reach things outside the VPC; a NAT gateway is a general exit to the internet, an endpoint is a private path to one AWS service.
related: [nat-gateway, vpc-endpoint, internet-gateway, route-table]
---
## Summary
Servers in a private subnet often need something outside the VPC: an operating-system update, a call to an external API, a file in an S3 bucket. A [NAT gateway](lesson:nat-gateway) answers all of that by going out through the internet gateway, and you pay for every gigabyte it carries. A [VPC endpoint](lesson:vpc-endpoint) answers a narrower question, "how do I reach this one AWS service without leaving the AWS network?", and for S3 and DynamoDB the gateway kind costs nothing extra ([Gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html)).

Most real designs use both: an endpoint for the AWS services that carry the most traffic, and a NAT gateway for everything else. AWS suggests exactly this when most NAT traffic goes to services that have endpoints ([NAT gateway pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html)).

## Decision table
| Question | NAT gateway | VPC endpoint | Source |
| --- | --- | --- | --- |
| What can it reach? | Anything on the internet, and with a transit gateway other VPCs or on-premises networks | Only the AWS service or PrivateLink service it was created for | [NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html), [PrivateLink concepts](https://docs.aws.amazon.com/vpc/latest/privatelink/concepts.html) |
| Can the outside start a connection to my servers? | No, connections must start inside the VPC | No, the service cannot start requests through the endpoint | [NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html), [PrivateLink](https://docs.aws.amazon.com/vpc/latest/privatelink/privatelink-access-aws-services.html) |
| What does it cost? | An hourly charge plus a charge per gigabyte processed | Gateway kind: no charge. Interface kind: hourly per Availability Zone plus per gigabyte | [NAT pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html), [Gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html), [PrivateLink](https://docs.aws.amazon.com/vpc/latest/privatelink/privatelink-access-aws-services.html) |
| Where does it sit and how do servers find it? | Zonal: in a public subnet of one zone, reached by a `0.0.0.0/0` route. Regional: at VPC level, no subnet needed | Gateway kind: a route to the service's prefix list. Interface kind: network interfaces in your subnets, found by DNS | [Regional NAT](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateways-regional.html), [Gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html), [PrivateLink](https://docs.aws.amazon.com/vpc/latest/privatelink/privatelink-access-aws-services.html) |
| Does it need an internet gateway? | A public NAT gateway sends traffic out through one | No internet gateway or NAT device is needed | [NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html), [PrivateLink](https://docs.aws.amazon.com/vpc/latest/privatelink/privatelink-access-aws-services.html) |
| How much traffic can it carry? | 5 Gbps, scaling up to 100 Gbps | 10 Gbps per Availability Zone, scaling up to 100 Gbps | [NAT basics](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-basics.html), [PrivateLink quotas](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-limits-endpoints.html) |
| Can a security group be attached? | No, use groups on the instances | Interface kind: yes, on its network interfaces | [NAT basics](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-basics.html), [Interface endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/interface-endpoints.html) |
| Can on-premises or peered networks use it? | Not through a VPC peering connection. From on-premises only through a transit gateway, not a virtual private gateway | Gateway kind: no, not from on-premises or peered VPCs. Interface kind: yes, where the service allows | [NAT basics](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-basics.html), [S3 endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html), [DynamoDB endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-ddb.html) |

## Choose a NAT gateway when
- The servers must reach the public internet: third-party APIs, package repositories, or any service that has no endpoint ([NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)).
- You want one simple outbound path for every destination and accept paying by the hour and by the gigabyte ([NAT gateway pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html)).
- Run a gateway in each Availability Zone, or use a regional NAT gateway, so one zone's failure does not cut off the others ([NAT gateway basics](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-basics.html)).

## Choose a VPC endpoint when
- Most of the outbound traffic goes to S3 or DynamoDB. A gateway endpoint carries it with no additional charge, so it removes that traffic from the NAT bill ([Gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html)).
- Rules say private subnets must have no route to the internet, yet the servers must use an AWS service. Interface endpoints reach it privately without an internet gateway ([PrivateLink](https://docs.aws.amazon.com/vpc/latest/privatelink/privatelink-access-aws-services.html)).
- The traffic comes from on-premises or from a peered VPC in another Region. Use an interface endpoint, which a gateway endpoint cannot replace ([S3 endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html)).
- You want to limit what the servers can do with the service; an endpoint policy restricts which principals and actions may use the endpoint ([PrivateLink concepts](https://docs.aws.amazon.com/vpc/latest/privatelink/concepts.html)).

## Sources
- [NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)
- [NAT gateway basics](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-basics.html)
- [Regional NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateways-regional.html)
- [Pricing for NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html)
- [Gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html)
- [Gateway endpoints for Amazon S3](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html)
- [Gateway endpoints for Amazon DynamoDB](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-ddb.html)
- [Access AWS services through AWS PrivateLink](https://docs.aws.amazon.com/vpc/latest/privatelink/privatelink-access-aws-services.html)
- [Configure an interface endpoint](https://docs.aws.amazon.com/vpc/latest/privatelink/interface-endpoints.html)
- [AWS PrivateLink concepts](https://docs.aws.amazon.com/vpc/latest/privatelink/concepts.html)
- [AWS PrivateLink quotas](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-limits-endpoints.html)
- [VPC peering basics](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)
