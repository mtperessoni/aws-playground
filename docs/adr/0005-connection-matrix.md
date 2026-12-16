# ADR-0005 · Default-deny connection matrix

status: accepted · date: 2026-12-16 · deciders: Matheus · PRD: PRD-003 (REQ-003.1) · TRD: `../trds/TRD-002-rules-engine/services.md`

## Context

The canvas lets a learner draw an edge between any two components (PRD-001, REQ-001.5), and the product's first principle is that AWS is the referee. The owner's requirement is that nonsense edges cannot exist ("não pode existir componentes conectados com coisas que não fazem sentido"). Two designs are possible: refuse the pairs known to be wrong (default-allow), or accept only the pairs known to be right (default-deny).

## Decision

1. **The connection matrix is default-deny.** A pair of component types may be connected only when `src/modules/<module>/connections.ts` lists it as `{ from, to, integration, protocol, port?, initiator, docUrl, summary }`. Every entry cites a docs.aws.amazon.com page.
2. **Direction is the direction of the request or data.** `initiator` says who opens the connection (`source`, `target`, or `managed` by an AWS service), because that decides whether a VPC path is needed (REQ-003.13) and keeps queue consumers honest (`sqs -> ec2`, the consumer polls).
3. **Enforced by rules, not by the canvas.** One rule per source component (`svc.conn.from-<id>`) refuses an unlisted pair, naming it in `what` and giving the reason in `why`, with the source's integration doc as the rule's `docUrl`. Because they are ordinary `Rule`s, `proposeConnection` refuses the edge and the violations panel explains an edge that arrives in an opened file.
4. **Conditions are separate rules** over listed pairs (VPC link, VPC origin, alias prerequisites, private egress), so that membership can be tested exhaustively and each condition cites its own page.
5. **Other modules extend it** by exporting `ConnectionEntry[]` from their own `connections.ts`; the services module discovers them with `import.meta.glob`, like `components.ts` and `rules.ts`. An edge from or to a service that no module lists is refused, so a module that forgets to list its pairs fails visibly.
6. **Scope.** Every edge is judged, whatever its type, so a different `type` cannot bypass the matrix. Edges that touch network configuration components (security groups, route tables, gateways, endpoints, peering) are the network module's business and are exempt.

## Consequences

- A missing pair fails safe: the learner sees a refusal and a way to report it, never a wrong diagram that teaches wrongly.
- Adding a service means listing its pairs. A generated test over every ordered pair of service ids (`connections.test.ts`) asserts that each pair is accepted with a doc URL or refused naming the pair, so the matrix cannot silently drift.
- Some real integrations are absent until someone lists them (for example IAM-driven or EventBridge paths, Cloud Map targets, plain non-alias DNS records). Each is a one-line addition with its doc URL.
- Direction matters: `ec2 -> alb` is a client calling an internal load balancer, `alb -> ec2` is a target group. Refusal text points at the opposite direction when that one is supported.

## Alternatives considered

- **Default-allow with a deny list.** Rejected: every new service silently allows every nonsense pair until someone thinks of it, which is the failure the owner asked to avoid.
- **A pair matrix in `core`.** Rejected: core would have to know every module's components; per-module files keep parallel work conflict-free.
- **Putting conditions inside the matrix entries.** Rejected: it would hide them from the rules list, the lesson links and the per-rule tests.
