---
id: compare-cloudfront-origin
title: CloudFront or the origin directly
kind: comparison
summary: Compare serving viewers straight from your origin with putting CloudFront in front of a public origin or of a private VPC origin.
related: [cloudfront, route53, s3, alb, api-gateway, vpc, internet-gateway, clients]
---
## Summary

You can let viewers talk to your origin (an S3 bucket, an Application Load Balancer or an API Gateway API) directly, or put CloudFront in front of it ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)). CloudFront adds a cache in {{edge location}}s near viewers, so repeated requests are answered without touching the origin ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)).

There are two ways to put CloudFront in front. With a public origin, the origin keeps a public address that CloudFront connects to ([Origin settings](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesOrigin.html)). With a {{VPC origin}}, the load balancer or instance stays in a private subnet and CloudFront becomes the single public door ([VPC origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html)).

## Decision table

| Criterion | Directly from the origin | CloudFront with a public origin | CloudFront with a VPC origin |
|---|---|---|---|
| Where viewers connect | The origin's own public address | The nearest edge location, which fetches from the origin on a cache miss ([How CloudFront delivers content](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/HowCloudFrontWorks.html)) | The nearest edge location, which reaches the private origin over a private connection ([VPC origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html)) |
| Load on the origin | Every request reaches it | Only cache misses reach it, so a high cache hit ratio lowers the load ([Cache hit ratio](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cache-hit-ratio.html)) | Same as a public origin ([Cache hit ratio](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cache-hit-ratio.html)) |
| Latency for distant viewers | Each request travels to the origin's Region | Cached objects come from a nearby edge location ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)) | Same as a public origin ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)) |
| Origin exposure | Public address open to the internet | Public address still exists; origin domain needs a publicly resolvable name ([Origin settings](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesOrigin.html)) | Origin in a private subnet with no public access ([VPC origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html)) |
| Network prerequisites | Public subnets and an internet gateway for a load balancer or instance | A public origin; for S3 an origin access control can keep the bucket private ([Origin settings](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesOrigin.html)) | Internet gateway on the VPC, a private subnet with a free IPv4 address, and a security group on the origin ([VPC origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html)) |
| Supported origin resources | Any public endpoint | S3, load balancers, API Gateway and other HTTP servers ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)) | Application Load Balancer, Network Load Balancer or EC2 instance; Gateway Load Balancers are not supported ([VPC origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html)) |
| Cost dimensions | The origin's own data transfer and request charges | Adds data out to viewers and per-request charges; AWS origin to CloudFront transfer is free ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)) | Same as a public origin ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)) |
| Content that varies per request | Served fresh every time | Cached only as far as the TTL and cache key allow ([Manage how long content stays in the cache](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Expiration.html)) | Same as a public origin ([Manage how long content stays in the cache](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Expiration.html)) |
| Edge protection | Attach protections at the origin itself | AWS WAF can protect the distribution ([AWS WAF](https://docs.aws.amazon.com/waf/latest/developerguide/waf-chapter.html)) | AWS WAF can protect the distribution ([AWS WAF](https://docs.aws.amazon.com/waf/latest/developerguide/waf-chapter.html)) |

## Choose serving directly from the origin when

- Viewers are few or close to the origin's Region, so an edge cache would add little ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)).
- Most responses are unique per request, so a cache would rarely hit ([Cache hit ratio](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cache-hit-ratio.html)).
- Traffic is internal or not HTTP, which CloudFront does not serve ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)).

## Choose CloudFront with a public origin when

- Viewers are spread out and much of the content repeats, such as images, scripts and downloads ([What is CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)).
- The origin is an S3 bucket or an internet-facing load balancer or API, and you want caching without reworking the network ([Origin settings](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesOrigin.html)).
- You want to shield the origin from bursts of repeat requests by raising the cache hit ratio ([Cache hit ratio](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cache-hit-ratio.html)).

## Choose CloudFront with a VPC origin when

- You want the load balancer or instances in private subnets, with CloudFront as the single entry point ([VPC origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html)).
- You can give the VPC an internet gateway and the origin a security group that admits CloudFront ([VPC origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html)).
- You are fine with its limits, such as no gRPC traffic ([VPC origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html)).

## Sources

- [What is Amazon CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html): edge delivery, origins and pricing dimensions.
- [How CloudFront delivers content](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/HowCloudFrontWorks.html): the cache hit and miss flow.
- [Origin settings](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesOrigin.html): public origin requirements.
- [Restrict access with VPC origins](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html): VPC origin prerequisites and limits.
- [Increase the cache hit ratio](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cache-hit-ratio.html): why caching reduces origin load.
- [Manage how long content stays in the cache](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Expiration.html): TTL control.
