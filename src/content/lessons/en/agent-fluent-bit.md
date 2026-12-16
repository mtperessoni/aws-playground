---
id: agent-fluent-bit
title: Fluent Bit
kind: component
scope: subnet
summary: Fluent Bit is a small log router that reads logs where they are written and forwards them to CloudWatch Logs or a vendor, on EC2, in a DaemonSet, through FireLens, and never on Lambda.
related: [backend, agent-newrelic, agent-datadog, agent-cloudwatch, agent-otel, compare-observability-agents, nat-gateway, vpc-endpoint, ec2]
---
## What it is
Fluent Bit is an open source telemetry agent for logs, metrics and traces. Its documentation calls it a fast and lightweight agent, and logs are its core job: it reads them, parses them and routes them to a destination ([Fluent Bit manual](https://docs.fluentbit.io/manual/)).

It is not tied to a vendor. The same agent has output plugins for CloudWatch Logs, Datadog and New Relic, among others ([CloudWatch output](https://docs.fluentbit.io/manual/pipeline/outputs/cloudwatch), [Datadog output](https://docs.fluentbit.io/manual/pipeline/outputs/datadog), [New Relic output](https://docs.fluentbit.io/manual/pipeline/outputs/new-relic)).

## How it works
- On EC2 and in an Auto Scaling group it is installed on the instance from the Fluent Bit package and run as a service ([install on Linux](https://docs.fluentbit.io/manual/installation/downloads/linux)).
- On EKS with EC2 nodes it runs as a {{DaemonSet}}, so each node's container logs are read by the pod on that node ([install on Kubernetes](https://docs.fluentbit.io/manual/installation/downloads/kubernetes)).
- On EKS Fargate there is a built-in log router based on Fluent Bit. Amazon runs it for you; you only configure it, with a ConfigMap named `aws-logging` in the `aws-observability` namespace ([EKS Fargate logging](https://docs.aws.amazon.com/eks/latest/userguide/fargate-logging.html)).
- On ECS it runs as a {{sidecar}} container in the task, set up through FireLens. FireLens works with Fluentd and Fluent Bit, and is supported on Fargate and on EC2 for Linux ([FireLens for Amazon ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/using_firelens.html)).
- On Lambda there is no Fluent Bit form. AWS's list of managed extensions does not include it, and function logs reach CloudWatch Logs on their own ([AWS Lambda extension partners](https://docs.aws.amazon.com/lambda/latest/dg/extensions-api-partners.html)).
- It pushes logs to the destination, so the host needs network access to it. The EKS Fargate guide points to CloudWatch Logs interface endpoints for VPCs that restrict egress ([EKS Fargate logging](https://docs.aws.amazon.com/eks/latest/userguide/fargate-logging.html)).

Example: an ECS task on Fargate has an application container and a Fluent Bit container. The application writes to standard output, FireLens routes it to the Fluent Bit container, and an output plugin sends it to CloudWatch Logs through the VPC's NAT gateway or a `logs` endpoint.

## When to use
- Use it when you need to collect logs cheaply from many hosts or containers and send them to CloudWatch Logs or a vendor ([Fluent Bit manual](https://docs.fluentbit.io/manual/)).
- Use FireLens on ECS to route container logs without writing a log driver for each destination ([FireLens for Amazon ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/using_firelens.html)).
- Use the Fargate log router on EKS Fargate: there is no node to put a DaemonSet on ([EKS Fargate logging](https://docs.aws.amazon.com/eks/latest/userguide/fargate-logging.html)).

## When not to use
- Do not use it as your only observability agent if you want host metrics and traces with dashboards. A vendor agent or the OpenTelemetry collector covers more signals out of the box ([Fluent Bit manual](https://docs.fluentbit.io/manual/)).
- Do not draw it on Lambda. It has no form there, and the playground refuses it ([AWS Lambda extension partners](https://docs.aws.amazon.com/lambda/latest/dg/extensions-api-partners.html)).
- Do not send the Fargate log router to a destination it does not support. It validates the output plugins and accepts the CloudWatch, OpenSearch and Kinesis families ([EKS Fargate logging](https://docs.aws.amazon.com/eks/latest/userguide/fargate-logging.html)).

## Compared with
The [CloudWatch agent](lesson:agent-cloudwatch) collects metrics, logs and traces to CloudWatch only. Fluent Bit is lighter and routes logs to many destinations ([Fluent Bit manual](https://docs.fluentbit.io/manual/)). The vendor agents ([New Relic](lesson:agent-newrelic), [Datadog](lesson:agent-datadog)) bundle collection and shipping for one vendor. The [OpenTelemetry collector](lesson:agent-otel) handles all three signals in an open protocol ([OTLP specification](https://opentelemetry.io/docs/specs/otlp/)). See [host agent, DaemonSet or sidecar](lesson:compare-observability-agents).

## Limits and quotas
- The Fargate log router configuration cannot exceed 5300 characters ([EKS Fargate logging](https://docs.aws.amazon.com/eks/latest/userguide/fargate-logging.html)).
- AWS suggests planning up to 50 MB of memory for the Fargate log router, and up to 100 MB for very high log throughput ([EKS Fargate logging](https://docs.aws.amazon.com/eks/latest/userguide/fargate-logging.html)).
- On Fargate the router accepts the Filter, Output and Parser sections, and manages the Service and Input sections itself ([EKS Fargate logging](https://docs.aws.amazon.com/eks/latest/userguide/fargate-logging.html)).
- FireLens listens on port 24224, so the task's security group must not allow inbound traffic on that port ([FireLens for Amazon ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/using_firelens.html)).
- Fluent Bit collects metrics (Prometheus and OpenTelemetry compatible) and traces too, but logs are the signal the playground treats as its core ([Fluent Bit manual](https://docs.fluentbit.io/manual/)).

## Cost model
- The agent is open source. You pay for the compute and memory it uses on the host, and for what the destination charges ([Fluent Bit manual](https://docs.fluentbit.io/manual/)).
- Shipping the router's own process logs to CloudWatch adds log ingestion and storage costs ([EKS Fargate logging](https://docs.aws.amazon.com/eks/latest/userguide/fargate-logging.html)).
- Logs that leave through a NAT gateway are counted in its processed data, charged per gigabyte ([NAT gateway pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html)).
- The overhead and byte volumes in the playground are assumptions, except the Fargate memory plan above.

## Common mistakes
- Putting it on a Lambda function. There is no Fluent Bit form for Lambda, and the playground refuses the placement ([AWS Lambda extension partners](https://docs.aws.amazon.com/lambda/latest/dg/extensions-api-partners.html)).
- Running it as a DaemonSet on Fargate. Fargate does not run DaemonSets, so use the built-in router or a sidecar ([EKS Fargate considerations](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)).
- Sending logs from a private subnet with no route out and no `logs` endpoint. The playground warns that the agent cannot ship data and names the missing hop ([CloudWatch Logs interface endpoints](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/cloudwatch-logs-and-interface-VPC.html)).
- Opening FireLens' port to the network. Keep inbound traffic on port 24224 closed in the security group ([FireLens for Amazon ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/using_firelens.html)).

## Sources
- [Fluent Bit manual](https://docs.fluentbit.io/manual/)
- [Install Fluent Bit on Linux](https://docs.fluentbit.io/manual/installation/downloads/linux)
- [Install Fluent Bit on Kubernetes](https://docs.fluentbit.io/manual/installation/downloads/kubernetes)
- [Fluent Bit CloudWatch output](https://docs.fluentbit.io/manual/pipeline/outputs/cloudwatch)
- [Fluent Bit Datadog output](https://docs.fluentbit.io/manual/pipeline/outputs/datadog)
- [Fluent Bit New Relic output](https://docs.fluentbit.io/manual/pipeline/outputs/new-relic)
- [Amazon EKS Fargate logging](https://docs.aws.amazon.com/eks/latest/userguide/fargate-logging.html)
- [Fargate considerations for EKS](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)
- [Amazon ECS FireLens](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/using_firelens.html)
- [AWS Lambda extension partners](https://docs.aws.amazon.com/lambda/latest/dg/extensions-api-partners.html)
- [CloudWatch Logs interface VPC endpoints](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/cloudwatch-logs-and-interface-VPC.html)
- [NAT gateway pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html)
