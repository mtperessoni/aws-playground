---
id: clients
title: Clients (users on the internet)
kind: component
scope: global
summary: The clients component stands for your users on the public internet and is where simulated load enters a design.
related: [route53, cloudfront, alb, api-gateway, ec2, vpc, internet-gateway]
---
## What it is

Clients is a playground component, not an AWS service. It represents the people and devices that use your system from the public internet, and it is where the load simulation injects traffic. Every run starts here and follows the connections you drew until a request is served or fails.

Clients sit outside every Region and every VPC, which is why the canvas draws them in the global scope. They reach your design through an entry point that is reachable from the internet.

## How it works

You set the load profile on the clients node: the target request rate, the shape over time (constant, ramp or spike) and the duration. You also describe the work each request causes, such as its read/write mix, payload size, CPU time, database queries and cache hit ratio.

A request then travels the path you built:

- Optionally, {{DNS}} first: a Route 53 hosted zone turns the domain name into an address ([What is Route 53](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/Welcome.html)).
- Optionally, a {{CDN}} such as CloudFront, which answers cacheable requests from an edge location before they reach your servers ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)).
- An entry point open to the internet: an internet-facing load balancer, an API Gateway API, or an instance with a public IP address in a public subnet.
- Whatever sits behind it: instances, functions, caches and databases.

If the design has no entry point reachable from the internet, the simulation will not run and tells you what is missing. A request that meets a blocked hop, for example a security group that refuses the port, counts as an error and names that hop.

Worked example: connect clients to an internet-facing Application Load Balancer that fronts two instances in different AZs. Set a ramp to a high request rate and watch where it fails first.

## When to use

- Every design you want to load-test needs a clients node, because it is the source of simulated traffic.
- Add Route 53 or CloudFront between clients and the entry point when you want to see how DNS and caching change what reaches your servers ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)).

## When not to use

- For traffic that starts inside your network (an internal service calling another), connect the caller component directly, because clients stand for the public internet.
- For rare background jobs; model them with a queue and a consumer instead.

## Compared with

- **A client versus a server instance.** An instance is a server you run inside a subnet; clients are the outside callers and have no subnet, security group or cost.
- **A client versus Route 53.** Route 53 is the lookup that tells clients where to connect; it is not the source of load ([What is Route 53](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/Welcome.html)).
- **A client versus AWS WAF or Shield.** These protect an entry point from abusive traffic; see [AWS WAF](https://docs.aws.amazon.com/waf/latest/developerguide/waf-chapter.html) and [AWS Shield](https://docs.aws.amazon.com/waf/latest/developerguide/ddos-overview.html) for the real services, which this lesson only points to.

## Limits and quotas

The clients population is a playground concept, so AWS publishes no figures for it. What shapes the outcome are the ceilings of the entry point the clients hit:

- An Application Load Balancer closes a connection that stays idle for 60 seconds by default ([ALB attributes](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/edit-load-balancer-attributes.html)).
- API Gateway throttles each account in a Region at 10,000 requests per second with a burst bucket of 5,000 requests in most Regions ([API Gateway quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/limits.html)).
- An API Gateway integration has a timeout of 50 milliseconds to 29 seconds by default ([REST API quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-execution-service-limits-table.html)).

The client-side timeout in the simulation is an assumption of the playground, not an AWS figure, and the assumptions panel labels it as such.

## Cost model

Simulated clients cost nothing. In a real account the traffic they create is billed on the services it touches. For example, CloudFront charges for data transferred out to viewers and for the number of HTTP or HTTPS requests ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)).

## Common mistakes

- **Assuming users are inside the VPC.** Real users arrive over the internet, so they need an entry point that is reachable from it. A private load balancer or instance can still be published through CloudFront as a VPC origin, which keeps CloudFront as the public door ([VPC origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html)).
- **Ignoring DNS and CDN in front of the entry point.** A CDN can answer cacheable requests at the edge, so servers see only the cache misses ([How CloudFront delivers content](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/HowCloudFrontWorks.html)). A load test without it can overstate the load on your origin.
- **Sizing for the average rather than the peak.** Quotas apply per second, so a short spike can be throttled even when the daily average is low: API Gateway rejects requests beyond its per-second throttle once the burst bucket is used up ([API Gateway quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/limits.html)).
- **Forgetting the entry point's own timeouts.** A slow backend can run into the entry point's timeout before it answers, such as the 29 second integration limit in API Gateway ([REST API quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-execution-service-limits-table.html)).

## Sources

- [What is Amazon Route 53](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/Welcome.html): DNS pointer.
- [What is Amazon CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html): CDN pointer.
- [AWS WAF](https://docs.aws.amazon.com/waf/latest/developerguide/waf-chapter.html): web application firewall pointer.
- [AWS Shield](https://docs.aws.amazon.com/waf/latest/developerguide/ddos-overview.html): DDoS protection pointer.
- [Application Load Balancer attributes](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/edit-load-balancer-attributes.html): idle timeout.
- [API Gateway quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/limits.html): throttle limits.
