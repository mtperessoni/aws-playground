# PRD-002 Network rules

> Load this when you work on the AWS networking rules: Region, AZ, VPC, subnets, route tables, internet and NAT gateways, security groups, VPC endpoints, peering, and the reachability trace.

status: in-review
owner: Matheus · approver: Matheus · reviewed: 2026-12-16 · vision: ../../vision.md · TRD: none yet (../../trds/TRD-002-rules-engine/README.md)

## Problem and evidence

Networking is where AWS designs most often break: a "private" instance that cannot reach anything, a public subnet with no route to the internet, a security group that silently drops traffic. A playground that lets these be drawn wrong teaches them wrong. Evidence: the owner's narration ("como é a comunicação dos componentes internos dentro da VPC com os externos?"); the rules come from the Amazon VPC User Guide, cited per row and checked by an independent review on 2026-12-16.

## Users and scenarios

| Who | Triggers or does | Gets |
|---|---|---|
| Learner | Builds a VPC with subnets, gateways and endpoints | Only what AWS accepts |
| Learner | Wires routes and security groups, then asks "can A reach B?" | Public or private derived from routes, and the path hop by hop with the hop that blocks it |

Journey: 1. Lay out the network 2. Wire routes and security groups, check reachability

## Goals and metrics

| Goal | Metric |
|---|---|
| The rules match AWS | 100 % of rules cite an AWS doc URL; every rule has a test for its allowed case and its refused or warned case |
| Learners understand reachability | The reachability trace names the blocking hop in 100 % of the rule-test scenarios |

## Non-goals

| Not doing | Why |
|---|---|
| Network ACLs in the skeleton | Security groups teach the stateful model first; NACLs are a `next` addition |
| IPv6, secondary CIDRs, Transit Gateway, VPN, Direct Connect | Out of the skeleton's web, data and messaging scope |
| Packet-level simulation | Reachability is decided by routes and rules; PRD-004 models load, not packets |

## Context map

| File | Journey step | Load when |
|---|---|---|
| 01-layout.md | Lay out the network | You work on VPCs, subnets, internet and NAT gateways, endpoints or peering |
| 02-wiring.md | Wire and check | You work on route tables, public or private subnets, security groups or the reachability trace |

## Open questions

| # | Question | REQ | Owner | Due | Adopted default |
|---|---|---|---|---|---|

## Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-12-16 | A rule AWS rejects blocks; a rule AWS allows but advises against warns | Vision principle 1: AWS is the referee |
| 2026-12-16 | Public or private is derived from routes, never a label the learner sets | That is how AWS defines it, and the most common misconception |
| 2026-12-16 | Reserved CIDR ranges refused, NAT gateway zonal and regional modes, S3 and DynamoDB interface endpoints allowed, security group egress checked | Independent fact-check against the VPC docs |

## Dependencies

- PRD-001 shows the refusals and warnings; PRD-003 adds service placement on top of this network.
