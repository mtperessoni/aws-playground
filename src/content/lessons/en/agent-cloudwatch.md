---
id: agent-cloudwatch
title: CloudWatch agent
kind: component
scope: subnet
summary: The CloudWatch agent sends host and container metrics, logs and traces to Amazon CloudWatch, which is an AWS service, so a private subnet reaches it through interface endpoints instead of the internet.
related: [agent-newrelic, agent-datadog, agent-otel, agent-fluent-bit, compare-observability-agents, nat-gateway, vpc-endpoint, ec2, lambda]
---
## What it is
The CloudWatch agent is software from AWS that collects metrics, logs and traces from EC2 instances, on-premises servers and containerized applications, and sends them to {{CloudWatch}} ([CloudWatch agent](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html)).

Unlike the vendor agents it ships to an AWS service, not to a platform outside AWS. That changes how a private subnet reaches its destination: besides the internet, it can use {{interface endpoint|interface endpoints}} that keep the traffic on the AWS network ([CloudWatch interface endpoints](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-and-interface-VPC.html)).

## How it works
- On EC2 the agent is a package you install on the instance, give an IAM role and a configuration file, and start ([install the CloudWatch agent](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/install-CloudWatch-Agent-on-EC2-Instance.html)).
- It has three configuration models: classic, curated OpenTelemetry (recommended) and native OpenTelemetry. The classic model publishes metrics in the `CWAgent` namespace by default ([CloudWatch agent](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html)).
- On EKS with EC2 nodes it is deployed as a {{DaemonSet}} for Container Insights ([Container Insights on EKS](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Container-Insights-setup-EKS-quickstart.html)).
- On ECS with EC2 capacity it runs as a daemon service that collects instance-level metrics ([CloudWatch agent on ECS](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/deploy-container-insights-ECS.html)).
- On Fargate it has no form. Container Insights covers EKS Fargate with the OpenTelemetry (ADOT) collector ([Container Insights with ADOT](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Container-Insights-EKS-otel.html)). On ECS Fargate the options are an OpenTelemetry collector sidecar and FireLens for logs ([Container Insights for ECS](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/deploy-container-insights-ECS.html)).
- On Lambda the equivalent is CloudWatch Lambda Insights, a {{Lambda extension}} delivered as a layer. It emits system metrics and one performance log event for each invocation ([Lambda Insights](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Lambda-Insights.html)).

Example: an instance in a private subnet runs the agent. The VPC has an interface endpoint for `monitoring` and one for `logs`, both with private DNS, so the agent's calls to the public CloudWatch names land on the endpoints and stay on the AWS network.

## When to use
- Use it when you want host metrics that EC2 does not publish by itself, such as memory use, and logs from the instance in CloudWatch Logs ([CloudWatch agent](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html)).
- Use it when the hosts have no route to the internet and you accept interface endpoints as the way out ([CloudWatch interface endpoints](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-and-interface-VPC.html)).
- Use Lambda Insights when you want per-function system metrics and cold start information in CloudWatch ([Lambda Insights](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Lambda-Insights.html)).

## When not to use
- Do not use it on Fargate. It has no DaemonSet or daemon form there, so use the OpenTelemetry collector sidecar, FireLens or the built-in features ([Container Insights for ECS](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/deploy-container-insights-ECS.html)).
- Do not use it to ship to Datadog or New Relic. It sends to CloudWatch, so use the vendor's agent or a collector that exports to the vendor ([CloudWatch agent](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html)).
- Do not expect it to read logs from FIFO pipes. It does not support them ([CloudWatch agent](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html)).

