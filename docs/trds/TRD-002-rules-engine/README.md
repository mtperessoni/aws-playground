# TRD-002 Rules engine and the network module

> Load this when you write a rule, call the engine from the canvas, read a network fact (public subnet, reachability), or touch route tables, security groups, gateways, endpoints or peering.

status: draft · owner: Matheus · reviewed: 2026-12-16 · PRD: ../../product/prds/PRD-002-network-rules/README.md · ADR: ../../adr/0004-rules-engine.md

Part A is the engine every module uses (`src/core/rules`, `src/core/reachability.ts`). Part B is what the `network` module (`src/modules/network`) built on it, with the data conventions that templates, simulation and Terraform read.

The best-practice advice rules and the per-design level are in [best-practices.md](best-practices.md).

---

# Part A. The engine

## A1. Vocabulary

| Term | Meaning |
|---|---|
| `Rule` | `{ id, title, severity, docUrl, assumed?, req?, lesson?, evaluate }`. Registered by `src/modules/<m>/rules.ts` (default export `Rule[]`). |
| `Violation` | What `evaluate` returns: `nodeIds`, optional `edgeIds`, `what`, `why`, optional `severity` override and `discriminator`. |
| `Finding` | A violation the engine has stamped with `ruleId`, `docUrl`, `lesson`, `assumed` and the stable `key`. |
| `severity` | `block`: AWS rejects it. `warn`: AWS allows it but its guidance advises against it. |

## A2. Finding keys

`key = ruleId | sorted nodeIds | sorted edgeIds | discriminator`. Two violations with the same key in one run are one finding (the first wins).

The key is how "what did this change add?" is answered, so:

- Put **ids** in `nodeIds`/`edgeIds`, never names, CIDRs or list positions: editing a CIDR must not turn an existing finding into a "new" one.
- When one rule can fire twice on the same nodes for different reasons, set a `discriminator` that names the *slot*, not the content: a list position (`route:2`, `inbound:0`), or one constant per check. A key that contains what the learner is typing (a CIDR, a destination, a rule body) makes every keystroke on an already invalid value look like a new violation, and `evaluateChange` would refuse it.
- The text of `what` and `why` is not part of the key; it may mention values freely.

## A3. `evaluateDesign` and `evaluateChange`

- `evaluateDesign(design)` runs every registered rule and returns findings, blocks first.
- `evaluateChange(before, after)` evaluates both and returns `{ allowed, added, blocking, warnings, resolved }`. `added` = findings whose key is not in `before`. `allowed` is false only when `blocking` (the added blocks) is not empty. A change that leaves old violations alone is allowed; one that fixes some is allowed and reports them in `resolved`.
- The canvas never calls it directly: `proposePlacement`, `proposeConnection` and `proposeConfig` (`core/rules/proposals.ts`) build the "after" design and call it. Placement of a new node uses the component's `defaultConfig`, so a rule that blocks on something the default config contains makes the node undroppable.

Consequences for rule authors:

1. A rule must not block a state the learner has to pass through. Adding a node first and wiring it second must work, so "not wired yet" is `warn` (or silent), never `block`.
2. A blocking rule must be satisfied by the component's `defaultConfig` in every legal parent, or the palette cannot drop it there. When one component has two modes with different homes (NAT zonal in a subnet, regional in a VPC), allow every home in the placement rule and `warn` on the mode and home mismatch.
3. Rules run on every proposed change: use `index.nodesOfType`, `index.children`, `index.parent` and `index.ancestorOfType`, never nested scans of `design.nodes`.

## A4. How to write a rule

```ts
import type { Rule } from '@/core/rules/types'

const subnetNeedsCidr: Rule = {
  id: 'net.subnet.cidr-size',            // <module>.<topic>.<rule>
  title: 'A subnet CIDR is between /16 and /28',
  severity: 'block',
  docUrl: 'https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html',  // verified, or `assumed: true`
  req: 'REQ-002.11',
  lesson: { lessonId: 'subnet', section: 'limits-and-quotas' },
  evaluate: ({ index }) =>
    index.nodesOfType('subnet').flatMap((n) => /* ... */ [
      {
        nodeIds: [n.id],
        what: { key: 'net.subnet.cidr-size.what', fallback: 'A subnet CIDR of /{{prefix}} is outside /16 to /28.', params: { prefix: 29 } },
        why: { key: 'net.subnet.cidr-size.why', fallback: 'AWS takes /16 to /28 and keeps five addresses of every block.' },
      },
    ]),
}
export default [subnetNeedsCidr]
```

