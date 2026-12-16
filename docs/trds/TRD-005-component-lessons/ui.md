# TRD-005 Lessons UI (the lessons feature)

> Load this when you change the lessons panel, link a refusal to a lesson section, add a "Try it" example or translate a lesson.

status: draft · owner: Matheus · reviewed: 2026-12-16 · PRD: ../../product/prds/PRD-005-component-lessons/README.md · data layer: [README.md](README.md) · code: `src/features/lessons/`

## 1. What exists

The feature `src/features/lessons/` contributes (through `contributions.tsx`) the right-region panel `lessons` and a `help` toolbar button "Lessons". The panel renders whatever `useShellStore().lesson` (a `LessonRef`) points at, or the index when it is `null`. It reads only `@/core/lessons` (the loader's block AST), `@/core/shell` and `@/ui`; it adds no parsing and no dependency.

| File | Role |
|---|---|
| `LessonsPanel.tsx` | The panel: sticky bar (back, forward, "All lessons"), then `LessonView` or `LessonIndex`; records every change of `lesson` in the history |
| `LessonView.tsx` | Title, summary, category badge, "Try it", diagram, sticky section navigation, the sections, related lessons; scroll and highlight |
| `LessonIndex.tsx` | Search box, lessons grouped by category (`categoryOf`), then the comparison lessons |
| `Blocks.tsx` | The block AST as React elements: paragraphs, `###` headings (rendered as `h4`), nested lists, tables (focusable scroll region), code, quotes, inline code, links |
| `Term.tsx` | `{{term}}` as a dotted-underline button with a popover (definition and AWS page) |
| `LessonDiagram.tsx` | "Where it sits": `MiniDiagram` keyed by `scope`, or a composed two-AZ diagram |
| `history.ts` | Back and forward inside the panel (a zustand store; not the browser history) |
| `resolve.ts` | Language fallback per lesson and per section; `sectionSelector` |
| `scroll.ts` | Scrolls only the panel's own scroll area |
| `data.tsx` | `LessonDataProvider`: the lesson library, the glossary and the examples, injectable for tests; discovers `src/modules/*/examples.ts` |
| `LessonLink.tsx` | The link pattern (see section 4) |
| `locales/en.json` | Every UI string, under `lessons.ui.*` |

## 2. Behaviour by requirement

| REQ | Behaviour |
|---|---|
| REQ-005.1 | The panel opens beside the canvas (`openLesson` opens `lessons` in the right region). Index when no lesson is selected |
| REQ-005.5 | `scope` picks the diagram. A lesson whose component is spread over zones (`rds`, `elasticache`, `alb`, `nlb`, `auto-scaling-group`) draws two AZs (RDS: "DB subnet group", primary and standby; ALB and NLB in public subnets, the rest private); other scopes use `MiniDiagram` (`nat-gateway` in a public subnet, the rest private). Comparisons draw none |
| REQ-005.6 (landing side) | `LessonRef.section` scrolls to that section, marks it `data-highlighted="true"` (left bar, tint and a "Linked section" badge) and `aria-current="location"` in the navigation. Opening the same reference again scrolls again. A panel that is not on screen scrolls when it appears. Picking a section in the navigation moves the highlight |
| REQ-005.7 | "Try it" appears when a module's `examples.ts` has an example whose `componentId` is the lesson id. With unsaved changes (`dirty`) a `ConfirmDialog` asks first; then `useDesignStore().load(example.build())` and a toast |
| REQ-005.8 | Every `{{term}}` is a keyboard-reachable button. Hover or Enter/Space opens a popover with the definition and the AWS page; Esc closes it. Clicking a hover-opened popover keeps it open |
| REQ-005.9 | The language is `i18n.language` (react-i18next re-renders on change). `getLesson` falls back region, base language, English. A lesson missing in the language shows English with a "Not translated yet" callout; a translation that lacks a section shows the English section with an "English text" badge, so a deep link always lands. Glossary terms fall back the same way |

Section slugs in a link come from rules (`LessonSection`). Comparison lessons use their own slugs (`choose-<x>-when`); the panel shows whatever sections the lesson has.

## 3. Decisions

- **A popover, not a tooltip, for glossary terms.** The design system says a tooltip is never the only place information appears and cannot hold a link. The term is a button that opens a `Popover` (hover opens, a click pins).
- **The panel scrolls one container.** `scrollIntoView` also moves every ancestor and pushed the app shell up when the panel sat in a clipped layout, so `scroll.ts` scrolls the panel's own scroll area below the sticky bars (`data-sticky-bar`). Landing is instant (after two animation frames, because a just-opened panel is still being sized); navigation clicks are smooth unless `prefers-reduced-motion`.
- **History follows the shell.** Every change of `useShellStore().lesson` is recorded, whoever made it (a refusal link, a related lesson, the index); back and forward set the shell's lesson, so other readers agree. The index is an entry too.
- **Content and examples are injectable** (`LessonDataProvider`) so tests use the loader fixtures (including the stub pt-BR lesson) without touching the real bundle.

## 4. For other features

A feature must not import `src/features/lessons`. To open a lesson, call `openLesson({ lessonId, section })` from `@/core/shell/shellStore`; `ExplanationBlock` from `@/ui` already does this. `LessonLink` shows the pattern to copy: a `button` styled as a link that calls `openLesson`.

## 5. Needs and open items

| Item | Owner | Note |
|---|---|---|
| `MiniDiagram` cannot draw sibling zones | `src/ui` | The feature composes `ContainerBoundary`, `Card` and `Badge` for the five zone-spread components. Proposal: a `zones?: 1 \| 2` prop (or `spread`) on `MiniDiagram`, then delete the composed diagram |
| Refusal link section | services module | `svc.ec2.in-subnet` links to `how-it-works`; PRD-005 REQ-005.6 says "Common mistakes". The e2e asserts what the rule links; change the rule's `lesson.section` if the PRD wording is meant |
| Problems chip accessible name | inspector | `ProblemsChip` has an `aria-label` that omits its visible text (axe `label-content-name-mismatch`); the lessons e2e excludes it |
| Panel is dropped by the gallery's preview shell | `src/app` | The preview registers its own panels, so `reconcilePanels` forgets `lessons` there; harmless, the app reopens it |
| Only English exists | content | The UI is ready; a new `src/content/lessons/<lng>/` folder is enough |

## 6. Tests

`src/features/lessons/__tests__/lessons.test.tsx` (named after REQ ids): panel and index, nine sections, section scroll and highlight (including a hidden panel and a repeated link), glossary hover and keyboard, history, search, diagrams, Try it with the dirty guard, pt-BR and fallback. `e2e/lessons.spec.ts` (headless): index and NAT gateway, diagram, navigation, a refusal link landing, CIDR hover, history, Try it on ALB (checked through the project name in the top bar), no Try it for `clients`, axe in light and dark.
