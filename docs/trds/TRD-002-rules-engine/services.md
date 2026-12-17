# TRD-002 · Services rules (PRD-003)

> Load this when you work on service placement, the connection matrix, service config keys, instance types or the "Try it" examples of the 13 services. The network half of TRD-002 (VPC, subnets, routes, reachability) lives in `README.md` next to this file.

status: draft · owner: Matheus · reviewed: 2026-12-16 · PRD: `../../product/prds/PRD-003-service-rules/README.md` · ADR: `../../adr/0005-connection-matrix.md` · code: `src/modules/services/`

## 1. What was built

Module `src/modules/services` implements every PRD-003 requirement (all phase `skeleton`), with the simplifications listed in 9.

| File | Role |
|---|---|
| `components.ts` | `ComponentDefinition[]` for `ec2`, `auto-scaling-group`, `alb`, `nlb`, `lambda`, `rds`, `elasticache`, `dynamodb`, `s3`, `sqs`, `api-gateway`, `cloudfront`, `route53` |
| `rules.ts` | Placement rules (REQ-003.3 to .10, .17 to .19) and, re-exported, the connection rules |
| `connectionRules.ts` | The rules that enforce the matrix and its conditions (REQ-003.1, .11 to .16, .20) |
| `connections.ts` | The default-deny connection matrix (data) and its lookups |
| `topology.ts` | Helpers over the design: subnet lists, AZ of a subnet, internet gateway, free addresses |
| `instanceTypes.ts` | Typed table of real EC2 instance type specs, with doc URLs |
| `examples.ts` | One minimal valid `Example` per service ("Try it") |
| `ids.ts` | Service ids and the ids of other modules the rules must know |
| `testing.ts` | Test support: stand-in network components and stubbed network facts (not discovered) |
| `src/integration/examples.test.ts` | Cross-module check of every module's `examples.ts` (see 7) |

### Plugging in

- `components.ts`, `rules.ts`, `examples.ts` follow the conventions of `docs/engineering/README.md` section 4.
- **New convention: `src/modules/<name>/connections.ts`**, default export `ConnectionEntry[]`. The services module reads every such file with `import.meta.glob('/src/modules/*/connections.ts')` (in `connections.ts`) so the clients, containers and observability modules add their own pairs without touching services files. A pair that no module lists is refused.

## 2. Placement model

Hierarchy assumed from PRD-001/PRD-002: `region > vpc > az > subnet`. Global services sit at the canvas root.

| Component | Parent | Notes |
|---|---|---|
| `ec2` | `subnet` | |
| `auto-scaling-group` | `vpc` | spreads over `config.subnetIds` |
| `alb`, `nlb` | `vpc` | one node per AZ of `config.subnetIds` |
| `rds`, `elasticache` | `subnet` | primary placement; the DB or cache subnet group is `config.subnetIds` |
| `lambda` | `region` (default) or `vpc` | dropping it on a VPC attaches it: `subnetIds` and `securityGroupIds` then apply |
| `s3`, `dynamodb`, `sqs`, `api-gateway` | `region` | |
| `cloudfront`, `route53` | canvas root (no parent) | global |

**Subnet lists.** `config.subnetIds` is an array of subnet node ids (a comma separated string is also accepted, because the settings form has no node picker yet). **Empty means automatic**: every subnet of the component's VPC, except that an internet-facing ALB or NLB prefers the VPC's public subnets. Automatic is what keeps a drop valid in a valid network, since the rules run on the design with the component's default config and a blocking finding refuses the drop. The reverse is intended: dropping an ALB onto a VPC that has subnets in one AZ only is refused ("needs two AZs"). `selectSubnets` (`topology.ts`) is the single reader of this contract.

**Auto selection of an internet-facing load balancer.** Per AZ, the public subnets when the AZ has any, otherwise its other subnets, so public subnets in one AZ only still give two AZs (the `public-subnets` warning then fires, as REQ-003.4 says).

