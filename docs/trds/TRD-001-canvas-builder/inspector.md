# TRD-001 · Inspector (settings, problems, reachability)

> Load this when you work on the settings panel, the violations panel, the reachability trace or the "suggest wiring" action, or when a module adds a component with a settings form. The canvas half of TRD-001 lives in the other files of this folder.

status: draft · owner: Matheus · reviewed: 2026-12-16 · PRD: `../../product/prds/PRD-001-canvas-builder/02-manage.md` (REQ-001.9, REQ-001.10), `../../product/prds/PRD-002-network-rules/02-wiring.md` (REQ-002.10) · ADR: `../../adr/0004-rules-engine.md` · code: `src/features/inspector/`

## 1. What was built

`src/features/inspector/contributions.tsx` contributes three panels, a toolbar item and one always-mounted overlay. The feature never writes the selection (the canvas does); it reads `useSelectionStore` and `useDesignStore`, and writes the design only through `commit`.

| Contribution | Where | What |
|---|---|---|
| `settings` panel | right, `defaultOpen` | The form of the single selected component (REQ-001.9); a summary for a multi-selection or a connection |
| `problems` panel | bottom | Every blocking violation, then every warning, in the design (REQ-001.10) |
| `reachability` panel | bottom | "Can A reach B?" trace (REQ-002.10) |
| `problems-count` toolbar item | `view` group | Blocking and warning counts; opens the problems panel |
| `inspector-settings-auto-open` overlay | always mounted | Opens the settings panel when exactly one node becomes selected |

| File | Role |
|---|---|
| `edit.ts` | `applyConfigPatch(nodeId, patch)`: schema check, `proposeConfig`, one `commit`. `applyName`, `applyRow`, `liveList` |
| `useDraft.ts` | Local edit state of one control: typed text, idle commit (`EDIT_IDLE_MS` = 400), flush on blur / Enter / unmount, Escape revert |
| `FieldControl.tsx` | One control per scalar kind (`text`, `number`, `select`, `switch`, `cidr`) and `node-refs` |
| `ListField.tsx` | The `list` kind: rows edited in place, add form, remove, reorder |
| `SettingsForm.tsx`, `SettingsPanel.tsx` | The form (`visibleWhen` honoured), name field, lesson button, findings of the node |
| `SuggestWiring.tsx` | Preview and apply `suggestWiring` for a VPC or subnet |
| `ViolationsPanel.tsx` | List, severity filter, `ProblemsChip` |
| `ReachabilityPanel.tsx` | Pickers, hop list, node overlay while open |
| `nodePaths.ts`, `Outcome.tsx`, `strings.ts` | Candidate nodes with parent path; refusal and warning blocks; `t()` with English fallbacks |

## 2. How an edit travels (REQ-001.9)

1. A control reports a value to its `useDraft`. Typing waits for `EDIT_IDLE_MS` of silence, a blur or Enter; a select, switch, picker or list operation applies at once.
2. `applyConfigPatch` reads the **live** design (never a stale closure), then:
   - runs the component's `configSchema` on `{...config, ...patch}`; only issues the edit **introduces** count, so a file that already breaks its schema elsewhere can still be edited. A new issue is shown on the field and nothing is committed;
   - calls `proposeConfig(design, nodeId, patch)`. `allowed: false` returns the blocking findings; nothing is committed;
   - otherwise commits **once** (one undo step) and returns the added warnings.
3. The control shows the result under itself with `ExplanationBlock` (what, why, "Open lesson" through `openLesson`, AWS doc link, `Assumed` tag). A refused value **stays on screen** until the learner edits it or presses Escape, so it can be fixed instead of retyped; the design keeps the last valid value. A warning is committed and shown as "Applied, with a warning".
4. The design store changing under a control (undo, another panel) drops its draft and follows the design.

A pending edit is flushed when the panel unmounts, so selecting another component never loses a typed value.

Consequence for rule authors: because a refused value is kept as a draft, a **sequence** of edits that is only valid at the end works (tick two subnets for an ALB: the first tick is refused by `svc.alb.two-azs`, stays ticked, and the second completes the list). A rule that blocks an intermediate state still shows its refusal in between, so prefer `warn` for "unfinished" (ADR-0004).

## 3. Field kinds

| Kind | Control | Applies |
|---|---|---|
| `text` | `Input` | idle / blur / Enter |
| `cidr` | `Input` (mono). On a subnet it adds the usable-address count (`usableAddresses`) and the VPC range it must fit in | idle / blur / Enter |
| `number` | `NumberInput` (min, max, step, unit); an empty field is "Enter a number." | blur / Enter / step, debounced |
| `select` | `Select` | at once |
| `switch` | `Switch` | at once |
| `node-refs` | Single: `Select` with "None" and the candidates. `multiple`: a checkbox group. Candidates are the nodes of `nodeTypes` in the design, labelled by name with the parent path ("us-east-1 / app-vpc / us-east-1a"). A stored id that is not a candidate (`local`, a deleted node) is kept and shown, "not found" when it is gone. Writes an id, or an array of ids for `multiple` (readers also accept comma separated text) | at once |
| `list` | One `li` per row with its `itemFields`, "Move up / down" and "Remove" per row, and an "Add" form for a new row | row edit: like its fields; add / remove / move: at once |

