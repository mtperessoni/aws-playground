---
id: cloudfront
title: Amazon CloudFront
kind: component
scope: global
summary: CloudFront is AWS's content delivery network, which caches copies of your content in edge locations near viewers and fetches from your origin on a miss.
related: [route53, s3, alb, api-gateway, vpc, internet-gateway, clients, compare-cloudfront-origin]
---
## What it is

Amazon CloudFront is a content delivery network (CDN). You describe where your content lives (the {{origin}}), and CloudFront serves it to viewers from a worldwide network of {{edge location}}s, so most requests are answered close to the viewer instead of travelling all the way to your servers ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)).

It is a global service. A {{distribution}} is not placed in a Region, a VPC or a subnet: CloudFront pushes the distribution's configuration (not your content) to its edge locations around the world ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)). On the playground canvas it sits in the global scope, outside every Region.

It handles dynamic content as well as static files, because anything served over HTTP can sit behind it ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)).

## How it works

1. A viewer asks for an object. DNS sends the request to the edge location that can best serve it, typically the closest one by latency ([How CloudFront delivers content](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/HowCloudFrontWorks.html)).
2. If the edge location has the object in its cache (a cache hit), it answers immediately. If not (a cache miss), CloudFront forwards the request to the origin, starts streaming the reply to the viewer as soon as the first byte arrives, and stores a copy for next time ([How CloudFront delivers content](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/HowCloudFrontWorks.html)).
3. Between the edge location and your origin there is usually a {{regional edge cache}}, a larger cache that keeps less popular objects around longer. Some traffic skips it: proxied methods such as POST go straight to the origin ([How CloudFront delivers content](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/HowCloudFrontWorks.html)).
4. How long a copy stays valid is its {{TTL}}. Without a cache policy the default TTL is 24 hours, and your origin can change it per object with a `Cache-Control` header ([Manage how long content stays in the cache](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Expiration.html)).
5. The share of requests answered from cache is the {{cache hit ratio}}. A higher ratio means faster responses and fewer requests that reach your origin ([Cache hit ratio](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cache-hit-ratio.html)).

A distribution can have several origins. A cache behavior matches a path pattern (for example `/api/*`) and routes matching requests to the origin you name ([Origin settings](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesOrigin.html)).

### Origin types

- **Amazon S3 bucket.** Add the bucket as an origin; use an origin access control to keep the bucket private to your distributions ([Origin settings](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesOrigin.html)).
- **Public load balancer, EC2 instance or any web server (a custom origin).** The origin domain needs a publicly resolvable DNS name that routes over the internet ([Origin settings](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesOrigin.html)).
- **API Gateway API.** Treated as an AWS origin, so data moving from it to CloudFront is free ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)).
- **{{VPC origin}}.** An Application Load Balancer, Network Load Balancer or EC2 instance in a private subnet, reached over a private connection. The VPC must have an internet gateway attached, which only marks the VPC as able to receive internet traffic; it does not carry the CloudFront traffic ([VPC origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html)).

### Worked example

You host a shop. Static images live in an S3 bucket and the API runs behind an Application Load Balancer, and both are valid origin domains ([Origin settings](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesOrigin.html)). Create one distribution with two origins and two cache behaviors: `/images/*` goes to the bucket, `/api/*` goes to the load balancer ([Origin settings](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesOrigin.html)). Give images a long TTL so the edge keeps them and the bucket sees few requests. Give the API a short TTL or a policy that skips caching, so each customer still gets fresh data ([Manage how long content stays in the cache](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Expiration.html)).

## When to use

- Viewers are spread over many places and you want lower latency for them ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)).
- The same objects are requested again and again, so a cache can absorb most of the load and shield the origin ([Cache hit ratio](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cache-hit-ratio.html)).
- You want your load balancer or instances in private subnets, with CloudFront as the single public door ([VPC origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html)).
- You want to attach a web application firewall at the edge; AWS WAF can protect a CloudFront distribution ([AWS WAF](https://docs.aws.amazon.com/waf/latest/developerguide/waf-chapter.html)).

## When not to use

- Every response is unique per request and cannot be cached, and viewers are all near your Region. You would add a hop and a bill without a cache hit ratio to show for it ([Cache hit ratio](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cache-hit-ratio.html)).
- You need traffic that is not HTTP or HTTPS. CloudFront delivers content over HTTP and HTTPS ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)), so other protocols need a different front door.
- Traffic is internal to one VPC. Viewers on the internet are what an edge network is for.

## Compared with

- **Serving straight from the origin.** The origin answers every request itself, with no edge cache between. See the CloudFront versus origin comparison lesson for the full decision table.
- **Route 53.** Route 53 answers DNS questions and returns an address; CloudFront delivers and caches the content at that address. They are usually combined: a Route 53 alias record points your domain name at the distribution ([Routing traffic to a CloudFront distribution](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-to-cloudfront-distribution.html)).
- **An Application Load Balancer.** A load balancer spreads requests across targets inside a Region; it does not keep copies of content near viewers. Put CloudFront in front of it when you want both.

## Limits and quotas

These are default quotas; most can be raised through Service Quotas or a support case ([CloudFront quotas](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html)).

