# TRD-009 Observability agents

> Load this when you work on agent placement (host, DaemonSet, daemon, sidecar, Lambda extension), the "cannot ship data" warnings, PrivateLink availability, the signals an agent collects, or the numbers the simulation needs for agent overhead and telemetry.

status: draft · owner: Matheus · reviewed: 2026-12-16 · PRD: `../../product/prds/PRD-009-observability-agents/README.md` · ADR: `../../adr/0014-observability-agents.md` · code: `src/modules/observability/`

This is the domain half of PRD-009. The simulation half (REQ-009.4 animated flow, REQ-009.5 overhead in the run) is built when `src/core/sim` exists; section 8 lists what it reads.

## 1. What was built

| File | Role |
|---|---|
| `ids.ts` | Agent ids, `backend`, host component ids, modes, host kinds, signals |
| `forms.ts` | REQ-009.1/.2 data: the agent form per host kind (label, mode, other modes, install doc), `agentFormFor`, `agentFormsFor`, `hostKindOf` |
| `signals.ts` | REQ-009.6 data: signals per agent and mode (`yes`/`partial`/`no`), `signalsFor` |
| `privateLink.ts` | REQ-009.3 data: Datadog sites and New Relic data centers with PrivateLink and their endpoint-service Regions |
| `topology.ts` | Reads the design: an agent's host and backend edges, effective mode, Region |
| `egress.ts` | REQ-009.3 analysis (`analyzeAllEgress`, `analyzeEgress`): can the host ship, which hop is missing |
| `rules.ts` | The 16 `obs.*` rules |
| `components.ts` | `agent-newrelic`, `agent-datadog`, `agent-cloudwatch`, `agent-otel`, `agent-fluent-bit` (category `observability`), `backend` (category `external`) |
| `connections.ts` | Matrix entries (ADR-0005): each agent to `ec2`, `auto-scaling-group`, `lambda` (15 entries) |
| `overhead.ts`, `plan.ts` | Data for the simulation round: overhead, telemetry volume, `telemetryPlan(design)` |
| `examples.ts` | One minimal valid design per component (each builds with no finding at all) |
| `testkit.ts` | Test support (not discovered) |
| `src/content/lessons/en/{agent-newrelic,agent-datadog,agent-cloudwatch,agent-otel,agent-fluent-bit,backend,compare-observability-agents}.md` | REQ-009.7 lessons |

## 2. Attachment model (ADR-0014)

An agent is a node. It is attached to its host by an edge **from the agent to the host**, and ships to a backend by an edge **from the agent to a `backend` node**. The parent of an agent is where the learner drops it and carries no meaning; the edge `type` is never read. Hosts: `ec2`, `auto-scaling-group`, `lambda`, `eks-cluster`, `eks-node-group`, `fargate-profile`, `ecs-cluster`, `ecs-service`. The container ids are referenced by string only; the containers module (PRD-007) is not required for this module to work.

| Host component | Host kind | Notes |
|---|---|---|
| `ec2`, `auto-scaling-group` | `ec2` | |
| `eks-node-group` | `eks-ec2` | |
| `eks-cluster` | `eks-ec2`, or `eks-fargate` when it contains Fargate profiles and no node group | assumes profiles and node groups are descendants of the cluster |
| `fargate-profile` | `eks-fargate` | |
| `ecs-cluster`, `ecs-service` | `ecs-fargate` when `config.launchType` is `fargate`, else `ecs-ec2` | contract needed from the containers module |
| `lambda` | `lambda` | |

## 3. Forms (REQ-009.1, REQ-009.2)

`agentFormFor(hostType, agentId, hostConfig?)` returns `{ label, mode, modes, summary, docUrl, hostKind }` or `undefined`. The palette uses `agentFormsFor(hostType)`. Default form per host kind (`modes[0]`; other supported modes in brackets):

