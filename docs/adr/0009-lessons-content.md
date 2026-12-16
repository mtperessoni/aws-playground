# ADR-0009 Lessons as sourced Markdown with a content lint

status: accepted · date: 2026-12-16

## Context

PRD-005 makes the lessons a first-class requirement and sets its bar on accuracy: every number and behavioural claim cites an AWS page (REQ-005.3), every component lesson has the same nine sections (REQ-005.2), and a second language must be addable without code changes (REQ-005.9). Lessons are written by several people and agents in parallel, so the format has to be checkable by a machine and mergeable without shared files.

## Decision

1. A lesson is one Markdown file with YAML frontmatter at `src/content/lessons/<lng>/<id>.md`, discovered with `import.meta.glob(..., { query: '?raw', eager: true })`. No lesson registry file.
2. The loader parses a small Markdown dialect into a typed AST (blocks and inlines), not HTML. The UI renders the AST with React elements; raw HTML and unsafe URL schemes cannot reach the DOM.
3. Section identity is a slug (`how-it-works`), taken from the English heading or an explicit `{#slug}` suffix in other languages, so translations keep the same anchors that rules link to (`LessonRef.section`).
4. A glossary (`src/content/glossary/<lng>.json`) holds the definition and a documentation URL of each term; lessons write `{{term}}` and the content suite fails on an unknown term.
5. A content lint runs as an ordinary Vitest suite over every lesson file: fixed headings, one documentation link in every paragraph, list item or table row that states a number or a behaviour (precise heuristic in TRD-005 section 5), the comparison format, `related` and cross-link targets exist, the glossary resolves.
6. Coverage of the component ids and the six comparisons is checked against the engineering guide, strictly only when `STRICT_LESSON_COVERAGE=1`, so parallel authors are not blocked before their work is merged.

## Consequences

- A wrong or unsourced lesson fails CI at the file and sentence; the lint cannot judge truth, so each lesson still gets an independent review.
- The dialect is small on purpose: authors cannot embed HTML or images, and a new construct means a parser change with a test.
- English lessons are bundled eagerly with the app (about 30 files of a few kilobytes). If the bundle grows, switch the glob to lazy imports; the loader API would become asynchronous.
- The lint's source hosts are a list in code; adding a vendor (observability lessons, PRD-009) is a one-line change.

## Alternatives considered

| Option | Why not |
|---|---|
| MDX | Executable content in lessons, a build plugin and a larger review surface, for features the lessons do not need |
| A runtime Markdown library rendering to HTML | Needs sanitising, and gives no structured sections or glossary markers |
| Lessons in JSON or TypeScript | Hard for contributors to write and review; Markdown diffs read as prose |
| One database of claims with sources | Heavier to author than a link in the sentence, and the sentence is what the learner reads |
