# TRD-006 Starter templates

> Load this when you add or change a template, its tour, its suggested load or its "next step", or when you wire "run it in one click" to the simulation.

status: draft · owner: Matheus · reviewed: 2026-12-16 · PRD: `../../product/prds/PRD-006-starter-templates/README.md` · code: `src/modules/templates/`, `src/features/templates/`, `e2e/templates.spec.ts`

## 1. What was built

| Where | What |
|---|---|
| `src/modules/templates/types.ts` | `Template`, `TourStep`, `SuggestedLoad`, `RequestWork`, `ExpectedOutcome` (plain typed data) |
| `src/modules/templates/templates.ts` | The convention file: default export `Template[]`, in learning-path order |
| `src/modules/templates/designs/*.ts` | One file per template (`single-ec2`, `ha-web`, `serverless-api`, `static-site`, `async-worker`) |
| `src/modules/templates/define.ts` | `defineTemplate(spec)`: derives `componentsUsed` from the design, stamps `extensions.templates = { id }` on every build |
| `src/modules/templates/network.ts` | Builder helpers the VPC templates share (region, VPC, AZ, subnet, route table, security group) |
| `src/modules/templates/nextSteps.ts`, `diff.ts` | Authored reasons per template pair and `diffTemplates(a, b)` (REQ-006.6) |
| `src/modules/templates/suggestedLoad.ts` | `runSuggestedLoad(template)` hook and `checkOutcome` (REQ-006.5/.7), see section 5 |
| `src/features/templates/` | The UI: gallery dialog, template cards, tour card, "next step" panel, toolbar buttons, `contributions.tsx` |

### Plugging in

- **New convention** (already in the engineering guide, section 4): `src/modules/<m>/templates.ts`, default export `Template[]`. `src/features/templates/registry.ts` reads every one with `import.meta.glob`, orders by path and throws on a duplicate id. Any module can ship templates later (containers, observability) without touching this feature.
- **Contributions**: toolbar `templates-open` (group `file`, "Templates"), toolbar `templates-tour` (group `help`, "Tour", disabled unless the open design came from a template) and the overlay `templates` (gallery dialog, tour card, first-visit offer).
- **Text**: UI strings of the feature live in `src/features/templates/locales/en.json` under `templates.*` and are read with `useT()` (`translate()` outside React). Template data (names, descriptions, tour sentences, reasons) is English data in the module.
- **Design system only**: `Dialog`, `ConfirmDialog`, `Card`, `Badge`, `Button`, `ComponentIcon`. No raw colours.

## 2. The five templates

Ordered as a learning path; each `nextTemplateId` points at the next one. All designs are built with `designBuilder` and the real components, with fixed node ids (the tour and the expected outcome refer to them) and are laid out by `autoLayout`.

| Id | Level | Design | Tour (order a request travels) |
|---|---|---|---|
| `single-ec2` | beginner | clients, one public subnet in one AZ, internet gateway, public route table, web security group, one `t3.micro` with a public IP | internet gateway, route table, security group, EC2 |
| `ha-web` | intermediate | clients, Route 53, internet-facing ALB in two public subnets, ASG (2 to 10 `t3.micro`) in two private subnets, ElastiCache (2 nodes), RDS Multi-AZ, NAT gateway and route table per AZ, three tier security groups | Route 53, ALB, ASG, ElastiCache, RDS |
| `serverless-api` | beginner | clients, API Gateway (REST), Lambda, DynamoDB, all regional, no VPC | API Gateway, Lambda, DynamoDB |
| `static-site` | beginner | clients, Route 53, CloudFront, S3 | Route 53, CloudFront, S3 |
| `async-worker` | intermediate | clients, API Gateway, SQS queue + dead-letter queue, Lambda worker, DynamoDB | API Gateway, SQS, Lambda, DynamoDB, dead-letter queue |

`componentsUsed` is derived, never typed: every component id of the design except the boundaries (`region`, `az`, `vpc`, `subnet`), `route-table` and the `clients` traffic source.

`clients` is the traffic source of every template (`users`). The clients module is built separately; until it is merged `designBuilder` falls back to the id as the name and an empty config, and the tests register a stand-in (`testkit.ts`).

## 3. Validity (REQ-006.3, REQ-006.7)

`templates.test.ts` loads the catalog and the full rule set through `@/core/bootstrap` and asserts, for every template: zero blocking findings **and** zero warnings (a beginner copies good practice: NAT per AZ, no cross-AZ NAT, no open SSH), `checkIntegrity` returns nothing, no overlapping siblings and every child inside its container. A negative test shows a broken template fails the same check. `reach.test.ts` goes beyond the rules: every traffic edge inside a VPC must be reachable on the port its config names (`canReach` of the network module), through the template's own route tables and security groups.

Template authors: model the template on the contract in `docs/trds/TRD-002-rules-engine/services.md` section 5 (`subnetIds` lists, `multiAz` plus `standbySubnetId`, `associatePublicIp` for a public EC2). An edge to a security group has `type: 'security-group'`; a subnet joins a route table through an `association` edge.

## 4. Tour, gallery and the open flow

