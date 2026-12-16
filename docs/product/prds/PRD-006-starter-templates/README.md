# PRD-006 Starter templates

> Load this when you work on the ready-made infrastructure examples: the template gallery, opening a template, its guided tour, its suggested load test and the path from one template to the next.

status: in-review
owner: Matheus · approver: Matheus · reviewed: 2026-12-16 · vision: ../../vision.md · TRD: none yet (../../trds/TRD-006-starter-templates/README.md)

## Problem and evidence

A learner who knows nothing about AWS does not know where to start on a blank canvas. Ready-made baselines give them a working design to read, run and change. Evidence: the owner's narration ("exemplos pré-prontos de infra para as pessoas que não sabem nada conseguirem ter uma baseline").

## Users and scenarios

| Who | Triggers or does | Gets |
|---|---|---|
| Beginner | Opens the playground for the first time | A gallery of templates next to "blank canvas" |
| Beginner | Opens a template | An editable copy, a guided tour and a suggested load test |

Journey: 1. Pick a template 2. Take the tour 3. Run its load test 4. Move to the next template

## Goals and metrics

| Goal | Metric |
|---|---|
| Beginners have a start | 5 templates at launch: single EC2 web server, HA web app (Route 53, ALB, ASG across 2 AZs, RDS Multi-AZ, ElastiCache, NAT per AZ), serverless API (API Gateway, Lambda, DynamoDB), static site (Route 53, CloudFront, S3), async worker (API, SQS, Lambda or ASG workers) |
| Templates are always valid | 100 % of templates pass every rule and complete their suggested load test in CI |
| Templates are used | ≥ 50 % of first sessions open a template (`assumed` target, measured once analytics exist) |

## Non-goals

| Not doing | Why |
|---|---|
| Learner-published templates | Needs accounts and moderation; later |
| Templates for container clusters or observability | Added with PRD-007 and PRD-009 in the `next` phase |

## Requirements

| ID | Requirement (EARS) | Acceptance check | Phase | Evidence |
|---|---|---|---|---|
| REQ-006.1 | When the learner opens the playground with no saved design, the playground shall show the template gallery and a "blank canvas" option. | e2e: fresh storage, assert gallery with 5 cards and blank option | skeleton | narration |
| REQ-006.2 | The playground shall show for each template its name, level (beginner or intermediate), a one-paragraph description and the components it uses. | e2e: each card shows the four fields | skeleton | assumed |
| REQ-006.3 | When the learner opens a template, the playground shall load an editable copy with zero hard-rule violations. | CI: load each template, assert violations panel empty | skeleton | narration |
| REQ-006.4 | When the learner starts a template's tour, the playground shall highlight its components one at a time in the order a request travels, each with one sentence on why it is there. | e2e: HA web tour visits Route 53 → ALB → ASG → ElastiCache → RDS | skeleton | assumed |
| REQ-006.5 | The playground shall ship each template with a suggested load profile and the expected outcome in words, and run it in one click. | e2e: single-EC2 suggested test ends with the EC2 reported as first failure | skeleton | assumed |
| REQ-006.6 | Where a template is the next step of another (single EC2 → HA web app), the playground shall show what changed between them and why. | e2e: "next step" on single EC2 lists added ALB, ASG, second AZ, RDS with reasons | skeleton | assumed |
| REQ-006.7 | The build shall fail when any template violates a rule or its suggested load test does not match its expected outcome. | CI job runs every template; a broken fixture fails it | skeleton | vision principle 1 |

## Open questions

| # | Question | REQ | Owner | Due | Adopted default |
|---|---|---|---|---|---|

## Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-12-16 | Five templates ordered as a learning path, single EC2 first | Shows the classic evolution the owner described: one EC2, then a load balancer |

## Dependencies

- PRD-001 (canvas), PRD-002 and PRD-003 (validity), PRD-004 (suggested load test), PRD-005 (tour links to lessons).
