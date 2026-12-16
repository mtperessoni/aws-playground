# PRD-004 Load simulation · 01 Run

> Load this when you build or change the load profile, the entry-point check, path enforcement, speed or playback. Read with ./README.md (non-goals, rows across steps, open questions).

Scenario: the learner opens the single-EC2 template, sets 1M req/s ramping over 60 s with 20 ms of CPU per request, and runs it.

| ID | Requirement (EARS) | Acceptance check | Phase | Evidence |
|---|---|---|---|---|
| REQ-004.1 | When the learner opens the load panel, the simulation shall let them set target req/s (1 to 10,000,000), shape (constant, ramp, spike) and duration. | e2e: set each field, assert it is stored in the run config | skeleton | narration |
| REQ-004.21 | When the learner opens the load panel, the simulation shall let them set the per-request work: read/write mix, payload size, CPU time, database queries and cache hit ratio. | e2e: set each field, assert it is stored in the run config | skeleton | narration |
| REQ-004.2 | If the design has no entry point reachable from the internet (Route 53, CloudFront, an internet-facing load balancer, API Gateway, or an instance with a public IP in a public subnet), then the simulation shall refuse to run and name what is missing. | unit: VPC with only private subnets refused with the reason | skeleton | PRD-002 REQ-002.5 |
| REQ-004.3 | While running, the simulation shall send traffic only along paths that PRD-002 and PRD-003 allow, and count a request that hits a blocked hop as an error with that hop named. | unit: SG blocks port 443, all requests fail with "security group" cause | skeleton | narration |
| REQ-004.10 | While a run plays, the simulation shall offer pause, resume, step and speed from 1× to 60×. | e2e: pause at 30 s, step, assert clock advances by one tick | skeleton | assumed |
