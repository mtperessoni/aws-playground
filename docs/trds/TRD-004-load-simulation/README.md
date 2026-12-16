# TRD-004 Load simulation engine

> Load this when you wire a component to the simulation, change a model's equations, or build the load panel, the overlay or the charts on top of the engine.

status: draft · owner: Matheus · reviewed: 2026-12-16 · PRD: `../../product/prds/PRD-004-load-simulation/README.md` · decision: `../../adr/0006-simulation-engine.md`

Scope of this round: the engine (`src/core/sim/**`), the `clients` component (`src/modules/clients/**`) and the reusable model kinds, proven by golden scenarios on test-local fake components. The panels (load form, charts, overlay painting) and the wiring of the real AWS components come later and use the API below.

## 1. What was built

| Part | Where | Does |
|---|---|---|
| Public API | `core/sim/index.ts` | `runSimulation`, `checkRunnable`, `analyze`, `compareResults`, `describeNode`, `PlaybackController`, `createSimClient`, the profile schema, the model registry |
| Engine | `engine.ts` | Plans the graph, steps it tick by tick, routes flow, computes end-to-end outcomes |
| Queueing maths | `math/queue.ts`, `math/fluidQueue.ts` | Erlang B/C, M/M/c, M/M/c/K, the flow queue with backlog and timeouts |
| Model kinds | `kinds/*` | Server pool, auto scaling group, load balancer, token-bucket gateway, Lambda, database, partitioned store, cache, queue, CDN, pass-through, source |
| Sources of numbers | `constants.ts` | `cite` / `assume`, instance and database specs, the doc URLs |
| Worker | `worker.ts`, `client.ts`, `run.ts` | `createSimClient()` runs the engine in a Web Worker through comlink, in-thread under Vitest |
| Discovery | `discover.ts` | `src/modules/*/sim.ts` default export `SimModel[]`; the worker also registers the network module's reachability |

## 2. Public API

```ts
import { runSimulation, checkRunnable, analyze, compareResults, PlaybackController,
         createSimClient, describeNode, getLoadProfile, withLoadProfile } from '@/core/sim'

checkRunnable(design): { ok, problems[] }                 // REQ-004.2
runSimulation(design, profile?, { seed, tickMs, noise }) // SimulationResult; throws SimulationRefused
analyze(result): AnalysisReport                           // first failure, per-node peaks, totals, assumptions
compareResults(a, b): Comparison                          // REQ-004.14
describeNode(design, nodeId): NodeModelInfo               // hover: constants with sources (REQ-004.4)
new PlaybackController(result)                            // REQ-004.10: play/pause/resume/step/seek/setSpeed(1..60)/advance(wallMs)
createSimClient(): { run, check, mode }                   // worker or in-thread
```

- The load profile (`LoadProfileSchema`: shape `constant | ramp | spike`, `targetRps` 1 to 10,000,000, `durationS`, `rampS`, `spike`, and `work`: `readRatio`, `payloadKB`, `cpuMs`, `dbQueries`, `dbQueryMs`, `cacheHitRatio`) is stored in `design.extensions.simulation.profile` (`withLoadProfile` / `getLoadProfile`). With no profile argument `runSimulation` uses the stored one.
- `SimulationResult` is plain JSON (it crosses the worker boundary and deep-equals across runs). Series are arrays with one value per tick; `time[i]` is the simulated second at the end of tick `i`. Per node: arrival, served, errors by cause (`http5xx`, `throttle` = 429, `timeout`, `blocked`), queue, latency mean/p50/p95/p99, utilisation, load (offered over capacity, above 1 means it cannot keep up), capacity, instance counts, per-quota samples, named metrics, a state per tick (healthy, warm above 70 %, saturated above 95 %, down) and `firstHits` (which limit first caused errors). Per edge: rate and blocked. Totals: offered, served, errors by cause, latency. Plus `events`, `blockedHops`, `assumptions`, `warnings`.
- `PlaybackController` has no timers: the UI calls `advance(wallMs)` from `requestAnimationFrame`. `frame()` and `overlay()` give the data the canvas paints for the current tick (`overlay()` already has the `NodeOverlay` / `EdgeOverlay` shape of `useOverlayStore`).
- Everything a model says to the learner is an `Explanation` (`key` + English `fallback`); the fallback is already a finished sentence.

