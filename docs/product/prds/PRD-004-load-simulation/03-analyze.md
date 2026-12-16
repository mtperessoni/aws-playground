# PRD-004 Load simulation · 03 Analyze

> Load this when you build or change the live overlay, the charts, the first-failure report, comparisons or the assumptions panel. Read with ./README.md (non-goals, rows across steps, open questions).

| ID | Requirement (EARS) | Acceptance check | Phase | Evidence |
|---|---|---|---|---|
| REQ-004.11 | While a run plays, the canvas shall color each node by state (healthy, warm above 70 %, saturated above 95 %, down) and animate each edge with its throughput. | e2e: golden single-EC2 run, assert the EC2 node reaches "saturated" | skeleton | narration: "que componentes caem" |
| REQ-004.12 | The simulation shall chart over time the req/s in and served, latency p50, p95 and p99, error rate split by cause (5xx, 429 throttle, timeout, blocked path), and utilization per component. | e2e: after a run, assert the four charts render with data | skeleton | narration |
| REQ-004.13 | When a run ends, the simulation shall report the first component to fail, the simulated time, the metric that crossed its limit and the cause in plain words, with a link to that component's lesson. | unit: golden single-EC2 run reports "EC2 CPU at 100 %, queue grew, requests timed out" with its time | skeleton | narration: "quando cai" |
| REQ-004.14 | When the learner compares two designs, the simulation shall run both with the same profile and seed and show their charts and first failures side by side. | e2e: compare single-EC2 and HA web templates, assert two reports | skeleton | narration: "e se tivesse um load balancer" |
| REQ-004.15 | The simulation shall show an assumptions panel listing every constant the run used, its value and its source URL or `assumed` label. | unit: every constant used by the golden run appears with a source | skeleton | vision principle 3 |
