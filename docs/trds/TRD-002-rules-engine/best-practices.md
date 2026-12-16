# TRD-002 · Best practices

> Load this when you add or change a best-practice rule, touch the Best practices tab or the level selector, or add a config key that a practice reads.

status: draft · owner: Matheus · reviewed: 2026-12-16 · ADR: ../../adr/0016-best-practices.md

Best practices are `advice` rules in `src/modules/practices` (security, reliability, efficiency). They are filtered by a level saved in the design (ADR-0016). The engine pieces are in `src/core/rules/practices.ts`.

## 1. Levels

| Level | Runs | Default for |
|---|---|---|
| `production` | every practice (32) | new designs, files without the extension, invalid values, every template except single-ec2 |
| `essentials` | the 11 practices marked E below | single-ec2 and every "Try it" example (`asSmallExample`) |
| `off` | no practice (the `warn` rules tagged with a pillar still show in the tab, under a note that advice is off) | none |

- The level is stored in `design.extensions.bestPractices = { level }`. Read it with `bestPracticesOf(design)` and write it with `setBestPractices(draft, level)` inside one `commit`.
- `ruleApplies(rule, setting)` is the only filter. A rule without `level` (every `block` and `warn`) always runs.

## 2. What advice never does

- Refuse a change: `evaluateChange` refuses only a new `block`.
- Appear in the Terraform export warnings, which list `warn` only.
- Count as a problem: the toolbar chip, the canvas markers and the post-change toast read `useFindings()`, which drops advice; `countProblems` (the project library) filters `evaluateDesign` to `block` and `warn`.

## 3. Catalog

E = essentials, P = production only. A control column value links to `securityhub/latest/userguide/<svc>-controls.html#<svc>-<n>`.

| Id | Practice | Pillar | Source | Level |
|---|---|---|---|---|
| `bp.sec.data-in-public-subnet` | Databases and caches live in private subnets (their parent subnet, an explicit subnet group and the subnet of a Multi-AZ RDS standby) | security | WA SEC05 | E |
| `bp.sec.sg-open-ports` | Security groups open only web ports to the whole internet (22 and 3389 stay with `net.sg.open-admin`) | security | EC2.18 | E |
| `bp.sec.alb-https` | An internet-facing load balancer serves HTTPS | security | ELB.1 | E |
| `bp.sec.cloudfront-https` | CloudFront requires HTTPS from viewers | security | CloudFront.3 | E |
| `bp.sec.app-public-ip` | Servers behind a load balancer have no public IP (cites EC2.9 for Auto Scaling groups too; Security Hub checks their launch template with EC2.25) | security | EC2.9 | E |
| `bp.sec.ecs-public-ip` | ECS tasks get no public IP | security | ECS.2 | E |
| `bp.sec.ebs-encryption` | EBS volumes are encrypted | security | EC2.3 | E |
| `bp.sec.eks-public-endpoint` | The EKS API is private | security | EKS.1 | P |
| `bp.sec.alb-invalid-headers` | An ALB drops invalid HTTP headers | security | ELB.4 | P |
| `bp.sec.s3-website` | A website bucket stays private behind CloudFront (OAC) | security | service guide | P |
| `bp.sec.image-tag` | Container images use a fixed tag or digest, not `latest` | security | service guide (EKS) | P |
| `bp.rel.multi-az` | Compute runs in at least two AZs | reliability | WA REL10 | P |
| `bp.rel.single-instance` | Traffic is not served by one lone instance | reliability | WA REL11 | P |
| `bp.rel.asg-min-capacity` | A fleet behind a load balancer keeps at least two instances | reliability | WA | P |
| `bp.rel.asg-elb-health` | A fleet behind a load balancer uses its health checks | reliability | AutoScaling.1 | E |
| `bp.rel.rds-multi-az` | RDS has a Multi-AZ standby | reliability | RDS.5 | P |
| `bp.rel.rds-backups` | RDS keeps backups for at least 7 days | reliability | RDS.11 | E |
| `bp.rel.rds-deletion-protection` | RDS has deletion protection | reliability | RDS.8 | P |
| `bp.rel.alb-deletion-protection` | An ALB has deletion protection (ELB.6 also covers NLB, which has no such key yet) | reliability | ELB.6 | P |
| `bp.rel.cache-failover` | A Valkey or Redis cache has a replica (Memcached is exempt) | reliability | ElastiCache.3 | P |
| `bp.rel.dynamodb-pitr` | DynamoDB has point-in-time recovery | reliability | DynamoDB.2 | P |
| `bp.rel.s3-versioning` | S3 keeps object versions | reliability | S3.14 | P |
| `bp.rel.sqs-dlq` | A consumed queue has a dead-letter queue (an sqs→sqs edge) | reliability | service guide (SQS) | P |
| `bp.rel.sqs-visibility` | A queue feeding Lambda has a visibility timeout of at least 6× the function timeout | reliability | service guide (Lambda) | E |
| `bp.rel.replicas` | Container services run at least two copies (an ECS service at its scaling minimum, a Deployment at its HPA floor) | reliability | service guide (EKS) | P |
| `bp.cost.gateway-endpoint` | S3 and DynamoDB traffic behind a NAT gateway uses a gateway endpoint | cost | service guide (VPC) | E |
| `bp.perf.cdn-for-website` | A website bucket is served through CloudFront | performance | service guide (S3) | P |
| `bp.sus.lambda-arm64` | Lambda runs on arm64 | sustainability | service guide (Lambda) | P |
| `bp.sus.graviton-instances` | Instances use Graviton where a Graviton family exists | sustainability | WA SUS05 | P |
| `bp.ops.host-telemetry` | Servers send logs and system metrics (an attached agent; a cluster agent covers its node groups) | operational excellence | service guide (CloudWatch) | P |
| `bp.ops.alb-access-logs` | An ALB writes access logs | operational excellence | ELB.5 | P |
| `bp.ops.s3-access-logs` | An S3 bucket writes server access logs (log target buckets are exempt) | operational excellence | S3.9 | P |