## 3. Model equations

### 3.1 Flow model and tick

The run is a fixed-step flow model, not per request. A tick (default 1 s, `tickMs` 100 to 10,000) takes the mean offered rate over the tick, `meanRate(profile, t, t + dt)` (exact for constant, ramp and spike, so a spike shorter than the tick is not lost), optionally jittered (`noise: 'poisson'`, default: `max(0, mean·dt + sqrt(mean·dt)·z)/dt` with `z` from a seeded Mulberry32; `noise: 'none'` gives the smooth mean). Each node is stepped once per tick in topological order, so the cost is O(ticks × nodes), independent of the request rate. Ten simulated minutes at 1M req/s take about 25 ms (single instance) to 100 ms (eight nodes) in `perf.test.ts`; the PRD budget is 10 s.

### 3.2 Server pool (EC2; the instances of an ASG)

`c = instances × vCPU` servers, service time `cpuMs × cpuMultiplier`, `mu = 1000 / cpuMs` per vCPU. The speed factor is `(1 − overhead) × (baseline share when a standard-mode T3 has no credits, else 1)`, and the network ceiling `n × Gbps·1e9/8 / payload` caps the rate (the node then reports the `network-bandwidth` limit).

Each tick (`fluidQueueStep`), with `cap = c·mu`, backlog `B`, arrival `λ`, timeout budget `T` (the entry point's timeout minus the latency already spent upstream):

1. `processed = min(cap, B/dt + λ)`; `B' = max(0, B + (λ − processed)·dt)`.
2. The backlog may hold at most `cap · T` requests (a request that would wait longer has timed out): the excess `(B' − cap·T)/dt` is the timeout rate and `B'` is clamped.
3. Steady-state queue: M/M/c at `min(λ, 0.98·cap)` (`RHO_CAP` keeps the queue continuous into the backlog regime). Erlang C is the stable Erlang B recursion `B_k = a·B_{k-1}/(k + a·B_{k-1})`, `C = B/(1 − ρ(1 − B))`; above 6,000 servers the Halfin-Whitt approximation is used. `Wq = C/(c·mu − λ)`, `W = Wq + 1/mu`, `Lq = λ·Wq`.
4. While `λ < cap` the steady-state tail also times out: `P(Wq > T) = C·exp(−(c·mu − λ)·T)` of the processed requests.
5. Latency of served requests: `shift + Wq + 1/mu + base`, with `shift = (B + B')/2 / cap` (the time to drain the backlog). Percentiles come from the exact response-time distribution of M/M/c (`S + Wq` with `Wq` zero with probability `1 − C` and exponential with rate `c·mu − λ` otherwise, solved by bisection), shifted by the backlog and clamped to the timeout.

Reported: `utilisation = min(1, processed/cap)`, `load = λ/cap`, `queue = Lq + mean backlog`.

**T3 credits (REQ-004.20).** One credit is one vCPU for one minute. Per instance `d credits/s = (baseline·vCPU − busy vCPUs)/60`, capped at 24 h of earning. Unlimited mode (default for T3) never throttles; credits below zero become surplus credits (metric `cpuSurplusCredits`). Standard mode runs at the baseline share (10 % per vCPU for a t3.micro) once the balance is zero.

### 3.3 Auto scaling group (REQ-004.7)

A server pool whose `serving` count changes. A data point of the scaling metric (CPU utilisation or requests per instance) is taken every `metricPeriodS` (60 s, detailed monitoring) over the instances that are not warming up. The alarm needs `scaleOutPeriods` (3) consecutive points above the target to scale out, or `scaleInPeriods` (15) below it to scale in (target tracking owns its alarms; the counts are `assumed`). Decision at the end of the tick that completes the last point, so a breach from `t = 0` decides at `t = 180 s`.

`needed = ceil(average_serving_over_the_period × metric / target)`, clamped to `[min, max]`; instances still launching count as desired capacity, so the group does not over-scale. An instance serves from `decision + launch + boot (+ first health-check interval behind a load balancer)`, never earlier; `warmupS` (default 300 s) only keeps it out of the metric and blocks scale-in until it ends (cooldown semantics of target tracking: no scale-in while warming).

### 3.4 Load balancer (REQ-004.8)

Spreads over healthy targets weighted by serving instances. With cross-zone off, over zones first (one share per zone with a healthy target), then over targets in the zone. Health checks run every `intervalS` (30 s) against the target's previous-tick sample: it passes when it answers within the timeout (5 s) and serves something; `unhealthyThreshold` (2) failed checks take it out, `healthyThreshold` (5) passes put it back. When no target is healthy it sends to all of them (fail open). It declares the idle timeout (60 s) as the entry-point timeout. Capacity is `assumed`; the LCU bytes dimension is shown as the `lcu` metric only.

### 3.5 Quotas

- **Token bucket gateway** (API Gateway, REQ-004.17): admitted `= min(want, tokens + rate·dt)`, `tokens' = min(burst, tokens + rate·dt − admitted)`, bucket starts full (10,000/s, burst 5,000; so the first second admits up to 15,000). The rest is `throttle` (429). Declares the 29 s integration timeout.
- **Lambda** (REQ-004.6): capacity `min(10 × concurrencyLimit, allowedConcurrency(t) / duration)`; `allowedConcurrency` starts at 1,000 and, from the moment demand passes it, grows by 1,000 per 10 s up to the limit (1,000 environments per 10 s per function; it is kept when demand falls); duration is `cpuMs / min(1, memoryMB/1769)` plus overhead.
- **DynamoDB partition** (REQ-004.18): the hottest partition takes `hotKeyShare` of the traffic; reads cost `ceil(KB/4)` (half when eventually consistent), writes `ceil(KB)`; the hot partition is limited to 3,000 read and 1,000 write units per second.

### 3.6 Database with connection limit (REQ-004.19)

An M/M/c/K queue: `c` vCPUs run queries of `dbQueryMs`, `K = max_connections` queries may be connected (running or waiting). Stationary probabilities `p_n ∝ a^n/(n!)` for `n ≤ c` and `a^n/(c! c^(n−c))` beyond, in log space. Refused `= λ·p_K` (counted `http5xx`, limit `max-connections`); served `= λ(1 − p_K)`; mean time `= L/throughput`. `max_connections` is the engine's documented formula on `DBInstanceClassMemory` (MySQL `mem/12582880`, MariaDB `LEAST(mem/25165760, 12000)`, PostgreSQL `LEAST(mem/9531392, 5000)`); AWS publishes no per-class reservation, so memory is the instance memory minus `246 + 48·GiB` MiB (`assumed`, calibrated to the two documented figures: about 60 on a db.t3.micro MySQL, about 630 on 8 GiB).

### 3.7 Cache, CDN, queue

Cache-aside: the node in front sends `dbQueries × readRatio` lookups to the cache and `dbQueries × (1 − readRatio × hit)` queries to the database (writes bypass the cache). A CDN answers `hit` of the requests and forwards `1 − hit` to the origin. A queue accepts at the producer's rate and hands the consumers at most their previous-tick capacity; the backlog and the age of the oldest message grow instead of failing requests (`async`: consumer faults do not fail the producer).

## 4. The engine

### 4.1 Plan

Nodes reachable from a `source` model (Clients) over `traffic` edges, in topological order (a back edge is dropped with a warning). A type with no model is a pass-through with a warning. For every edge, `canReach(design, source, target)` from `core/reachability` is asked once; a blocked edge carries its flow as `blocked` errors and `blockedHops` names the hop and the rule kind (REQ-004.3). The entry-point timeout of a node is the nearest upstream timeout a model declares (ALB idle timeout 60 s, API Gateway 29 s), else the client's (30 s, `assumed`); a node's budget is that minus the mean latency already spent upstream.

### 4.2 Routing

Outgoing edges group by the target's role. Tier roles (edge, network, load balancer, gateway, compute) split one request over the targets: the model's `distribute()` (load balancer) or proportionally to the targets' serving instances. Call roles are called per request: database `dbQueries × (1 − readRatio × hit)` times (hit from the cache on the same node), cache `dbQueries × readRatio`, queue once. An edge's `config.callsPerRequest` overrides the count. Flow on an edge is `forward × calls × share`, where `forward` defaults to `served`.

### 4.3 End-to-end outcome

After the forward pass, a backward pass computes, per node, the probabilities that a request entering it succeeds or fails by each cause, and its latency: `own ok × (1 − φ + φ × downstream ok)` where `φ = forward/served` is the share that continues and downstream is the sequence of the call groups (each repeated `calls` times: `ok^n`, failure mass `(1 − ok^n)/(1 − ok)`). Latencies add; percentiles combine as the mean plus the root of the sum of squared tail excesses (stages assumed independent). This is why a database refusing connections shows up as `http5xx` at the clients while each node keeps its own counters.

### 4.4 What is not modelled (honest limits)

No retries or timeouts that feed back as extra load, no cold starts, no memory limits, no connection pools held by the application, no per-request tracing, no AZ failure (planned failure injection), no cross-region. Models are open loop: load never drops because a downstream is slow. The Lambda account limit (1,000 per Region) is applied per function node, not shared by every function in the run. A spare Clients node with no connection sends nothing. Requests still waiting in a backlog are counted neither as served nor as failed until they resolve, so the clients' served rate never exceeds what the bottleneck completes. MySQL's `max_connections` formula is capped at 16,000 (CHAP_Limits).

## 5. Sources and assumptions (REQ-004.15)

Every constant is built with `cite(id, label, value, docUrl)` or `assume(id, label, value, note)` and appears in `result.assumptions` with the nodes that used it; `constantProblems()` fails a constant with neither. A setting the learner can change is built with `citeSetting`: cited while it holds the AWS default, `assumed` (doc kept as reference) once the learner moved it. Verified against the live AWS docs on 2026-12-16: API Gateway account throttle 10,000 req/s and 5,000 burst (2,500/1,250 in some Regions), integration timeout 29 s; Lambda 1,000 concurrent executions, 10 × concurrency request limit, 1,000 environments per 10 s per function; RDS `max_connections` formulas; DynamoDB 3,000 read and 1,000 write units per partition; ALB idle timeout 60 s, health check defaults (30 s, 5 s, 2, 5), fail open; ASG default cooldown 300 s, default instance warm-up falls back to it, no scale-in while instances warm up; CloudFront 250,000 req/s per distribution; SQS FIFO 300 TPS per partition, retention 4 days, visibility timeout 30 s; ALB LCU dimensions. `assumed`: ALB request-rate ceiling, EC2 launch and boot time, alarm data-point counts (3 / 15), cache node throughput, CDN edge latency, per-hop latencies, the RDS memory reservation, the 30 s client timeout, the 70 % and 95 % thresholds (PRD), the failure threshold of 1 % of requests, T3 standard-mode starting credits, per-size network bandwidth.

## 6. The `SimModel` contract and the config keys

```ts
interface SimModel { type: string; role: NodeRole; create(ctx: ModelContext): ModelInstance; internetEntry?(ctx): { ok, missing? } }
interface ModelInstance { step(input): StepOutput; constants(): ConstantUse[]; limits(): Record<string, LimitInfo>;
                          metricLabel: string; timeoutMs?: number; hitRatio?(): number; distribute?(...); async?: boolean }
```

`create` runs once per node at the start of a run and keeps its own state; `step({ t, dt, arrival, budgetMs, work, rng, probe })` returns what the node served, its errors (each with the `limit` that caused it), queue, latency, utilisation and optional instance counts, quota samples and metrics. `limits()` is what the first-failure report and the hover quote. A module's `src/modules/<m>/sim.ts` default-exports `SimModel[]`, built with the kinds in `core/sim/kinds`:

| Component id | Kind (wired in `src/modules/services/sim.ts`) | Real config keys read (defaults in parentheses) |
|---|---|---|
| `clients` | `sourceModel` | `clientTimeoutS` (30), `rttMs` (0) |
| `ec2` | `serverPoolModel` | `instanceType` (`t3.micro`, specs from `instanceTypes.ts`), `associatePublicIp` (entry check, with the subnet's `isPublicSubnet`); optional `cpuMode`, `initialCredits`, `baseLatencyMs` |
| `auto-scaling-group` | `autoScalingGroupModel` | `instanceType`, `minSize`, `maxSize`, `desiredCapacity`, `scalingMetric` (`none`/`cpu`/`requests-per-target`) with `targetValue` (percent, or requests per instance), `associatePublicIp`, `subnetIds`; optional `launchSeconds` (20), `bootSeconds` (30), `warmupSeconds` (300), `metricPeriodSeconds` (60), `scaleOutPeriods` (3), `scaleInPeriods` (15), `healthCheckIntervalSeconds` (the fronting load balancer's, else 30) |
| `alb` | `loadBalancerModel` | `scheme`, `idleTimeoutSeconds` (entry timeout), `listenerPort` (the port the security-group check asks about); optional `crossZone` (true), `healthCheck*`, `unhealthyThreshold`, `healthyThreshold`, `capacityRps` (assumed 2,000,000) |
| `nlb` | `loadBalancerModel`, no timeout declared | `scheme`, `listenerPort`, `crossZone` (false) |
| `lambda` | `functionPoolModel` | `memoryMb` (128), `timeoutSeconds` (a longer run fails), `provisionedConcurrency`; optional `reservedConcurrency`, `accountConcurrency` (1000) |
| `rds` | `databaseModel` | `engine` (port 5432 or 3306 for the security-group check), `instanceClass`; optional `maxConnections` |
| `elasticache` | `cacheModel` | `nodeCount`, `engine` (port); optional `opsPerNode` (assumed 100,000), `hitRatio` (the profile's) |
| `dynamodb` | `partitionedStoreModel` | `billingMode` (`on-demand`: 40,000 units per table; `provisioned`: `readCapacityUnits`, `writeCapacityUnits`); optional `partitions`, `hotKeyShare`, `consistentReads` |
| `s3` | `partitionedStoreModel` (requests) | optional `prefixes` (assumed 100), `hotKeyShare`; 11,000 GET and 3,500 PUT per second per partitioned prefix |
| `sqs` | `queueModel` | `queueType` (`fifo`: 300 messages per second) |
| `api-gateway` | `rateLimitModel` | `throttleRateLimit`, `throttleBurstLimit` (capped at the account quota 10,000 and 5,000) |
| `cloudfront` | `cdnModel` | optional `capacityRps` (250,000), `hitRatio` (the profile's); an `edge` role: its origin is one hop whatever it is |
| `route53` | `passThroughModel`, role `edge` | none |
| `internet-gateway`, `nat-gateway`, ... | no model: these are not traffic edges (the network module judges routes through `canReach`) | |

Edges: `config.callsPerRequest` overrides the engine's call count; `config.port` is the port the security-group check asks about (else the target's listener port); the node `config.az` names the zone when there is no `az` container.

## 7. Extension points

- **Pod scheduling, HPA, Karpenter (PRD-007).** A cluster model composes `ServerPool` the way `AutoScalingGroup` does: pods are the "instances", `serving` is the count of scheduled pods, and Pending pods are `instances.pending`. The ASG decision loop (`decide`) is the pattern for HPA (metric period 15 s, one point to scale out, 300 s stabilisation before scale-in; the group already blocks scale-in while instances warm up) and for Cluster Autoscaler / Karpenter (a second loop over node counts that starts when pods stay Pending, serving after node launch time). `probe(nodeId)` lets a model read another node's previous-tick capacity and serving count (how the queue reads its consumers), which is how a cluster reads its node group. `edge.config.callsPerRequest` and the fan-out rules need no change for pods behind a Service.
- **Agent overhead (PRD-009).** `ServerPoolParams.cpuOverheadFraction` already lowers the CPU left for requests; the observability module sets it from the agents on the host (with an `assumed` constant) and adds the telemetry bytes to the NAT gateway's pass-through model through the `capacityRps`/metrics hooks of its own model. Credit spending of the agent's CPU is not yet counted.
- **New kinds.** A model is a class with `step()` plus a thin `SimModel` factory; add the file under `kinds/`, export it from `kinds/index.ts`, and list its config keys in the table above.
- **Failure injection (planned).** Models are pure functions of the tick and their state, so an injected fault is a new input in `StepInput` (an `unhealthy` flag per node) rather than a new engine.

## 8. Round 2: real components, UI API

- `src/modules/services/sim.ts` wires all 13 services; the instance table is `instanceTypes.ts` through `registerInstanceSpecs` (network bandwidth is then cited, the burstable baseline still comes from the engine's table).
- Path enforcement uses the network module's `canReach`. The engine gives each edge the port of its target (`SimModel.listenPort`) when no port is drawn, so "the security group does not allow 443" is found. A blocked hop's note is rendered (`{{params}}` filled) and named by its `via.kind` (security group, route table, endpoint, peering, gateway).
- A CDN or DNS node (`edge` role) treats everything it points at as an origin, one hop, whatever the target's role.
- UI API additions: `options.onProgress(done, total)` and `options.signal` on `runSimulation` and `createSimClient().run` (a worker run is cancelled by terminating the worker; the next run starts a fresh one; the in-thread run yields to the event loop every ~2 %), `SimulationCancelled`, and `downsample` / `downsampleResult(result, maxPoints)` (peaks keep their maximum, rates their mean) for charting a 100 ms tick run. A full-resolution result stays small: series are per tick, never per request.

## 9. Round 3: containers, workloads and agents

**Where it lives.** `core/sim/kinds/cluster.ts` (`ScheduledCluster`, the generic engine), `modules/containers/sim.ts` (registers `eks-cluster` and `ecs-service`), `modules/workloads/sim.ts` (reads the Kubernetes objects; no component of its own, so an empty default export), `modules/observability/sim.ts` (a `SimExtension`, no model). Pods and tasks are not canvas nodes: an EKS cluster or an ECS service is one node whose series carry the pod and node counts as `metrics`.

**Series of a cluster node** (`NodeSeries.metrics`): `podsDesired`, `podsRunning` (scheduled and alive), `podsReady` (in the Service endpoints), `podsServing` (answer requests), `podsStarting`, `podsPending`, `nodesReady`, `nodesLaunching`, `nodesFailed`, `cpuAllocated` (share of node CPU requested), `replicas:<deployment>` and `ready:<deployment>`. `instances` = `{ desired: pods wanted, serving: pods answering, pending: not yet answering }`; `capacity` is the request rate the serving pods can hold, so a lost node is visible as a step down.

**Scheduling (REQ-007.6).** A pod needs its CPU and memory requests (plus a sidecar agent's) free on one node, a pod slot (`appPodCapacity`) and subnet addresses (`ipsConsumedByNode`). The node is chosen like kube-scheduler's `LeastAllocated`. A pod that fits nowhere is Pending (`pod-pending` event; reason resources, pod slots or addresses). Node allocatable = instance vCPU and memory minus the kubelet's reservation (6 % / 1 % / 0.5 % / 0.25 % of the cores; 255 MiB + 11 MiB per pod slot + 100 MiB; `assumed`) minus DaemonSet agents. A pod that matches a Fargate profile (`matchesSelector`, first by name) takes one profile-subnet address and no node.

**HPA (REQ-007.7).** Every 15 s the controller reads the average CPU use of the Ready pods over the period as a share of their request. Within 10 % of the target nothing happens. Otherwise `desired = ceil(use / (request x target))` (pods not yet Ready count as 0 % on the way up and as 100 % on the way down); the recommendation is stored; the result is the current count raised to the recommendation and lowered to the highest recommendation of the last 300 s (the stabilization window), at most `current + max(4, current)` per sync, clamped to `[min, max]` (kubernetes.io, read 2026-12-16). Pods are created at the sync; they run after the container start (10 s, `assumed`) and receive traffic after `readiness(deployment)`.

**Node autoscaling (REQ-007.8).** Cluster Autoscaler scans every 10 s (EKS best practices), Karpenter batches for 1 s (its `BATCH_IDLE_DURATION`). Pending pods that the capacity already on its way will not hold are packed onto new nodes of the first pool below its maximum (Karpenter: below the sum of the maxima). A node is schedulable `launchS` later (90 s, `assumed`; the guide uses 2 minutes as an example). Scale-in of nodes is not modelled.

**ECS (REQ-007.9).** A service is a one-workload cluster: tasks on Fargate (45 s start, `assumed`) or on the EC2 container instances of its cluster (15 s). Target tracking reads the average CPU of the tasks per minute; scale out needs 3 consecutive data points above the target, scale in 15 below (the EC2 Auto Scaling counts, `assumed` for ECS); `needed = ceil(current x use / target)`. A scale-out is blocked for `scaleOutCooldownSeconds` after the previous scale-out, a scale-in for `scaleInCooldownSeconds` after any scaling. A task behind a load balancer gets traffic only after `healthyThreshold x interval` (5 x 30 s by default). A memory target sees a constant 40 % (`assumed`: memory use is not simulated).

**Node failure (REQ-007.10).** `Fault { kind: 'node-failure', targetId, atS, count }` in `design.extensions.simulation.faults` (`withFaults`) or `options.faults`; `targetId` is a node group or the cluster. The node's pods stop answering at once but stay in the Service endpoints for the node monitor grace period (40 s), so a share of the requests fail (`pod-not-serving`); after the 300 s default toleration they are evicted and recreated, and the scheduler places them on the remaining room or leaves them Pending. The Auto Scaling group replaces the instance 60 s after the failure (`assumed`) plus the node launch time.

**Readiness (REQ-008.7).** `readiness(deployment)` gives when a pod is Ready and when its app answers. Without a readiness probe a pod is Ready when its container runs and fails requests until the app starts (`pod-not-serving`); with one it receives nothing before it passes. Traffic enters through the Services behind Ingresses and LoadBalancer Services (weight 1 per path or Service); each Service sends to the Ready pods of `endpointsOf(design, service).deployments` in proportion to their number; with no Ready pod the requests fail as `no-endpoints`. The initial pods are Ready at t = 0.

**Agents (REQ-009.4, .5).** `registerSimExtension` lets a module add to other modules' nodes. Observability contributes `hostOverhead` (`OverheadContribution`: scope `instance`, `node`, `pod` or `function`, from the agent's mode; node groups and Fargate profiles are honoured) which every model reads through `ctx.overhead`: EC2 and ASG lose the CPU share, Lambda loses the memory out of its size, node pools lose allocatable CPU and memory (DaemonSet), pods lose speed and memory (sidecar). It also contributes `telemetry`: one flow per attached agent, `kbPerMinute x units`, where units come from the host's `hostCounts` (`instance`, `node`, `node:<group>`, `pod`, `environment`).

**API for the UI.** `SimulationResult.telemetry: TelemetryFlowSeries[]` (`{ id, agentId, hostId, source, target, destination, mode, signals, ships, reason?, natGatewayId?, kbPerS[] }`); `source` is the node the agent is attached to, `target` the backend node or `external:<destination>`. `PlaybackController.overlay()` and `overlayAt(result, i)` now return `{ nodes, edges, virtualEdges }`, `virtualEdges` being `VirtualEdge[]` for `useOverlayStore.set({ virtualEdges })` (`kind: 'telemetry'`, label `Datadog · 2.7 MB/min` or `Datadog · no path out: <hop>`, `animated` while data flows); `telemetryEdgesAt(result, i)` gives them alone. A NAT gateway that carries telemetry gets a series in `result.nodes` (not in `order`) with metrics `processedKbPerS` and `processedKbTotal`, and its overlay badge shows the rate.

**Not modelled.** Scale-in of nodes (Cluster Autoscaler consolidation), pod disruption budgets, graceful termination, memory use and OOM kills, node CPU contention between pods (a pod gets its limit, else its request), ALB readiness gates on EKS, ENI trunking and ECS task limits beyond `maxEnis - 1`, Lambda extension init time and cold starts. Two ECS services on one EC2 cluster each see the whole cluster's instances. The containers module's own `readWorkloads` reads a flat `design.extensions.workloads.deployments` list while the workloads module writes `clusters[id].deployments`, so `analyzeContainers(...).deployments` is empty for real designs; the simulation reads the workloads module and uses `analyzeContainers` only for node groups and Fargate profiles.

**Template promises (REQ-006.7).** Every template's suggested load is run through the engine and must end as the template says. Two did not, and the evidence (per-node series of both runs, limits re-read in the AWS docs on 2026-12-16) said the engine was wrong in three places and one template number was imprecise:

- `serverless-api` (100,000 req/s): API Gateway (10,000 req/s account quota, 5,000 burst) and Lambda (1,000 concurrent executions, so 10 x 1,000 = 10,000 req/s) have the same ceiling. In the first overloaded second the gateway is saturated while its token bucket still admits the burst, and Lambda rejects that burst: the node that errors first was reported, not the one that was already full and sits nearer the clients. At the same tick the component nearest the clients is now reported. The template's function is 1,769 MB (one full vCPU, per the Lambda memory page), so both ceilings are equal; at 512 MB Lambda's concurrency alone caps it at 9,555 req/s, below the gateway, and on a slow ramp Lambda really is full first (tested).
- `async-worker` (5,000 jobs/s spike): the queue treated its dead-letter queue as a second consumer, so every job was also copied to the dead-letter queue, the consumer's capacity looked unlimited, and the worker was handed 5,000 jobs/s and "failed". A queue pointing at a queue is now a dead-letter link (SQS delivers to a dead-letter queue only after `maxReceiveCount` failed receives): no normal traffic, and not a consumer. The queue then hands the worker what it can run (about 580 jobs/s at 512 MB: 500 ms of CPU takes about 1.7 s, 1,000 executions), the backlog grows to about 130,000 and drains slowly. A consumer behind a queue that runs at its limit is the design working, so `NodeSeries.buffered` marks it and saturation alone no longer counts as a failure there (errors and a node that is down still do). The template text now says the backlog drains slowly, at the few jobs per second the workers have spare.
- Not modelled: SQS event source mappings start with 5 concurrent invocations and add up to 300 per minute (up to 1,250), so the consumer ramps up slower than the model's immediate 1,000.

## 10. Tests

`core/sim/__tests__`: `queueing` (formulas against the textbook sum and an event-driven M/M/c; engine against Erlang C and Little's law at ρ ≤ 0.9; REQ-004.5), `golden` (the three PRD scenarios), `kinds` (REQ-004.4, .6, .7, .8, .15, .17, .18, .19, .20, extension points), `run` (REQ-004.1, .2, .3, .10, .11, .13, .14, .16, worker client, discovery), `perf` (10 simulated minutes at 1M req/s). The e2e halves of REQ-004.1, .10, .11, .12, .14 belong to the UI round.

## 11. Open questions

| # | Question | Adopted default |
|---|---|---|
| 1 | Should arrival noise be on by default? | Yes (`poisson`, seeded); tests of the formulas pass `noise: 'none'` |
| 2 | How fast does an ALB scale? AWS publishes no figure | A fixed `assumed` ceiling of 2,000,000 req/s |
| 3 | Is the first failure "saturated at 95 %" or "errors above 1 %"? | Whichever shows first; both thresholds are `assumed` and listed |
| 4 | Where does a second Clients node's share go? | Load is split evenly over Clients nodes |
| 5 | Which laptop is the reference for the speed goal? (PRD open question 1) | The test asserts 10 s on whatever runs it; the measured time is ~0.1 s |
