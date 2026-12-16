# PRD-004 Load simulation

> Load this when you work on firing load at a design: the load profile, the capacity and queueing model, quotas and throttling, auto scaling, the live overlay, the charts and the first-failure report.

status: in-review
owner: Matheus · approver: Matheus · reviewed: 2026-12-16 · vision: ../../vision.md · TRD: none yet (../../trds/TRD-004-load-simulation/README.md)

## Problem and evidence

A learner cannot feel why a single EC2 instance falls over at a million requests per second, or why adding a load balancer moves the bottleneck to the database, without running load, and real load tests need a real account and real money. Evidence: the owner's narration ("simular um milhão de requisições numa infra que é só um EC2… e se tivesse um load balancer"); the capacity and quota numbers come from AWS docs cited per row.

## Users and scenarios

| Who | Triggers or does | Gets |
|---|---|---|
| Learner | Sets a load profile and runs it | Latency, errors and saturation per component over time |
| Learner | Compares two designs under the same load | Which one holds and where each breaks first |

Journey: 1. Run (profile, entry point, playback) 2. Model (capacity, queueing, quotas, scaling, health) 3. Analyze (overlay, charts, first failure, comparison)

## Goals and metrics

| Goal | Metric |
|---|---|
| The model agrees with queueing theory | For M/M/c scenarios at utilization ≤ 0.9, simulated mean latency and queue length are within 5 % of the analytic values (Erlang C, Little's law) |
| Every number is traceable | 100 % of capacity, quota and timing constants carry an AWS doc URL or an `assumed` label shown to the learner |
| Golden scenarios hold | The golden set passes on every build, for example: one t3.micro at 1M req/s saturates CPU as soon as arrivals pass its service rate, its queue grows and requests time out at the client timeout; ALB + ASG + RDS under the same load moves the first failure to RDS connections; API Gateway + Lambda at 1M req/s serves at most 10,000 req/s and throttles the rest |
| Fast enough to play with | 10 simulated minutes at 1M req/s finish in ≤ 10 s of wall time on the reference laptop, measured by a timed perf test of the golden 1M scenario (`assumed` target) |

## Non-goals

| Not doing | Why |
|---|---|
| Running load against real AWS or LocalStack | Vision: nothing real |
| Packet-level or per-request tracing at high rates | A flow and queueing model gives the same saturation picture at a fraction of the cost; per-request detail is sampled |
| Cost of the run | Cost estimate is a planned later capability |
| Deliberate failure injection (kill an AZ) | Planned later capability; this PRD covers failure caused by load |

## Across steps

| ID | Requirement (EARS) | Acceptance check | Phase | Evidence |
|---|---|---|---|---|
| REQ-004.16 | When the same design, load profile and seed are run twice, the simulation shall produce identical results. | unit: two runs, deep-equal metric series | skeleton | assumed |

## Context map

| File | Journey step | Load when |
|---|---|---|
| 01-run.md | Run | You work on the load profile, the entry-point check, path enforcement, speed or playback |
| 02-model.md | Model | You work on capacity, queueing, timeouts, quotas, auto scaling or health checks |
| 03-analyze.md | Analyze | You work on the overlay, charts, the first-failure report, comparisons or the assumptions panel |

## Open questions

| # | Question | REQ | Owner | Due | Adopted default |
|---|---|---|---|---|---|
| 1 | Which laptop is the reference for the speed target? | goal "Fast enough to play with" | Matheus | before TRD-004 | The owner's development machine |

## Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-12-16 | Realism is proved by queueing theory agreement, sourced constants and golden scenarios | Owner accepted sheet v1; real load runs contradict "nothing real" |
| 2026-12-16 | T3 unlimited by default, Lambda 10 req/s per concurrency cap, ASG serves after the first health check (warm-up only affects metrics), ALB fails open, per-entry timeouts | Independent fact-check against the AWS docs |
| 2026-12-16 | The PRD sits at the 20-REQ cap; a new quota or model behavior splits it before it is added | product-docs §1 cap |
| 2026-12-16 | The speed target is a goal measured by a perf test, not a REQ row (REQ-004.9 dropped before approval) | Keeps the PRD at the cap after the per-request work row was split out |

## Risks and assumptions

- AWS publishes no fixed request capacity for ALB, EC2 or ElastiCache; those models are `assumed` from published instance specs and per-request work the learner sets, and the assumptions panel says so.

## Dependencies

- PRD-002 decides which paths traffic may take; PRD-003 decides which integrations exist; PRD-005 holds the lessons the first-failure report links to.