Checklist: a real `docs.aws.amazon.com` URL fetched and read (not remembered), a `req`, a lesson ref whose `lessonId` is a component id or `compare-...` id, `what` that names the rule, `why` that says how AWS works, an allowed case and a refused or warned case in a test, no state kept outside the design. Text is English; `{{param}}` interpolates. Keys go to `locales/en.json` only when someone wants to override the fallback.

## A5. Severity policy

| Situation | Severity |
|---|---|
| The AWS API or console rejects it (a /15 VPC, a second internet gateway, gateway endpoint for SQS) | `block` |
| The model cannot represent it (a node in a parent that can never hold it) | `block` |
| AWS accepts it, documentation advises against it (172.17.0.0/16, SSH open to the world, cross-AZ NAT) | `warn` |
| AWS accepts it but it does nothing or cannot work (a NAT gateway in a private subnet, a gateway endpoint with no route table) | `warn` |
| The design is unfinished (a peering with one VPC) | `warn` |
| A number is our own assumption | the rule carries `assumed: true` and says so in `why` |
| AWS accepts it and nothing breaks, but an AWS best practice (Well-Architected, a Security Hub control, a service guide) advises otherwise (single-AZ database, no backups, no access logs) | `advice`, with `pillar`, `source` and `level`; never blocks, never counts as a problem ([best-practices.md](best-practices.md), ADR-0016) |

## A6. Reachability contract

`core/reachability.ts` holds `canReach(design, from, to)` and `isPublicSubnet(design, subnetId)`; the `network` module registers the real implementations (`src/modules/network/reachability.ts`, default export `Partial<NetworkFacts>`). Other modules call these two functions and stub them in their own tests with `registerNetworkFacts({...})`. A `ReachResult` is `{ reachable, hops, blockedAt? }`; each `Hop` has the node it happens at, the `via` kind (`route`, `security-group`, `gateway`, `endpoint`, `peering`) and a `note` `Explanation`. When blocked, the last hop is the blocking one and `blockedAt` is that same object.

The core wrapper takes `(design, from, to)`. The module's own `canReach(design, from, to, { port?, protocol? })` can test a port; call it from `@/modules/network/reachability` when you need one (see B7).

---

# Part B. The network module

## B1. Components

Ten components, category `network`, ids fixed by the engineering guide.

| Id | Container | Lives in | Config (stable keys) |
|---|---|---|---|
| `region` | yes | top level | `code` (`us-east-1`) |
| `az` | yes | `vpc` | `zone` (`a`..`f`) |
| `vpc` | yes | `region` | `cidr`, `enableDnsSupport`, `enableDnsHostnames` |
| `subnet` | yes | `az` | `cidr`, `autoAssignPublicIp` |
| `route-table` | no | `vpc` | `main`, `routes[]` |
| `internet-gateway` | no | `vpc` | none |
| `nat-gateway` | no | `subnet` (zonal) or `vpc` (regional) | `mode` (`zonal` or `regional`), `elasticIp` |
| `security-group` | no | `vpc` | `description`, `inbound[]`, `outbound[]` |
| `vpc-endpoint` | no | `vpc` (gateway) or `subnet` (interface) | `type` (`gateway` or `interface`), `service`, `privateDns` |
| `vpc-peering` | no | `region` | none |

