# TRD-010 Terraform export

> Load this when you write or change a Terraform mapper, the generator, the export refusal, the source map, or the validation script.

status: framework and network + services mappers built · owner: Matheus · reviewed: 2026-12-16 · PRD: `../../product/prds/PRD-010-terraform-export/README.md` · ADR: `../../adr/0008-terraform-export.md`

## 1. What exists

`src/core/terraform/` is the framework. It has no React and no knowledge of any AWS component; the AWS knowledge lives in `src/modules/<m>/terraform.ts` (written after the network and services modules land).

| File | Role |
|---|---|
| `hcl.ts` | Typed HCL model (`HclExpr`, `TfBlock`) with builders (`resource`, `nested`, `str`, `num`, `ref`, `tpl`, `obj`, `list`, `call`, `heredoc`, `fromJson`...) and the printer (`printFile`, `printBlock`). Output is already `terraform fmt`-clean. |
| `mapper.ts` | `TerraformMapper`, `MapContext`, `VariableSpec` and the mapper registry. |
| `discover.ts` | `import.meta.glob('/src/modules/*/terraform.ts')`, default export `TerraformMapper[]`; throws on two files mapping one component. |
| `names.ts` | `sanitizeIdentifier`, `NameAllocator` (unique, valid, deterministic resource names), `slugify`. |
| `generate.ts` | `generateTerraform(design, mappers)`: runs the mappers, orders, assembles files, builds the source map. Pure. |
| `export.ts` | `exportDesign`, `exportDesignZip`, `exportDesignZipBytes`, `downloadTerraformZip`, `blocksForNode`, `nodesAtLine`, `ExportRefusedError`. |
| `safety.ts` | `scanForForbidden(files)`: credentials, backend, assume-role, profile, account id. |
| `coverage.ts` | `mappingCoverage`, `catalogCoverage`, `SKELETON_COMPONENT_IDS`. |
| `scripts/validate-terraform.mjs` | `npm run validate:terraform`: fmt, init, validate, tflint over exported designs. |

## 2. Writing a mapper

```ts
// src/modules/network/terraform.ts
import { resource, str } from '@/core/terraform/hcl'
import type { TerraformMapper } from '@/core/terraform/mapper'

const mappers: TerraformMapper[] = [
  { componentId: 'region', map: () => [] }, // a region produces no resource, but must say so
  {
    componentId: 'subnet',
    map: (ctx) => {
      const vpc = ctx.index.ancestorOfType(ctx.node.id, 'vpc')
      if (!vpc) throw new Error('A subnet needs a VPC') // becomes a `mapper-failed` diagnostic
      return [
        resource('aws_subnet', ctx.name(), {
          vpc_id: ctx.ref(vpc.id, 'aws_vpc'),
          cidr_block: ctx.variable({ name: 'cidr_block', type: 'string', default: String(ctx.node.config.cidr) }),
          tags: ctx.tags(),
        }),
      ]
    },
  },
]
export default mappers
```

Rules for mappers:

