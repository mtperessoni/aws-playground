# TRD-010 Terraform export: the UI

> Load this when you change the export dialog, the code view, or how the exporter is reached from the shell.

status: built · owner: Matheus · reviewed: 2026-12-16 · PRD: `../../product/prds/PRD-010-terraform-export/README.md` (REQ-010.1, .4, .7 UI halves) · framework: `README.md` · ADR: `../../adr/0008-terraform-export.md`

## 1. What exists

Feature `src/features/terraform/`. It calls the exporter in `src/core/terraform` (`exportDesign`, `downloadTerraformZip`, `blocksForNode`, `nodesAtLine`, `zipFolderName`) and owns no AWS knowledge.

| File | Role |
|---|---|
| `contributions.tsx` | Panel `terraform`, toolbar button (`file` group), overlay with the dialog, and the Export menu entry. |
| `ExportDialog.tsx` | The dialog (dialog id `terraform` in `useShellStore().dialogs`). |
| `ExportRefusal.tsx` | The refusal: violations as `ViolationItem` rows (explanation, lesson, AWS doc) and export errors. Shared by the dialog and the code view. |
| `CodeView.tsx` | The code view panel: file tabs, numbered lines, highlight, scroll, click-to-select, copy. |
| `hclTokens.ts` | A small HCL tokenizer (no dependency). Joining a line's tokens always gives the line back. |
| `variables.ts` | Reads the variables (name, type, default, description) back from the generated `variables.tf` itself (the source map has no entry for `var.region` of a design without a Region node), plus byte formatting. |
| `strings.ts` | `t(key, fallback)` over i18n (`terraform.*` keys, English fallback beside the key, as in the inspector) and `say` for rule explanations. |
| `useTerraformExport.ts` | The debounced, idle-time export of the open design. |
| `actions.ts` | Dialog and panel ids, `focusFinding`, `selectOriginOf`. |

## 2. How it plugs in

- **Export menu.** `registerExportEntry({ id: 'terraform', label: 'Export Terraform…', order: 30 })` from `@/features/projects/exports`. This is the one import from another feature: the `projects` feature owns the Export menu and documents that function as the extension point. Nothing else of `projects` is used.
- **Toolbar.** An icon button named "Terraform" in the `file` group opens the same dialog. It is not called "Export…" because the e2e of the Export menu finds its button by that name.
- **Panel region: bottom, not right.** The brief asked for the right region. The inspector's `SettingsAutoOpen` calls `openPanel('settings', 'right')` whenever exactly one component is selected, so a code view in the right region would be replaced by Settings at the moment the learner selects the node it should highlight (REQ-010.7). The bottom region (next to Problems and Reachability) is unaffected by selection and is wide enough for HCL. Moving it is a one-word change in `contributions.tsx` once the auto-open stops stealing the region. The region starts collapsed: the learner opens "Terraform" from the rail, or from the dialog's "Read the code next to the canvas" button.

## 3. Behaviour

**Dialog (REQ-010.1, .4, .5, .6).** Opening it computes the export of the current design after the dialog has painted (an idle slot, "Generating Terraform…" until then).

- *Blocking violations or export errors:* "Export refused", every violation as a `ViolationItem` with its explanation open, and **Download .zip disabled**. Clicking a violation closes the dialog (it is modal) and calls `useSelectionStore().focus(nodeId)`.
- *Otherwise:* the "never applied" note (no credentials, no backend, no account id), the provider (`hashicorp/aws` pinned to `AWS_PROVIDER_VERSION`, Terraform `TERRAFORM_REQUIRED_VERSION`), the file table (lines and size in bytes of what is zipped), the variables with the design's defaults, and the warnings (diagnostics of severity `warning` such as `unmapped-component`, then the non-blocking rule findings). **Download .zip** calls `downloadTerraformZip(currentDesign)` and toasts the file name; a refusal at that moment (the design changed) toasts an error.
- The dialog body has a link-style button into the code view, which also gives the scrolling dialog body focusable content (axe `scrollable-region-focusable`).

**Code view (REQ-010.7).**

