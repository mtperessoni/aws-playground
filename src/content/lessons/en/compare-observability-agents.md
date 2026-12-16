---
id: compare-observability-agents
title: Host agent, DaemonSet or sidecar
kind: comparison
summary: Compare the three ways an observability agent runs on AWS compute, how telemetry is pushed or pulled, and whether to choose a vendor agent or an open standard.
related: [agent-newrelic, agent-datadog, agent-cloudwatch, agent-otel, agent-fluent-bit, backend, nat-gateway, vpc-endpoint, ec2, lambda]
---
## Summary

An observability agent has to run somewhere near the workload and push what it collects out to a backend, so its form follows the compute: a process installed on an EC2 instance, one pod per node as a {{DaemonSet}} on EKS with EC2 nodes, or a {{sidecar}} container where there are no nodes of yours, which is Fargate ([DaemonSet](https://kubernetes.io/docs/concepts/workloads/controllers/daemonset/), [EKS Fargate considerations](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)). On Lambda the form is a {{Lambda extension}} or a layer ([AWS Lambda extension partners](https://docs.aws.amazon.com/lambda/latest/dg/extensions-api-partners.html)). Whatever the form, each installation opens its own outbound connection, so every host needs a path to the backend: a NAT or internet gateway, or an interface endpoint ([CloudWatch interface endpoints](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-and-interface-VPC.html)).

Pick the form your compute allows, then pick a vendor agent for a bundled product or the OpenTelemetry collector to keep the exporter in configuration ([what is OpenTelemetry](https://opentelemetry.io/docs/what-is-opentelemetry/)).

## Decision table

| Criterion | [Host agent](https://docs.datadoghq.com/agent/) | [DaemonSet](https://kubernetes.io/docs/concepts/workloads/controllers/daemonset/) | [Sidecar](https://kubernetes.io/docs/concepts/workloads/pods/sidecar-containers/) |
|---|---|---|---|
| Where it runs | Installed on the instance, as a service ([Datadog Agent](https://docs.datadoghq.com/agent/)) | One pod on each node of an EKS cluster on EC2 ([DaemonSet](https://kubernetes.io/docs/concepts/workloads/controllers/daemonset/)) | A container next to the application in the same pod or task ([sidecar containers](https://kubernetes.io/docs/concepts/workloads/pods/sidecar-containers/)) |
| Compute that fits | EC2 and Auto Scaling groups ([CloudWatch agent](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html)) | EKS on EC2 nodes, and ECS on EC2 as a daemon service ([Datadog on Amazon ECS](https://docs.datadoghq.com/containers/amazon_ecs/)) | Fargate on EKS and ECS, where DaemonSets and the DAEMON strategy do not run ([ECS service options](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_service-options.html)) |
| Copies | One per instance ([Datadog Agent](https://docs.datadoghq.com/agent/)) | One per node, shared by all pods on it ([DaemonSet](https://kubernetes.io/docs/concepts/workloads/controllers/daemonset/)) | One per pod or task, so more copies as you scale ([EKS Fargate considerations](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)) |
| What it can see | The instance, its processes and its log files ([CloudWatch agent](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html)) | The node and every container on it ([Datadog on Kubernetes](https://docs.datadoghq.com/containers/kubernetes/installation/)) | Its own pod or task, not a node, because each Fargate pod has its own compute ([EKS Fargate considerations](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)) |
| Network egress | Each instance needs a route out ([NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)) | Each node ships, so a node group in a private subnet needs the route ([NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)) | Each pod ships and Fargate pods run only in private subnets, so a NAT gateway or endpoint is needed ([EKS Fargate considerations](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)) |
| Overhead | A process on the host: some CPU and memory ([Datadog Agent](https://docs.datadoghq.com/agent/)) | A pod on each node, and one per node however many pods run there ([DaemonSet](https://kubernetes.io/docs/concepts/workloads/controllers/daemonset/)) | Memory in every pod: the Fargate log router alone needs a plan for up to 50 MB ([EKS Fargate logging](https://docs.aws.amazon.com/eks/latest/userguide/fargate-logging.html)) |

## Choose a host agent when

- The workload runs on EC2 or in an Auto Scaling group, where you control the instance and can install a package ([CloudWatch agent](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html)).
- You want one agent to see the whole instance: metrics, logs and, with instrumentation, traces ([Datadog Agent](https://docs.datadoghq.com/agent/)).
- Remember that every instance of an Auto Scaling group ships on its own, so the NAT data grows with the fleet ([NAT gateway pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html)).

## Choose a DaemonSet when

- The cluster runs on EC2 nodes and you want one agent per node rather than one per pod ([DaemonSet](https://kubernetes.io/docs/concepts/workloads/controllers/daemonset/)).
- You also run ECS on EC2 and want one task per container instance, which the daemon scheduling strategy gives you ([Datadog on Amazon ECS](https://docs.datadoghq.com/containers/amazon_ecs/)).
- Do not choose it on Fargate. EKS Fargate does not run DaemonSets, and ECS Fargate does not support the DAEMON scheduling strategy ([EKS Fargate considerations](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html), [ECS service options](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_service-options.html)).

## Choose a sidecar when

- The pods or tasks run on Fargate, where AWS tells you to run a daemon as a sidecar container in your pods ([EKS Fargate considerations](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)).
- The agent must be configured per workload, for example FireLens routing one task's logs ([FireLens for Amazon ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/using_firelens.html)).
- On Lambda the equivalent is the extension or layer: an external extension runs as its own process in the execution environment and shares the function's CPU and memory ([Lambda extensions](https://docs.aws.amazon.com/lambda/latest/dg/lambda-extensions.html)).

## Choose push when

- The application can send its own telemetry: an OpenTelemetry SDK sends {{OTLP}} to a local collector, which forwards it to one or more backends ([agent deployment](https://opentelemetry.io/docs/collector/deploy/agent/)).
- Every agent in this lesson opens connections outward to its backend, so the vendor never needs a way into your subnet ([New Relic network traffic](https://docs.newrelic.com/docs/new-relic-solutions/get-started/networks/)).

## Choose pull when

- The agent can read what is already there: it tails log files on the host or the node, as Fluent Bit does ([Fluent Bit manual](https://docs.fluentbit.io/manual/)).
- You do not want to change the application. The CloudWatch agent collects from the instance itself, with no code change ([CloudWatch agent](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html)).

## Choose a vendor agent when

- You use one vendor and want its agent, its dashboards and its support to line up ([New Relic Lambda extension](https://docs.newrelic.com/docs/serverless-function-monitoring/aws-lambda-monitoring/get-started/monitoring-aws-lambda-serverless-monitoring/), [Datadog serverless](https://docs.datadoghq.com/serverless/aws_lambda/)).
- You need the vendor's extension on Lambda, where only the extensions and layers that exist can be used ([AWS Lambda extension partners](https://docs.aws.amazon.com/lambda/latest/dg/extensions-api-partners.html)).
- Check the network first: PrivateLink exists only for some Datadog sites and in some Regions of each vendor ([Datadog PrivateLink](https://docs.datadoghq.com/agent/guide/private-link/), [New Relic PrivateLink](https://docs.newrelic.com/docs/data-apis/custom-data/aws-privatelink/)).

## Choose an open standard when

- You want to change or add a backend without touching the applications. The {{OpenTelemetry}} collector exports to many backends from its configuration ([what is OpenTelemetry](https://opentelemetry.io/docs/what-is-opentelemetry/)).
- You send to CloudWatch and want one collector for all three signals; remember that metrics, logs and traces each use a different interface endpoint ([CloudWatch interface endpoints](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-and-interface-VPC.html)).
- Fluent Bit is the open choice when logs are the job and you want a small agent ([Fluent Bit manual](https://docs.fluentbit.io/manual/)).

## Sources

- [Datadog Agent](https://docs.datadoghq.com/agent/)
- [Datadog on Kubernetes](https://docs.datadoghq.com/containers/kubernetes/installation/)
- [Datadog on Amazon ECS](https://docs.datadoghq.com/containers/amazon_ecs/)
- [Datadog serverless monitoring](https://docs.datadoghq.com/serverless/aws_lambda/)
- [Datadog PrivateLink for the Agent](https://docs.datadoghq.com/agent/guide/private-link/)
- [New Relic network traffic](https://docs.newrelic.com/docs/new-relic-solutions/get-started/networks/)
- [New Relic serverless monitoring](https://docs.newrelic.com/docs/serverless-function-monitoring/aws-lambda-monitoring/get-started/monitoring-aws-lambda-serverless-monitoring/)
- [AWS PrivateLink with New Relic](https://docs.newrelic.com/docs/data-apis/custom-data/aws-privatelink/)
- [Collect metrics, logs and traces with the CloudWatch agent](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html)
- [CloudWatch and interface VPC endpoints](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-and-interface-VPC.html)
- [Fargate considerations for EKS](https://docs.aws.amazon.com/eks/latest/userguide/fargate.html)
- [Amazon EKS Fargate logging](https://docs.aws.amazon.com/eks/latest/userguide/fargate-logging.html)
- [Amazon ECS service options](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_service-options.html)
- [Amazon ECS FireLens](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/using_firelens.html)
- [AWS Lambda extensions](https://docs.aws.amazon.com/lambda/latest/dg/lambda-extensions.html)
- [AWS Lambda extension partners](https://docs.aws.amazon.com/lambda/latest/dg/extensions-api-partners.html)
- [NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)
- [NAT gateway pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html)
- [Kubernetes DaemonSet](https://kubernetes.io/docs/concepts/workloads/controllers/daemonset/)
- [Kubernetes sidecar containers](https://kubernetes.io/docs/concepts/workloads/pods/sidecar-containers/)
- [What is OpenTelemetry](https://opentelemetry.io/docs/what-is-opentelemetry/)
- [OpenTelemetry collector agent pattern](https://opentelemetry.io/docs/collector/deploy/agent/)
- [Fluent Bit manual](https://docs.fluentbit.io/manual/)
