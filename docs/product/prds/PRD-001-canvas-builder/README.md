# PRD-001 Canvas builder

> Load this when you work on the drag-and-drop canvas: the palette, dropping into containers, connecting, configuring, validating and saving a design.

status: in-review
owner: Matheus · approver: Matheus · reviewed: 2026-12-16 · vision: ../../vision.md · TRD: none yet (../../trds/TRD-001-canvas-builder/README.md)

## Problem and evidence

A learner cannot practise AWS architecture without a place to build it by hand, and generic diagram tools let any box sit anywhere, so they teach nothing about how AWS nests and connects resources. Evidence: the owner's narration (2026-12-16); generic diagram tools as the status quo is `assumed`.

## Users and scenarios

| Who | Triggers or does | Gets |
|---|---|---|
| Learner | Drags components, connects them, edits their settings | A design that AWS would accept, built visually |
| Learner | Drops or connects something AWS forbids | A refusal that names the rule and links its lesson |

Journey: 1. Build (place, nest, connect, move, delete, undo) 2. Manage (configure, review violations, save and open)

## Goals and metrics

| Goal | Metric |
|---|---|
| Building is fast to learn | A first-time learner builds the "HA web app" template's design from a blank canvas in ≤ 15 min in a moderated test of 5 people (`assumed` target) |
| The canvas never holds a design AWS would reject | 0 hard-rule violations can be created through the UI in the e2e suite; violations exist only in imported files and are listed |
| The canvas stays fluid | 60 fps while dragging with 150 nodes on a reference laptop (`assumed` target) |

## Non-goals

| Not doing | Why |
|---|---|
| Free shapes, text boxes, arrows not bound to a rule | The canvas only holds AWS components; notes come later if learners ask |
| Real-time collaboration | Single user in the first releases (vision) |
| Touch and mobile layouts | Desktop only (vision) |
| Deciding what is allowed | PRD-002 and PRD-003 own the rules; the canvas asks and shows the answer |

## Across steps

| ID | Requirement (EARS) | Acceptance check | Phase | Evidence |
|---|---|---|---|---|
| REQ-001.12 | The canvas shall support zoom, pan and a minimap, and keep every container's label readable at zoom ≥ 50 %. | e2e: zoom to 50 %, assert labels visible; pan with space+drag and minimap click | skeleton | assumed |

## Context map

| File | Journey step | Load when |
|---|---|---|
| 01-build.md | Build | You work on the palette, drag and drop, nesting, connecting, moving, deleting or undo |
| 02-manage.md | Manage | You work on the settings panel, the violations panel, or saving and opening files |

## Open questions

| # | Question | REQ | Owner | Due | Adopted default |
|---|---|---|---|---|---|
| 1 | UI language: English first with i18n keys for pt-BR, pt-BR first, or both? | REQ-001.1 | Matheus | before TRD-001 | English first, every string through i18n keys |

## Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-12-16 | Route tables and security groups are explicit components, with a "suggest wiring" action | Owner accepted sheet v1: explicit teaches what breaks real networks |
| 2026-12-16 | Save is a local file plus browser autosave; no accounts | Owner accepted sheet v1 |

## Dependencies

- PRD-002 and PRD-003: the canvas asks them whether a drop or an edge is allowed and shows their explanation.
- PRD-005: the info action on a component opens its lesson.
- The design system (Design stage D0) defines every visual the canvas uses.
