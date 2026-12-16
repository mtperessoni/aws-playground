# ADR-0004 Rules engine: pure rules over the whole design

status: accepted · date: 2026-12-16

## Context

The playground must refuse what AWS refuses, warn about what AWS advises against, and explain both (vision principles 1 and 2). Placement ("an EC2 goes in a subnet"), connection ("S3 cannot call RDS") and settings ("a /29 VPC") are all the same question: is this design valid? Ten PRDs add rules in parallel, and files saved by an older version, or edited by hand, must still open.

## Decision

- A rule is a pure function `evaluate({ design, index }) -> Violation[]` registered with an id, a default severity, a mandatory AWS `docUrl` (or `assumed: true`), a requirement id and a lesson reference. There is no separate `canPlace` or `canConnect`: placement, connection and settings are rules over the design.
- The UI asks "what if" by building the design the action would produce and calling `evaluateChange(before, after)`. A change is refused only when it **adds** a blocking finding; findings present before are not the change's fault. A file with violations opens, lists them, and can be edited towards a valid design.
- A finding has a stable `key` (`ruleId | node ids | edge ids | discriminator`, ids sorted). "Added" means "key not present before", so keys must not contain data that changes while the learner edits (a CIDR, a name, a list index).
- Severity is `block` when AWS rejects the action and `warn` when AWS accepts it but its documentation advises against it. A state that is merely unfinished (a gateway endpoint with no route table yet, a peering with one VPC) is `warn`, never `block`, because the learner must be able to place a node before wiring it.
- Every violation carries `what` (names the rule) and `why` (why AWS works so) as an `Explanation` with an English fallback, rendered through i18n.
- Network reachability is not a rule but a derived fact (`core/reachability`): it is computed from routes and security groups on demand, and rules of other modules ask `canReach` and `isPublicSubnet` instead of re-deriving them. Public or private is never stored.

## Consequences

- Rules are easy to test (a design in, violations out) and to write in parallel; no rule knows about the canvas.
- Every proposed change re-evaluates every rule, so rules must be fast (index lookups, no nested scans of the whole design per node). The index is memoised per design object.
- A rule that returns different keys for the same problem makes a harmless edit look like a new violation and refuses it; discriminators are part of the rule's contract.
- Incomplete designs warn instead of blocking, so the learner sees guidance, not a wall, but the design can reach states AWS would not create in one API call.

## Alternatives rejected

- Separate placement, connection and settings validators: three vocabularies for one idea and no single list of "what is wrong with this design".
- Refusing any design that has a violation: a saved file with one violation could not be repaired step by step.
- Storing "public" or "private" on a subnet: that is the most common misconception about AWS networking; it is a consequence of the route table.