| Agent | EC2 | EKS on EC2 | EKS Fargate | ECS on EC2 | ECS Fargate | Lambda |
|---|---|---|---|---|---|---|
| `agent-newrelic` | host-agent | daemonset [sidecar] | sidecar | daemon [sidecar] | sidecar | lambda-extension |
| `agent-datadog` | host-agent | daemonset [sidecar] | sidecar | daemon [sidecar] | sidecar | lambda-extension |
| `agent-cloudwatch` | host-agent | daemonset | none | daemon | none | lambda-extension (Lambda Insights) |
| `agent-otel` | host-agent | daemonset [sidecar] | sidecar | daemon [sidecar] | sidecar | lambda-layer (ADOT) |
| `agent-fluent-bit` | host-agent | daemonset [sidecar] | sidecar (built-in log router) | sidecar (FireLens) [daemon] | sidecar (FireLens) | none |

Config `mode` is `auto` (the default form) or one of `host-agent`, `daemonset`, `daemon`, `sidecar`, `lambda-extension`, `lambda-layer`.

## 4. Rules

| Rule id | Sev | REQ | What it says | Doc |
|---|---|---|---|---|
| `obs.backend.placement` | block | 009.2 | a backend is outside every Region (`assumed`: a modelling choice) | New Relic network page |
| `obs.attach.target` | block | 009.2 | an agent edge goes to compute or a backend; into an agent is the wrong way round (agent on S3 refused) | CloudWatch agent install |
| `obs.attach.daemonset-fargate` | block | 009.2 | a DaemonSet does not run on EKS Fargate | eks `fargate.html` |
| `obs.attach.daemon-fargate` | block | 009.2 | an ECS daemon service does not run on Fargate | ecs `ecs_service-options.html` |
| `obs.attach.lambda-form` | block | 009.2 | on Lambda only an extension or layer; Fluent Bit never | lambda `extensions-api-partners.html` |
| `obs.attach.no-form` | block | 009.2 | the vendor has no form on that compute (CloudWatch agent on Fargate) | CloudWatch Container Insights with ADOT |
| `obs.attach.mode` | block | 009.2 | the chosen mode is not one of the host's forms | eks `fargate.html` |
| `obs.attach.single-host`, `.duplicate`, `.unattached` | warn | 009.2 | one node is one installation; two of a kind on a host; no host yet (`assumed`) | |
| `obs.backend.vendor` | warn | 009.3 | a vendor agent drawn to another vendor's backend, or the CloudWatch agent to any backend (`assumed`) | Datadog Agent |
| `obs.backend.missing` | warn | 009.4 | an agent that ships to a vendor has no backend drawn (`assumed`) | New Relic network page |
| `obs.egress.internet` | warn | 009.3 | no route to a NAT or internet gateway; the finding says the route table's own words | NAT gateways |
| `obs.egress.privatelink-datadog` | warn | 009.3 | site without PrivateLink, endpoint service in another Region, no interface endpoint for Datadog in the VPC, or the endpoint is unreachable | Datadog PrivateLink |
| `obs.egress.privatelink-newrelic` | warn | 009.3 | same for New Relic data centers | New Relic PrivateLink |
| `obs.egress.cloudwatch-endpoints` | warn | 009.3 | the host has no internet path and lacks an interface endpoint: `monitoring` and `logs` for the CloudWatch agent (Lambda Insights: `logs`; ADOT to AWS: `monitoring`, `logs`, `xray` by signal; Fluent Bit to CloudWatch Logs: `logs`) | CloudWatch interface endpoints |

Severity: `block` where the vendor or AWS does not support the form; `warn` for unfinished or non-working designs, as the severity policy in TRD-002 A5 says.

## 5. Egress analysis (REQ-009.3)

`analyzeAllEgress(design)` returns, for each (agent, host) pair, `{ destination, path, natGatewayId?, problems[] }`. A problem has `kind` (`internet`, `privatelink-site`, `privatelink-region`, `privatelink-endpoint`, `aws-endpoints`), the nodes involved (the agent, its host, and the node that blocks), `missingHop` in learner words, `why` and `docUrl`. Memoised per design object.

