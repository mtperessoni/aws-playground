---
id: agent-otel
title: OpenTelemetry collector
kind: component
scope: subnet
summary: The OpenTelemetry collector receives telemetry in an open format and exports it to AWS services or to any backend that speaks OTLP, so the vendor is a configuration choice.
related: [backend, agent-newrelic, agent-datadog, agent-cloudwatch, agent-fluent-bit, compare-observability-agents, nat-gateway, vpc-endpoint, ec2, lambda]
---
## What it is
{{OpenTelemetry}} is an open standard and set of tools for producing, collecting and exporting logs, metrics and traces, so that the same instrumentation can send to many backends ([what is OpenTelemetry](https://opentelemetry.io/docs/what-is-opentelemetry/)). The collector is the program that receives that telemetry, processes it and forwards it ([OpenTelemetry collector](https://opentelemetry.io/docs/collector/)).

On AWS the usual build is the AWS Distro for OpenTelemetry (ADOT), a supported distribution of the collector that sends trace data to AWS monitoring services such as X-Ray and to destinations that support OpenTelemetry ([AWS Lambda extension partners](https://docs.aws.amazon.com/lambda/latest/dg/extensions-api-partners.html)).

## How it works
- Applications send telemetry to the collector in {{OTLP}}, the OpenTelemetry protocol, and the collector sends it on to one or more backends ([OTLP specification](https://opentelemetry.io/docs/specs/otlp/), [agent deployment](https://opentelemetry.io/docs/collector/deploy/agent/)).
- The agent pattern places a collector close to the application: on the same host, or as a {{sidecar}} or a {{DaemonSet}} ([agent deployment](https://opentelemetry.io/docs/collector/deploy/agent/)).
- On EKS the ADOT Operator is installed as an add-on, so applications can send metric and trace data to CloudWatch, Prometheus and X-Ray ([ADOT Operator on EKS](https://docs.aws.amazon.com/eks/latest/userguide/opentelemetry.html)).
- On Fargate the collector is a sidecar. AWS documents it for Container Insights on EKS Fargate and for ECS tasks ([Container Insights with ADOT](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Container-Insights-EKS-otel.html), [Container Insights for ECS](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/deploy-container-insights-ECS.html)).
- On Lambda it is the ADOT layer. Traces are collected by default and exported in OTLP to CloudWatch; metrics and logs stay off until you set their exporters ([ADOT for Lambda](https://aws-otel.github.io/docs/getting-started/lambda), [AWS Lambda extensions](https://docs.aws.amazon.com/lambda/latest/dg/lambda-extensions.html)).
- When it exports to CloudWatch, each OTLP signal uses its own endpoint: metrics go to `monitoring`, logs to `logs` and traces to `xray` ([CloudWatch interface endpoints](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-and-interface-VPC.html)). When it exports to a vendor, the traffic goes over the internet or through the vendor's PrivateLink ([New Relic PrivateLink](https://docs.newrelic.com/docs/data-apis/custom-data/aws-privatelink/)).

Example: a collector runs on the instance next to the application. The playground's exporter setting says where it sends: to AWS services through CloudWatch and X-Ray, or to an OTLP [vendor backend](lesson:backend) you draw outside AWS.

## When to use
- Use it when you want to change or add a backend without touching the applications: only the exporter configuration changes ([what is OpenTelemetry](https://opentelemetry.io/docs/what-is-opentelemetry/)).
- Use it when applications are already instrumented with OpenTelemetry SDKs, which send OTLP to a local collector ([agent deployment](https://opentelemetry.io/docs/collector/deploy/agent/)).
- Use the sidecar on Fargate, where a node-level collector cannot run ([EKS Fargate considerations](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)).

## When not to use
- Do not use it when you only need host logs in CloudWatch Logs. [Fluent Bit](lesson:agent-fluent-bit) is the lighter tool for that ([Fluent Bit manual](https://docs.fluentbit.io/manual/)).
- Do not expect a vendor's extra features from it. A vendor agent bundles host checks and its own setup, while the collector does what its configuration says ([agent deployment](https://opentelemetry.io/docs/collector/deploy/agent/)).
- Do not draw it on Lambda as a daemon. On Lambda it is a layer ([ADOT for Lambda](https://aws-otel.github.io/docs/getting-started/lambda)).

## Compared with
The vendor agents ([New Relic](lesson:agent-newrelic), [Datadog](lesson:agent-datadog)) speak their own vendor's protocol, while the collector speaks the open OTLP and can fan out to several backends ([OTLP specification](https://opentelemetry.io/docs/specs/otlp/)). The [CloudWatch agent](lesson:agent-cloudwatch) is itself built on the OpenTelemetry collector and sends to CloudWatch ([CloudWatch agent](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html)). [Fluent Bit](lesson:agent-fluent-bit) is a log router that also handles metrics and traces ([Fluent Bit manual](https://docs.fluentbit.io/manual/)). See [host agent, DaemonSet or sidecar](lesson:compare-observability-agents).

## Limits and quotas
- On Lambda the layer collects traces by default and is described as an embedded agent that needs no dedicated collector ([ADOT for Lambda](https://aws-otel.github.io/docs/getting-started/lambda), [AWS Lambda extension partners](https://docs.aws.amazon.com/lambda/latest/dg/extensions-api-partners.html)).
- CloudWatch has one interface endpoint for each of metrics, logs and traces, so a private host sending all three needs the three endpoints ([CloudWatch interface endpoints](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-and-interface-VPC.html)).
- Extensions and layers share the function's CPU, memory and storage ([Lambda extensions](https://docs.aws.amazon.com/lambda/latest/dg/lambda-extensions.html)).
- The agent pattern maps one application to one collector, which limits how far it scales for teams and shared infrastructure ([agent deployment](https://opentelemetry.io/docs/collector/deploy/agent/)).

## Cost model
- The collector itself is open source. You pay for the compute it uses on the host, and for what the backend charges for the data ([what is OpenTelemetry](https://opentelemetry.io/docs/what-is-opentelemetry/)).
- With the CloudWatch OpenTelemetry configuration, metrics are billed per gigabyte ingested ([CloudWatch agent](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html)).
- Telemetry through a NAT gateway is counted in its processed data, charged per gigabyte ([NAT gateway pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html)).
- The overhead and byte volumes in the playground are assumptions.

## Common mistakes
- Exporting to AWS from a private host that has only some of the endpoints. Each signal has its own, and the playground names the missing one ([CloudWatch interface endpoints](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-and-interface-VPC.html)).
- Using PrivateLink with a generic OTLP backend. PrivateLink needs an endpoint service that the vendor published ([AWS PrivateLink concepts](https://docs.aws.amazon.com/vpc/latest/privatelink/concepts.html)).
- Running it as a DaemonSet on Fargate. Fargate does not run DaemonSets, so it is a sidecar there ([EKS Fargate considerations](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)).
- Expecting logs and metrics from the Lambda layer without setting the exporters ([ADOT for Lambda](https://aws-otel.github.io/docs/getting-started/lambda)).

## Sources
- [What is OpenTelemetry](https://opentelemetry.io/docs/what-is-opentelemetry/)
- [OpenTelemetry collector](https://opentelemetry.io/docs/collector/)
- [Collector agent deployment pattern](https://opentelemetry.io/docs/collector/deploy/agent/)
- [OTLP specification](https://opentelemetry.io/docs/specs/otlp/)
- [ADOT Operator on EKS](https://docs.aws.amazon.com/eks/latest/userguide/opentelemetry.html)
- [Container Insights with ADOT](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Container-Insights-EKS-otel.html)
- [Container Insights for Amazon ECS](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/deploy-container-insights-ECS.html)
- [CloudWatch and interface VPC endpoints](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-and-interface-VPC.html)
- [AWS Lambda extension partners](https://docs.aws.amazon.com/lambda/latest/dg/extensions-api-partners.html)
- [Fargate considerations for EKS](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)
