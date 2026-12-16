---
id: compare-alb-nlb-api-gateway
title: ALB vs NLB vs API Gateway
kind: comparison
summary: Compare the Application Load Balancer, the Network Load Balancer and API Gateway to pick the right entry point for your traffic.
related: [alb, nlb, api-gateway, lambda, ec2, route53, cloudfront, clients]
---
## Summary

All three put one entry point in front of your backends, but they sit at different levels. An Application Load Balancer reads HTTP and HTTPS requests and routes them by rules to targets in your subnets ([ALB listeners](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-listeners.html)). A Network Load Balancer forwards TCP, TLS, UDP and QUIC connections and can give you static addresses ([NLB target groups](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/load-balancer-target-groups.html#target-group-routing-configuration)). API Gateway is a managed API product with throttling, authorizers and API keys, and it lives in a Region instead of your subnets ([What is API Gateway](https://docs.aws.amazon.com/apigateway/latest/developerguide/welcome.html)).

They also combine well. An NLB can take an ALB as its target to add static IPs to request routing ([NLB with an ALB target](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/application-load-balancer-target.html)), and API Gateway can reach private ALBs or NLBs through a VPC link ([private integrations](https://docs.aws.amazon.com/apigateway/latest/developerguide/set-up-private-integration.html)).

## Decision table

| Criterion | ALB | NLB | API Gateway |
|---|---|---|---|
| Traffic it understands | HTTP and HTTPS requests ([ALB listeners](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-listeners.html)) | TCP, TLS, UDP, QUIC connections ([NLB target groups](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/load-balancer-target-groups.html#target-group-routing-configuration)) | REST, HTTP and WebSocket APIs ([What is API Gateway](https://docs.aws.amazon.com/apigateway/latest/developerguide/welcome.html)) |
| Where it lives | Your VPC, on subnets in at least two AZs ([ALB subnets](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/application-load-balancers.html#availability-zones)) | Your VPC, on a subnet in each of one or more AZs ([NLB zones](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/availability-zones.html)) | A Region, outside your VPC; private backends via a VPC link ([VPC links V2](https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-vpc-links-v2.html)) |
| Backends it can call | EC2 instances, IP addresses, Lambda ([ALB target types](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-target-groups.html#target-type)) | EC2 instances, IP addresses, an ALB ([NLB target types](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/load-balancer-target-groups.html#target-type)) | Lambda, HTTP endpoints, AWS service actions, private ALB or NLB ([integration types](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-api-integration-types.html)) |
| Static IP addresses | Managed by the service, not changeable ([ALB IP management](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/application-load-balancers.html#w2aab7c21)) | Elastic IP per subnet ([NLB IP management](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/network-load-balancers.html#ip-address-management)) | Clients use the API's endpoint name ([HTTP API private integrations](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-private.html)) |
| Timeouts | Idle timeout 60 s by default ([ALB attributes](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/edit-load-balancer-attributes.html#connection-idle-timeout)) | Idle timeout 350 s for TCP by default ([NLB idle timeout](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/network-load-balancers.html#connection-idle-timeout)) | Integration timeout 29 s for REST, 30 s maximum for HTTP APIs ([REST quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-execution-service-limits-table.html), [HTTP API quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-quotas.html)) |
| Throttling | Scales automatically to the traffic it detects ([ALB capacity](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/capacity-unit-reservation.html)) | Scales automatically to the traffic it detects ([NLB capacity](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/capacity-unit-reservation.html)) | 10,000 requests per second per Region, burst 5,000, then 429 ([quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/limits.html), [throttling](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-request-throttling.html)) |
| API management | Listener rules, not API keys; choose REST APIs for keys ([REST or HTTP APIs](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-vs-rest.html)) | Forwards connections, so API management is out of scope ([NLB overview](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/network-load-balancers.html)) | API keys, usage plans and authorizers on REST APIs ([REST or HTTP APIs](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-vs-rest.html)) |
| Cost dimensions | Per hour plus LCU-hour ([ALB metrics](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-cloudwatch-metrics.html#lcu-metric-table)) | Per hour plus capacity-unit hour ([NLB metrics](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/load-balancer-cloudwatch-metrics.html#nlb-lcu-metric-table)) | Per million requests plus data transfer out ([pricing](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-pricing.html)) |

## Choose an Application Load Balancer when

- You serve a web site or API over HTTP or HTTPS and want path or host based routing to several target groups ([ALB listeners](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-listeners.html)).
- Your servers run in an Auto Scaling group and should register themselves in a target group ([ALB target groups](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-target-groups.html#registered-targets)).
- You want Lambda functions behind an ordinary load balancer URL ([Lambda targets](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/lambda-functions.html)).

## Choose a Network Load Balancer when

- You carry non-HTTP traffic such as TCP, UDP or TLS passthrough ([NLB target groups](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/load-balancer-target-groups.html#target-group-routing-configuration)).
- Clients need fixed IP addresses or you want a PrivateLink endpoint service ([NLB with an ALB target](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/application-load-balancer-target.html)).
- You need an NLB subnet in only one zone, since an NLB accepts one or more zones ([NLB zones](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/availability-zones.html)).

## Choose API Gateway when

- You need API keys, per-client throttling, authorizers or request validation without running servers ([REST or HTTP APIs](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-vs-rest.html)).
- You want to write straight to a service such as SQS from an HTTP API, or DynamoDB from a REST API ([HTTP API service integrations](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-aws-services-reference.html), [DynamoDB tutorial](https://docs.aws.amazon.com/apigateway/latest/developerguide/set-up-data-transformations-in-api-gateway.html)).
- Your calls finish within the integration timeout of at most 29 or 30 seconds, unless you raise it on a Regional REST API ([REST quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-execution-service-limits-table.html), [HTTP API quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-quotas.html)).

## Sources

- [Application Load Balancers](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/application-load-balancers.html) - ALB subnets and addresses.
- [Network Load Balancers](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/network-load-balancers.html) - NLB addresses and timeouts.
- [What is Amazon API Gateway](https://docs.aws.amazon.com/apigateway/latest/developerguide/welcome.html) - API types.
- [API Gateway quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/limits.html) - throttle and burst.
- [Choose between REST APIs and HTTP APIs](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-vs-rest.html) - feature differences.
- [Use an ALB as a target of an NLB](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/application-load-balancer-target.html) - combining load balancers.
