# ADR-0008 Terraform export is generated from a typed HCL model by per-component mappers

status: accepted · date: 2026-12-16 · owner: Matheus · TRD: `../trds/TRD-010-terraform-export/README.md` · PRD: `../product/prds/PRD-010-terraform-export/README.md`

## Context

PRD-010 turns a design into Terraform for the AWS provider. The code must be valid (a wrong syntax teaches the wrong thing), must never contain anything real (credentials, a backend, an account id), must refuse a design AWS would reject, and must let the code view show which node produced which lines. Many people write the AWS-specific parts in parallel, in different modules, so the framework must not be a shared file they all edit.

## Decision

1. **Typed HCL model and one printer.** Mappers build `TfBlock`s with builders; `hcl.ts` prints them. No mapper concatenates HCL text. The printer escapes strings (including `${` and `%{`), validates identifiers and references, orders output deterministically and produces what `terraform fmt` produces, which a test checks against the real binary.
2. **One mapper per component, discovered by convention.** `src/modules/<m>/terraform.ts` default-exports `TerraformMapper[]` (`{ componentId, map(ctx) }`), like components and rules. The generator owns everything that is not a resource: the `terraform` block with the exact provider pin, the `provider` block (region from a variable only), `variables.tf`, `outputs.tf`, the README and `.gitignore`. A mapper may emit `resource`, `data`, `locals`, `output` and `variable` blocks only.
3. **Names, references and variables come from the context.** `ctx.name`, `ctx.ref` and `ctx.variable` give unique valid identifiers, record the dependency graph (used for ordering and for the unresolved-reference check) and declare variables with the design's value as the default.
4. **Provenance is produced by the printer.** Each block carries the node (and optionally edge) ids; the line range comes from the same printing pass, so it cannot drift from the text.
5. **Refuse instead of half-exporting.** `exportDesign` returns `ok: false` and no files when the design has a blocking rule finding, is structurally broken, a mapper fails or leaves a dangling reference, or the output scan finds a credential, backend, assume-role, profile or account id. Warnings and unmapped components do not refuse; they are reported.
6. **Validation runs the real tools.** `scripts/validate-terraform.mjs` runs `terraform fmt -check`, `init -backend=false`, `validate` and, when installed, `tflint` with the AWS ruleset, with every `AWS_*` variable removed from the environment. A missing `tflint` is reported as skipped, never as passed. A filesystem mirror covers networks that cannot reach the registry.
7. **Provider pinned exactly** (`6.75.0` today) in one constant.

## Alternatives considered

- **String templates per component.** Fastest to write, but escaping, alignment, ordering and provenance become each author's problem, and an injected node name can become code. Rejected.
- **A generic JSON-to-HCL data table.** Cannot express references, conditionals on neighbours or multi-resource components (an ALB maps to three resources). Rejected.
- **Terraform CDK / `cdktf`.** A heavy runtime in the browser, a different output (JSON or generated code), and the learner should read plain HCL. Rejected.
- **Central mapping file edited by everyone.** Merge conflicts across parallel modules; contradicts the discovery convention in the engineering guide. Rejected.
- **Validating only in the browser.** There is no Terraform in the browser; validity is a CI concern (REQ-010.3), enforced by the script, while the unit suite covers syntax stability with `fmt`.

## Consequences

- Adding an AWS component to the export is one mapper entry in its own module and a test; no core change.
- A component without a mapper is visible: a warning at export time and a failing check under `STRICT_TF_COVERAGE=1`.
- The export is deterministic (same design, same bytes), so templates can be snapshot-validated in CI.
- The scan is deliberately blunt (any 12-digit number counts as an account id); a mapper that needs such a literal must express it differently. The cost of a false refusal is one rewrite; the cost of a leaked account id is higher.
- Validity is only as good as the mappers: `terraform validate` proves the schema, not that the architecture is what the learner meant, and the code has never been planned or applied (the README says so).
- Updating the provider pin means re-running validation for every template.
