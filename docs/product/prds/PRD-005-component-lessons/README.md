# PRD-005 Component lessons

> Load this when you work on the lesson for a component: what it is, how it works, when to use it, how it compares with alternatives, its limits, cost model and common mistakes.

status: in-review
owner: Matheus · approver: Matheus · reviewed: 2026-12-16 · vision: ../../vision.md · TRD: none yet (../../trds/TRD-005-component-lessons/README.md)

## Problem and evidence

Being able to drag a NAT gateway onto a canvas does not tell a learner what it does, why it costs money, or when a VPC endpoint is the better choice. The playground's goal is to teach, so every component needs a complete explanation one click away. Evidence: the owner's narration ("uma parte de lesson… qual a diferença dele para um outro"), stated as an important requirement.

## Users and scenarios

| Who | Triggers or does | Gets |
|---|---|---|
| Learner | Clicks the info action on a palette item or a node | The component's lesson |
| Learner | Hits a refused drop, edge or a failure report | The lesson section that explains it |
| Learner | Is unsure between two services | A side-by-side comparison |

Journey: 1. Open a lesson 2. Read or compare 3. Try it on the canvas

## Goals and metrics

| Goal | Metric |
|---|---|
| Every component is explained | 100 % of palette components have a lesson with every required section |
| Lessons are accurate | 100 % of numeric or behavioral claims cite an AWS doc URL; an independent review of each lesson leaves no factual error open |
| Lessons are used | ≥ 30 % of sessions open at least one lesson (`assumed` target, measured once analytics exist) |

## Non-goals

| Not doing | Why |
|---|---|
| Video lessons | Text, diagrams and the canvas teach faster to produce and to keep accurate |
| Quizzes and certification prep | Guided challenges are a planned later capability |
| Copying AWS documentation | Lessons explain in our words and link to AWS for depth |

## Requirements

| ID | Requirement (EARS) | Acceptance check | Phase | Evidence |
|---|---|---|---|---|
| REQ-005.1 | When the learner clicks the info action on a palette item or a canvas node, the playground shall open that component's lesson in a side panel without leaving the canvas. | e2e: click info on NAT gateway, assert the lesson panel shows "NAT gateway" and the canvas stays | skeleton | narration |
| REQ-005.2 | The playground shall give each lesson the sections What it is, How it works, When to use, When not to use, Compared with, Limits and quotas, Cost model, Common mistakes and Sources. | content test: every lesson file has the nine headings | skeleton | narration |
| REQ-005.3 | The playground shall cite an AWS doc URL for every number and every behavioral claim in a lesson. | content lint: a number or claim line without a link fails | skeleton | vision principle 1 |
| REQ-005.4 | The playground shall offer comparison lessons for ALB vs NLB vs API Gateway, RDS vs DynamoDB, NAT gateway vs VPC endpoint, EC2 vs Lambda, SQS vs a direct call, and CloudFront vs serving from the origin. | content test: the six comparison files exist with a decision table | skeleton | narration: "qual a diferença dele para um outro" |
| REQ-005.5 | The playground shall show in each lesson a small diagram of where the component sits (global, Region, VPC, AZ or subnet), drawn with the design system's visuals. | e2e: lesson for RDS shows a diagram with a DB subnet group across two AZs | skeleton | assumed |
| REQ-005.6 | When the playground refuses an action or reports a failure, it shall link to the lesson section that explains that rule or failure. | e2e: refused EC2-on-VPC drop links to the EC2 lesson's "Common mistakes" section | skeleton | vision principle 2 |
| REQ-005.7 | When the learner clicks "Try it" in a lesson, the playground shall open a new canvas holding a minimal valid example of that component. | e2e: "Try it" on ALB opens a canvas with zero violations containing an ALB across two AZs | skeleton | assumed |
| REQ-005.8 | The playground shall show a glossary tooltip for each AWS term in a lesson (for example CIDR, AZ, LCU, ENI). | e2e: hover "CIDR", assert definition tooltip | skeleton | assumed |
| REQ-005.9 | The playground shall store lesson text under i18n keys so a second language can be added without code changes. | unit: lesson renderer loads a stub pt-BR file and shows its text | skeleton | open question 1 |

## Open questions

| # | Question | REQ | Owner | Due | Adopted default |
|---|---|---|---|---|---|
| 1 | Lesson language: English first, pt-BR first, or both from the start? | REQ-005.9 | Matheus | before TRD-005 | English first with i18n keys ready for pt-BR |

## Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-12-16 | Lessons are their own PRD in the skeleton | The owner named them an important requirement; their bar is content accuracy, not rule correctness |

## Dependencies

- PRD-002 and PRD-003 name the rules each lesson explains; PRD-004 links failures to lessons; the design system draws the lesson diagrams.