**Free addresses (REQ-003.17).** `free = usable(subnet.config.cidr) - used`, usable = block size minus 5 (REQ-002.11). `used` counts one address per component placed in the subnet (ElastiCache: one per node), one per VPC-attached Lambda, and `ceil(desiredCapacity / subnets)` per Auto Scaling group using the subnet. Load balancers are not counted. This is a model, not AWS behaviour: AWS does not publish per-service address use. Decision: the finding is blocking and keyed per subnet, so dropping an instance that takes a load balancer subnet below 8 free addresses is refused too ("the load balancer could not scale"); AWS itself would not refuse the instance.

## 3. Rules

All blocking unless noted. Each rule has `docUrl` (verified live on 2026-12-16), `req`, `lesson`, and `what`/`why` explanations.

| Rule id | REQ | Severity | Doc |
|---|---|---|---|
| `svc.ec2.in-subnet` | 003.3 | block | AWSEC2 using-vpc |
| `svc.asg.in-vpc` | 003.3 | block | autoscaling auto-scaling-benefits |
| `svc.asg.subnets` | 003.3 | block | autoscaling asg-in-vpc |
| `svc.alb.in-vpc`, `svc.alb.two-azs` | 003.4 | block | elasticloadbalancing application-load-balancers |
| `svc.alb.internet-gateway` | 003.4 | block | elasticloadbalancing create-application-load-balancer |
| `svc.alb.public-subnets` | 003.4 | **warn** | autoscaling asg-in-vpc |
| `svc.alb.subnet-size` | 003.17 | block under 8 free, **warn** under /27 | application-load-balancers |
| `svc.nlb.in-vpc`, `svc.nlb.subnets` | 003.5 | block | network-load-balancers |
| `svc.rds.in-subnet`, `svc.rds.subnet-group` | 003.6 | block | USER_VPC.WorkingWithRDSInstanceinaVPC |
| `svc.rds.standby-az` | 003.18 | block | Concepts.MultiAZSingleStandby |
| `svc.rds.public-access` | 003.19 | block (private subnet) + **warn** (exposed) | USER_VPC.WorkingWithRDSInstanceinaVPC |
| `svc.elasticache.in-subnet`, `svc.elasticache.subnet-group` | 003.7 | block | SubnetGroups |
| `svc.s3.regional`, `svc.dynamodb.regional`, `svc.sqs.regional`, `svc.api-gateway.regional` | 003.8 | block | creating-buckets-s3; General Reference endpoints pages |
| `svc.lambda.placement`, `svc.lambda.vpc-config` | 003.9 | block | lambda configuration-vpc |
| `svc.cloudfront.global`, `svc.route53.global` | 003.10 | block | CloudFront Introduction; General Reference r53 |
| `svc.conn.from-<id>` (13), `svc.conn.from-clients`, `svc.conn.from-other` | 003.1, .11, .14, .15, .16, .20 | block | per source, see `connectionRules.ts` |
| `svc.conn.vpc-link` | 003.12 | block | apigateway set-up-private-integration |
| `svc.conn.cloudfront-vpc-origin` | 003.14 | block | private-content-vpc-origins |
| `svc.conn.route53-alias-target` | 003.15 | block | routing-to-api-gateway |
| `svc.conn.public-entry` | 003.1 | block | elasticloadbalancing how-elastic-load-balancing-works |
| `svc.conn.network-path` | 003.21 | warn | vpc vpc-security-groups |
| `svc.conn.api-gateway-service-integration` | 003.20 | block | apigateway http-api-develop-integrations-aws-services |
| `svc.conn.egress-private-subnet` | 003.13 | block | vpc-nat-gateway |
| `svc.conn.egress-vpc-lambda` | 003.13 | block | lambda configuration-vpc-internet |

## 4. Connection matrix

See the ADR for the decision. Entry fields: `from`, `to`, `integration`, `protocol`, `port?`, `initiator`, `docUrl`, `summary`.