- Computes only while it is the open panel, 300 ms after the design stops changing, in an idle callback (`requestIdleCallback`, `setTimeout` where missing). The previous code stays on screen, marked "Updating…", until the new result arrives. Selection changes never recompute.
- Tabs per generated file (`main.tf`, ...); read-only; numbered lines; syntax colour from design tokens only (`cat-*`, `fg-*`); copy button for the shown file.
- Highlight: `blocksForNode(sourceMap, id)` for every selected node; their lines get `data-highlighted` (plus a left bar and a tint: never colour alone) and the status line says "web-alb: 3 highlighted blocks". A node that maps to nothing (`clients`, `az`) says so. When the blocks are all in another file that file's tab comes forward and a count badge shows on the tabs. The first highlighted block scrolls into view, except when the selection came from clicking that block in the code.
- Code to canvas: clicking a line selects the nodes of `nodesAtLine`: one node is focused (`focus`, so the canvas pans to it), several are selected together. A drag that selects text for copying is not a click.
- Keyboard: each block's first line has its number as a button ("Line 120, select web-alb on the canvas (block aws_lb.web_alb)"); one tab stop for the whole file, arrows/Home/End move between blocks, Enter selects. The code region itself is focusable (scrolls with the arrow keys) and named "<file> source, read only".
- Refused design: the same refusal as the dialog replaces the code. Empty design: "Nothing to export yet".

## 4. Performance

`exportDesign` takes about 30 ms for the HA web template (437 lines in `main.tf`, 67 source-map entries; measured in Vitest on the dev machine, happy-dom). Only the file on screen is tokenized (cached per export), and rendering uses memoised lines (`React.memo` keyed on line number, tokens, highlight and tab stop), so a selection change re-renders only the lines whose highlight changed. The export runs in an idle slot (forced after 500 ms) so it never competes with a drag. The Playwright check observes `longtask` entries while the code view of the HA template opens and asserts the longest is under 250 ms; observed: none (nothing above the 50 ms reporting threshold). Not measured: designs far larger than the HA template; lines are not virtualised, and a file of several thousand lines would be the point to add that.

## 5. Tests

| File | Covers |
|---|---|
| `__tests__/hclTokens.test.ts` | Tokenizer: round trip over the HA export, block headers, attributes, references, nested interpolation, heredocs, line counting. |
| `__tests__/terraform.test.tsx` | REQ-010.4 refusal in dialog and code view (list, disabled download, focus), REQ-010.1 file list, pinned provider, download through the real exporter and zip contents, REQ-010.5 variables, REQ-010.7 highlight of `aws_lb` for the ALB, other-file switch, no-block nodes, click and keyboard selection, copy, live update, idle when closed, shell wiring. |
| `__tests__/variables.test.ts` | REQ-010.5 variables read back from `variables.tf`, including `var.region` of a design with no Region node. |
| `__tests__/warnings.test.tsx` | REQ-010.1 an unmapped-component warning is listed and does not block the download. |
| `e2e/terraform.spec.ts` | Real canvas and shell: HA web template from the gallery, Export menu and toolbar button, file list, zip download (exact provider pin, no backend or credentials), ALB selected on the canvas highlights `aws_lb.web_alb`, a click on the VPC block selects the VPC on the canvas, keyboard, a misplaced EC2 opened from a file is refused with the list, long-task check, axe (dialog, refusal, code view) in light and dark. |

## 6. Open questions (defaults adopted)

| # | Question | Adopted default |
|---|---|---|
| 1 | Right or bottom region for the code view? | Bottom (section 2). Revisit when `SettingsAutoOpen` no longer takes the right region on every selection. |
| 2 | Close the modal dialog when a violation is clicked? | Yes, so the canvas is visible; the Problems panel keeps the list. |
| 3 | Syntax highlighter dependency? | None: a 150-line tokenizer is enough for what the printer emits. |
| 4 | Virtualise long files? | Not yet (see section 4). |
| 5 | Syntax colours: the design system has no code tokens | The code view uses the `cat-*` text tokens (verified AA on the code surface in both themes) and `fg-*`. A `--code-*` token set in `src/ui/tokens.css`, owned by the design system, would replace them; no feature file changes except `TOKEN_CLASS` in `CodeView.tsx`. |
| 6 | Locale file | Strings go through `t(key, fallback)` like the inspector; there is no `locales/en.json` yet. |