`visibleWhen` receives the node's config (for a list item field, the row). Item fields hidden by `visibleWhen` are left out of a **new** row (an `all` protocol rule has no ports); empty strings are left out of a new row. Existing rows keep every key they have.

A new list row is composed in a form and added with one button, so it is checked only when complete (a rule with neither a CIDR nor a group would otherwise be refused on the empty add). Editing an existing row checks the whole new list, so `net.route-table.local-route` and `net.sg.rule` refuse inside the row that caused them.

The unchanged-value case is a no-op (no commit, no undo step).

## 4. Violations panel (REQ-001.10)

`useFindings()` (engine order: blocks first). Each finding is a `ViolationItem`: severity badge, `what`, the names of its nodes, and a disclosure with `why`, the lesson and the AWS doc. Activating the row calls `useSelectionStore.focus(nodeIds[0])` (selects the node and asks the canvas to pan to it); a finding with only edges selects its first edge. Filter: all / blocking / warnings. Empty state: "No problems". The toolbar chip shows the two counts with icons and an accessible name ("Problems: 1 blocking, 2 warnings") and opens the panel.

## 5. Reachability trace (REQ-002.10)

Two `Combobox` pickers (every non-container, non-wiring node, plus "The internet"), an optional port, and a swap button. It calls the network module's own `canReach(design, from, to, { port })` (`@/modules/network/reachability`), because the core wrapper takes no port (TRD-002 B11 question 2). The result is a `Callout` (reachable or not, with the blocking note) and an ordered list of hops: icon, node name, the kind of hop (route table, security group, gateway, endpoint, peering), "Passes" or "Blocked here", and the hop note. The blocking hop has a red border and background and the words "Blocked here". Clicking a hop focuses its node.

While the panel is mounted it writes `useOverlayStore` node statuses: `ok` for each hop that passes, `fail` for the blocking one. On unmount it removes **only the ids it wrote**, so another producer's statuses survive. It recomputes when the design changes, so fixing the route turns the hop green live.

## 6. Suggest wiring

Shown for `vpc` and `subnet`. A goal (`public`, `private-egress`, `isolated`) and a preview of `WiringSuggestion.summary`. "Apply" checks the result with `evaluateChange`, then commits `applySuggestion` in **one** `commit` (one undo step). A refusal is shown as findings; an empty suggestion disables Apply ("Nothing to add").

## 7. Module changes (settings arrays only)

| Module | Change |
|---|---|
| `network` | `route-table`: `routes` is a `list` (`destination` cidr, `target` node-ref to an internet gateway, NAT gateway or peering). `security-group`: `inbound` and `outbound` are `list`s (protocol, ports for TCP and UDP, CIDR, source or destination group, description) |
| `services` | `subnetIds` (ASG, ALB, NLB, Lambda, RDS, ElastiCache) and Lambda `securityGroupIds` are `node-refs` with `multiple`; RDS `standbySubnetId` is a single `node-refs` |

Config keys and stored shapes are unchanged, so saved files, simulation, templates and Terraform read what they always read.

## 8. Tests

`src/features/inspector/__tests__/` (real `core/bootstrap` modules, real stores, no mocks of the rules): `settings.test.tsx` (every field kind, refusal not committed, warning committed, undo granularity, flush on unmount, stale-closure safety), `violations.test.tsx` (REQ-001.10 list, order, click focuses, filter, chip, auto-open, contributions), `reachability.test.tsx` (the PRD-002 scenarios: private instance without NAT blocked at the route table, a security group that blocks 443, peering not transitive; overlay writes and cleanup), `wiring.test.tsx`.

## 9. Open questions and notes

| # | Question | Adopted default |
|---|---|---|
| 1 | E2E (axe of the panels, REQ-001.9 and .10 in a browser) needs the canvas to select nodes and load a file | Not written yet; `e2e/inspector.spec.ts` follows the canvas merge |
| 2 | The tab titles are static strings, so the problems count is a toolbar chip, not a tab badge | Toolbar chip in the `view` group |
| 3 | `useFindings` is called by the panel, the chip and the settings panel, so the rules run up to three times per design change | Acceptable while rules are fast; a per-design cache in `core/rules` would remove it |
| 4 | A new row of a list starts with the first option of each select and the lowest number of each number field | `defaultItem` in `ListField.tsx`; a catalog `defaultItem` on `list` fields would let a module choose |
| 5 | Empty optional text of an **edited** existing row is stored as `''` (for example `cidr` when a group is chosen) | Readers treat `''` as absent; a tidy-on-edit rule needs a "required" flag on item fields |
