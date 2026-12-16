---
id: route53
title: Amazon Route 53
kind: component
scope: global
summary: Route 53 is AWS's DNS service, which turns domain names into addresses, can steer traffic by policy and can check whether endpoints are healthy.
related: [cloudfront, alb, nlb, api-gateway, s3, rds, vpc-endpoint, clients, compare-cloudfront-origin]
---
## What it is

Amazon Route 53 is a highly available, scalable {{DNS}} service ([What is Route 53](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/Welcome.html)). It does three jobs that you can use in any combination: register domain names, answer DNS queries for them, and run {{health check}}s on your resources ([What is Route 53](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/Welcome.html)).

The unit you work with is the {{hosted zone}}: a container of records that says how to route traffic for a domain (such as example.com) and its subdomains ([Route 53 concepts](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/route-53-concepts.html)).

It is a global service. The servers that answer DNS queries run from more than 200 points of presence around the world, while the management API and console live in the us-east-1 Region ([Route 53 concepts](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/route-53-concepts.html)). That is why the canvas draws it in the global scope, not inside a Region, a VPC or a subnet. A private hosted zone is attached to the VPCs you choose, but the zone itself is still not a subnet resource ([Route 53 concepts](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/route-53-concepts.html)).

## How it works

1. A browser asks a DNS resolver (often run by the internet provider) for the address of www.example.com ([Route 53 concepts](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/route-53-concepts.html)).
2. The resolver reaches Route 53's authoritative name servers, which hold your hosted zone and know how you want the name routed ([Route 53 concepts](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/route-53-concepts.html)).
3. Route 53 picks the answer from the matching {{record}} using the record's {{routing policy}}, and returns it with a {{TTL}} that tells the resolver how long it may cache the answer ([Route 53 concepts](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/route-53-concepts.html)).
4. The browser connects to the address it got. Route 53 takes part in the name lookup, not in the traffic that follows ([Route 53 concepts](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/route-53-concepts.html)).

### Alias records

An {{alias record}} is a Route 53 extension to DNS that points a name at selected AWS resources ([Alias and non-alias records](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-choosing-alias-non-alias.html)). Unlike a {{CNAME}} record, it can sit at the {{zone apex}} (example.com itself), and Route 53 does not charge for alias queries to AWS resources ([Alias and non-alias records](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-choosing-alias-non-alias.html)).

Alias targets named in the docs include these ([Alias and non-alias records](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-choosing-alias-non-alias.html)):

- Elastic Load Balancing load balancers, which covers Application and Network Load Balancers.
- CloudFront distributions.
- API Gateway custom regional or edge-optimized APIs, through a custom domain name.
- S3 buckets configured as a static website ([Alias and non-alias records](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-choosing-alias-non-alias.html)).
- VPC interface endpoints.
- Another record of the same type in the same hosted zone.
- Also AWS Global Accelerator, App Runner, Elastic Beanstalk, OpenSearch Service and AWS AppSync.

An RDS database endpoint is not on that list, so you reach it through a CNAME record instead ([Alias and non-alias records](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-choosing-alias-non-alias.html)).

### Routing policies

The policies are simple, failover, geolocation, geoproximity, latency, IP-based, multivalue answer, weighted and AZ-affinity ([Choosing a routing policy](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-policy.html)). In plain terms: simple returns one answer, weighted splits traffic by proportion, latency picks the Region with the best response time, failover switches to a standby, and multivalue returns up to eight healthy records ([Choosing a routing policy](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-policy.html)).

### Health checks

A health check can watch an endpoint, other health checks, or a CloudWatch alarm ([Creating health checks](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/dns-failover.html)). For a public endpoint, checkers around the world probe it every 10 or 30 seconds, and Route 53 treats the endpoint as healthy when more than 18 percent of checkers report it healthy ([How Route 53 determines health](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/dns-failover-determining-health-of-endpoints.html)).

### Worked example

You own example.com and run an Application Load Balancer for the site, plus an RDS database for staff tools. In one public hosted zone you create: an A alias record for example.com pointing at the load balancer (allowed at the apex because it is an alias); an A alias record for www pointing at a CloudFront distribution, which also needs the name added as an alternate domain name on the distribution ([Routing traffic to CloudFront](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-to-cloudfront-distribution.html)); and a CNAME record for db.example.com pointing at the RDS endpoint name ([Alias and non-alias records](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-choosing-alias-non-alias.html)).

## When to use

- You want your own domain name in front of an AWS resource, with no hard-coded IP addresses: an alias follows the resource when its addresses change ([Alias and non-alias records](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-choosing-alias-non-alias.html)).
- You need the bare domain (the zone apex) to point at a load balancer or CDN, which a CNAME cannot do ([Alias and non-alias records](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-choosing-alias-non-alias.html)).
- You want DNS-level traffic steering: weighted rollouts, latency-based Region choice, geographic routing or active-passive failover ([Choosing a routing policy](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-policy.html)).
- You want private names that resolve only inside your VPCs, using a private hosted zone ([Route 53 concepts](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/route-53-concepts.html)).

## When not to use

- You need to move or cache content. Route 53 returns addresses and does not carry or cache traffic; that is the job of a CDN such as CloudFront ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)).
- You expect failover to be instant. A resolver may keep serving a cached answer until its TTL runs out, so DNS failover is delayed by the TTL ([Route 53 concepts](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/route-53-concepts.html)).
- You need to balance requests across targets in real time. A load balancer decides for each request; DNS decides at each lookup.

## Compared with

