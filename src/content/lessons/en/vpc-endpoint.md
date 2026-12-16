---
id: vpc-endpoint
title: VPC endpoint
kind: component
scope: vpc
summary: A VPC endpoint is a private door from your VPC to an AWS service, so traffic never needs an internet gateway or NAT gateway; there are free gateway endpoints and paid interface endpoints.
related: [vpc, subnet, route-table, nat-gateway, security-group, compare-nat-gateway-vpc-endpoint]
---
## What it is
A {{VPC endpoint}} lets resources in your VPC reach a supported AWS service, or a service hosted in another VPC, without an internet gateway or a NAT device ([Access AWS services through AWS PrivateLink](https://docs.aws.amazon.com/vpc/latest/privatelink/privatelink-access-aws-services.html), [AWS PrivateLink concepts](https://docs.aws.amazon.com/vpc/latest/privatelink/concepts.html)).

There are two kinds you will draw in the playground. A {{Gateway endpoint}} is a route-table entry for S3 or DynamoDB. An {{Interface endpoint}} is a set of network interfaces placed in your subnets, powered by {{PrivateLink}}, for many other services.

## How it works
- A gateway endpoint exists only for Amazon S3 and DynamoDB. When you create one you choose route tables, and AWS adds a route whose destination is the service's {{Prefix list}} and whose target is the endpoint ([Gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html)).
- Every instance in a subnet that uses one of those route tables then uses the endpoint automatically. Subnets with other route tables keep using the public service address ([Gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html)).
- The endpoint route wins over a `0.0.0.0/0` route to an internet gateway for traffic to that service in the same Region, because it is more specific ([Gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html)).
- An interface endpoint puts one network interface with a private IP address in each subnet you pick, one subnet per Availability Zone ([Configure an interface endpoint](https://docs.aws.amazon.com/vpc/latest/privatelink/interface-endpoints.html)).
- A security group on the interface endpoint controls which resources in your VPC may send traffic to it ([Configure an interface endpoint](https://docs.aws.amazon.com/vpc/latest/privatelink/interface-endpoints.html)).
- With {{Private DNS}} on, the service's ordinary public name resolves to the endpoint's private addresses, so applications work unchanged. It needs both DNS hostnames and DNS resolution enabled on the VPC ([Configure an interface endpoint](https://docs.aws.amazon.com/vpc/latest/privatelink/interface-endpoints.html)).
- S3 and DynamoDB support both kinds of endpoint ([Gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html)).
- An {{Endpoint policy}} can limit which principals and actions may use an endpoint; the default policy allows all of them ([AWS PrivateLink concepts](https://docs.aws.amazon.com/vpc/latest/privatelink/concepts.html)).

Example: private servers write to an S3 bucket. A gateway endpoint on the private route table sends that traffic straight to S3, so the NAT gateway carries none of it.

## When to use
- Use a gateway endpoint for S3 or DynamoDB traffic from inside the VPC: it has no extra charge ([Gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html)).
- Use an interface endpoint for other AWS services, or for S3 and DynamoDB when the traffic comes from on-premises networks, peered VPCs in other Regions, or through a transit gateway, which gateway endpoints do not serve ([Gateway endpoints for Amazon S3](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html), [for DynamoDB](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-ddb.html)).
- Use endpoints when security rules say private subnets must have no route to the internet, since the service stays reachable without an internet gateway ([Access AWS services through AWS PrivateLink](https://docs.aws.amazon.com/vpc/latest/privatelink/privatelink-access-aws-services.html)).

## When not to use
Do not add endpoints for traffic that really goes to the public internet; endpoints reach AWS services and PrivateLink services only, so a [NAT gateway](lesson:nat-gateway) is still needed for the rest. Do not use an interface endpoint for S3 from inside the VPC when a free gateway endpoint does the job ([Gateway endpoints for Amazon S3](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html)).

## Compared with
A [NAT gateway](lesson:nat-gateway) reaches anything on the internet but is billed by the hour and by the gigabyte ([NAT gateway pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html)); an endpoint reaches one service privately. An [internet gateway](lesson:internet-gateway) is a route out for public addresses. See [NAT gateway or VPC endpoint?](lesson:compare-nat-gateway-vpc-endpoint) for a side-by-side.

## Limits and quotas
- The default is 20 gateway endpoints per Region and 255 per VPC ([Gateway endpoints for Amazon S3](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html)).
- The default is 50 interface and Gateway Load Balancer endpoints per VPC, and you can ask for more ([AWS PrivateLink quotas](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-limits-endpoints.html)).
- Each endpoint supports up to 10 Gbps per Availability Zone by default and scales automatically up to 100 Gbps ([AWS PrivateLink quotas](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-limits-endpoints.html)).
- An endpoint policy can be at most 20,480 characters, and that limit cannot be raised ([AWS PrivateLink quotas](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-limits-endpoints.html)).
- A gateway endpoint works only in the Region where you created it ([Gateway endpoints for Amazon S3](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html)).

## Cost model
- Gateway endpoints add no charge ([Gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html)).
- Interface endpoints are billed for each hour they are provisioned in each Availability Zone, plus per gigabyte of data processed ([Access AWS services through AWS PrivateLink](https://docs.aws.amazon.com/vpc/latest/privatelink/privatelink-access-aws-services.html)).
- On the PrivateLink pricing page, data processing is $0.01 per GB for the first petabyte in a month, and an example prices each endpoint network interface at $0.01 per hour ([AWS PrivateLink pricing](https://aws.amazon.com/privatelink/pricing/)).
- Two or more zones are recommended for resilience, so each additional zone adds another hourly charge ([Access AWS services through AWS PrivateLink](https://docs.aws.amazon.com/vpc/latest/privatelink/privatelink-access-aws-services.html)).

## Common mistakes
- Asking for a gateway endpoint for any service other than S3 or DynamoDB, for example SQS. Gateway endpoints support only those two, so the playground refuses it; use an interface endpoint for SQS ([Gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html)).
- Creating a gateway endpoint and not selecting the private route table. Subnets whose table is not associated keep using the public endpoint, which a private subnet cannot reach without a NAT gateway ([Gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html)).
- Expecting a gateway endpoint to serve on-premises hosts or a peered VPC. Its connections cannot be extended out of the VPC ([Gateway endpoints for Amazon S3](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html)); peered VPCs cannot borrow it either ([VPC peering basics](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)).
- Placing an interface endpoint in a subnet and giving it no security group that allows the clients. The group on the endpoint decides who may reach it ([Configure an interface endpoint](https://docs.aws.amazon.com/vpc/latest/privatelink/interface-endpoints.html)).
- Using a single zone for an interface endpoint. If that zone is impaired, resources in the other zones lose access to the service ([Access AWS services through AWS PrivateLink](https://docs.aws.amazon.com/vpc/latest/privatelink/privatelink-access-aws-services.html)).
- Forgetting that instance security groups must still allow traffic to a gateway endpoint's prefix list, and that the subnet's network ACL must allow it too ([Gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html)).
- Turning on private DNS without DNS hostnames and DNS resolution enabled on the VPC. Both must be on ([Configure an interface endpoint](https://docs.aws.amazon.com/vpc/latest/privatelink/interface-endpoints.html)).

## Sources
- [Access AWS services through AWS PrivateLink](https://docs.aws.amazon.com/vpc/latest/privatelink/privatelink-access-aws-services.html)
- [Gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html)
- [Gateway endpoints for Amazon S3](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html)
- [Gateway endpoints for Amazon DynamoDB](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-ddb.html)
- [Configure an interface endpoint](https://docs.aws.amazon.com/vpc/latest/privatelink/interface-endpoints.html)
- [AWS PrivateLink concepts](https://docs.aws.amazon.com/vpc/latest/privatelink/concepts.html)
- [AWS PrivateLink quotas](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-limits-endpoints.html)
- [AWS PrivateLink pricing](https://aws.amazon.com/privatelink/pricing/)
- [VPC peering basics](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html)