The AZ sits inside the VPC (PRD-001's scenario: "two AZs into the VPC, a subnet into each AZ"), because it shows which zone of the Region each subnet of that VPC uses. There is no `public` or `private` key anywhere: it is derived (B5).

Config keys are read by simulation, templates and Terraform. Add keys, never rename or remove one. Unknown keys survive (the schemas are loose).

### Route table `routes`

`routes: { destination: string, target: string }[]`.

- `destination`: an IPv4 CIDR, or `local` (the VPC CIDR). The prefix-list route of a gateway endpoint (`pl:<service>`) is derived from the endpoint association, never stored; a stored `pl:` destination is refused.
- `target`: `local`, or the **node id** of an internet gateway, NAT gateway or peering connection of the same VPC.
- A new route table starts with `[{ destination: 'local', target: 'local' }]`. The local route is part of the config so that deleting it is a visible, refusable change (`net.route-table.local-route`).
- `effectiveRoutes(design, table, vpc)` (module `model.ts`) returns what a table really does: the local route resolved to the VPC CIDR, the stored routes, and one route per gateway endpoint associated with the table. Use it instead of reading `routes` when you need behaviour.

Why routes live in node config and not in edges: a route is a row (destination plus target), several rows point at one target, and the destination would have nowhere to live on an edge. Why the table is a node: the PRD-001 decision log makes route tables explicit because explicit wiring teaches what breaks real networks.

### Security group rules

`inbound` and `outbound` are `{ protocol: 'tcp'|'udp'|'icmp'|'all', fromPort, toPort, cidr?, securityGroupId?, description? }[]`, with exactly one of `cidr` and `securityGroupId` (a node id of a security group). A new group has no inbound rules and one outbound rule allowing everything, as in AWS. `protocol: 'all'` ignores ports.

### Edges (what a drawn connection means)

The network module decides the meaning of an edge by the **types of its two ends**, so a plain `traffic` edge the canvas draws is read correctly. `edgeTypeFor(a, b)` returns the `edge.type` the canvas should set; `classifyEdge` reads either.

| Ends | Meaning | `edge.type` written |
|---|---|---|
| `subnet` and `route-table` | the subnet uses that table (exactly one per subnet; none means the VPC's main table) | `association` |
| gateway `vpc-endpoint` and `route-table` | AWS adds the endpoint's prefix-list route to that table | `association` |
| any resource and `security-group` | the group is attached to the resource (a resource may have several) | `security-group` |
| `vpc-peering` and `vpc` | the connection links that VPC (two make a valid peering) | `peering` |

A resource can also list `securityGroupIds: string[]` in its config; both ways are read by `securityGroupsOf(design, nodeId)`. Other modules' resources (EC2, ALB, RDS...) only need one edge to a `security-group` node.

## B2. Rules (REQ coverage)

| Rule id | Sev | REQ | What it says |
|---|---|---|---|
| `net.region.placement` | block | 002.2 | a Region is top level |
| `net.az.placement` | block | 002.2 | an AZ sits in a VPC |
| `net.vpc.placement` | block | 002.1 | a VPC sits in a Region |
| `net.vpc.cidr-size` | block | 002.1 | valid IPv4 CIDR, /16 to /28 |
| `net.vpc.cidr-reserved` | block | 002.1 | not in 0.0.0.0/8, 127.0.0.0/8, 169.254.0.0/16, 224.0.0.0/4 |
| `net.vpc.cidr-advice` | warn | 002.1 | 172.17.0.0/16 and ranges outside RFC 1918 |
| `net.subnet.placement` | block | 002.2 | a subnet sits in an AZ |
| `net.subnet.cidr-size` | block | 002.11 | valid, /16 to /28 |
| `net.subnet.cidr-in-vpc` | block | 002.11 | inside the VPC CIDR |
| `net.subnet.cidr-overlap` | block | 002.11 | no overlap with another subnet of the VPC |
| `net.igw.placement` | block | 002.3 | an internet gateway sits in a VPC |
| `net.igw.one-per-vpc` | block | 002.3 | at most one per VPC |
| `net.nat.placement` | block | 002.6 | in a subnet or at the VPC level |
| `net.nat.mode-placement` | warn | 002.6 | zonal in a subnet, regional at the VPC level |
| `net.nat.elastic-ip` | block | 002.6 | a zonal NAT gateway has an Elastic IP |
| `net.nat.public-subnet` | warn | 002.6 | a zonal NAT gateway is in a public subnet |
| `net.nat.internet-gateway` | warn | 002.6 | the VPC has an internet gateway to leave through |
| `net.nat.cross-az` | warn | 002.6 | a subnet routes to a zonal NAT gateway of its own zone |
| `net.endpoint.placement` | block | 002.8 | in a VPC or a subnet |
| `net.endpoint.type-placement` | warn | 002.8 | gateway at VPC level, interface in a subnet |
| `net.endpoint.gateway-service` | block | 002.8 | gateway endpoints only for S3 and DynamoDB |
| `net.endpoint.route-tables` | warn | 002.8 | a gateway endpoint is associated with a route table |
| `net.endpoint.one-route-per-service` | block | 002.8 | one gateway endpoint per service in a route table |
| `net.endpoint.security-group` | warn | 002.8 | an interface endpoint has a security group |
| `net.endpoint.private-dns` | warn | 002.8 | private DNS needs both VPC DNS switches |
| `net.association.endpoint-route-table` | block | 002.8 | only gateway endpoints, only same-VPC tables |
| `net.peering.placement` | block | 002.9 | a peering sits in a Region |
| `net.peering.vpcs` | block / warn | 002.9 | exactly two VPCs (more blocks, fewer warns) |
| `net.peering.cidr-overlap` | block | 002.9 | peered CIDRs do not overlap |
| `net.peering.duplicate` | block | 002.9 | one peering per VPC pair |
| `net.route-table.placement` | block | 002.4 | a route table sits in a VPC |
| `net.route-table.one-main` | block | 002.4 | at most one main table per VPC |
| `net.route-table.local-route` | block | 002.4 | the local route stays |
| `net.route.destination` | block | 002.4 | destinations are CIDRs |
| `net.route.target` | block | 002.4 | targets are an internet gateway, NAT gateway or peering of the same VPC |
| `net.route.blackhole` | warn | 002.4 | a route whose target is gone |
| `net.association.subnet-route-table` | block | 002.4 | one table per subnet, of its own VPC |
| `net.sg.placement` | block | 002.7 | a security group sits in a VPC |
| `net.sg.rule` | block | 002.7 | rule shape: protocol, port range, one source or destination |
| `net.sg.attachment` | block | 002.7 | only resources with a network interface |
| `net.sg.same-vpc` | warn | 002.7 | attached to resources of its own VPC |
| `net.sg.reference` | warn | 002.7 | a rule refers to an existing group of the same or a peered VPC |
| `net.sg.open-admin` | warn | 002.7 | SSH or RDP open to 0.0.0.0/0 |

REQ-002.5 (public or private) and REQ-002.10 (trace) are facts, not rules (B5, B6).

## B3. CIDR maths (`cidr.ts`)

Addresses are unsigned 32-bit numbers in plain `number`. `parseCidr` clears host bits (AWS canonicalises `100.68.0.18/18`); `cidrContains`, `cidrOverlaps`, `longestPrefixMatch`, `usableAddresses` (block size minus 5), `isRfc1918`, `reservedRangeHit`. Property tests (fast-check) cover round trips, containment, overlap symmetry and the usable-address formula.

## B4. Settings forms

The catalog's declarative form has no list field, so the scalar settings (CIDRs, DNS switches, NAT mode, endpoint type and service) are declared and the two lists are edited through pure helpers that return a config patch for `proposeConfig`: `withRoute`, `withoutRoute`, `withSgRule`, `withoutSgRule` (`config.ts`). The settings panel needs a list editor for `routes`, `inbound` and `outbound` (open question 1).

## B5. Public or private

`isPublicSubnet(design, subnetId)`: the subnet's route table, the explicitly associated one, else the VPC's main one, else the implicit local-only table, holds a route whose target is an internet gateway. Any such route counts, a `/32` too (PRD wording, matching the AWS definition). A NAT gateway route does not make a subnet public.

## B6. Reachability model (`reachability.ts`)

`canReach(design, from, to, { port?, protocol? })`. Endpoints: a node inside a subnet, a node at the VPC level (traced through the subnets it lists in `config.subnetIds`, else every subnet of the VPC; any one passing is enough), the internet (`'internet'`, a `clients` or `backend` node), or an AWS service outside the VPC (S3, DynamoDB, SQS... any node not in a VPC).

The trace is hop by hop, stops at the first blocking hop and says why with an `Explanation`:

1. Source security groups: an outbound rule matches the destination and port. No group drawn means the VPC default group: all outbound, inbound only between members of that same default group.
2. Source route table, longest prefix match:
   - same VPC: the local route;
   - another VPC: a route to a peering connection that links exactly the two VPCs, CIDRs not overlapping, and the destination's table has the return route (peering is never transitive, and an internet or NAT gateway cannot deliver to another VPC);
   - internet: a route to an internet gateway (the instance needs a public IPv4 or Elastic IP) or to a NAT gateway (zonal: its own subnet must route to an internet gateway; regional: the VPC needs an internet gateway);
   - AWS service: a gateway endpoint route (prefix list) first, then an interface endpoint of that service in the VPC whose security group allows the caller on 443, then the public path above.
3. Destination: from the internet the subnet must be public, the VPC must have an internet gateway and the node a public address; then the destination security group must allow the source.

Addresses are not drawn, so a node stands for its subnet: a CIDR rule matches when it covers the whole subnet, a group reference matches when the other node has that group attached, and the internet is the probe address 8.8.8.8. Without a port the check is "any port"; with a traffic edge from the source to the destination the edge's `config.port` is used; AWS services default to 443. Security groups are stateful, so only the request direction is checked, except VPC peering where the return route is a routing fact. Network ACLs are not modelled (PRD non-goal).

Public address rule: an `ec2` node has one when `elasticIp` or `publicIp` is true, else by `associatePublicIp` (the launch setting), else by the subnet's `autoAssignPublicIp`; an `rds` node when `publiclyAccessible`. Other node types are not checked. From the internet inbound, the destination subnet's best route for a public address must be the internet gateway (a narrow internet gateway route beside a NAT default route does not make replies leave the right way). An interface endpoint captures the service name only with `privateDns` on and both VPC DNS switches on.

## B7. Suggest wiring (`suggest.ts`)

`suggestWiring(design, vpcOrSubnetId, { goal })` with goal `public` (internet gateway route plus public IPs), `private-egress` (route to a NAT gateway: an existing one of the same zone, else a regional one) or `isolated` (local route only). It returns `{ nodes, edges, removeEdgeIds, patches, summary }` as data. `applySuggestion(design, suggestion)` returns the new design; the canvas commits it as one `commit()` so it is one undo step. It reuses a route table that already has the wanted routes, replaces a subnet's old association, and creates one security group (HTTPS from anywhere for `public`, from the VPC CIDR otherwise) for workloads that have none. New nodes get a tidy default position in their VPC; the canvas may run `autoLayout`. Applying a suggestion twice is a no-op.

When asked about a whole VPC, `private-egress` leaves public subnets alone, and no non-public goal rewires a subnet that hosts a NAT gateway (it would cut the gateway off from the internet gateway). Gateway endpoints get no security group.

## B7b. Config for a dropped component (`placement.ts`)

The palette drops a component with its `defaultConfig`, which cannot know what is already in the VPC. `suggestedConfig(design, type, parentId)` returns the config the canvas should pass in `PlacementProposal.config`: the first free /24 (or smaller) of the VPC for a `subnet` (a default `10.0.1.0/24` would overlap the first subnet and refuse the second drop), the next free zone for an `az`, the next free `10.x.0.0/16` for a `vpc`; `{}` for everything else.

## B8. "Try it" examples (`examples.ts`)

One minimal design per component, built with `designBuilder`; a test asserts each builds with zero findings.

## B9. Decisions

| Decision | Why |
|---|---|
| Edges are interpreted by node types, not by `edge.type` | The canvas creates `traffic` edges by default; reading by endpoints means wiring works without the canvas knowing the network module |
| Two homes per NAT gateway and endpoint, mismatch is `warn` | The palette drops a component with its default config; a `block` on the wrong home would make one of the two modes undroppable |
| Missing route table means the implicit local-only main table | A bare VPC with subnets is valid; "private by default" matches AWS |
| `local` as route destination in config | The VPC CIDR is not known when a route table is created |
| Non-canonical CIDRs are accepted and normalised | AWS canonicalises them (`vpc-cidr-blocks`, `subnet-sizing`) |

## B10. Differences between the PRD and the AWS docs

| PRD | Docs say | Handling |
|---|---|---|
| REQ-002.4 "local route undeletable" | The local route's **target** can be replaced (middlebox routing) and restored; the route itself stays | Undeletable kept; replacing the target is out of scope |
| REQ-002.6 "zonal NAT without EIP refused" | Only a **public** NAT gateway needs an Elastic IP; a private NAT gateway cannot have one | The model has public NAT gateways only; private NAT gateway is a `next` addition |
| REQ-002.6 regional mode | A regional NAT gateway has its own AWS-managed route table with a route to the internet gateway, so the VPC needs an internet gateway; it needs no EIP to be chosen in automatic mode | `net.nat.internet-gateway` warns; `elasticIp` is ignored for regional |
| REQ-002.7 / PRD-001 SG model | Since the Security Group VPC Association feature a group can be used in other VPCs of the Region | Cross-VPC attachment is a `warn`, not a `block` |
| REQ-002.7 "(by CIDR or source security group)" | Outbound rules may reference a group only of the same or a peered VPC (not through a transit gateway) | `net.sg.reference` covers same and peered |
| REQ-002.8 | A route table can hold one endpoint route per service; a gateway endpoint's route is added by association and cannot be edited | `net.endpoint.one-route-per-service`; no manual route to an endpoint (`net.route.target`) |

## B11. Open questions

| # | Question | Adopted default |
|---|---|---|
| 1 | The settings panel needs a list editor for `routes`, `inbound`, `outbound` | Helpers in `config.ts`; the field kind is a core change |
| 2 | Should `canReach` in core accept `{ port, protocol }`? | The module's own function does; the core wrapper keeps three arguments |
| 3 | Which config key marks an EC2 instance as having a public address? | `associatePublicIp`, `publicIp` or `elasticIp`, else the subnet's `autoAssignPublicIp` |
| 4 | Do other modules' resources (ALB, EC2, RDS) attach security groups with edges? | Yes, any edge to a `security-group` node, or `config.securityGroupIds` |
| 5 | AZ inside the VPC (PRD-001) or inside the Region? | Inside the VPC |
| 6 | The core contract says a public subnet routes `0.0.0.0/0` to an internet gateway; PRD-002.5 and AWS say any route to one | Any route (`isPublicSubnet`); the core doc comment needs the same wording |
