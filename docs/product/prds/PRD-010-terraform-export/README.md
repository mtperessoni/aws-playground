# PRD-010 Terraform export

> Load this when you work on turning a design into Terraform: resource mapping, validation with terraform validate and tflint, the export refusal on violations, and the node-to-code view.

status: in-review
owner: Matheus · approver: Matheus · reviewed: 2026-12-16 · vision: ../../vision.md · TRD: none yet (../../trds/TRD-010-terraform-export/README.md)

## Problem and evidence

A learner who has built and tested a design wants to see what it looks like as infrastructure as code, and the code must be valid, or it teaches the wrong syntax. Evidence: the owner's narration ("converter o código desse playground em Terraform… garantir que a nossa infra Terraform é válida"), named as an extra.

## Users and scenarios

| Who | Triggers or does | Gets |
|---|---|---|
| Learner | Exports a design | A folder of valid Terraform for the AWS provider |
| Learner | Selects a node | The HCL that node produced |

Journey: 1. Export 2. Read the code next to the canvas

## Goals and metrics

| Goal | Metric |
|---|---|
| Export is valid | 100 % of template exports pass `terraform init` from a cached provider mirror, `terraform validate` and `tflint` with the AWS ruleset in CI, with no AWS credentials |
| Export is faithful | Every canvas component in the skeleton list maps to at least one AWS provider resource, checked by a mapping test |

## Non-goals

| Not doing | Why |
|---|---|
| `terraform plan` or `apply` | Plan needs credentials and apply creates resources; vision: nothing real |
| Importing Terraform into the canvas | Reverse mapping is a larger product; later if asked |
| CloudFormation or CDK output | One IaC format first |

## Requirements

| ID | Requirement (EARS) | Acceptance check | Phase | Evidence |
|---|---|---|---|---|
| REQ-010.1 | When the learner exports a design, the playground shall produce a zip of Terraform files for the AWS provider with a pinned provider version. | unit: export of HA web template contains `required_providers` with an exact version | later | narration |
| REQ-010.2 | The playground shall map each canvas component to its AWS provider resources (for example a subnet to `aws_subnet`, an ALB to `aws_lb`, `aws_lb_listener` and `aws_lb_target_group`). | unit: mapping table covers every skeleton component | later | registry.terraform.io/providers/hashicorp/aws/latest/docs |
| REQ-010.3 | The build shall fail when the export of any template fails `terraform validate` or `tflint` with the AWS ruleset. | CI job over every template | later | narration |
| REQ-010.4 | If the design has a hard-rule violation, then the playground shall refuse to export and list the violations. | e2e: design with a misplaced EC2, export refused with the list | later | vision principle 1 |
| REQ-010.5 | The playground shall expose region, CIDRs and instance types as Terraform variables with the design's values as defaults. | unit: `variables.tf` holds `region` with the design's region | later | assumed |
| REQ-010.6 | The playground shall never write credentials, a remote backend or an account ID into the export, and shall add a README saying the code was never applied. | unit: export contains no `access_key`, no `backend` block | later | vision principle 5 |
| REQ-010.7 | When the learner selects a node with the code view open, the playground shall highlight the HCL blocks that node produced. | e2e: select the ALB, assert `aws_lb` block highlighted | later | assumed |

## Open questions

| # | Question | REQ | Owner | Due | Adopted default |
|---|---|---|---|---|---|

## Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-12-16 | Terraform export is `later` but the component model maps 1:1 to provider resources from the skeleton on | The owner called it an extra, and validity depends on the model being right from the start |

## Dependencies

- PRD-002 and PRD-003 (a valid design), PRD-007 to PRD-009 add their own mappings when they ship.