- **CloudFront.** CloudFront delivers and caches content; Route 53 only says where to connect. A common pair is a Route 53 alias pointing at a CloudFront distribution ([Routing traffic to CloudFront](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-to-cloudfront-distribution.html)). See the CloudFront versus origin comparison lesson as well.
- **An Application Load Balancer.** A load balancer spreads live requests across targets inside a Region. Route 53 spreads lookups, possibly across several load balancers in different Regions, using a routing policy ([Choosing a routing policy](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-policy.html)).
- **CNAME versus alias.** A CNAME can point to any DNS name but cannot sit at the zone apex and its queries are charged; an alias can sit at the apex, is limited to selected AWS targets, and queries to AWS resources are free ([Alias and non-alias records](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-choosing-alias-non-alias.html)).

## Limits and quotas

Defaults for a new account; most can be raised through Service Quotas ([Route 53 quotas](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/DNSLimitations.html)).

| Item | Value | Source |
|---|---|---|
| Hosted zones per account | 500 | [Route 53 quotas](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/DNSLimitations.html) |
| Records per hosted zone | 10,000 | [Route 53 quotas](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/DNSLimitations.html) |
| Records with the same name and type (weighted, latency, geolocation, multivalue, IP-based) | 100 | [Route 53 quotas](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/DNSLimitations.html) |
| Active health checks per account | 200 | [Route 53 quotas](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/DNSLimitations.html) |
| Child checks a calculated health check can monitor | 255 | [Route 53 quotas](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/DNSLimitations.html) |
| VPCs associated with one private hosted zone | 300 | [Route 53 quotas](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/DNSLimitations.html) |
| Traffic policies per account | 50 | [Route 53 quotas](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/DNSLimitations.html) |
| Query log configurations per hosted zone | 1 | [Route 53 quotas](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/DNSLimitations.html) |

Behaviour worth knowing:

- Alias records support only the targets listed above, and an alias must have the same type as the record it points to in its own zone ([Alias and non-alias records](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-choosing-alias-non-alias.html)).
- You cannot set a TTL on an alias that points at an AWS resource; Route 53 uses the resource's own TTL ([Alias and non-alias records](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-choosing-alias-non-alias.html)).
- You cannot create a CNAME record at the zone apex ([Alias and non-alias records](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-choosing-alias-non-alias.html)).
- You can route to a CloudFront distribution only from a public hosted zone ([Routing traffic to CloudFront](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-to-cloudfront-distribution.html)).
- An HTTP or HTTPS health check must connect within four seconds and get a 2xx or 3xx reply within two more seconds ([How Route 53 determines health](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/dns-failover-determining-health-of-endpoints.html)).
- The multivalue answer policy returns up to eight healthy records ([Choosing a routing policy](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-policy.html)).

## Cost model

You pay for the hosted zones you configure and for the DNS queries Route 53 answers ([Route 53 pricing and billing](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/Route53Pricing.html)). The AWS pricing page lists the current rates.

- Queries to alias records that point at AWS resources are not charged, while CNAME queries are ([Alias and non-alias records](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-choosing-alias-non-alias.html)).
- A CNAME that points at another name in a Route 53 hosted zone is billed as two queries per lookup ([Alias and non-alias records](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-choosing-alias-non-alias.html)).
- A longer TTL means fewer queries reach Route 53, which lowers the bill; a shorter TTL lets changes spread sooner ([Route 53 concepts](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/route-53-concepts.html)).
- Going past the default record quota for a hosted zone adds a charge ([Route 53 quotas](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/DNSLimitations.html)).

## Common mistakes

- **Dropping Route 53 into a Region, VPC or subnet.** The canvas refuses this because the service answers from points of presence worldwide, so a hosted zone has no Region to live in ([Route 53 concepts](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/route-53-concepts.html)).
- **Making an alias record that points at an RDS endpoint.** RDS is not among the resources an alias record can target, so the canvas refuses the edge; a database name is a CNAME to the endpoint ([Alias and non-alias records](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-choosing-alias-non-alias.html)). Alias targets are limited to selected AWS resources such as load balancers, CloudFront, API Gateway, S3 websites and interface endpoints ([Alias and non-alias records](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-choosing-alias-non-alias.html)).
- **Using a CNAME for the bare domain.** CNAME records cannot be created at the zone apex; use an alias record there ([Alias and non-alias records](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-choosing-alias-non-alias.html)).
- **Aliasing to CloudFront without an alternate domain name.** The distribution must list the name you want to use, otherwise the domain does not match it ([Routing traffic to CloudFront](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-to-cloudfront-distribution.html)).
- **Expecting failover as fast as a health check.** The check may flag a failure quickly, but resolvers keep cached answers until the TTL expires ([Route 53 concepts](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/route-53-concepts.html)).
- **Relying on "evaluate target health" with simple routing.** It has no effect there, because a single record is answered whether or not the resource is healthy ([Values for simple alias records](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-values-alias.html)).

## Sources

- [What is Amazon Route 53](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/Welcome.html): the three functions.
- [Route 53 concepts](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/route-53-concepts.html): hosted zones, TTL, control and data planes.
- [Choosing between alias and non-alias records](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-choosing-alias-non-alias.html): alias targets and CNAME differences.
- [Choosing a routing policy](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-policy.html): the routing policies.
- [Route 53 quotas](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/DNSLimitations.html): hosted zone, record and health check limits.
- [How Route 53 determines whether a health check is healthy](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/dns-failover-determining-health-of-endpoints.html): checker rules.
- [Routing traffic to a CloudFront distribution](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-to-cloudfront-distribution.html): alias to CloudFront.
- [Values specific for simple alias records](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-values-alias.html): evaluate target health.
- [Route 53 pricing and billing](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/Route53Pricing.html): pricing dimensions.
