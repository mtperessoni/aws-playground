# PRD-009 Observability agents

> Load this when you work on placing observability agents (New Relic, Datadog, CloudWatch agent, OpenTelemetry Collector, Fluent Bit) on the infrastructure, their egress path, their telemetry flow, their overhead and their lessons.

status: in-review
owner: Matheus · approver: Matheus · reviewed: 2026-12-16 · vision: ../../vision.md · TRD: none yet (../../trds/TRD-009-observability-agents/README.md)

## Problem and evidence

Learners install a monitoring agent and never see where it runs, how it ships data out of a private subnet, or what it costs the host. Placing agents visually, with their data flow and their network needs, teaches observability as part of the architecture. Evidence: the owner's narration ("agentes de observabilidade… um agente do New Relic para coletar logs, ter uma explicação de como ele funciona"); visual and educational only.

## Users and scenarios

| Who | Triggers or does | Gets |
|---|---|---|
| Learner | Attaches an agent to compute | The agent shown where it runs (host, DaemonSet, sidecar, Lambda extension) |
| Learner | Runs the simulation | Telemetry flowing to the vendor, or a warning that it cannot get out |

Journey: 1. Attach an agent 2. Give it a path out 3. Watch telemetry flow

## Goals and metrics

| Goal | Metric |
|---|---|
| Placement matches how each agent is really deployed | 100 % of placement rules cite the vendor's or AWS's install docs |
| Learners see the egress need | The "agent cannot ship data" warning fires in 100 % of test designs whose agent host has no path to its backend |

## Non-goals

| Not doing | Why |
|---|---|
| Real telemetry, dashboards or queries | Visual and educational only (narration) |
| Vendor logos | Names only; avoids trademark use |
| Agent configuration files | The lesson explains them; the canvas models placement and flow |

## Requirements

| ID | Requirement (EARS) | Acceptance check | Phase | Evidence |
|---|---|---|---|---|
| REQ-009.1 | The palette shall offer an Observability category with New Relic, Datadog, CloudWatch, OpenTelemetry and Fluent Bit, each showing the agent form it takes per host (for example New Relic infrastructure agent on EC2, New Relic Lambda extension on Lambda). | e2e: category lists the five; attaching New Relic to Lambda shows "Lambda extension" | next | narration |
| REQ-009.2 | The playground shall accept an agent only on compute, in a mode that vendor supports there: installed on EC2 (all five); a DaemonSet on EKS EC2 nodes and a sidecar on EKS Fargate; a daemon on ECS EC2 and a sidecar on ECS Fargate; on Lambda only as the Datadog or New Relic Lambda extension, CloudWatch Lambda Insights or the ADOT layer, never Fluent Bit. | rule test: agent on S3 refused; DaemonSet on Fargate refused; Fluent Bit on Lambda refused | next | docs.aws.amazon.com/lambda/latest/dg/extensions-api-partners.html; docs.aws.amazon.com/eks/latest/userguide/fargate.html |
| REQ-009.3 | If an agent's host has no path to its backend (internet through NAT or IGW; the vendor's PrivateLink endpoint, only in the Regions and vendor sites that offer it; or CloudWatch through both the `monitoring` and `logs` interface endpoints), then the playground shall warn that the agent cannot ship data and name the missing hop. | rule test: New Relic agent on a private EC2 without NAT warned; Datadog PrivateLink in an unsupported site warned; CloudWatch agent with only the `logs` endpoint warned | next | docs.datadoghq.com/agent/guide/private-link/; docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-and-interface-VPC.html |
| REQ-009.4 | While a run plays, the canvas shall draw the agent's telemetry flow (logs, metrics, traces) from the host to a backend node outside AWS, or to CloudWatch. | e2e: run with Datadog Agent, assert a telemetry edge to "Datadog" animates | next | narration |
| REQ-009.5 | The simulation shall add each agent's CPU and memory overhead to its host and its telemetry bytes to the NAT gateway's processed data. | unit: host CPU rises by the agent's `assumed` overhead; NAT bytes rise | next | assumed |
| REQ-009.6 | The playground shall show for each agent which signals it collects (logs, metrics, traces) in its current mode. | e2e: Fluent Bit shows logs only | next | docs.fluentbit.io/manual/ |
| REQ-009.7 | The playground shall give each agent a lesson under PRD-005's sections, including how it differs from the others (host agent vs DaemonSet vs sidecar, push vs pull, vendor vs open standard). | content test: five lessons with the nine headings and a comparison | next | narration: "ter uma explicação de como ele funciona" |

## Open questions

| # | Question | REQ | Owner | Due | Adopted default |
|---|---|---|---|---|---|
| 1 | Is this agent list the right one? | REQ-009.1 | Matheus | before TRD-009 | New Relic, Datadog, CloudWatch agent, OpenTelemetry Collector, Fluent Bit |

## Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-12-16 | Agent modes per host and vendor PrivateLink availability encoded per vendor | Independent fact-check: CloudWatch agent is not a Lambda extension, no DaemonSets on Fargate, PrivateLink is Region- and site-limited |
| 2026-12-16 | Observability is its own PRD | Owner asked for one PRD per functionality to run work in parallel |

## Dependencies

- PRD-002 (egress paths), PRD-004 (overhead in the simulation), PRD-005 (lessons), PRD-007 (DaemonSet and sidecar modes).