- **Gallery** (`openDialog('templates')`): five cards (name, level badge, one paragraph, the components used, "Open template", "Open with tour", "Next step") and a blank canvas option. It opens by itself once per page load when `projectStorage.loadAutosave()` is null, the library is empty and the canvas is empty. With an autosave the gallery stays closed so the projects feature owns the restore prompt; this feature uses only `projectStorage` and does not import the projects feature.
- **Open**: `copyOfTemplate` builds a fresh design (new design id, template name, `extensions.templates = { id }`), `useDesignStore.load` replaces the design, the selection and any running tour are cleared, a toast says what opened. When `dirty` a `ConfirmDialog` asks first; Cancel keeps the design and leaves the gallery open.
- **Tour** (`tourStore.ts`, `TourCard.tsx`): one step per `TourStep`; each step calls `useSelectionStore().focus(nodeId)` (the canvas pans to it and selects it) and shows "Step n of N", the component label and name, the one sentence and a lesson link (`openLesson`). Back, Next / Finish, Exit tour; ArrowLeft, ArrowRight and Escape work from anywhere in the card, and focus stays on the primary button after every step. After the last step a closing screen shows the "next step" panel. The tour belongs to the copy it started on: if another design replaces it the tour ends.
- **Next step** (REQ-006.6): `diffTemplates(a, b)` compares the component counts of the two designs; the authored reason for each changed component id is in `nextSteps.ts`, keyed `<from>><to>`. A test fails when a step of the path has a changed component with no authored reason. The panel appears in the card (disclosure) and at the end of the tour, with a button that opens the next template.

## 5. Suggested load and expected outcome (REQ-006.5): data now, wiring later

Every template carries `load` (a `SuggestedLoad`: `targetRps` 1 to 10,000,000, `shape` constant / ramp / spike, `durationSeconds`, `entryNodeId` of the clients node, `work`: `readRatio`, `payloadKb`, `cpuMs`, `dbQueries`, `cacheHitRatio`, plus a one-sentence rationale) and `expected` (a summary in words and `firstFailure: { nodeId, componentId, cause } | null`). Tests check the bounds and that the named node exists with the named type.

| Template | Load | Expected |
|---|---|---|
| `single-ec2` | 1M req/s ramp, 60 s, 20 ms CPU | EC2 `web` fails first: CPU saturation, queue grows, timeouts |
| `ha-web` | 8,000 req/s ramp, 120 s, 2 ms CPU, 3 queries, 50 % cache hit | RDS `db` fails first: connections |
| `serverless-api` | 100,000 req/s ramp, 60 s | API Gateway `api` fails first: account throttle (about 10,000 req/s) |
| `static-site` | 100,000 req/s constant, 120 s, 97 % cache hit | holds (`null`) |
| `async-worker` | 5,000 req/s spike, 60 s, 500 ms per job | holds (`null`): the queue backlog grows and drains |

All numbers are `assumed` until the simulation round checks them against its model and the AWS quotas; the sim round is allowed to retune a profile, never to change an expectation silently (REQ-006.7).

**The hook.** `runSuggestedLoad(template, design?, loader?)` (`suggestedLoad.ts`) loads the engine with `import.meta.glob('/src/core/sim/index.ts')` (so it compiles while the engine is absent), calls `engine.runLoad(design, template.load)` and returns `{ status: 'ran', result, check }` where `check = checkOutcome(template.expected, result)`, or `{ status: 'unavailable' }`. What the sim round has to provide: a module `src/core/sim/index.ts` exporting `runLoad(design: Design, load: SuggestedLoad): Promise<{ firstFailure: { nodeId: string; cause?: string } | null }>`, or an adapter in `suggestedLoad.ts` that maps its real API onto that shape. The one-click button (a "Run suggested load" button in the tour end and the run group) and the CI assertion (every template: `check.ok`) are then a few lines each; `SimEngine`, `SimRunResult` and `OutcomeCheck` are the types to import. `checkOutcome` compares the first failing node only; matching `cause` text is deliberately not required.

## 6. Decisions

| Decision | Why |
|---|---|
| Templates are TypeScript data built with `designBuilder`, not saved JSON files | Typed config keys, comments, derived `componentsUsed`, and the same builder the rules tests use |
| Zero warnings, not only zero blocks | A template is what a beginner copies; a warning there teaches the wrong habit |
| Authored reasons, computed lists | The diff cannot drift from the designs; only the "why" is prose |
| `extensions.templates = { id }` on every copy | A saved copy remembers its template, so the tour and the expected outcome survive a reload |
| The tour card is a non-modal `aside` fixed at the bottom of the screen | The learner must keep seeing (and clicking) the canvas while the tour highlights a node |
| Cancel on the unsaved-changes question leaves the gallery open | The learner probably wants another template, not a blank page |

## 7. Open questions

| # | Question | Adopted default |
|---|---|---|
| 1 | What is the real load API of `src/core/sim`? | `runLoad(design, load)` as in section 5; adapt in `suggestedLoad.ts` |
| 2 | Is the `clients` component `defaultConfig` empty? | Templates set no config on it; its module may add keys freely |
| 3 | Should the gallery reopen after "Blank canvas" on every empty reload? | Yes: it opens whenever nothing is saved and the canvas is empty (REQ-006.1 wording) |
| 4 | Does the projects feature autosave an empty design at start-up? | If it does, the gallery would only show on the very first visit; it should autosave after the first change |
| 5 | Are the suggested-load numbers right for the sim model? | `assumed` until the sim round runs them (section 5) |