## Compared with
The vendor agents ([New Relic](lesson:agent-newrelic), [Datadog](lesson:agent-datadog)) ship to a platform outside AWS and need a path to it. The CloudWatch agent ships to an AWS service, so it has the extra option of interface endpoints ([CloudWatch interface endpoints](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-and-interface-VPC.html)). The [OpenTelemetry collector](lesson:agent-otel) can also export to CloudWatch, and is the form AWS uses for Fargate ([Container Insights with ADOT](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Container-Insights-EKS-otel.html)). [Fluent Bit](lesson:agent-fluent-bit) moves logs and can send them to CloudWatch Logs ([Fluent Bit CloudWatch output](https://docs.fluentbit.io/manual/pipeline/outputs/cloudwatch)). See [host agent, DaemonSet or sidecar](lesson:compare-observability-agents) for the comparison.

## Limits and quotas
- CloudWatch supports interface VPC endpoints in all AWS Regions ([CloudWatch interface endpoints](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-and-interface-VPC.html)).
- Metrics use the `com.amazonaws.<region>.monitoring` endpoint. Logs use the CloudWatch Logs endpoint `com.amazonaws.<region>.logs`, and traces use the X-Ray endpoint `com.amazonaws.<region>.xray`. Each signal has its own endpoint ([CloudWatch interface endpoints](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-and-interface-VPC.html)).
- The `monitoring` endpoint also serves the CloudWatch OTLP endpoint for metrics ([CloudWatch interface endpoints](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-and-interface-VPC.html)).
- Lambda Insights runs only on Lambda runtimes that use Amazon Linux 2 and Amazon Linux 2023 ([Lambda Insights](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Lambda-Insights.html)).
- Extensions share the function's CPU, memory and storage ([Lambda extensions](https://docs.aws.amazon.com/lambda/latest/dg/lambda-extensions.html)).

## Cost model
- In the classic model the agent's metrics are billed as custom metrics. In the curated OpenTelemetry model they are billed per gigabyte ingested ([CloudWatch agent](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html)).
- Telemetry that leaves through a NAT gateway is counted in the gateway's processed data ([NAT gateway pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html)). Interface endpoints are billed by the hour and by the data processed ([AWS PrivateLink pricing](https://aws.amazon.com/privatelink/pricing/)).
- For Lambda Insights you pay for the metrics and logs it creates, and for the execution time the extension uses, in 1 ms increments ([Lambda Insights](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Lambda-Insights.html)).
- The overhead and byte volumes in the playground are assumptions.

## Common mistakes
- Creating only the `logs` endpoint, or only `monitoring`. Metrics and logs have separate endpoints, so a private host with one of them still cannot ship the other, and the playground names the missing endpoint ([CloudWatch interface endpoints](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-and-interface-VPC.html)).
- Turning private DNS off on the endpoint. The agent calls the public service name, which then does not resolve to the endpoint ([CloudWatch interface endpoints](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-and-interface-VPC.html)).
- Drawing it on Fargate. It has no supported form there, so the playground refuses it ([Container Insights with ADOT](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Container-Insights-EKS-otel.html)).
- Forgetting the security group of the interface endpoint, which has to allow the host on port 443 ([AWS PrivateLink concepts](https://docs.aws.amazon.com/vpc/latest/privatelink/concepts.html)).

## Sources
- [Collect metrics, logs and traces with the CloudWatch agent](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html)
- [Install the CloudWatch agent on an EC2 instance](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/install-CloudWatch-Agent-on-EC2-Instance.html)
- [CloudWatch and interface VPC endpoints](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-and-interface-VPC.html)
- [Container Insights on EKS](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Container-Insights-setup-EKS-quickstart.html)
- [Container Insights with ADOT](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Container-Insights-EKS-otel.html)
- [Container Insights for Amazon ECS](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/deploy-container-insights-ECS.html)
- [Lambda Insights](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Lambda-Insights.html)
- [AWS Lambda extensions](https://docs.aws.amazon.com/lambda/latest/dg/lambda-extensions.html)
- [NAT gateway pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html)
- [AWS PrivateLink concepts](https://docs.aws.amazon.com/vpc/latest/privatelink/concepts.html)