- **Import only** from `@/core/terraform/hcl` and `@/core/terraform/mapper` (never the index: it imports the discovery that imports you).
- **Pure**: same design, same blocks. No dates, no randomness, no `Math.random`.
- **One mapper per component id**, including components that produce nothing (`region`, `az`, `clients`): an empty array is a statement, a missing mapper is a gap (`unmapped-component` warning, and REQ-010.2 coverage fails in strict mode).
- **Names**: `ctx.name()` for the primary resource of the node, `ctx.name(nodeId, 'suffix')` for the second and later ones of the same node (`web_tg`). Never build names by hand.
- **References**: `ctx.ref(nodeId, 'aws_vpc', 'id')` to read an attribute of another node's resource (or `ctx.ref(ctx.node.id, 'aws_lb', 'arn')` for your own). It records the dependency used for ordering, and the export fails with `unresolved-reference` if nobody produced that address.
- **Variables**: every value the learner typed and could want to change (CIDRs, instance types, sizes) goes through `ctx.variable({ name, type, default })` so the default is the design's value (REQ-010.5). Names are prefixed with the node's resource name unless `scope: 'global'`. The type is checked against the default.
- **Allowed blocks**: `resource`, `data`, `locals`, `output`, `variable`. `terraform`, `provider` and `module` blocks belong to the generator; an attempt is a `forbidden-block` error.
- **Never** emit credentials, `profile`, `assume_role`, a literal password (use the provider's managed-secret option, for RDS `manage_master_user_password = true`), an account id or an ARN containing one: the output scan refuses the whole export (`forbidden-content`). When an ARN needs the account, build it from `data "aws_caller_identity" "current"` (`data.aws_caller_identity.current.account_id`) so the id is resolved by Terraform, never written.
- **Provenance**: blocks get the mapped node as origin automatically. A block that comes from a connection sets `edgeId` (and `nodeIds` when several nodes are involved).
- Expressions come from builders only. Strings are escaped (including `${` and `%{`), identifiers and references are validated, hostile node names stay inert text.

## 3. Output layout

```
<design-slug>-terraform/
  versions.tf    terraform { required_version, required_providers { aws = { source, version = "<exact>" } } }
  providers.tf   provider "aws" { region = var.region, default_tags }  (no credentials, no profile)
  variables.tf   variable "region" first, then mapper variables sorted by name
  main.tf        resources and data sources, dependency-ordered; "# <node name> (<component>)" above each node's first block
  outputs.tf     output "region" plus mapper outputs
  README.md      says the code was never applied; how to init/validate
  .gitignore     .terraform/, state, tfvars
```

Provider pin: `hashicorp/aws` `6.75.0` (latest release on registry.terraform.io on 2026-12-16, published 2026-12-03), constant `AWS_PROVIDER_VERSION` in `generate.ts`; an exact version with no operator. Bumping it is a one-line change plus a run of `npm run validate:terraform`. Terraform itself: `>= 1.9.0` (what `validate` was run with).

Region: taken from the first `region` node (`config.region`, `config.code`, `config.regionCode`, `config.name` or the node name, whichever looks like a region code), else `us-east-1` with a `region-defaulted` warning. Several region nodes: the first is used, `multiple-regions` warns (multi-region is a planned feature, not in scope).

## 4. Export contract

`exportDesign(design, { mappers?, rules? }) -> { ok, files, sourceMap, violations, warnings, diagnostics }`

- Structural problems (`checkIntegrity`) -> `ok: false`, `invalid-design` diagnostics.
- `evaluateDesign` returns blocking findings -> `ok: false`, no files, `violations` lists them (REQ-010.4). Warnings go to `warnings` and do not refuse.
- Mapper errors, unresolved references, duplicate addresses, variable conflicts or type mismatches, forbidden blocks, secret-looking variables with a default, or forbidden content in the output -> `ok: false`, no files, `diagnostics` explains. Unmapped components, region defaults and node-level dependency cycles are warnings: the export still happens (a cycle between two nodes can still be a valid Terraform graph, for example two security groups and their rule resources; `terraform validate` has the last word).
- `exportDesignZip(design)` returns a `Blob` (`application/zip`), rejecting with `ExportRefusedError` (carries the result). The archive is deterministic (fixed timestamps).
- `downloadTerraformZip(design)` is what the export dialog calls: it downloads through `downloadBlob` or returns the refusal for the dialog to list. The dialog and the code view are not built yet.

## 5. Provenance (REQ-010.7)

`sourceMap: SourceMapEntry[]` with `{ file, startLine, endLine, blockType, address, nodeId, edgeId? }`, 1-based and inclusive, covering the block and not its comment. A variable declared by several nodes has one entry per node; the provider block, `var.region` and `output.region` belong to the region node. `blocksForNode(sourceMap, nodeId)` is what the code view highlights on selection; `nodesAtLine(sourceMap, file, line)` answers a click in the code view. The ranges are computed by the same printer that writes the text, and a test checks each range against the real file.

## 6. Validation pipeline (REQ-010.3)

`npm run validate:terraform -- [--fixture] [--keep] [--require-tflint] [--out dir] [design.json ...]`. The script loads the exporter through a Vite SSR server (so `@/` aliases and `import.meta.glob` behave as in the app), exports each design to a temp directory and runs, with every `AWS_*` and `TF_VAR_*` variable stripped from the environment:

1. `terraform fmt -check -recursive`
2. `terraform init -backend=false`
3. `terraform validate -json`
4. `tflint --init` and `tflint --recursive` with the AWS ruleset (`tflint-ruleset-aws` pinned to `0.50.0`, latest on 2026-12-16) **only when `tflint` is installed**; otherwise the row says `SKIPPED (tflint not installed)` and the summary says it is not a pass. `--require-tflint` makes a skip a failure; the CI job must use it.

Exit code 1 when any design fails fmt, init, validate or tflint, or is refused by the export; 2 for usage errors.

**Result on this machine (Terraform 1.9.8, Windows, no tflint, no AWS credentials, registry reachable):** the fixture design (fake `vpc` and `subnet` mappers, `--fixture`) exports and passes `fmt`, `init` (downloads `hashicorp/aws` 6.75.0) and `validate`; tflint skipped. A deliberately wrong attribute added by hand to the exported `main.tf` made `terraform validate` fail with "Unsupported argument", so `validate` is checking against the real provider schema.

**Provider download behind a blocked network** (the registry was reachable here, so this path was not exercised on this machine). `init` needs the provider binary (~600 MB unpacked), once. The plugin cache (`TF_PLUGIN_CACHE_DIR`, set by the script to a folder in the OS temp directory) shares it between designs and runs. If registry.terraform.io is unreachable (CI without egress), build a filesystem mirror on a machine that can reach it and point the script at it:

```sh
# once, with network: writes registry.terraform.io/hashicorp/aws/6.75.0 for the current platform
mkdir mirror && cd mirror && cat > versions.tf <<'EOF'
terraform { required_providers { aws = { source = "hashicorp/aws", version = "6.75.0" } } }
EOF
terraform providers mirror -platform=linux_amd64 ./out

# later, offline
TF_PLUGIN_MIRROR=/path/to/out npm run validate:terraform -- --fixture
```

With `TF_PLUGIN_MIRROR` the script writes a CLI config (`provider_installation { filesystem_mirror { ... } }`) and exports `TF_CLI_CONFIG_FILE`, so `init` never contacts the registry. In CI, cache the mirror directory keyed by `AWS_PROVIDER_VERSION`. This is the "cached provider mirror" the PRD metric names.

Safety net on top of the script: the vitest suite also runs `terraform fmt -check` over a full export and over a block set that exercises every printer feature (skipped politely, as a skipped test, when the binary is missing).

## 7. Tests

| File | Covers |
|---|---|
| `__tests__/hcl.test.ts` | Escaping (`${`, `%{`, quotes, control characters), identifier and reference validation, layout, heredocs, line ranges, `terraform fmt` equality. |
| `__tests__/export.test.ts` | REQ-010.1 (zip, pinned provider, determinism), .4 (refusal), .5 (variables), .6 (scan, forbidden blocks, hostile names), .2 and .7 framework side, ordering, diagnostics, download helper, `fmt -check` on a full export. |
| `__tests__/coverage.test.ts` | Coverage helper, registry, duplicate detection. The catalog-wide check is a list of `todo`s while mappers are missing and **fails** when `STRICT_TF_COVERAGE=1`. Turn that variable on in CI once the module mappers have merged. |
| `__tests__/fixtures.ts` | Fake `region`/`vpc`/`subnet` mappers and a design, shared by tests and `--fixture`. They are test-only and are not discovered. |

## 8. Decisions

See ADR-0008. In short: a typed HCL model rather than string templates; mappers per component in the module that owns the knowledge; the generator, not the mappers, owns `terraform`, `provider`, variables, outputs and the scan; one export refuses rather than half-exports.

## 9. Open questions (defaults adopted)

| # | Question | Adopted default |
|---|---|---|
| 1 | What config key holds a region node's code? | Answered by the network TRD: `config.code`. The generator still also accepts `region`, `regionCode`, `name` and the node name, and falls back to `us-east-1` with a warning. |
| 2 | Edges as mappers (peering routes, explicit dependencies)? | Not in the contract. A node mapper can read `ctx.index.edgesOf(node.id)` and set `edgeId` on its blocks. Add an edge mapper type when a real case needs it. |
| 3 | One `main.tf` or a file per area? | One `main.tf`; the source map already carries the file, so splitting later changes no consumer. |
| 4 | Pin policy for the provider | Exact `6.75.0`; bump deliberately, with a validate run. |
| 5 | Terraform `>= 1.9.0` | Matches the CLI the export is validated with here; widen after testing an older CLI. |
| 6 | `tflint` | Not installed here; the script reports it skipped. CI must install it and pass `--require-tflint`. |

## 10. Mappings of the network and services modules

`src/modules/network/terraform.ts` and `src/modules/services/terraform.ts`. Config keys come from `docs/trds/TRD-002-rules-engine/README.md` B1 and `services.md` section 5. Nodes that are only drawn (`region`, `az`, `clients`) map to nothing, on purpose.

| Component | Resources |
|---|---|
| `vpc` | `aws_vpc` (CIDR is a variable) |
| `subnet` | `aws_subnet` (CIDR variable, `availability_zone = "${var.region}<zone>"` from the AZ ancestor, `map_public_ip_on_launch`) |
| `internet-gateway` | `aws_internet_gateway` |
| `nat-gateway` | zonal: `aws_eip` + `aws_nat_gateway` (`elasticIp: false` is a private NAT); regional: `aws_nat_gateway` with `availability_mode = "regional"` |
| `route-table` | `aws_route_table`, one `aws_route` per stored non-local route (igw, NAT, peering targets), `aws_route_table_association` per drawn subnet edge, `aws_main_route_table_association` when `main` |
| `security-group` | `aws_security_group` + one `aws_vpc_security_group_ingress_rule` / `egress_rule` per rule (so groups can refer to each other) |
| `vpc-endpoint` | `aws_vpc_endpoint`: gateway with the associated `route_table_ids`; interface with its subnet, attached security groups and `private_dns_enabled` |
| `vpc-peering` | `aws_vpc_peering_connection` (same account and Region, `auto_accept`) |
| `ec2` | `data.aws_ami` (Amazon Linux 2023, instance-type architecture) + `aws_instance` (instance type is a variable, IMDSv2 required) + IAM role, policy and instance profile when it points at S3, DynamoDB, SQS or Lambda |
| `auto-scaling-group` | `data.aws_ami`, `aws_launch_template`, `aws_autoscaling_group`, target-tracking `aws_autoscaling_policy` (CPU, or requests per target behind an ALB), same IAM glue as `ec2` |
| `alb`, `nlb` | `aws_lb`, one `aws_lb_target_group` per kind of target, `aws_lb_listener` (HTTPS/TLS read a `certificate_arn` variable, empty by default: the design holds no certificate), and per drawn edge `aws_lb_target_group_attachment`, `aws_autoscaling_attachment`, or `aws_lambda_permission` + attachment |
| `lambda` | `aws_lambda_function` (code package is a `package` variable), IAM role with managed policies for logging, VPC access, SQS and DynamoDB streams and an inline policy for the services it points at, `aws_lambda_alias` + `aws_lambda_provisioned_concurrency_config` when provisioned |
| `rds` | `aws_db_subnet_group` + `aws_db_instance` (class and storage are variables, `manage_master_user_password = true`: no password in the code) |
| `elasticache` | `aws_elasticache_subnet_group` + `aws_elasticache_replication_group` (valkey, redis) or `aws_elasticache_cluster` (memcached) |
| `dynamodb` | `aws_dynamodb_table` (on-demand or provisioned, optional stream) |
| `s3` | `aws_s3_bucket`, versioning, website or public-access-block, `aws_s3_bucket_notification` + permissions for Lambda and SQS targets, `aws_s3_bucket_policy` for CloudFront readers |
| `sqs` | `aws_sqs_queue` (FIFO naming, redrive to a queue it points at), `aws_lambda_event_source_mapping` per consumer, `aws_sqs_queue_policy` for S3 producers |
| `api-gateway` | REST: `aws_api_gateway_rest_api`, resource, method, integration per target (Lambda proxy, DynamoDB PutItem and SQS SendMessage with an IAM role, HTTP proxy to ALB, NLB through a VPC link, EC2), deployment, stage, throttling, optional custom domain. HTTP: `aws_apigatewayv2_api`, integration, route, stage, optional VPC link and domain |
| `cloudfront` | `aws_cloudfront_cache_policy` (default TTL), `aws_cloudfront_distribution` with one origin per target (S3 with origin access control, ALB/NLB, optionally a VPC origin, EC2, API Gateway, Lambda function URL), a placeholder origin when nothing is connected |
| `route53` | `aws_route53_zone` (private zone gets the VPC) + one `aws_route53_record` per target (alias to ALB/NLB, CloudFront, website bucket, custom domain; CNAME to an API without one) with the routing policy |

Variables are exposed for the region, VPC and subnet CIDRs, instance types, DB and cache classes, the Lambda package and certificate ARNs. Route and security group rule CIDRs stay literal.

**Edges the export does not turn into code** (listed in a comment on the block when a mapper skips a target it was asked to map): API Gateway to S3, and an HTTP API to DynamoDB (both need request mappings the playground does not model); a REST API to a private ALB (AWS needs an NLB there); S3 to S3 replication, DynamoDB to DynamoDB global tables, RDS replicas and Lambda to Lambda invocation beyond the IAM permission. Lambda, EC2 and ASG roles only grant the actions named in `accessStatements` (services mapper).

**Cross-module imports.** `services/terraform.ts` reads the network module's wiring helpers (`securityGroupsOf`) through `@/modules/network/terraform` (`securityGroupRefs`) and its own `selectSubnets`.

**Mapped to nothing, on purpose.** `clients` (`src/modules/clients/terraform.ts`) is the learner's users on the internet. The observability components (`src/modules/observability/terraform.ts`: `agent-newrelic`, `agent-datadog`, `agent-cloudwatch`, `agent-otel`, `agent-fluent-bit`, `backend`) are software on a host and vendor services outside AWS; the AWS provider has no resource for them, and the playground models no log group or dashboard, so none is generated. The mapper exists so the coverage test sees a statement, not a gap.

**Templates.** `exampleDesigns.ts` also exports `templateDesigns()` (every `src/modules/*/templates.ts`); `npm run validate:terraform -- --examples --ha` runs the examples of every module, the starter templates and the HA web design (REQ-010.3).

**Observed discrepancy.** The services `examples.ts` writes AZ `config.zone` as a full name (`us-east-1a`); the network contract says one letter (`a`). The mappers accept both (the last letter is used).

## 11. Needed from other modules

- **network / services**: nothing blocking. Optional: a shared accessor for "the Region code of this design" so the generator stops guessing (open question 1 is answered, but each module could expose it).
- **clients (PRD-004), containers (PRD-007), observability (PRD-009)**: add `src/modules/<m>/terraform.ts` when they ship; `STRICT_TF_COVERAGE=1` fails until every registered component has a mapper.