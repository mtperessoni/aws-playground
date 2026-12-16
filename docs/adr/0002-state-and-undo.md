# ADR-0002 State and undo: zustand + immer + zundo

status: accepted · date: 2026-12-16

## Context

PRD-001 requires undo/redo of every build and configuration action, at least 100 steps (REQ-001.8), and a 60 fps canvas with 150 nodes. The design is a plain JSON document (ADR-0003).

## Decision

- The single source of truth is `useDesignStore().design`, an immutable `Design` value.
- `commit(recipe)` applies an immer recipe and records **one** undo step. The canvas commits on drop, connect, resize end and settings edit, never on each pointer move; React Flow keeps transient drag positions in its own state.
- History is `zundo` with `partialize` to the `design` only and `limit: 200`. Selection, panels and overlays are separate stores and are never undone.
- `load(design)` replaces the design and clears history.
- Derived data (`indexDesign`, rule findings) is memoised by design object identity, which immutability makes safe and cheap.

## Consequences

- Structural sharing keeps 200 snapshots of a 150-node design cheap.
- Anything that must not be undone (simulation results, selection) must stay out of the design store.
- Large paste/import operations are single `commit`s so undo is one step.

## Alternatives rejected

- Redux Toolkit: more ceremony for the same result.
- Hand-written command pattern: more code, every action needs an inverse; snapshots are simpler and exact.
- Storing design in React Flow's own store: couples the domain to a view library.
