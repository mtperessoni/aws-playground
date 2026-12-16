---
id: agent-datadog
title: Datadog agent
kind: component
scope: subnet
summary: The Datadog Agent collects logs, metrics and traces where your code runs and ships them to the Datadog site you chose, over the internet or through PrivateLink where Datadog offers it.
related: [backend, agent-newrelic, agent-cloudwatch, agent-otel, agent-fluent-bit, compare-observability-agents, nat-gateway, vpc-endpoint, ec2, lambda]
---
## What it is
The Datadog Agent is software that runs next to your workload and sends its logs, metrics and traces to Datadog, an observability vendor with its own platform outside AWS ([Datadog Agent](https://docs.datadoghq.com/agent/)).

Your Datadog account lives on one Datadog site, such as US1, EU1 or AP1, and the Agent has to be pointed at that site ([Datadog sites](https://docs.datadoghq.com/getting_started/site/)). The site decides which hostnames the Agent calls and whether PrivateLink exists for you, so the playground asks for it.

## How it works
- On EC2 the Agent is installed on the instance as a service. In an Auto Scaling group it is installed on every instance ([Datadog Agent](https://docs.datadoghq.com/agent/)).
- On EKS with EC2 nodes the Agent is deployed to the cluster with the Helm chart or the Operator, one pod per node ([Datadog on Kubernetes](https://docs.datadoghq.com/containers/kubernetes/installation/)). Kubernetes calls that pattern a {{DaemonSet}} ([DaemonSet](https://kubernetes.io/docs/concepts/workloads/controllers/daemonset/)).
- On ECS with EC2 capacity the Agent is registered as a task definition and run with the DAEMON scheduling strategy, so each container instance gets one ([Datadog on Amazon ECS](https://docs.datadoghq.com/containers/amazon_ecs/)).
- On Fargate there are no instances, so the Agent is a {{sidecar}} in the pod or the task ([Datadog on ECS Fargate](https://docs.datadoghq.com/integrations/ecs_fargate/), [Datadog on EKS Fargate](https://docs.datadoghq.com/integrations/eks_fargate/)).
- On Lambda it is the Datadog {{Lambda extension}}. It gathers function logs through the Lambda Telemetry API, produces enhanced metrics, and unifies them with traces from the Datadog library in the function ([Datadog serverless](https://docs.datadoghq.com/serverless/aws_lambda/)).
- Everything goes out as HTTPS to Datadog intake hostnames, for example `metrics.agent.datadoghq.com` and `trace.agent.datadoghq.com` for the US1 site ([Datadog PrivateLink](https://docs.datadoghq.com/agent/guide/private-link/)).

Example: an ECS service on EC2 capacity runs one Datadog daemon task on each container instance. Each task reads the other containers on its host and sends to Datadog through the subnet's NAT gateway.

## When to use
- Use it when Datadog is your observability platform and you want one Agent for host, container and application telemetry ([Datadog Agent](https://docs.datadoghq.com/agent/)).
- Use the Lambda extension for functions, so telemetry does not depend on a log forwarder ([Datadog serverless](https://docs.datadoghq.com/serverless/aws_lambda/)).
- Use PrivateLink when hosts must not use the internet and your Datadog site offers it ([Datadog PrivateLink](https://docs.datadoghq.com/agent/guide/private-link/)).

## When not to use
- Do not plan on PrivateLink for a site that has none. Datadog lists it as unsupported for US3, US5, EU1 and the US1-FED site ([Datadog PrivateLink](https://docs.datadoghq.com/agent/guide/private-link/)).
- Do not run it as a DaemonSet on Fargate. Fargate does not run DaemonSets, so use a sidecar ([EKS Fargate considerations](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)).
- Do not use it when you want an exporter you can swap without touching hosts. The vendor-neutral [OpenTelemetry collector](lesson:agent-otel) is built for that ([what is OpenTelemetry](https://opentelemetry.io/docs/what-is-opentelemetry/)).

## Compared with
The [New Relic agent](lesson:agent-newrelic) is the same idea for another vendor. The [CloudWatch agent](lesson:agent-cloudwatch) sends to CloudWatch, which is AWS's own service, so it can use CloudWatch interface endpoints instead of vendor PrivateLink ([CloudWatch interface endpoints](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-and-interface-VPC.html)). [Fluent Bit](lesson:agent-fluent-bit) is a log router that can send to Datadog with an output plugin ([Fluent Bit Datadog output](https://docs.fluentbit.io/manual/pipeline/outputs/datadog)). The full comparison is in [host agent, DaemonSet or sidecar](lesson:compare-observability-agents).

## Limits and quotas
- Datadog has nine sites: US1, US3, US5, EU1, US1-FED, US2-FED, AP1, AP2 and UK1 ([Datadog sites](https://docs.datadoghq.com/getting_started/site/)).
- PrivateLink is offered for US1 (endpoint service in us-east-1), AP1 (ap-northeast-1), AP2 (ap-southeast-2) and UK1 (eu-west-2) ([Datadog PrivateLink](https://docs.datadoghq.com/agent/guide/private-link/)).
- Each telemetry type has its own hostname and endpoint service: metrics, traces, logs, the API, OTLP and others ([Datadog PrivateLink](https://docs.datadoghq.com/agent/guide/private-link/)).
- Agents older than v6.19 or v7.19 must send logs over HTTPS to use PrivateLink. The Lambda extension does not need that setting ([Datadog PrivateLink](https://docs.datadoghq.com/agent/guide/private-link/)).
- A Lambda extension shares the function's CPU, memory and storage ([Lambda extensions](https://docs.aws.amazon.com/lambda/latest/dg/lambda-extensions.html)).

## Cost model
- Telemetry that leaves through a NAT gateway is counted in the gateway's processed data, charged per gigabyte ([NAT gateway pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html)).
- An interface endpoint for PrivateLink is billed by the hour and by the data it processes ([AWS PrivateLink pricing](https://aws.amazon.com/privatelink/pricing/)).
- A Lambda extension is charged as execution time, in 1 ms increments. Partner pricing is on the partner's site ([Lambda extensions](https://docs.aws.amazon.com/lambda/latest/dg/lambda-extensions.html)).
- The overhead and the bytes the playground shows for this agent are assumptions.

## Common mistakes
- Choosing PrivateLink for a site that does not offer it. The playground warns and names the site ([Datadog PrivateLink](https://docs.datadoghq.com/agent/guide/private-link/)).
- Drawing the PrivateLink path in a Region other than the one holding the endpoint service. It needs a cross-Region link, and the playground warns ([Datadog PrivateLink](https://docs.datadoghq.com/agent/guide/private-link/)).
- Setting the agent to PrivateLink without an interface endpoint in the VPC. Nothing then receives its traffic ([AWS PrivateLink concepts](https://docs.aws.amazon.com/vpc/latest/privatelink/concepts.html)).
- Leaving a private instance without a route to a NAT gateway. The agent then cannot ship data, and the playground names the missing route ([NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)).
- Using a DaemonSet or an ECS daemon service on Fargate. Neither runs there, so the playground refuses them ([ECS service options](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_service-options.html)).

## Sources
- [Datadog Agent](https://docs.datadoghq.com/agent/)
- [Datadog sites](https://docs.datadoghq.com/getting_started/site/)
- [Datadog on Kubernetes](https://docs.datadoghq.com/containers/kubernetes/installation/)
- [Datadog on Amazon ECS](https://docs.datadoghq.com/containers/amazon_ecs/)
- [Datadog on ECS Fargate](https://docs.datadoghq.com/integrations/ecs_fargate/)
- [Datadog on EKS Fargate](https://docs.datadoghq.com/integrations/eks_fargate/)
- [Datadog serverless monitoring](https://docs.datadoghq.com/serverless/aws_lambda/)
- [Datadog PrivateLink for the Agent](https://docs.datadoghq.com/agent/guide/private-link/)
- [Fargate considerations for EKS](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)
- [Amazon ECS service options](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_service-options.html)
- [AWS Lambda extensions](https://docs.aws.amazon.com/lambda/latest/dg/lambda-extensions.html)
