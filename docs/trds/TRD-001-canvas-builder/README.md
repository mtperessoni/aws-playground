# TRD-001 Canvas builder

> Load this when you change the palette, the canvas, drag and drop, connecting, moving, resizing, deleting, copy and paste or the canvas shortcuts. Save, open and autosave are in `persistence.md`.

status: draft · owner: Matheus · reviewed: 2026-12-16 · PRD: ../../product/prds/PRD-001-canvas-builder/README.md · ADR: ../../adr/0015-canvas-architecture.md, ../../adr/0002-state-and-undo.md

## 1. What was built

`src/features/canvas`, discovered through `contributions.tsx` (`canvas`, a left `palette` panel, undo and redo in the `edit` toolbar group).

| File | Role |
|---|---|
| `CanvasView.tsx` | React Flow wiring: design to nodes and edges, events to actions, bridge, shortcuts, context menu |
| `mapping.ts` | Pure `design -> FlowNode[] / FlowEdge[]`, with per-node memoisation |
| `nodes.tsx`, `edges.tsx`, `floating.ts` | Node views (design system `NodeCard` / `ContainerBoundary`), edge view (`edgeStyle`), floating edge ends |
| `actions.ts` | Every design change: place, move or re-parent, resize, connect, rename, delete |
| `verdicts.ts` | "What if" questions for a whole drag (`placementAnswers`, `connectionAnswers`) |
| `geometry.ts` | Absolute boxes, container hit test, minimum sizes, clamping, free slot |
| `paletteDrag.ts`, `Palette.tsx`, `DragGhost.tsx` | Palette, pointer-driven drag from it, keyboard add |
| `clipboard.ts` | Copy, paste, duplicate with re-validation |
| `shortcuts.ts` | Ctrl+Z / Shift+Z / Y, Delete, Ctrl+C / V / D / A, F2, Esc |
| `overlays.tsx` | Refusal card (`ExplanationBlock`), delete confirmation, zoom controls |
| `store.ts` | Transient state (drag highlight, notice, live drag positions) and the `CanvasBridge` |

## 2. Requirements

| REQ | Where | Test |
|---|---|---|
| 001.1 | `Palette.tsx`, `searchComponents` | `canvas.test.tsx` "REQ-001.1", e2e |
| 001.2 | `paletteDrag.activate` + `verdicts.placementAnswers` -> `DragState.accepting` -> container `data-state` | unit, e2e |
| 001.3 | `actions.placeComponent` | unit, e2e |
| 001.4 | `placeComponent` refusal -> `NoticeCard` | unit, e2e |
| 001.5 | `actions.connectNodes` | unit, e2e |
| 001.6 | `finishNodeDrag`, `resizeContainer`, `geometry.minSizeOf` | unit, e2e |
| 001.7 | `planDelete`, `applyDelete`, `DeleteConfirm` | unit, e2e |
| 001.8 | `shortcuts.ts` on `undo` / `redo` | unit (100 steps), e2e |
| 001.12 | zoom 20 % to 200 %, minimap, `--label-scale` in `canvas.css` | e2e |

## 3. Design to React Flow

The design is the source of truth. `CanvasView` derives `nodes` and `edges` with `useMemo` from the design, the selection, `useFindings`, the overlay store and the transient canvas store; React Flow is fully controlled and never owns a position.

- A resource is a `resource` node (a `NodeCard`), a Region, AZ, VPC or subnet a `container` node (a `ContainerBoundary` sized to `node.size`). Containers come before their children and children carry `parentId`; positions are relative to the parent, exactly as in the design, so moving a container moves what is inside with no extra work.
- A subnet is drawn public or private from `isPublicSubnet` (never from config).
- `validation` on a node comes from the worst finding that names it (block = error, warn = warning); containers with an error use the `violation` state.
- Overlay status, utilisation and badge go to `NodeCard`; `rps`, `label`, `animated` to edges; `virtualEdges` are drawn as telemetry edges, an `external:<name>` end as a pseudo node outside the design.
- Edge ends are floating (the border point facing the other node), so a design edge needs no handle ids. Edge kind: `traffic` is solid; `association`, `security-group`, `peering` are drawn as `route`; a blocking finding or a failing overlay draws `blocked`.
- Dragging: React Flow reports positions through `onNodesChange`; they go to `useCanvasUi.livePositions` (not the design). On `onNodeDragStop` one `finishNodeDrag` commits, so a drag is one undo step.

## 4. How a drop is validated

1. `pointerdown` on a palette item starts `paletteDrag` (pointer events, not HTML drag and drop, so the ghost can be styled, the pointer is known during the drag and a refusal can fly back).
2. After 4 px, `placementAnswers(design, type)` asks the rules once per container: it builds the design with the node under that parent (`applyPlacement`, with `configForDrop` = `defaultConfig` + `suggestedConfig`) and keeps the blocking findings whose key was not in the design before (the same test as `evaluateChange`, with one shared "before" run). Accepting containers get `data-state="accepting"`, the others `dimmed` (REQ-001.2).
3. On release the container under the pointer is the deepest one whose box holds it (`containerAt`); `placeComponent` calls `proposePlacement`. Allowed: one `commit`. Refused: nothing changes, the ghost returns to the palette and the first blocking finding is shown with `ExplanationBlock` (what, why, `openLesson(finding.lesson)`, AWS doc link).
4. Moving an existing node into another container runs the same check with `nodeId` set (`PlacementProposal.nodeId`); a refusal leaves the design untouched, so the node snaps back.
5. Warnings the change adds are shown after the commit as advice.

Connecting: the four visible handles are sources, one invisible handle covering the node is the target, so a drop anywhere on a node counts. At drag start `connectionAnswers` marks valid and invalid targets; on drop `connectNodes` uses `edgeTypeFor(a, b)` (else `traffic`) and `proposeConnection`.

## 5. Performance

- Node components are `memo`; `buildFlowNodes` keeps a per-node cache keyed by the design node object, selection, validation, overlay, live position and drag state, so one change re-creates one node object (unit test with 150 nodes). Edges the same.
- Live drag positions are a `Map` in a separate store; only the dragged node's signature changes.
- Rule evaluation runs per drag start, not per pointer move.
- Measured (Playwright, headless Chromium, software rendering, 150 nodes, this machine): see section 7.

## 6. Decisions and open questions

| Decision | Why |
|---|---|
| Pointer-event palette drag | Styled ghost, pointer position during the drag, fly-back on refusal |
| One invisible whole-node target handle | A learner drops a connection on the box, not on a dot |
| Floating edge ends | The design stores no handle ids |
| Refusals as a card on the canvas, not a toast | A toast is for things that need no action; this one has a lesson link (design system rule) |
| Paste skips what the rules refuse and says so | REQ brief; one undo step for what was pasted |

Open questions (adopted defaults): (1) the keyboard add falls back from the selected container to its ancestors, then the canvas root; (2) containers are resized with the selected container's right, bottom and corner handles; (3) `Space` held pans even over nodes.

## 7. Measured

150 nodes (1 Region, 1 VPC, 1 AZ, 3 subnets, 144 EC2), opened through the file chooser, `e2e/canvas.spec.ts` "performance": panning 52 to 60 fps over two runs (average frame 16.8 to 19.0 ms, p95 16.8 to 33.3 ms, the slower run with the 14 other specs in parallel); dragging one node 41 to 42 fps (average 23.8 to 24.3 ms, p95 33 to 50 ms). Headless software rendering on a shared 16 GB machine; the 60 fps goal is met for panning and not met for dragging a node (confirmed).
