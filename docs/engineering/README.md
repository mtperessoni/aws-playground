# Engineering guide — AWS Playground

> Load this before you write code: stack, folders, the contracts every module plugs into, commands, and the rules for working in parallel.

status: draft · owner: Matheus · reviewed: 2026-12-16 · decisions: `../adr/` · product: `../product/`

## 1. Stack (versions resolved from npm on 2026-12-16)

| Concern | Choice | Version |
|---|---|---|
| UI | React | 19.3 |
| Language | TypeScript (native compiler) | 7.0 |
| Build / dev server | Vite (+ `@vitejs/plugin-react`) | 8.4 / 6.3 |
| Styling | Tailwind CSS (CSS-first `@theme`) + CSS variable tokens | 4.3 |
| Primitives | `radix-ui` (unified package), `cva`, `tailwind-merge`, `lucide-react` | 1.8 / 0.7 / 3.7 / 1.93 |
| Canvas | `@xyflow/react` (React Flow) | 13.1 |
| State | `zustand` + `immer` + `zundo` (undo/redo) | 5.1 / 11.2 / 2.3 |
| Validation | `zod` | 4.6 |
| i18n | `i18next` + `react-i18next` | 27 / 18 |
| Charts | `recharts` | 3.11 |
| Workers | `comlink` | 4.4 |
| Other | `yaml`, `jszip`, `@dagrejs/dagre`, `sonner`, `cmdk`, `react-resizable-panels` | |
| Quality | Biome (lint + format), Vitest 5 + happy-dom, Testing Library, fast-check, Playwright 1.66 | |

No back end. Everything runs in the browser; state lives in memory, in `localStorage`, or in files the learner saves (ADR-0003).

## 2. Commands

| Command | Does |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run typecheck` | `tsc` (TS 7), no emit |
| `npm run lint` / `npm run format` | Biome check / check + write (docs and Markdown are excluded) |
| `npm test` | Vitest, once |
| `npm run e2e` | Playwright against a production build, **headless** |
| `npm run check` | typecheck + lint + test |

**Output hygiene.** Redirect long output to a file and read only the failures and the summary. In this environment `npx vitest` / `npm test` can be rewritten by a tool wrapper that swallows the report; run Vitest as `node node_modules/vitest/vitest.mjs run > "$TEMP/vt.log" 2>&1` and read the log (`grep -E "Tests |Test Files|FAIL|Error"`). `npm ci` first in a fresh worktree.

## 3. Folders

```
src/
  core/          Domain contracts and engines. No React components, no feature code.
    design/      Design schema (zod), index, integrity, builder, autoLayout, migrations
    catalog/     ComponentDefinition + registry (palette, settings form)
    rules/       Rule, Finding, engine (evaluateDesign / evaluateChange), proposals (placement, connection, config)
    files/       Saved-file envelope (versioned), parse/serialize, download + open helpers
    storage/     Project library + autosave in localStorage
    store/       designStore (the design + undo/redo)
    shell/       Contributions (how features plug into the app), shell/selection/overlay stores
    reachability.ts   "can A reach B" contract, implemented by the network module
    bootstrap.ts      Discovers modules by convention; i18n.ts merges locale files
  ui/            Design system: tokens, primitives, domain visuals. Only place with raw styling decisions.
  app/           App shell, routing (hash), theme, design-system gallery
  modules/<name>/   AWS knowledge: one folder per area (network, services, clients, containers, ...)
  features/<name>/  UI features (canvas, lessons, simulation, templates, terraform, ...)
  content/       Lessons (Markdown), glossary
  test/          Vitest setup
