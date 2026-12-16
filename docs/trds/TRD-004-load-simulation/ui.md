# TRD-004 Load simulation UI

> Load this when you change the load panel, the run controls, the canvas overlay driver, the charts, the first-failure report, the comparison or the assumptions panel.

status: draft · owner: Matheus · reviewed: 2026-12-16 · PRD: `../../product/prds/PRD-004-load-simulation/README.md` · engine: `./README.md`

## 1. What was built

`src/features/simulation/**`, discovered through `contributions.tsx`.

| Part | File | Does |
|---|---|---|
| Load panel (right tab `load`) | `LoadPanel.tsx`, `profileForm.ts` | REQ-004.1, .21: rate, shape, duration, per-request work, entry point, seed; validated with the engine's own `LoadProfileSchema`; one undo step per edit (`useDesignStore().commit` replaces `extensions.simulation` once) |
| Run controls (toolbar `run`) | `RunControls.tsx` | REQ-004.10: Run, Pause / Resume / Replay, Step, Stop, speed 1x to 60x, clock |
| Suggested load (toolbar `run`) | `SuggestedLoadButton.tsx`, `suggestedLoad.ts` | REQ-006.5, .7: only for a design opened from a template; sets its load, runs it, toasts whether the first failure is the promised one. `suggestedLoad.ts` also exports `runLoad`, the `SimEngine` of `src/modules/templates/suggestedLoad.ts` |
| Overlay driver | `SimulationDriver.tsx`, `overlay.ts`, `store.ts` | REQ-004.11: `requestAnimationFrame` calls `advance(wallMs)`; every playback change writes `useOverlayStore` (status, utilisation, badge in words: `82 % CPU`, `Throttled`, `Timing out`, `Down`; per edge rate and animation). Cleared on Stop and when the design changes |
| Results (bottom tab `results`) | `ResultsPanel.tsx` | Tabs: Charts, First failure, Compare, Assumptions |
| Charts | `chartData.ts`, `SimChart.tsx`, `ChartsView.tsx` | REQ-004.12: throughput, latency, errors by cause (stacked), utilisation per component, plus queue, instances and quota charts for a selected component; recharts themed with `var(--...)` tokens, dash patterns and a text legend with the value under the cursor; a data-table alternative; a cursor at the playback clock; a seek slider; rows are sampled to at most 240 points (rates averaged, peaks kept) |
| First-failure report | `FailureReport.tsx` | REQ-004.13: card (which, when, metric, cause, `ExplanationBlock` with lesson and doc link), errors by cause, per-component table; clicking focuses the node (`useSelectionStore().focus`) |
| Compare | `ComparePanel.tsx` | REQ-004.14: pin a run, change the design, run again with the baseline's profile and seed (switch), side-by-side table, two reports, overlaid charts, `compareResults` verdict |
| Assumptions | `AssumptionsPanel.tsx` | REQ-004.15: every constant with value, doc URL or `Assumed` badge, filter and search |
| Refusal | `RefusalCallout.tsx` | REQ-004.2: `checkRunnable` first; the problems as `ExplanationBlock`s in a `Callout`, with the lesson and a button to focus the node |

## 2. The adapter

`engine.ts` is the only file that imports `@/core/sim` (a structure test enforces it). It exposes `SimEngine` (`check`, `run` with `onProgress`, `cancel`, `analyze`, `compare`, `createPlayback`, `frameAt`, `overlayAt`) and `getEngine` / `setEngine`; the UI tests inject the real engine with the test-local fake models. Cancel aborts the run's `AbortSignal` (`SimulationCancelled`, the worker is terminated by the client).

Stored in `design.extensions.simulation`: `profile` (the engine's key), `seed` and `entryNodeId` (ours, next to it; unknown keys survive a round trip). The entry point is applied to a copy of the design that keeps only the picked Clients connection, because the engine has no entry option.

## 3. Decisions

- A run is computed up front and played back; Run starts playback at the chosen speed. A design change after a run pauses it, clears the overlay and marks the results "Design changed", but keeps them so they can be pinned as the baseline.
- Status is an icon and a word everywhere (`StatusMark`, `Badge`, badge text on the node); series carry a dash pattern as well as a colour.
- Chart colours are the `--cat-*` category tokens (verified for contrast on both themes by `contrast.test.ts`); no raw colour.
- User-visible strings go through `t('sim.*')` with `locales/en.json`; a structure test fails on a missing or unused key.

## 4. Tests

`src/features/simulation/__tests__`: `loadPanel` (REQ-004.1, .21: storage, undo, validation), `run` (REQ-004.2, .10, .11: refusal, playback, overlay, cancel), `results` (REQ-004.12 to .15), `suggestedLoad` (REQ-006.5, .7 against the real component models), `format`, `profileForm`, `structure`. `e2e/simulation.spec.ts` runs on the real canvas: template to golden run, overlay badges, first-failure report, charts and tables, pause, step and speed, refusal after removing the internet gateway, compare, assumptions, axe in light and dark.

## 5. Findings for the owners of other parts

- The `serverless-api` template promises the API Gateway fails first, and the real models report the Lambda handler; `async-worker` promises that nothing fails, and the worker fails first. Both are skipped in `suggestedLoad.test.tsx` until the template or the Lambda / queue model is reconciled.
- The engine has no entry-point option and no seed in the profile; the UI keeps both in the extension (see section 2).
- An inspector edit that the rules refuse (for example a public IP switch) stays as an unsaved draft, so an e2e cannot make a design private through it; the test removes the internet gateway instead.

## 6. Open questions

| # | Question | Adopted default |
|---|---|---|
| 1 | Should Run restart playback of a finished run at the current speed? | Yes, at the speed chosen in the toolbar |
| 2 | Where do seed and entry point live? | `extensions.simulation`, beside `profile` |