Existing `warn` rules with a pillar, shown in the Best practices tab with an "AWS rule" tag: `net.sg.open-admin` (security), `net.nat.cross-az` (reliability), `ctr.eks.nodegroup.public-subnet` (security), `wl.probe.no-readiness` (reliability).

Traffic in these rules means `traffic` edges whose ends are not an observability agent or backend (`trafficInto`, `trafficOutOf` in `kit.ts`). An agent's "installed on" edge is not traffic.

## 4. Config keys and Terraform

| Component | Key | New node | Missing in a file | HCL |
|---|---|---|---|---|
| `ec2` | `ebsEncrypted` | true | false | `root_block_device { encrypted = true }` |
| `auto-scaling-group` | `ebsEncrypted` | true | false | launch template `block_device_mappings { device_name = "/dev/xvda" ebs { encrypted = true } }` |
| `alb` | `deletionProtection` | false | false | `enable_deletion_protection = true` |
| `alb` | `dropInvalidHeaders` | false | false | `drop_invalid_header_fields = true` |
| `alb` | `accessLogsBucketId` | '' | '' | `access_logs { bucket, enabled = true }` and `depends_on` the bucket policy |
| `rds` | `backupRetentionDays` | 7 | 1 | `backup_retention_period` |
| `rds` | `deletionProtection` | false | false | `deletion_protection = true` |
| `dynamodb` | `pointInTimeRecovery` | false | false | `point_in_time_recovery { enabled = true }` |
| `s3` | `accessLogsBucketId` | '' | '' | `aws_s3_bucket_logging` with `target_prefix = "<bucket name>/"` |
| `eks-cluster` | `privateEndpointOnly` | false | false | `endpoint_private_access = true`, `endpoint_public_access = !privateEndpointOnly` |

The "Missing" column is the AWS API default when the argument is not set. The HCL is emitted only when the value differs from it, with two exceptions: `backup_retention_period` is always written, and so is `endpoint_private_access = true`. In the inspector, a missing `backupRetentionDays` shows an empty field while the rule and the HCL read 1.

A log target bucket gets one `aws_s3_bucket_policy`, which merges:

- the CloudFront readers;
- ELB log delivery (principal `logdelivery.elasticloadbalancing.amazonaws.com`, resource `<arn>/AWSLogs/<account id>/*`);
- S3 server access logging (principal `logging.s3.amazonaws.com`, resource `<arn>/*`, `aws:SourceArn` limited to the sending buckets and `aws:SourceAccount` to this account).

The account id comes from a `data "aws_caller_identity"` block that is emitted with the log statements.

When any node has deletion protection on, the generated README gains a "Tear it down" section: `terraform destroy` fails until the protection is turned off.

`node scripts/validate-terraform.mjs --examples` runs `terraform validate` on every example and template.

## 5. UI

- **Problems panel.** A fourth tab, "Best practices", shows:
  - the level selector (Production, Essentials, Off) with a help line;
  - a per-pillar summary;
  - one list per pillar, in Well-Architected order.

  Each item carries tags: the source and control (for example "Security Hub RDS.5"), "Essentials", and "AWS rule" for a `warn`. The other tabs and their counts show `block` and `warn` only.
- **Settings panel.** The section "Best practices for this component" lists the advice for the selected node.
- **Severity badge.** `advice` reads "Best practice", in the brand tone with a light-bulb icon.

## 6. Tests

- `src/modules/practices/rules.test.ts`:
  - registration: URL, pillar, source, lesson, and control against its URL;
  - one good and one bad case per rule;
  - the level filter;
  - `block`/`warn` unchanged across levels;
  - advice never refuses a change nor reaches the export warnings.
- `src/modules/practices/terraform.test.ts`: the HCL of every new key, and the reading of files without the keys.
- `src/features/inspector/__tests__/practices.test.tsx`: the tab, the level switch as one undo step, the empty state, the chip and the settings section.
- The template tests and the container examples test assert zero findings, advice included, at each design's own level. The other modules' example tests check `block` only.

## 7. Open questions

- No key for RDS storage encryption, SQS or ElastiCache encryption, or IMDSv2: the export always turns them on. The S3 public access block is on except for website buckets, which `bp.sec.s3-website` covers. If a learner should see the risk of turning them off, they need a key and a practice.
- An empty subnet group means every subnet of the VPC, public ones included. `bp.sec.data-in-public-subnet` does not flag it; the services rules own the subnet group.
- CloudFront standard logging is not modelled. There is no practice for it yet.
- Per-finding suppression ("not for this design") is not done.
- Rule texts are English fallbacks with i18n keys. There are no translations yet.
- The Well-Architected pages cited (`wellarchitected/latest/...`) carry a "historical reference only" notice. Moving the links to the current framework pages is pending.
- A Kubernetes resource-limits practice was considered and dropped: the cited EKS page does not recommend it as such.
