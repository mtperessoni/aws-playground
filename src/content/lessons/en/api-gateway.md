---
id: api-gateway
title: API Gateway
kind: component
scope: region
summary: API Gateway is a managed front door that publishes REST, HTTP and WebSocket APIs, enforces throttling and authorization, and calls your backends.
related: [alb, nlb, compare-alb-nlb-api-gateway, lambda, sqs, dynamodb, s3, vpc-endpoint, security-group, cloudfront, route53, clients]
---
## What it is

Amazon API Gateway is a managed service for creating, publishing and securing REST, HTTP and WebSocket APIs ([What is API Gateway](https://docs.aws.amazon.com/apigateway/latest/developerguide/welcome.html)).

It acts as a front door for backends such as code on Lambda, workloads on EC2 or any web application ([What is API Gateway](https://docs.aws.amazon.com/apigateway/latest/developerguide/welcome.html)).

In the playground it sits in the Region scope, outside every VPC, because it is a service you call by its public endpoint rather than something you place on subnets ([API Gateway quotas, per Region](https://docs.aws.amazon.com/apigateway/latest/developerguide/limits.html)).

## How it works

A request travels through a short chain: the client calls an API endpoint, API Gateway matches a route or method, applies throttling and authorization, then calls the integration that you configured ([What is API Gateway](https://docs.aws.amazon.com/apigateway/latest/developerguide/welcome.html)).

Integration types describe the backend. A Lambda proxy integration invokes a function, an HTTP integration forwards to a web endpoint, an AWS integration exposes an AWS service action, and a mock integration answers without any backend ([integration types](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-api-integration-types.html)).

To reach private resources in a {{VPC}}, a private integration goes through a {{VPC link}} that points at a load balancer ([private integrations](https://docs.aws.amazon.com/apigateway/latest/developerguide/set-up-private-integration.html)). When you create a VPC link, API Gateway creates and manages {{ENI}}s for it in your subnets ([VPC links V2](https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-vpc-links-v2.html)).

{{Throttling}} uses a token bucket across all APIs of the account in a Region; when requests exceed the rate and burst, clients may receive `429 Too Many Requests` ([throttling](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-request-throttling.html)).

**Worked example.** A mobile app needs a public API in front of a private service:

- Create an HTTP API with a route that points to a private integration ([HTTP API private integrations](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-private.html)).
- Create a VPC link with two private subnets and a {{security group}}, then point the integration at an internal ALB's listener; the VPC link is immutable once created ([VPC links V2](https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-vpc-links-v2.html)).
- The app calls the API's public URL; API Gateway forwards through the VPC link and the ALB reaches servers that stay private ([HTTP API private integrations](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-private.html)).

## When to use

- A public or partner-facing API where you want throttling, authorization and monitoring without running a gateway server ([What is API Gateway](https://docs.aws.amazon.com/apigateway/latest/developerguide/welcome.html)).
- Serverless backends: API Gateway and Lambda together form the app-facing part of AWS serverless infrastructure ([What is API Gateway](https://docs.aws.amazon.com/apigateway/latest/developerguide/welcome.html)).
- API management features such as API keys and per-client rate limiting, which only REST APIs offer ([REST or HTTP APIs](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-vs-rest.html)).
- Writing straight to an AWS service without code, for example SQS SendMessage from an HTTP API, or DynamoDB PutItem from a REST API ([HTTP API service integrations](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-aws-services.html), [DynamoDB tutorial](https://docs.aws.amazon.com/apigateway/latest/developerguide/set-up-data-transformations-in-api-gateway.html)).

## When not to use

- Plain load distribution across servers in your own subnets: an ALB or NLB is simpler ([What is Elastic Load Balancing](https://docs.aws.amazon.com/elasticloadbalancing/latest/userguide/what-is-load-balancing.html)).
- Requests that run longer than the integration timeout of 29 seconds for REST APIs or 30 seconds for HTTP APIs, unless you raise it where allowed ([REST quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-execution-service-limits-table.html), [HTTP API quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-quotas.html)).
- Payloads above 10 MB ([REST quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-execution-service-limits-table.html)).
- Raw TCP or UDP traffic: API Gateway offers REST, HTTP and WebSocket APIs, so use a Network Load Balancer, which supports TCP and UDP listeners ([What is API Gateway](https://docs.aws.amazon.com/apigateway/latest/developerguide/welcome.html), [NLB target groups](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/load-balancer-target-groups.html#target-group-routing-configuration)).

## Compared with

- **Application Load Balancer.** An ALB spreads requests over your own targets in subnets and has no API keys or per-client throttling ([ALB overview](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/application-load-balancers.html)).
- **Network Load Balancer.** An NLB forwards connections and can offer static IPs, while API Gateway offers HTTP-aware features ([NLB overview](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/network-load-balancers.html)).
- **REST vs HTTP APIs.** REST APIs have more features, while HTTP APIs are designed with minimal features at a lower price ([REST or HTTP APIs](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-vs-rest.html)).
- The comparison lesson "ALB vs NLB vs API Gateway" puts all three side by side.

## Limits and quotas

These are the numbers the simulation uses for API Gateway.

- **Account throttle:** 10,000 requests per second per Region across all APIs, with a bucket capacity of 5,000 requests for bursts; the rate can be raised, the burst is set by AWS ([API Gateway quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/limits.html)).
- **Newer Regions:** a list of newer Regions starts at 2,500 requests per second with a 1,250 burst ([API Gateway quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/limits.html)).
- **Over the limit:** clients may get `429 Too Many Requests` and are expected to retry with rate limiting ([throttling](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-request-throttling.html)).
- **REST integration timeout:** from 50 milliseconds up to 29 seconds by default for every integration type; Regional and private APIs can raise it above 29 seconds, but this may cost throttle quota, and edge-optimized APIs cannot ([REST quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-execution-service-limits-table.html)).
- **HTTP API integration timeout:** a maximum of 30 seconds, which cannot be increased ([HTTP API quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-quotas.html)).
- **Payload size:** 10 MB for both API types ([REST quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-execution-service-limits-table.html), [HTTP API quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-quotas.html)).
- **Private integration targets:** REST APIs can target an ALB or NLB through a VPC link, and HTTP APIs can target an ALB, an NLB or AWS Cloud Map services ([REST private integrations](https://docs.aws.amazon.com/apigateway/latest/developerguide/set-up-private-integration.html), [HTTP API private integrations](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-private.html)). All the resources must belong to the same account ([HTTP API private integrations](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-private.html)).
- **VPC links:** 20 per Region for REST and 10 for HTTP APIs by default; a link with no traffic for 60 days becomes inactive ([REST quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-execution-service-limits-table.html), [HTTP API quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-quotas.html), [VPC links V2](https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-vpc-links-v2.html)).
- **AWS service integrations:** HTTP APIs support a fixed list of actions such as SQS SendMessage, EventBridge PutEvents and Kinesis PutRecord ([integration subtypes](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-aws-services-reference.html)). REST APIs can call actions such as DynamoDB PutItem or proxy S3 ([DynamoDB tutorial](https://docs.aws.amazon.com/apigateway/latest/developerguide/set-up-data-transformations-in-api-gateway.html), [S3 proxy tutorial](https://docs.aws.amazon.com/apigateway/latest/developerguide/integrating-api-with-aws-services-s3.html)).
- **Features only on REST APIs:** API keys, per-client throttling, request validation, caching and AWS WAF ([REST or HTTP APIs](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-vs-rest.html)).

## Cost model

For REST and HTTP APIs you pay per API call received and for data transferred out ([API Gateway pricing](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-pricing.html); [price list](https://aws.amazon.com/api-gateway/pricing/)).

- **Per million requests:** the main dimension, with separate prices for REST and HTTP APIs ([price list](https://aws.amazon.com/api-gateway/pricing/)).
- **Data transfer out:** charged per GB leaving the service ([price list](https://aws.amazon.com/api-gateway/pricing/)).
- **Caching (REST only):** billed per hour for the cache size you choose ([price list](https://aws.amazon.com/api-gateway/pricing/)).
- **Free tier:** the first million calls per month for each API type for up to 12 months for new customers ([price list](https://aws.amazon.com/api-gateway/pricing/)).

## Common mistakes

The canvas links refused actions to this section.

- **REST API private integration to an ALB without a VPC link (refused).** A private integration to a load balancer must go through a VPC link, so the API can reach resources inside your VPC ([private integrations](https://docs.aws.amazon.com/apigateway/latest/developerguide/set-up-private-integration.html)).
- **Expecting a long job to finish inside one call.** The integration timeout is 29 seconds for REST by default and 30 seconds at most for HTTP APIs, so move slow work behind a queue ([REST quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-execution-service-limits-table.html), [HTTP API quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-quotas.html)).
- **Assuming each API has its own capacity.** The account throttle is shared by all APIs in a Region, so one busy API can cause 429s elsewhere ([throttling](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-request-throttling.html)).
- **Calling DynamoDB or S3 from an HTTP API.** Its first-class service integrations list SQS, EventBridge, Kinesis, Step Functions and AppConfig, so use a REST API or a Lambda function ([integration subtypes](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-aws-services-reference.html)).
- **Forgetting the IAM role.** A service integration needs an IAM role that lets API Gateway call the target action ([HTTP API service integrations](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-aws-services.html)).
- **Placing an API Gateway inside a VPC or subnet (refused).** Its quotas apply per account and per Region, and it reaches private resources through a VPC link instead of living on a subnet ([API Gateway quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/limits.html), [VPC links V2](https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-vpc-links-v2.html)).
- **Letting a VPC link go quiet.** After 60 days without traffic it becomes inactive and its network interfaces are deleted, so requests fail until it is rebuilt ([VPC links V2](https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-vpc-links-v2.html)).

## Sources

- [What is Amazon API Gateway](https://docs.aws.amazon.com/apigateway/latest/developerguide/welcome.html) - overview and API types.
- [API Gateway quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/limits.html) - account throttle and burst.
- [Throttle requests to your REST APIs](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-request-throttling.html) - token bucket and 429.
- [REST API quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-execution-service-limits-table.html) - integration timeout, payload, VPC links.
- [HTTP API quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-quotas.html) - HTTP API timeout and links.
- [Set up a private integration](https://docs.aws.amazon.com/apigateway/latest/developerguide/set-up-private-integration.html) - REST VPC link integrations.
- [Private integrations for HTTP APIs](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-private.html) - ALB, NLB and Cloud Map.
- [VPC links V2](https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-vpc-links-v2.html) - network interfaces, inactive state.
- [Choose between REST APIs and HTTP APIs](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-vs-rest.html) - feature differences.
- [AWS service integrations for HTTP APIs](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-aws-services-reference.html) - supported actions.
