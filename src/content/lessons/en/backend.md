---
id: backend
title: Vendor backend
kind: component
scope: global
summary: The vendor backend is the observability platform outside AWS, such as New Relic or Datadog, where an agent's telemetry ends up; it is drawn beside the Region and reached over the internet or PrivateLink.
related: [agent-newrelic, agent-datadog, agent-otel, agent-fluent-bit, compare-observability-agents, nat-gateway, vpc-endpoint]
---
## What it is
A vendor backend is the platform that receives, stores and charts the telemetry your agents collect. New Relic and Datadog run theirs outside your AWS account, and your agents connect to it by hostname ([New Relic network traffic](https://docs.newrelic.com/docs/new-relic-solutions/get-started/networks/), [Datadog sites](https://docs.datadoghq.com/getting_started/site/)).

The playground draws it as one node outside every Region. It has no logo, just a vendor name and a site, because what matters for the architecture is where it is and how data gets there.

## How it works
- The vendor is not part of your VPC. An agent reaches it by opening an outbound HTTPS connection to the vendor's ingest hostnames, on port 443, with TLS 1.2 or later for New Relic ([New Relic network traffic](https://docs.newrelic.com/docs/new-relic-solutions/get-started/networks/)).
- The vendor never connects back into your subnet to fetch data. Telemetry is pushed out from the host, so the host needs a path out ([New Relic network traffic](https://docs.newrelic.com/docs/new-relic-solutions/get-started/networks/)).
- A private subnet gets that path from a [NAT gateway](lesson:nat-gateway), and a public subnet from an internet gateway with a public address ([NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)).
- The other path is {{PrivateLink}}: an interface endpoint in your VPC that connects to an endpoint service the vendor published, so the traffic stays on the AWS network ([Datadog PrivateLink](https://docs.datadoghq.com/agent/guide/private-link/), [New Relic PrivateLink](https://docs.newrelic.com/docs/data-apis/custom-data/aws-privatelink/)).
- Which hostnames, and whether PrivateLink exists, depend on the vendor's site or data center. Datadog has nine sites and New Relic has US, EU and JP data centers ([Datadog sites](https://docs.datadoghq.com/getting_started/site/), [New Relic PrivateLink](https://docs.newrelic.com/docs/data-apis/custom-data/aws-privatelink/)).
- An OpenTelemetry or Fluent Bit agent can send to any backend that accepts its format, which is why the node also has an "other OTLP backend" vendor ([OTLP specification](https://opentelemetry.io/docs/specs/otlp/), [Fluent Bit manual](https://docs.fluentbit.io/manual/)).

Example: a Datadog agent on a private instance is drawn with an edge to a backend node set to Datadog, site US1. The playground checks that the instance can reach it, through a NAT gateway or through a Datadog interface endpoint.

## When to use
- Draw one when you want to show where telemetry ends up and have the simulation animate the flow to it ([Datadog PrivateLink](https://docs.datadoghq.com/agent/guide/private-link/)).
- Set the site when you want the PrivateLink check to apply the right rules, because availability depends on the site ([Datadog PrivateLink](https://docs.datadoghq.com/agent/guide/private-link/)).

## When not to use
- Do not draw CloudWatch as a vendor backend. It is an AWS service, so the CloudWatch agent needs no backend node and can use interface endpoints ([CloudWatch interface endpoints](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-and-interface-VPC.html)).
- Do not place it inside a Region, a VPC or a subnet. It is outside AWS, and the playground refuses it there ([New Relic network traffic](https://docs.newrelic.com/docs/new-relic-solutions/get-started/networks/)).
- Do not use it to model your own self-hosted collector. That runs on your compute and is an [OpenTelemetry collector](lesson:agent-otel) node ([agent deployment](https://opentelemetry.io/docs/collector/deploy/agent/)).

## Compared with
A [NAT gateway](lesson:nat-gateway) is the way out to the internet for a private subnet, while a [VPC endpoint](lesson:vpc-endpoint) is the way to a service that publishes an endpoint service, which includes AWS services and vendors that use PrivateLink ([AWS PrivateLink concepts](https://docs.aws.amazon.com/vpc/latest/privatelink/concepts.html)). The backend is the destination of both. See [NAT gateway or VPC endpoint?](lesson:compare-nat-gateway-vpc-endpoint) for the decision itself.

## Limits and quotas
- Datadog offers PrivateLink for US1 (endpoint service in us-east-1), AP1 (ap-northeast-1), AP2 (ap-southeast-2) and UK1 (eu-west-2), and not for US3, US5, EU1 or the US1-FED site ([Datadog PrivateLink](https://docs.datadoghq.com/agent/guide/private-link/)).
- New Relic has PrivateLink endpoint services in us-east-1, us-east-2 and us-west-2 for the US data center, eu-central-1 for EU and ap-northeast-1 for JP ([New Relic PrivateLink](https://docs.newrelic.com/docs/data-apis/custom-data/aws-privatelink/)).
- An endpoint service exists only in the Region where it was created. Another Region needs VPC peering or cross-Region connectivity ([New Relic PrivateLink](https://docs.newrelic.com/docs/data-apis/custom-data/aws-privatelink/)).
- New Relic PrivateLink needs the Data Plus option and carries ingest traffic, not NerdGraph ([New Relic PrivateLink](https://docs.newrelic.com/docs/data-apis/custom-data/aws-privatelink/)).

## Cost model
- Sending through a NAT gateway adds the gateway's hourly charge and a charge for each gigabyte it processes ([NAT gateway pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html)).
- Sending through PrivateLink adds the interface endpoint's hourly and data charges ([AWS PrivateLink pricing](https://aws.amazon.com/privatelink/pricing/)). Across Regions you also pay data transfer ([New Relic PrivateLink](https://docs.newrelic.com/docs/data-apis/custom-data/aws-privatelink/)).
- What the vendor charges for storing and querying the data is on the vendor's plan, which the playground does not model ([New Relic PrivateLink](https://docs.newrelic.com/docs/data-apis/custom-data/aws-privatelink/)).

## Common mistakes
- Forgetting that the backend is reached by the host, not by the agent node. The warning is about the host's route table, security group and endpoint ([NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)).
- Drawing a Datadog agent to a New Relic backend, or the reverse. A vendor agent ships to its own vendor, and the playground warns ([Datadog Agent](https://docs.datadoghq.com/agent/)).
- Choosing PrivateLink for a vendor site that does not offer it. The playground warns and names the site ([Datadog PrivateLink](https://docs.datadoghq.com/agent/guide/private-link/)).
- Expecting PrivateLink to work with no Data Plus option on New Relic. Traffic is rejected with a 402 error ([New Relic PrivateLink](https://docs.newrelic.com/docs/data-apis/custom-data/aws-privatelink/)).

## Sources
- [New Relic network traffic](https://docs.newrelic.com/docs/new-relic-solutions/get-started/networks/)
- [AWS PrivateLink with New Relic](https://docs.newrelic.com/docs/data-apis/custom-data/aws-privatelink/)
- [Datadog sites](https://docs.datadoghq.com/getting_started/site/)
- [Datadog PrivateLink for the Agent](https://docs.datadoghq.com/agent/guide/private-link/)
- [Datadog Agent](https://docs.datadoghq.com/agent/)
- [OTLP specification](https://opentelemetry.io/docs/specs/otlp/)
- [OpenTelemetry collector agent pattern](https://opentelemetry.io/docs/collector/deploy/agent/)
- [Fluent Bit manual](https://docs.fluentbit.io/manual/)
- [NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)
- [NAT gateway pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html)
- [AWS PrivateLink concepts](https://docs.aws.amazon.com/vpc/latest/privatelink/concepts.html)
- [AWS PrivateLink pricing](https://aws.amazon.com/privatelink/pricing/)
- [CloudWatch and interface VPC endpoints](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-and-interface-VPC.html)
