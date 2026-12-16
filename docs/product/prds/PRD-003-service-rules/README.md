# PRD-003 Service rules

> Load this when you work on where compute, data, messaging and edge services may be placed and what they may connect to: EC2, Auto Scaling, ALB, NLB, RDS, ElastiCache, DynamoDB, S3, Lambda, API Gateway, SQS, CloudFront, Route 53.

status: in-review
owner: Matheus · approver: Matheus · reviewed: 2026-12-16 · vision: ../../vision.md · TRD: none yet (../../trds/TRD-002-rules-engine/README.md)

## Problem and evidence

Learners confuse which services live inside a VPC and which are regional or global, and which can talk to which: an S3 bucket "inside a subnet", an ALB in one AZ, a database exposed to the internet. The playground must refuse what AWS refuses and warn on what AWS discourages. Evidence: the owner's narration ("não pode existir componentes conectados com coisas que não fazem sentido"); rules from each service's AWS guide, cited per row.

## Users and scenarios

| Who | Triggers or does | Gets |
|---|---|---|
| Learner | Places a service on the canvas | It lands only in a scope AWS allows: subnet, VPC, Region or global |
| Learner | Connects two services | The edge exists only when AWS supports that integration |

Journey: 1. Place services inside the VPC 2. Place services outside the VPC 3. Connect services

## Goals and metrics

| Goal | Metric |
|---|---|
| Placement and connections match AWS | 100 % of rules cite an AWS doc URL; each rule has an allowed-case and refused-case test |
| No nonsense edge can exist | The connection matrix is default-deny: 100 % of service pairs not listed as allowed are refused in a generated test over all pairs |

## Non-goals

| Not doing | Why |
|---|---|
| Services beyond the skeleton list | One rules block per service, added on demand (vision) |
| IAM policies between services | Permission modelling is a later lesson; the skeleton models network and integration paths |
| Container services | PRD-007 owns EKS and ECS |

## Across steps

| ID | Requirement (EARS) | Acceptance check | Phase | Evidence |
|---|---|---|---|---|
| REQ-003.1 | The playground shall refuse any connection between two services that the connection matrix does not list as an AWS-supported integration, naming the pair and why. | generated test over every service pair: unlisted pairs refused | skeleton | narration |
| REQ-003.2 | The playground shall attach to every rule the URL of the AWS doc page it comes from, and show it with the explanation. | unit: every rule in the catalog has a docs.aws.amazon.com URL | skeleton | vision principle 1 |

## Context map

| File | Journey step | Load when |
|---|---|---|
| 01-in-vpc.md | Place services inside the VPC | You work on EC2, Auto Scaling, load balancers, RDS or ElastiCache placement |
| 02-outside-vpc.md | Place services outside the VPC | You work on regional or global services, or Lambda placement |
| 03-connectivity.md | Connect services | You work on which services may connect and through which path |

## Open questions

| # | Question | REQ | Owner | Due | Adopted default |
|---|---|---|---|---|---|

## Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-12-16 | The connection matrix is default-deny | A missing pair must fail safe, never draw a nonsense edge |
| 2026-12-16 | ALB subnet size, RDS public-access subnets, REST VPC link to ALB, API Gateway AWS service integrations, wider Route 53 alias and SQS producer lists | Independent fact-check against the service docs |

## Dependencies

- PRD-002: services sit on its network and its reachability trace decides whether traffic flows.