e2e/             Playwright specs
docs/            product (PRDs), adr, trds, engineering, design-system
```

## 4. How things plug in (no shared file to edit)

Everything is discovered by file-name convention with `import.meta.glob`, so parallel work never touches the same file.

| File | Default export | Discovered by |
|---|---|---|
| `src/modules/<m>/components.ts` | `ComponentDefinition[]` | `core/bootstrap.ts` |
| `src/modules/<m>/rules.ts` | `Rule[]` | `core/bootstrap.ts` |
| `src/modules/<m>/reachability.ts` | `Partial<NetworkFacts>` — `canReach`, `isPublicSubnet` (one module only: network) | `core/bootstrap.ts` |
| `src/modules/<m>/examples.ts` | `Example[]` — `{ componentId, title, build(): Design }`, a minimal valid design per component ("Try it", PRD-005) | lessons feature |
| `src/modules/<m>/sim.ts` | simulation models (shape owned by `core/sim`) | `core/sim` |
| `src/modules/<m>/terraform.ts` | Terraform mappers (shape owned by `core/terraform`) | `core/terraform` |
| `src/modules/<m>/locales/<lng>.json` | i18n resources (English is `en.json`) | `core/i18n.ts` |
| `src/features/<f>/contributions.tsx` | `Contributions` (canvas, panels, toolbar, overlays) | `app/discover.ts` |
| `src/modules/<m>/templates.ts` | `Template[]` (PRD-006) | templates feature |
| `src/content/lessons/en/<id>.md` | a lesson (section 6) | lessons feature |

A subsystem that adds a new convention writes its own discovery next to its code and documents the row here in its TRD.

## 5. The contracts

**Design** (`core/design/schema.ts`). `Design { id, name, createdAt, updatedAt, nodes[], edges[], extensions{} }`. A node has `id, type (component id), parentId, position (relative to parent), size?, name, config`. An edge has `id, source, target, type ('traffic' default), config`. Module-owned data that is not a node (the load profile, workloads) goes in `extensions[<module>]`, never in new top-level fields. Unknown keys survive a round trip.

**Catalog** (`core/catalog`). A `ComponentDefinition` declares id, category, label, aliases, icon key, whether it is a container, sizes, `defaultConfig`, a zod `configSchema` and a declarative `settings` form. Ids are lowercase kebab-case and are written into saved files: **never rename one**.

**Rules** (`core/rules`). A `Rule` has an id, a severity (`block` = AWS rejects, `warn` = AWS allows but advises against), a mandatory `docUrl` (or `assumed: true`), an optional `lesson` ref and a pure `evaluate({design, index}) → Violation[]`. Placement, connection and settings are **all rules over the design**; there is no separate "canPlace" logic. The UI asks "what if" through `proposePlacement`, `proposeConnection` and `proposeConfig`: a change is refused only when it *adds* a blocking finding, so a file that opens with violations can still be edited. Every violation has `what` (names the rule) and `why` (why AWS works so) as `Explanation { key, fallback, params }`: write the English `fallback`; `explain()` renders it through i18n.

**Files** (`core/files`). Saved files are `{ format: 'aws-playground', formatVersion, appVersion, savedAt, design }`. Opening never refuses on rule violations, only on unreadable or structurally broken files. Change the persisted shape only with a `MIGRATIONS[n]` entry and a test that opens an old file.

**Store** (`core/store/designStore.ts`). `commit(recipe)` is one undo step (immer draft). Call it on drop/connect/edit, never on every pointer move. `load(design)` replaces the design and clears history.

**Shell** (`core/shell`). `Contributions` plug panels, toolbar controls, the canvas and global overlays into the app. `useShellStore` opens panels and dialogs; `openLesson({lessonId, section})` opens a lesson from anywhere. `useSelectionStore` holds the canvas selection and a `focus(nodeId)` request. `useOverlayStore` carries simulation / reachability / telemetry status for the canvas to paint; it is never saved.

**Network facts** (`core/reachability.ts`). `canReach(design, from, to)` returns hops and the blocking hop; `isPublicSubnet(design, subnetId)` is derived from routes. The network module registers the real ones; other modules call these two functions and, in their own tests, stub them with `registerNetworkFacts({...})`.

## 6. Content formats

**Lesson** — `src/content/lessons/en/<lessonId>.md`, `lessonId` = component id (e.g. `nat-gateway`) or `compare-<a>-<b>[-<c>]`.

```markdown
---
id: nat-gateway
title: NAT gateway
kind: component            # component | comparison
scope: subnet              # global | region | vpc | az | subnet  (draws the "where it sits" diagram)
summary: One sentence.
related: [internet-gateway, vpc-endpoint]
---
## What it is
## How it works
## When to use
## When not to use
## Compared with
## Limits and quotas
## Cost model
## Common mistakes
## Sources
```

Component lessons carry exactly those nine `##` headings in that order (the section ids used by `LessonRef` are their kebab-case slugs). Every number and every behavioural claim carries a Markdown link to the AWS doc page it comes from, in the same sentence or list item. Explain in your own words; never paste AWS text. Terms such as CIDR, AZ, ENI are written as `{{term}}` and resolved against `src/content/glossary/en.json`.

