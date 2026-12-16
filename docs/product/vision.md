# Vision — AWS Playground

> Load this when you need why the product exists, who it is for, or what it never is.

status: draft · owner: Matheus · reviewed: 2026-12-16

## Problem and users

Learning AWS architecture today means paying for a real account, or staying with theory and static diagrams that show neither the rules AWS enforces nor how a design behaves under load. AWS Playground is a visual, drag-and-drop simulator where developers and students build AWS infrastructure that obeys the real AWS rules, read how every component works, and fire realistic load at it to see what breaks, when and why. Nothing is ever created in a real account.

## Principles

1. **AWS is the referee.** A placement or connection AWS rejects is blocked; one AWS allows but its guidance advises against is a warning. Every rule and every capacity number cites an AWS doc page, or is labelled `assumed`.
2. **Every "no" teaches.** A blocked action names the rule, says why AWS works that way, and links to the lesson that explains it.
3. **Honest simulation.** Results come from a queueing model with sourced quotas; the playground shows its assumptions and never claims more precision than the model has.
4. **Visual first.** Boundaries (Region, AZ, VPC, subnet), traffic and failures are seen on the canvas, not read in a log. A design system defined before any screen keeps that language consistent.
5. **Nothing real.** No credentials, no API calls to AWS, no deploys; the Terraform export is text the learner takes away.

## Product non-goals

| Not doing | Why |
|---|---|
| Creating or deploying real resources, LocalStack included | The product is a simulation; a deploy costs money and needs credentials |
| A free-form diagram tool | A drawing that breaks AWS rules teaches the wrong thing |
| Every AWS service | About 22 services cover web, data and messaging; each new one is a rules block and a lesson |
| Other clouds in the first releases | AWS first; the rules model can grow later |
| Accounts, login and multi-user in the first releases | A local file is enough to learn; accounts are another product |
| Mobile layouts | Architecture drag-and-drop needs a desktop screen |

## PRD map

The design system is the first step of the Design stage (D0), approved before any screen is designed; it is not a PRD.

| PRD | Context | First release phase |
|---|---|---|
| PRD-001 Canvas builder | Drag, contain, connect, configure, save | skeleton |
| PRD-002 Network rules | VPC, subnets, routes, gateways, security groups, reachability | skeleton |
| PRD-003 Service rules | Placement and connectivity of compute, data, messaging and edge services | skeleton |
| PRD-004 Load simulation | Run realistic load and explain the first failure | skeleton |
| PRD-005 Component lessons | How each component works and how it compares | skeleton |
| PRD-006 Starter templates | Ready-made baselines for beginners | skeleton |
| PRD-007 Container clusters | EKS and ECS on the canvas and in the simulation | next |
| PRD-008 Workload editor | Forms for Kubernetes objects and ECS tasks | next |
| PRD-009 Observability agents | New Relic, Datadog, CloudWatch, OTel, Fluent Bit placement and data flow | next |
| PRD-010 Terraform export | Valid HCL from the drawing | later |
| planned: Guided challenges | Goals such as "hold 50k req/s under a cost cap" | later |
| planned: Failure injection | Lose an AZ, an instance or a dependency on purpose | later |
| planned: Cost estimate | Monthly cost of the drawing | later |
| planned: Multi-region and DR | Cross-region replication and failover | later |
