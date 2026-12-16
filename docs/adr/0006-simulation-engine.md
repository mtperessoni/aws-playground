# ADR-0006 Simulation engine: a deterministic flow model in a worker

status: accepted · date: 2026-12-16 · deciders: Matheus · context: PRD-004, TRD-004

## Context

The product fires up to 10,000,000 req/s at a drawing for ten simulated minutes and must explain the first failure, with every number traceable to an AWS doc or labelled `assumed`. It runs in the browser with no back end (ADR-0003), must finish 10 simulated minutes at 1M req/s in at most 10 s, must give the same result for the same design, profile and seed, and must stay close to queueing theory (within 5 % of Erlang C and Little's law at utilisation up to 0.9).

## Decision

1. **A fixed-step flow model, not a per-request simulation.** Each node is stepped once per tick with the arrival rate as a number. Cost is O(ticks × nodes) whatever the request rate. Per-request detail is out of scope.
2. **Closed-form queueing inside the step.** A pool of vCPUs is an M/M/c queue in steady state (Erlang C, exact response-time percentiles) plus a fluid backlog and timeouts above capacity; a database is an M/M/c/K queue whose K is the connection limit. This is what keeps the 5 % agreement exact and the cost independent of the rate.
3. **Models are plugins with one contract.** `SimModel` (a component type, a role, a factory) creates a `ModelInstance` per node (`step`, `constants`, `limits`). Modules register them from `src/modules/<m>/sim.ts`; reusable kinds (server pool, ASG, load balancer, token bucket, Lambda, database, partitioned store, cache, queue, CDN, pass-through) live in `core/sim/kinds`. Component modules never touch the engine.
4. **Routing and failure accounting live in the engine.** The engine routes flow by the target's role, asks `core/reachability` for every edge (blocked hops become errors naming the hop), and computes the end-to-end outcome backwards from the sinks, so a failing dependency shows at the clients while each node keeps its own counters.
5. **Sources are part of the type.** A constant is `cite(..., docUrl)` or `assume(..., note)`; there is no third way to build one, and the result carries them all as the assumptions list.
6. **Deterministic by construction.** The only randomness is the arrival jitter at the source, drawn from a seeded Mulberry32 in a fixed number of draws per tick; models must not use `Math.random`. Results are plain JSON.
7. **A Web Worker through comlink**, with the same functions run in-thread under Vitest and when a run needs functions that cannot cross the boundary. Worker errors cross as data (`RunOutcome`), not as thrown classes. The worker registers the network module's reachability itself, because it is a separate realm that never ran `core/bootstrap.ts`.
8. **Playback is a plain class** (`PlaybackController`) driven by the UI's frame loop; the run is computed up front, so speed and pause never change the result.

## Consequences

- Fast and testable against analytic results; golden scenarios and property tests need no browser.
- The model is open loop: retries, back-pressure and feedback load are not simulated. Honest limits are listed in TRD-004 section 4.4 and the learner sees the assumptions.
- Percentiles along a path are approximated (sum of means, root of the sum of squared tail excesses); node-level percentiles are exact for M/M/c.
- PRD-007 (pods, HPA, node scaling) and PRD-009 (agent overhead) extend the kinds, not the engine; failure injection later adds an input to `StepInput`.

## Alternatives considered

- **Discrete-event simulation per request.** Exact but 10^9 events for the golden scenario; rejected for the speed goal. It is used only in the tests as ground truth for the formulas.
- **Pure analytic steady state (no time).** Cannot show ramps, scale-out delays, backlog growth or the time of the first failure.
- **Models inside the engine (a big switch on component type).** Would make every service PR edit core files; rejected for the discovery convention.