- **Direction.** Edge source to target is the direction requests or data flow. Queue consumers are drawn `sqs -> consumer`, with `initiator: 'target'` (the consumer polls).
- **`initiator`** drives REQ-003.13: `source` or `target` means that end opens the connection; `managed` means an AWS service does it outside your VPC (Lambda event source mappings, S3 notifications, API Gateway and ALB invoking Lambda, replication), so no VPC path is required.
- **Scope.** Every edge is judged, whatever its `type`. An edge is judged when at least one end is a service or `clients` and neither end is a network configuration component (`route-table`, `internet-gateway`, `nat-gateway`, `security-group`, `vpc-endpoint`, `vpc-peering`: the network module judges those, see 6). An edge between a service or `clients` and a container (`region`, `az`, `vpc`, `subnet`) is refused. A node cannot connect to itself.
- **Refusal text.** `what` names the pair by label and id (`Application Load Balancer (alb) cannot connect to S3 bucket (s3)`); `why` adds a specific reason for the pairs learners try most, the opposite direction when that one is supported, and the list of what the source can connect to.
- **Conditions on listed pairs** are separate rules (`svc.conn.vpc-link`, `.cloudfront-vpc-origin`, `.route53-alias-target`, `.public-entry`, `.api-gateway-service-integration`, `.egress-*`), so the generated pair test covers membership only. A pinned list of all 75 pairs in `connections.test.ts` makes every matrix change a deliberate test change.
- **Network path.** `svc.conn.network-path` asks the network module, for every `traffic` edge into a VPC, the question the simulation asks (`edgeReach` in `core/sim/paths.ts`: the edge's port, else the target's listener port), so a warning before a run and a blocked hop in a run give the same reason. It skips edges from API Gateway and CloudFront (their VPC link and VPC origin rules judge those), edges out of a VPC (the egress rules) and what `public-entry` already refuses. A public Route 53 record pointing at an internal load balancer is warned on its own, because the network trace does not know load balancer schemes. It warns rather than blocks: AWS accepts the design, the requests just fail, and a learner builds a network in steps.
- **Public path.** An instance (or Auto Scaling group) is reachable from the internet, and can use the internet gateway for itself, only in public subnets **and** with `associatePublicIp` on (`hasPublicPath`). A public subnet alone is not enough. `clients -> ec2`, `api-gateway -> ec2`, `cloudfront -> ec2` and the egress rule all use it.

The matrix lists 75 ordered pairs: 67 between services (of 169 possible) and 8 from `clients`. `connections.test.ts` generates all 169 service pairs and asserts each is either listed (accepted, with its doc URL) or refused naming the pair.

## 5. Config keys (contract for simulation, Terraform, templates, lessons)

Keys are stable: never rename or remove one; add with a default. Unknown keys survive. Types: `s` string, `n` number, `b` boolean, `ids` array of node ids (or comma separated text).

