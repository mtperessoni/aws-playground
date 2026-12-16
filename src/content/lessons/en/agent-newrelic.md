---
id: agent-newrelic
title: New Relic agent
kind: component
scope: subnet
summary: New Relic's agent runs where your code runs, in a different form on each kind of compute, and ships logs, metrics and traces out to New Relic.
related: [backend, agent-datadog, agent-cloudwatch, agent-otel, agent-fluent-bit, compare-observability-agents, nat-gateway, vpc-endpoint, ec2, lambda]
---
## What it is
New Relic is an observability vendor: its platform stores and charts your telemetry, and its agents collect that telemetry where the code runs. On an EC2 instance the collector is the infrastructure agent, a package you install on the host ([install the infrastructure agent on Linux](https://docs.newrelic.com/docs/infrastructure/install-infrastructure-agent/linux-installation/install-infrastructure-monitoring-agent-linux/)).

The agent does not sit inside the vendor's cloud. It runs on your compute and pushes data out to a [vendor backend](lesson:backend), so the question that matters in AWS is how that data leaves the VPC.

## How it works
- On EC2 and in an Auto Scaling group the agent is installed on every instance as a service. Each instance ships on its own ([install the infrastructure agent on Linux](https://docs.newrelic.com/docs/infrastructure/install-infrastructure-agent/linux-installation/install-infrastructure-monitoring-agent-linux/)).
- On EKS running on EC2 nodes the Kubernetes integration runs the agent on every node, which Kubernetes calls a {{DaemonSet}}, one pod per node ([Kubernetes integration](https://docs.newrelic.com/docs/kubernetes-pixie/kubernetes-integration/installation/kubernetes-integration-install-configure/)).
- On Fargate there are no nodes of yours, so the agent is deployed as a {{sidecar}} in every task to monitor ([ECS integration](https://docs.newrelic.com/docs/infrastructure/elastic-container-service-integration/installation/install-ecs-integration/)). On ECS with EC2 capacity it runs as one daemon task per container instance ([ECS integration](https://docs.newrelic.com/docs/infrastructure/elastic-container-service-integration/installation/install-ecs-integration/)).
- On Lambda it is a {{Lambda extension}}: a layer that runs next to the function, collects, enhances and transports the telemetry ([AWS Lambda extension partners](https://docs.aws.amazon.com/lambda/latest/dg/extensions-api-partners.html)).
- The data goes out over HTTPS on port 443 to New Relic's ingest hostnames, such as `infra-api.newrelic.com` for the infrastructure agent in the US data center, and every domain requires TLS 1.2 or later ([New Relic network traffic](https://docs.newrelic.com/docs/new-relic-solutions/get-started/networks/)).
- Traces do not come from the infrastructure agent. They come from an APM agent inside the application, or from the Lambda extension ([serverless monitoring](https://docs.newrelic.com/docs/serverless-function-monitoring/aws-lambda-monitoring/get-started/monitoring-aws-lambda-serverless-monitoring/)).

Example: a web server in a private subnet runs the infrastructure agent. Its route table sends `0.0.0.0/0` to a [NAT gateway](lesson:nat-gateway), so the agent's HTTPS connections to New Relic leave through the gateway and the server stays unreachable from the internet.

## When to use
- Use it when your team already runs New Relic and wants one place for host, container, function and application telemetry ([New Relic network traffic](https://docs.newrelic.com/docs/new-relic-solutions/get-started/networks/)).
- Use the Lambda extension when you want function telemetry without changing the function's code ([AWS Lambda extension partners](https://docs.aws.amazon.com/lambda/latest/dg/extensions-api-partners.html)).
- Use PrivateLink when the hosts have no route to the internet by design and the traffic has to stay on the AWS network ([New Relic PrivateLink](https://docs.newrelic.com/docs/data-apis/custom-data/aws-privatelink/)).

## When not to use
- Do not pick it just for AWS service metrics. CloudWatch already holds them, and the [CloudWatch agent](lesson:agent-cloudwatch) adds the host-level view for the cost of a package ([CloudWatch agent](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html)).
- Do not use it where you need to switch vendors without touching the hosts. A vendor-neutral [OpenTelemetry collector](lesson:agent-otel) keeps the exporter in configuration ([what is OpenTelemetry](https://opentelemetry.io/docs/what-is-opentelemetry/)).
- Do not draw it on Fargate as a DaemonSet. Fargate does not run DaemonSets, so the agent is a sidecar there ([EKS Fargate considerations](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)).

## Compared with
The [Datadog agent](lesson:agent-datadog) fills the same role for another vendor, and the [CloudWatch agent](lesson:agent-cloudwatch) ships to AWS's own service instead of leaving AWS ([CloudWatch agent](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html)). The [OpenTelemetry collector](lesson:agent-otel) is vendor-neutral and can export to New Relic over OTLP ([OTLP specification](https://opentelemetry.io/docs/specs/otlp/)). [Fluent Bit](lesson:agent-fluent-bit) moves logs, and can send them to New Relic with an output plugin ([Fluent Bit New Relic output](https://docs.fluentbit.io/manual/pipeline/outputs/new-relic)). See [host agent, DaemonSet or sidecar](lesson:compare-observability-agents) for the full comparison.

## Limits and quotas
- New Relic offers PrivateLink endpoint services in us-east-1, us-east-2 and us-west-2 for the US data center, in eu-central-1 for the EU data center, and in ap-northeast-1 for the JP data center ([New Relic PrivateLink](https://docs.newrelic.com/docs/data-apis/custom-data/aws-privatelink/)).
- An endpoint service exists only in the Region where it was created. Another Region reaches it through VPC peering or cross-Region connectivity ([New Relic PrivateLink](https://docs.newrelic.com/docs/data-apis/custom-data/aws-privatelink/)).
- PrivateLink carries ingest traffic. It cannot be used for NerdGraph or other non-ingest APIs ([New Relic PrivateLink](https://docs.newrelic.com/docs/data-apis/custom-data/aws-privatelink/)).
- Some hostnames, such as `identity-api.newrelic.com`, are exposed only in the us-east-2 Region ([New Relic PrivateLink](https://docs.newrelic.com/docs/data-apis/custom-data/aws-privatelink/)).
- Extensions share the function's CPU, memory and storage, and each one must finish initializing before the function runs ([Lambda extensions](https://docs.aws.amazon.com/lambda/latest/dg/lambda-extensions.html)).

## Cost model
- PrivateLink traffic requires the Data Plus option. Without it, New Relic rejects the data with a 402 error ([New Relic PrivateLink](https://docs.newrelic.com/docs/data-apis/custom-data/aws-privatelink/)).
- With cross-Region connectivity or VPC peering you pay data transfer between Regions ([New Relic PrivateLink](https://docs.newrelic.com/docs/data-apis/custom-data/aws-privatelink/)).
- Telemetry that leaves through a NAT gateway is counted in the gateway's processed data, which is charged per gigabyte ([NAT gateway pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html)).
- A Lambda extension is charged as function execution time, in 1 ms increments ([Lambda extensions](https://docs.aws.amazon.com/lambda/latest/dg/lambda-extensions.html)). Partner pricing is on the partner's own site ([Lambda extensions](https://docs.aws.amazon.com/lambda/latest/dg/lambda-extensions.html)).
- The playground's CPU, memory and bytes for this agent are assumptions, shown as such.

## Common mistakes
- Putting the agent on a private instance with no route out. The playground warns that the agent cannot ship data and names the missing hop, usually the route to a NAT gateway ([NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)).
- Choosing PrivateLink in a Region where New Relic has no endpoint service. The playground warns that a cross-Region link is needed ([New Relic PrivateLink](https://docs.newrelic.com/docs/data-apis/custom-data/aws-privatelink/)).
- Expecting traces from the infrastructure agent. Add an APM agent to the application, or use the Lambda extension ([serverless monitoring](https://docs.newrelic.com/docs/serverless-function-monitoring/aws-lambda-monitoring/get-started/monitoring-aws-lambda-serverless-monitoring/)).
- Attaching the agent to a bucket or a queue. These services give you no host, so the playground refuses it ([CloudWatch agent](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html)).
- Running two copies on one host. Both collect the same signals and you ship, and pay for, the data twice ([New Relic network traffic](https://docs.newrelic.com/docs/new-relic-solutions/get-started/networks/)).

## Sources
- [Install the infrastructure agent on Linux](https://docs.newrelic.com/docs/infrastructure/install-infrastructure-agent/linux-installation/install-infrastructure-monitoring-agent-linux/)
- [Kubernetes integration](https://docs.newrelic.com/docs/kubernetes-pixie/kubernetes-integration/installation/kubernetes-integration-install-configure/)
- [ECS integration](https://docs.newrelic.com/docs/infrastructure/elastic-container-service-integration/installation/install-ecs-integration/)
- [Serverless monitoring for AWS Lambda](https://docs.newrelic.com/docs/serverless-function-monitoring/aws-lambda-monitoring/get-started/monitoring-aws-lambda-serverless-monitoring/)
- [New Relic network traffic](https://docs.newrelic.com/docs/new-relic-solutions/get-started/networks/)
- [AWS PrivateLink with New Relic](https://docs.newrelic.com/docs/data-apis/custom-data/aws-privatelink/)
- [AWS Lambda extensions](https://docs.aws.amazon.com/lambda/latest/dg/lambda-extensions.html)
- [AWS Lambda extension partners](https://docs.aws.amazon.com/lambda/latest/dg/extensions-api-partners.html)
- [Fargate considerations for EKS](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)
- [NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)