## 7. Component ids (fixed; ownership by PRD)

| Module | Ids | PRD |
|---|---|---|
| `network` | `region`, `az`, `vpc`, `subnet`, `route-table`, `internet-gateway`, `nat-gateway`, `security-group`, `vpc-endpoint`, `vpc-peering` | 002 |
| `services` | `ec2`, `auto-scaling-group`, `alb`, `nlb`, `lambda`, `rds`, `elasticache`, `dynamodb`, `s3`, `sqs`, `api-gateway`, `cloudfront`, `route53` | 003 |
| `clients` | `clients` (the learner's users on the internet: where load enters) | 004 |
| `containers` | `eks-cluster`, `eks-node-group`, `fargate-profile`, `ecs-cluster`, `ecs-service` | 007 |
| `observability` | `agent-newrelic`, `agent-datadog`, `agent-cloudwatch`, `agent-otel`, `agent-fluent-bit`, `backend` (vendor backend outside AWS) | 009 |

A module may add ids it needs (record them in its TRD) but must not rename or remove a listed one. Cross-module references use these string ids.

## 8. Working rules

- **English** for code, comments, commits and docs. UI strings in English; user-visible text that is not a rule `Explanation` goes through `t('<module>.<key>', { defaultValue })` with the key in `locales/en.json`.
- **Design system only.** Use `@/ui` components and tokens. No raw hex colours, no ad-hoc spacing scales, no new third-party UI kit. Missing primitive: add it to `@/ui` (with a gallery entry) rather than styling locally.
- **Tests.** Every REQ you implement has a test named after its id (`REQ-002.1`). Unit tests beside the code (`*.test.ts[x]`), e2e in `e2e/`. Never loosen an assertion or regenerate a snapshot to get green.
- **Sources.** Every rule and every capacity number cites a `docs.aws.amazon.com` (or vendor) URL, or is `assumed` and says so. Verify against the live docs (WebFetch / WebSearch); do not invent a limit.
- **TRD.** Write your TRD at `docs/trds/TRD-<nnn>-<slug>/README.md` (what you built, how it plugs in, decisions, open questions). Record architectural decisions that outlive the feature as `docs/adr/NNNN-title.md`.
- **Git.** You work in your own git worktree on your own branch. Commit there in small steps; write the message to a file and use `git commit -F <file>`; end it with the trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Never push, never `stash`, `reset`, `checkout` or `restore`, never touch another worktree. Stay inside your files: if you need something in a file you do not own, say so in your report instead of editing it.
- **Processes.** Start nothing visible (headless browsers only). Stop every process you start, by PID.
- **New dependencies.** Prefer what is installed. If you must add one, add the latest version and list it in your report (the lockfile is reconciled at merge).
- **Done means evidence.** Report what you ran and what it printed; label claims confirmed or probable; report anything not met as not met.