| Component | Keys (default) |
|---|---|
| `ec2` | `instanceType` s (`t3.micro`, a row of `instanceTypes.ts`), `associatePublicIp` b (false), `ebsEncrypted` b (true) |
| `auto-scaling-group` | `subnetIds` ids ([]), `instanceType` s (`t3.micro`), `minSize` n (1), `maxSize` n (4), `desiredCapacity` n (2), `associatePublicIp` b (false), `healthCheckType` `ec2`/`elb` (`elb`), `scalingMetric` `none`/`cpu`/`requests-per-target` (`cpu`), `targetValue` n (60), `ebsEncrypted` b (true) |
| `alb` | `scheme` `internet-facing`/`internal` (`internet-facing`), `subnetIds` ids ([]), `listenerProtocol` `HTTP`/`HTTPS` (`HTTPS`), `listenerPort` n (443), `idleTimeoutSeconds` n (60), `deletionProtection` b (false), `dropInvalidHeaders` b (false), `accessLogsBucketId` s ('' = no access logs; an `s3` node id) |
| `nlb` | `scheme`, `subnetIds`, `listenerProtocol` `TCP`/`UDP`/`TLS` (`TCP`), `listenerPort` n (443), `crossZone` b (false) |
| `lambda` | `runtime` s (`nodejs22.x`), `architecture` `x86_64`/`arm64`, `memoryMb` n (128), `timeoutSeconds` n (3), `provisionedConcurrency` n (0), `subnetIds` ids ([]), `securityGroupIds` ids ([]) |
| `rds` | `engine` `postgres`/`mysql`/`mariadb` (`postgres`), `instanceClass` s (`db.t3.micro`), `storageGb` n (20), `multiAz` b (false), `publiclyAccessible` b (false), `subnetIds` ids ([]; the DB subnet group), `standbySubnetId` s ('' = RDS chooses), `backupRetentionDays` n (7; 0 turns automated backups off), `deletionProtection` b (false) |
| `elasticache` | `engine` `valkey`/`redis`/`memcached` (`valkey`), `nodeType` s (`cache.t3.micro`), `nodeCount` n (1), `subnetIds` ids ([]) |
| `dynamodb` | `billingMode` `on-demand`/`provisioned`, `readCapacityUnits` n (5), `writeCapacityUnits` n (5), `streamEnabled` b (false), `pointInTimeRecovery` b (false) |
| `s3` | `storageClass` (`STANDARD`), `versioning` b (false), `staticWebsite` b (false), `accessLogsBucketId` s ('' = no server access logs; another `s3` node id) |
| `sqs` | `queueType` `standard`/`fifo`, `visibilityTimeoutSeconds` n (30), `messageRetentionSeconds` n (345600), `delaySeconds` n (0) |
| `api-gateway` | `apiType` `rest`/`http`, `endpointType` `regional`/`edge-optimized`, `customDomain` s (''), `vpcLink` b (false), `throttleRateLimit` n (10000), `throttleBurstLimit` n (5000) |
| `cloudfront` | `vpcOrigin` b (false), `priceClass` (`PriceClass_All`), `defaultTtlSeconds` n (86400), `viewerProtocolPolicy` (`redirect-to-https`), `alternateDomain` s ('') |
| `route53` | `zoneName` s (`example.com`), `zoneType` `public`/`private`, `routingPolicy` (`simple`), `ttlSeconds` n (60) |

The value in brackets is what a new node gets. The keys added for the best practices (`ebsEncrypted`, `deletionProtection`, `dropInvalidHeaders`, `accessLogsBucketId`, `backupRetentionDays`, `pointInTimeRecovery`) read, when a saved file lacks them, as what AWS does when nothing is set: unencrypted EBS, no protection, no logs, 1 day of RDS backups, no point-in-time recovery. The rules and Terraform agree on that ([best-practices.md](best-practices.md) section 4).

Palette categories: `compute` (ec2, auto-scaling-group, lambda), `data` (rds, elasticache, dynamodb, s3), `messaging` (sqs), `edge` (alb, nlb, api-gateway, cloudfront, route53). Icon key equals the component id.

**Instance types.** `instanceTypes.ts` exports `INSTANCE_TYPES` (65 rows: t3, t4g, m5, m6i, m7g, m7i, c5, c6i, c7g, c7i, r5, r6i, r7g, r7i in the sizes up to 4xlarge), `getInstanceType`, `INSTANCE_TYPE_OPTIONS` and `maxPrivateIpv4`. Fields: `vcpu`, `memoryGiB`, `baselineGbps`, `burstGbps`, `maxEnis`, `ipv4PerEni`, `arch`, `docUrl`. Source: the EC2 Instance Types guide (`gp.html`, `co.html`, `mo.html`), read on 2026-12-16. PRD-007 derives its pod cap from `maxEnis` and `ipv4PerEni`.

## 6. Network contract this module relies on

The network module (PRD-002) owns these; they are assumptions to confirm when the two merge.

