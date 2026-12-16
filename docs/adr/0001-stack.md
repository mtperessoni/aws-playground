# ADR-0001 Stack: React 19, TypeScript 7, Vite 8, client only

status: accepted · date: 2026-12-16 · owner: Matheus

## Context

The product is a desktop-only, drag-and-drop simulator. The owner asked for React, no back end in the first release, a solid design system and the most recent library versions, not the versions in a model's training data. Versions below were resolved from the npm registry on 2026-12-16.

## Decision

| Layer | Choice | Why |
|---|---|---|
| UI | React 19.3 | Required by the owner; the only ecosystem with a mature node-graph canvas (React Flow) |
| Language | TypeScript 7.0 (native compiler) | Fast typechecks on a large rules codebase; verified to typecheck this repo |
| Build | Vite 8 + `@vitejs/plugin-react` 6 | Fast HMR; `import.meta.glob` powers module discovery (ADR-0010); worker bundling for the simulation |
| Styling | Tailwind CSS 4.3, CSS-variable tokens | Tokens work for themes (light/dark) and the canvas boundary language (ADR-0007) |
| Canvas | `@xyflow/react` 13 | Nested nodes (parent/child), handles, minimap, zoom/pan out of the box; we own the visuals |
| Validation | zod 4 | One schema gives the TypeScript type, the file validation and the settings validation |
| Lint/format | Biome 2 | One fast tool, no dependency on the TypeScript compiler API, which a native compiler changes |
| Tests | Vitest 5 + happy-dom, Testing Library, fast-check, Playwright | Same transform pipeline as the app; property tests for CIDR and queueing maths |
| Package manager | npm | Present everywhere; no extra install step |

There is no server. The app is a static bundle; every capability works offline after load.

## Consequences

- Persistence, export and import must live in the browser (ADR-0003).
- Heavy work (simulation) runs in a Web Worker (ADR-0006).
- A toolchain this new can break: Biome replaces ESLint (typescript-eslint tracks the TS API); if a dependency lags TS 7, fall back to TS 5.9 for typechecking only.
- Every dependency version is a caret range on the 2026-12-16 latest; upgrades go through `npm run check` and the e2e suite.

## Alternatives rejected

- Next.js / Remix: server features unused; a static SPA is simpler to host and to run offline.
- ESLint + Prettier: slower, two tools, coupled to the TS compiler API.
- MUI / Mantine as the UI kit: heavy visual opinions that fight the canvas language (ADR-0007).
- Cytoscape / custom SVG for the canvas: less accessible, more code for nesting and handles.
