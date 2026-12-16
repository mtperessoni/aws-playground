# ADR-0016 · AWS best practices are `advice` rules, filtered by a level saved in the design

status: accepted · date: 2026-12-16 · deciders: Matheus · TRD: `../trds/TRD-002-rules-engine/best-practices.md`

## Context

The rules engine (ADR-0004) has two severities. `block` means AWS rejects the change. `warn` means AWS accepts it but its documentation advises against it. Learners also need to know what makes an infrastructure robust: Multi-AZ, backups, deletion protection, access logs, private data tiers, dead-letter queues, Graviton. That guidance comes from the Well-Architected Framework, Security Hub controls and the service guides. These practices are not mistakes. A single EC2 instance used as a lab is a valid design, and a warning on every small design would bury the real problems.

## Decision

1. **A third severity, `advice`.** It is ranked after `warn`. An advice never blocks a change or an export. It is left out of the problem count, the post-change toast, the canvas markers and the Terraform export warnings.
2. **Each best-practice rule says where it comes from.** It carries `pillar` (one of the six Well-Architected pillars), `source` (`well-architected`, `security-hub`, `service-guide`, `trusted-advisor`), `control` when it is a Security Hub control, and `level`. Its `docUrl` points at that source on docs.aws.amazon.com.
3. **A level saved in the design picks which practices run.** The level lives in `design.extensions.bestPractices = { level }`:
   - `production` runs every practice and is the default, also for a missing or invalid value;
   - `essentials` runs only the practices that matter at any size (HTTPS, encryption, private data, backups);
   - `off` runs none.
   A rule with no `level` always runs, so `block` and `warn` are the same at every level. Changing the level is one commit, so it is one undo step.
4. **The practices live in their own module,** `src/modules/practices`, discovered like any other (ADR-0010). Existing `warn` rules that are best practices only gain a `pillar`, so the Best practices tab can show them next to the advice.
5. **A setting that the export needs gets a config key; a protection the export already enforces does not.** New keys: `ebsEncrypted`, `deletionProtection`, `dropInvalidHeaders`, `accessLogsBucketId`, `backupRetentionDays`, `pointInTimeRecovery`, `privateEndpointOnly`. RDS storage, SQS and ElastiCache encryption and IMDSv2 are always on in the HCL, and so is the S3 public access block outside website buckets, so there is nothing to advise.
6. **A missing key reads as what AWS does when nothing is set.** A new node gets the console-like default. A file saved before the key existed reads the AWS API default (EBS unencrypted, backups 1 day, no protection, no logs), and the rules and Terraform agree on it.

## Consequences

- Templates that claim to be production designs (ha-web, serverless-api, static-site, async-worker) must have zero advice at `production`. A test keeps them there. single-ec2 opens at `essentials`, and so do the "Try it" examples, because they teach one component.
- Learners see why a practice matters, where AWS says so and how strict to be, without any change being refused.
- A finding count now means problems only. Code that reads all findings has to choose between `useFindings` (problems) and `useAdvice`/`useAllFindings`.
- Adding a practice is one rule object with a docs URL and a lesson link. The registration test checks the URL, the pillar, the source and that the control matches its Security Hub URL.

## Alternatives considered

- **Best practices as `warn`.** Rejected: small designs would show dozens of warnings, and the toast would fire on every change.
- **One global on/off switch in the app settings.** Rejected: the right strictness belongs to the design (a lab and a production design differ), it must travel with the exported file, and an undo must revert it.
- **Per-finding suppression.** Deferred: the level covers the common case. Suppression needs its own storage and UI.
- **A Well-Architected questionnaire.** Rejected for now: it asks about processes the canvas cannot see. The rules only judge what the design shows.
