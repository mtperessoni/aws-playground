# ADR-0007 Design system: Radix primitives, Tailwind 4 tokens, owned components

> Load this when you question why the UI is built from our own components, or before adding a UI dependency.

status: accepted · owner: Matheus · date: 2026-12-16 · docs: `../design-system/README.md`

## Context

The product's main idea is visual: Region, AZ, VPC and subnet boundaries, nodes in states, edges of four kinds, and an explanation for every refusal (vision principle 4: a design system defined before any screen keeps that language consistent). Seven people-or-agents build screens in parallel, so the system must be complete before they start, hard to misuse, and accessible by default. There is no back end and a desktop-only layout (min width 1024 px).

## Decision

1. **Primitives from `radix-ui`** (unstyled, accessible: focus management, ARIA, keyboard), plus `cmdk` (command list), `sonner` (toasts) and `react-resizable-panels` (layout), each wrapped once in `src/ui`.
2. **Tailwind CSS 4 with tokens in one CSS file** (`src/ui/tokens.css`): a raw palette, semantic tokens swapped per theme (`[data-theme="dark"]`), and a `@theme inline` block that exposes only the semantic names as utilities. The default Tailwind palette is removed (`--color-*: initial`), so `bg-red-500` produces no CSS.
3. **Components are owned**: files in our repository, variants with `class-variance-authority`, class merging with `tailwind-merge` (`cn`). Features import from `@/ui` only.
4. **Domain visuals live in the design system** (`ComponentIcon`, `NodeCard`, `ContainerBoundary`, `ExplanationBlock`, `MiniDiagram` ...) and do not import React Flow, so the canvas, the lessons and the simulation share one drawing of every concept.
5. **A living gallery** at `#/design-system` shows every token, primitive and domain visual, and is the target of the axe test in both themes.

## Alternatives considered

| Option | Why not |
|---|---|
| MUI or Mantine | A full kit brings its own theming system, a large runtime and a look we would fight to bend into AWS boundaries and canvas states. Dense, tool-like UI and dark mode would need deep overrides. Two styling systems (the kit's and Tailwind) would live side by side. |
| shadcn/ui through its CLI | Closest in spirit (it is also Radix + Tailwind + cva). We take the same pattern but write the components ourselves against our token names and accessibility rules, so there is no generated code to re-sync, no dependency on its registry, and the semantic token layer (status, category, canvas) is ours from the first line. |
| Headless UI, React Aria | Viable. Radix was chosen because the unified `radix-ui` package covers every primitive we need in one dependency, with consistent `asChild` composition. |
| Tailwind with the default palette | Lets features pick any colour; a hex or `blue-500` in a screen is exactly what a design system exists to prevent. |
| CSS-in-JS | Runtime cost and a second styling model next to Tailwind. |

## Consequences

- Good: one place to change a colour, radius or motion value; themes are a variable swap; the accessibility work (focus ring, labels, contrast) is done once and tested once. Every feature gets the same look by construction.
- Good: removing the default palette turns "never use raw colours" from a review comment into a build-time fact.
- Cost: we maintain about 40 small components. Radix upgrades can change data attributes (`data-state`, `data-highlighted`) that our classes depend on; the unit tests cover keyboard and ARIA behaviour for the interactive ones.
- Cost: a new visual need means adding a primitive to `@/ui` with a gallery entry (the rule in the engineering guide), not styling locally. This is deliberate.
- Risk: tokens drift from WCAG AA when edited. The e2e gallery test runs axe in both themes (serious and critical violations fail), and the token reference documents the contrast pairs.

## Rules that follow

- Features use `@/ui` components and semantic Tailwind classes (`bg-surface`, `text-fg-muted`, `border-border`, `bg-warn-subtle`). No hex, no `rgb()`, no arbitrary pixel values, no new UI kit.
- Colour is never the only carrier of meaning: status has an icon and a word, subnet kind has a tag and a pattern, edge kind has a stroke pattern.
- Dark and light are both first-class. Anything new must read in both.