- **To a vendor over the internet** (default `config.connectivity: 'internet'`): `canReach(design, host, backend | 'internet')`. When blocked, `missingHop` is the explanation of the blocking hop (`route table: no route to a NAT or internet gateway...`). When it works, the NAT gateway on the path is returned.
- **To a vendor over PrivateLink** (`connectivity: 'private-link'`; Datadog and New Relic only): the site must offer it (`privateLink.ts`); the VPC's Region must be one where the endpoint service exists, else a warning asks for a cross-Region link; the VPC must hold an interface `vpc-endpoint` whose `service` contains `datadog` or `newrelic` (the network module's service list has no such value yet, see 9); the host must reach it (`canReach` to the endpoint, which checks the endpoint's security group).
- **To AWS** (CloudWatch agent, ADOT with `exporter: aws`, Fluent Bit with `output: cloudwatch-logs`): fine when the host reaches the internet (NAT or internet gateway) and the agent is not set to `private-link`; otherwise each needed service must have an interface endpoint in the VPC with private DNS on, reachable from the host. With none and no internet path the finding names the route; with some, it names the missing endpoint.
- A host that is not inside a VPC (a Lambda drawn in a Region) has the public internet, so no warning.

Which site: the backend's `config.site` when a backend is wired, else the agent's `config.site` (Datadog `us1`, `us3`, `us5`, `eu1`, `us1-fed`, `us2-fed`, `ap1`, `ap2`, `uk1`; New Relic `us`, `eu`, `jp`).

### PrivateLink availability (read on 2026-12-16)

| Vendor | Site | PrivateLink | Endpoint service Region(s) |
|---|---|---|---|
| Datadog | US1 | yes | us-east-1 |
| Datadog | AP1 / AP2 / UK1 | yes | ap-northeast-1 / ap-southeast-2 / eu-west-2 |
| Datadog | US3, US5, EU1, US1-FED, US2-FED | no | none |
| New Relic | US / EU / JP | yes (needs the Data Plus option) | us-east-1, us-east-2, us-west-2 / eu-central-1 / ap-northeast-1 |

## 6. Signals (REQ-009.6)

`signalsFor(agentId, mode)` returns `signals: { logs, metrics, traces }` as `yes` / `partial` / `no`, `collected` (yes or partial), `primary` (yes), a note, a doc URL and `assumed`. Rows whose behaviour comes from a vendor sentence we read have `assumed: false` (CloudWatch agent, Lambda Insights, Datadog Lambda extension, ADOT Lambda layer, New Relic Lambda extension, Fluent Bit); the others are our reading of the install guide and are `assumed: true`. Fluent Bit: logs `yes`, metrics and traces `partial`.

## 7. Content (REQ-009.7)

Seven lessons in the nine-section format (five agents, `backend`, and the comparison `compare-observability-agents`: host agent vs DaemonSet vs sidecar, push vs pull, vendor agent vs open standard). They pass the content lint (claims linked to vendor or AWS docs). Six glossary terms were added (`DaemonSet`, `Sidecar`, `OpenTelemetry`, `OTLP`, `Lambda extension`, `Fargate`).

## 8. For the simulation round (REQ-009.4, REQ-009.5)

`telemetryPlan(design)` returns one entry per attached agent: `hostId`, `mode`, `signals`, `backendId?`, `destination`, `ships` (false when it has problems: draw the flow as stopped), `path`, `natGatewayId?`, `overhead` (`cpuPercent`, `memoryMb`, `initMs`, `assumed`) and `kbPerMinute` (`TELEMETRY_KB_PER_MINUTE`: logs 500, metrics 120, traces 300, a `partial` signal one quarter, all `assumed`). The simulation owns: multiplying by the host's replicas (instances in the group, nodes, pods, tasks), adding `cpuPercent` to the host's CPU and `memoryMb` to its memory (Lambda: out of the function's memory, plus `initMs` to init time), adding `kbPerMinute` to the processed data of `natGatewayId`, and drawing the flow through `useOverlayStore.virtualEdges` from the host to `backendId` (or to CloudWatch). The only overhead figure that is not an assumption is 50 MB for the Fargate log router (Fluent Bit sidecar), from the EKS Fargate logging guide.

## 9. Differences between the PRD and the docs, and needs from other modules

| Item | Finding | Handling |
|---|---|---|
| REQ-009.6 "Fluent Bit shows logs only" | The Fluent Bit manual calls it an agent for logs, metrics and traces, with Prometheus and OpenTelemetry compatible metrics | Logs are `yes` (primary), metrics and traces `partial`; the UI can show `primary` to get "logs" |
| REQ-009.2 sidecar on EKS and ECS Fargate for every agent | The CloudWatch agent has no Fargate form: AWS covers EKS Fargate with ADOT, and ECS Fargate with an OpenTelemetry collector sidecar and FireLens | `obs.attach.no-form` refuses it and explains |
| REQ-009.2 Lambda "the ADOT layer" | The ADOT Lambda layer is described as an embedded agent, not as an extension | Mode `lambda-layer`, distinct from `lambda-extension` |
| REQ-009.3 "vendor PrivateLink" | Datadog: US1, AP1, AP2, UK1 only. New Relic: endpoint services in six Regions, Data Plus required, other Regions need peering or cross-Region PrivateLink | Encoded in `privateLink.ts`; Region mismatch is a warning |
| ECS daemon on EC2 vs sidecar | Fluent Bit through FireLens is a sidecar on EC2 and on Fargate; the daemon form is also possible on EC2 | Default `sidecar`, `daemon` allowed |

Needs from modules this one does not own (nothing was edited there):

1. **Containers module (PRD-007):** `launchType` (`ec2` or `fargate`) on `ecs-service` and `ecs-cluster`; Fargate profiles and node groups as descendants of `eks-cluster` (used only to classify a cluster as Fargate).
2. **Network module:** `vpc-endpoint` `service` values for vendor PrivateLink (`datadog`, `newrelic`) and for `xray`, so the settings form can offer them; the config accepts any string already, but the select does not list them.
3. **Services module:** `usedAddresses` counts every child of a subnet as one address, agents included; exclude `agent-*` and `backend`.
4. **Canvas / shell:** palette per host (`agentFormsFor(hostType)`), the edge `type` for an agent edge (`traffic` works; nothing reads it), and a node picker for the host and the backend in the settings panel (today the learner draws the edges).
5. **`docs/adr/README.md`:** add the row for ADR-0014 (not edited here to avoid a merge conflict).

## 10. Decisions

| Decision | Why |
|---|---|
| Agent to host edge, not child node | ADR-0014 |
| `connectivity` is a setting on the agent | Vendor PrivateLink needs agent configuration (DNS and endpoints), so the learner states the intent and the playground checks it; CloudWatch with private DNS endpoints also works over the internet name, so the internet setting accepts endpoints too |
| Backend vendor default `other` | A fresh backend never contradicts the first agent wired to it |
| Site lives on the agent, the backend can override | One place to read; the backend node shows the vendor name and, optionally, the site |
| Examples keep the agent in the host's subnet | It reads best; see the address-count note in ADR-0014 |

## 11. Open questions

| # | Question | Adopted default |
|---|---|---|
| 1 | Is the agent list right (PRD-009 open question 1)? | The five agents of the PRD |
| 2 | Should the CloudWatch agent on Fargate be a warning, not a block, for ECS Fargate where a custom sidecar image is technically possible? | Block: no AWS doc describes it |
| 3 | EKS cluster as a host | Accepted, form derived from its descendants; the learner can attach to a node group or a Fargate profile instead |
| 4 | Vendor-specific PrivateLink hostnames per telemetry type (Datadog has about twenty) | One endpoint per vendor; the lesson lists the categories |
