# ADR-0015 Canvas architecture: the design is the truth, React Flow is a controlled view

status: accepted · date: 2026-12-16

## Context

PRD-001 needs a canvas where containers nest, drops and connections are validated by the rules engine, every action is one undo step, and 150 nodes stay fluid. React Flow 13 offers sub flows (`parentId`), resizing and connection handling, but also its own node state.

## Decision

- React Flow is fully controlled. `useDesignStore` holds the design; `mapping.ts` derives React Flow nodes and edges from it plus selection, findings and overlays. No domain data lives in React Flow's store.
- Transient state (drag highlight, live drag positions, the refusal on screen, rename) lives in a small `useCanvasUi` store and is never undone. The design is committed once per drop, connect, resize end or edit.
- Container nesting uses `parentId` with positions relative to the parent, the same convention as the design, so no conversion is needed and moving a container moves its children.
- Validation is never written in the canvas. The canvas asks `proposePlacement` and `proposeConnection` (and, for a whole drag, the same "added blocking finding" test with one shared "before" evaluation) and shows the finding with `ExplanationBlock`.
- Dragging from the palette uses pointer events rather than HTML drag and drop.
- Node views are memoised and `buildFlowNodes` reuses the previous node object unless its inputs changed, so one change re-renders one node.
- Edge ends float; connection handles: four visible sources plus one invisible target covering the node.

## Consequences

- The design stays serialisable and testable without a browser: actions are plain functions over the store (`actions.ts`), tested in Vitest.
- Rule checks run per drag start (one evaluation per container), not per pointer move; a design with very many containers makes the drag start slower (measured with 150 nodes: not noticeable).
- Containers do not auto-grow while a child is dragged to their edge; a child is clamped inside and the parent grows on commit only when needed (`growToFit`).
- A different canvas library would replace only `CanvasView`, `nodes.tsx`, `edges.tsx` and `mapping.ts`.

## Alternatives rejected

- React Flow as the store (`useNodesState`): couples the domain to the view and breaks single-step undo.
- HTML drag and drop for the palette: no styled drag image, no pointer coordinates while dragging, no fly-back on refusal.
- Per-pointer-move rule evaluation: too slow with many nodes; the answer per container does not change during a drag.
