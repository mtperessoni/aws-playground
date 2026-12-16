# ADR-0010 Module architecture: convention-based discovery

status: accepted · date: 2026-12-16

## Context

Ten PRDs are built in parallel by independent workers. A central registry file (every module imported in one place) becomes a merge-conflict magnet and a place where a forgotten import silently drops a feature.

## Decision

- `src/core` holds contracts and engines with no React components; `src/modules/<name>` holds AWS knowledge (components, rules, simulation models, Terraform mappers, examples, locales); `src/features/<name>` holds UI; `src/ui` is the design system.
- Modules and features are found by file name with `import.meta.glob` (table in `docs/engineering/README.md` §4). Adding a service is adding files, never editing a list.
- Duplicate component or rule ids across modules fail at start-up (`core/bootstrap.ts`), and the component ids that cross module boundaries are fixed in the engineering guide.
- Features talk to each other only through `src/core/shell` stores (`openLesson`, selection, overlay), never by importing each other.

## Consequences

- Parallel agents rarely touch the same file; merges are additions.
- Discovery is implicit: tests assert that the real modules register, so a misnamed file fails loudly.
- Convention files are part of the public API of the codebase; renaming one is a breaking change.

## Alternatives rejected

- Central `registry.ts`: conflicts and silent omissions.
- Dynamic plugin loading at runtime: no use case; bundling stays static and tree-shakable.