| Item | Value | Source |
|---|---|---|
| Distributions per account | 500 | [CloudFront quotas](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html) |
| Origins per distribution | 100 | [CloudFront quotas](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html) |
| Cache behaviors per distribution | 75 | [CloudFront quotas](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html) |
| Alternate domain names per distribution | 100 | [CloudFront quotas](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html) |
| Requests per second per distribution | 250,000 | [CloudFront quotas](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html) |
| Data transfer rate per distribution | 150 Gbps | [CloudFront quotas](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html) |
| VPC origins per account | 25 | [CloudFront quotas](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html) |
| Request or origin response headers and query string | 32,768 bytes | [CloudFront quotas](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html) |
| URL length | 8,192 bytes | [CloudFront quotas](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html) |
| Cacheable file size per GET response | 50 GB | [CloudFront quotas](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html) |
| Request body size | 64 GB | [CloudFront quotas](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html) |

Timeouts and caching behaviour:

- Origin response timeout is 30 seconds by default and can be set from 1 to 120 seconds; keep-alive timeout is 5 seconds by default ([Origin settings](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesOrigin.html)).
- CloudFront tries to connect to an origin 3 times by default, with a 10 second connection timeout each ([Origin settings](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesOrigin.html)).
- Without a cache policy the default TTL is 24 hours, the minimum expiration is 0 seconds and there is no maximum ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)).
- Only responses to HTTP GET requests are cached; POST and PUT responses are not ([CloudFront quotas](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html)).
- A viewer cannot force a fresh fetch with `Cache-Control` or `Pragma` request headers, because CloudFront ignores them; to drop an object early you create an {{invalidation}} ([Manage how long content stays in the cache](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Expiration.html)).

HTTP versions:

- HTTP/2 to viewers needs a viewer that supports TLS 1.2 or later and SNI; HTTP/3 needs TLS 1.3 and SNI ([Distribution settings](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesGeneral.html)).
- Between CloudFront and a custom or VPC origin, HTTP/1.1 is the default, and HTTP/2 is used only on HTTPS connections ([Origin settings](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesOrigin.html)).

VPC origin requirements:

- The VPC needs an internet gateway, and the origin sits in a private subnet with at least one free IPv4 address for the network interface CloudFront creates ([VPC origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html)).
- A Network Load Balancer needs a security group attached, and Gateway Load Balancers cannot be origins ([VPC origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html)).
- A VPC origin does not support gRPC traffic, and inbound network ACL rules are not evaluated for traffic from CloudFront ([VPC origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html)).

## Cost model

CloudFront bills along these dimensions; the AWS pricing page has the current rates.

- Data transferred out from edge locations to viewers, which varies by geography ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)).
- The number of HTTP or HTTPS requests ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)).
- Data transfer from an AWS origin (S3, a load balancer, API Gateway) to CloudFront is free, so you pay for the edge-to-viewer leg ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)).
- Serving HTTPS to old clients without SNI through dedicated IP addresses adds a monthly charge ([Distribution settings](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesGeneral.html)).
- The price class decides which edge locations may serve you, which affects both price and performance; by default all are used ([Distribution settings](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesGeneral.html)).

A high cache hit ratio cuts work and cost at the origin, because fewer requests reach it ([Cache hit ratio](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cache-hit-ratio.html)).

## Common mistakes

- **Placing CloudFront in a Region, VPC or subnet.** The canvas refuses this because CloudFront is global: its configuration goes to edge locations worldwide, and there is no Region to choose ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)).
- **Pointing CloudFront at a private load balancer without a VPC origin.** A normal origin needs a publicly resolvable DNS name that routes over the internet, and CloudFront cannot reach a private subnet that way ([Origin settings](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesOrigin.html)). Private ALBs, NLBs and EC2 instances are reachable only through a VPC origin ([VPC origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html)).
- **Creating a VPC origin in a VPC with no internet gateway.** The docs require an internet gateway on the VPC to mark it as able to receive internet traffic, even though traffic to the origin does not pass through it ([VPC origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html)).
- **Forgetting the security group.** A VPC origin resource must have a security group that lets CloudFront in, using the CloudFront managed prefix list or the service-managed security group ([VPC origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html)).
- **Expecting a changed TTL to refresh cached objects.** An object keeps the duration it was cached with; remove it early with an invalidation ([Manage how long content stays in the cache](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Expiration.html)).
- **Caching on too many cookies, headers or query strings.** Each distinct combination is cached separately, which drops the cache hit ratio; forward only the values that change the response ([Cache hit ratio](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cache-hit-ratio.html)).

## Sources

- [What is Amazon CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html): overview, TTL default and pricing dimensions.
- [How CloudFront delivers content](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/HowCloudFrontWorks.html): edge locations and regional edge caches.
- [Manage how long content stays in the cache](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Expiration.html): TTL, Cache-Control and invalidation.
- [Origin settings](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesOrigin.html): origin domain, timeouts, HTTP versions.
- [Distribution settings](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesGeneral.html): viewer HTTP versions, price class, SSL.
- [Restrict access with VPC origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html): VPC origin prerequisites.
- [CloudFront quotas](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html): distribution, origin and request limits.
- [Increase the cache hit ratio](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cache-hit-ratio.html): improving caching.