1. Nesting `region > vpc > az > subnet`, so a subnet's AZ is its `az` ancestor.
2. Subnet `config.cidr` holds the subnet CIDR (used for REQ-003.17).
3. `isPublicSubnet(design, subnetId)` from `@/core/reachability` decides public or private (never a label).
4. `canReach(design, fromId, toId)` answers REQ-003.13. It is called with a private EC2 or Auto Scaling group, or a VPC-attached Lambda as `from`, and an S3, DynamoDB, SQS, API Gateway or Lambda node as `to`. It must return `reachable: false` with a `blockedAt` note when neither a NAT gateway path nor a VPC endpoint for that service exists, and `true` otherwise.
5. Edges that touch `route-table`, `internet-gateway`, `nat-gateway`, `security-group`, `vpc-endpoint` and `vpc-peering` are exempt from the connection matrix, so **the network module must judge them with its own rules** (or list their pairs in its `connections.ts`, which then also covers them here). Merge check: nothing refuses `s3 -> security-group` today.
6. An internet gateway is attached to a VPC when an `internet-gateway` node is inside the VPC, linked to it by an edge, has `config.vpcId` set to it, or when any subnet is public (`hasInternetGateway`). A single network-owned fact would replace this.
7. Security groups are `security-group` nodes inside the VPC; Lambda lists them in `securityGroupIds`.

## 7. Tests

`npm test` runs, for this module: `rules.test.ts` (allowed and refused or warned case per placement rule, doc URL per rule, registration through the real `core/bootstrap`), `connections.test.ts` (matrix integrity, all 169 generated pairs, one allowed and one refused case per condition rule, REQ-named scenarios), `components.test.ts`, `examples.test.ts`. Tests register stand-in network components and stub the network facts (`testing.ts`), so they pass before the network module is merged.

`src/integration/examples.test.ts` globs every `src/modules/*/examples.ts`, builds each design and asserts no blocking finding and registered components. It is wrapped in `describe.skipIf(!getComponent('vpc'))`: it is skipped until the network module is merged and **must be run after the merge**, where the services examples meet the real network rules (their `cidr` and AZ `zone` config keys are a guess to confirm).

## 8. Decisions

- **Subnet lists in config, automatic by default** (see 2): a design is a tree, so a component spanning subnets cannot be a child of each; config keeps one node per service and the save format simple.
- **Matrix conditions are separate rules**, so membership is testable over all pairs.
- **Node-level switches** model VPC link (`api-gateway.vpcLink`) and VPC origins (`cloudfront.vpcOrigin`) instead of edge settings, so the settings panel can edit them today.
- **`clients` entries** exist because the internet is where load enters (PRD-004); `clients -> rds`, `-> dynamodb`, `-> sqs`, `-> elasticache` are deliberately absent.

## 9. Not modelled, and open questions

Not modelled in the skeleton (each is a matrix entry or rule to add with its doc URL): IP-address targets of load balancers (an IP target is represented by its owning component), Cloud Map targets of HTTP API private integrations, the NLB security-group requirement of VPC origins, Route 53 alias to a VPC interface endpoint or to another record of the same hosted zone (a node is a whole hosted zone, so there is no record to point at), plain non-alias records, HTTP APIs being regional only, the 8 free addresses of NLB subnets (the NLB guide read on 2026-12-16 states none; REQ-003.17 is applied to ALB only).

| # | Question | Adopted default |
|---|---|---|
| 1 | Settings form needs a node picker for `subnetIds`, `securityGroupIds`, `standbySubnetId` (core change: a `nodes` SettingField kind) | text field, comma separated ids |
| 2 | Empty `securityGroupIds` on a VPC-attached Lambda | the VPC default security group is assumed; not verified against a doc |
| 3 | Does an internet-facing NLB also need the internet gateway rule? AWS says yes (create-NLB page) but PRD-003 names ALB only | ALB only |
| 4 | Non-alias Route 53 records (A to an instance, CNAME to a database) | not modelled |
| 5 | A Region-level Lambda reaching a private database | not refused (PRD-003 has no REQ); candidate rule: it needs VPC attachment |
