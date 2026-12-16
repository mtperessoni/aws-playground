# Design system

> Load this before you build any screen: the principles, the tokens, every component and when to use it, and the rules for features.

status: in-review · owner: Matheus · reviewed: 2026-12-16 · decision: `../adr/0007-design-system.md` · code: `src/ui` · gallery: run the app and open `#/design-system`

## 1. Principles

1. **Tokens, not values.** Colour, spacing, radius, shadow, layer and motion come from `src/ui/tokens.css`. A feature never writes a hex, `rgb()` or a pixel value.
2. **Meaning never rides on colour alone.** Status has an icon and a word; a public subnet has a "Public" tag and a hatch pattern; edges differ by stroke pattern.
3. **Accessible by default.** Every control has a name, a visible focus ring and keyboard use. Contrast is WCAG AA in both themes. Motion respects `prefers-reduced-motion`.
4. **Light and dark are equals.** Semantic tokens swap per theme; components never branch on the theme.
5. **Dense, calm, desktop.** 14 px base text, 28 to 40 px controls, minimum width 1024 px.
6. **Every "no" teaches.** `ExplanationBlock` is the one way to show a refusal or a violation: what, why, lesson, AWS doc.

## 2. Using it

```tsx
import { Button, Field, Input, NodeCard, SeverityBadge, toast, cn } from '@/ui'
```

Import from `@/ui` only, never from a file inside it. Style with the semantic Tailwind classes below. Theme: `useThemeStore` (`preference`: system / light / dark, persisted in `localStorage`, set before first paint by an inline script in `index.html`); the switch is `<ThemeToggle />`.

## 3. Token reference

All tokens are CSS variables (`--surface`) exposed as Tailwind classes (`bg-surface`). The tables list the class suffix.

### Surfaces, lines, text

| Token | Use |
|---|---|
| `bg` | App background (behind the canvas) |
| `surface` | Panels, top bar |
| `surface-raised` | Cards, dialogs, popovers, nodes |
| `surface-sunken` | Inset areas, segmented-control track, code |
| `surface-hover`, `surface-active` | Hover and pressed backgrounds |
| `surface-inverse` | Tooltips |
| `border` | Decorative dividers |
| `border-strong` | The edge of a control (3:1 against the surface) |
| `fg`, `fg-muted`, `fg-subtle`, `fg-inverse`, `fg-link` | Text. All are 4.5:1 on every surface |
| `primary`, `primary-hover`, `primary-active`, `on-primary` | The primary action |
| `primary-subtle`, `primary-subtle-hover`, `primary-border`, `primary-fg` | Selection, brand tints and brand text |
| `focus` | The focus ring colour (`focus-ring` utility draws it) |

### Status

For each of `ok`, `warn`, `fail`, `info`: `-subtle` (background), `-border`, `-fg` (text on subtle), `-solid` (background for white text, AA), `-indicator` (bars, dots, borders; 3:1). Example: `bg-warn-subtle text-warn-fg border-warn-border`. Always add an icon or a word.

### Categories

`cat-network`, `cat-compute`, `cat-data`, `cat-messaging`, `cat-edge`, `cat-containers`, `cat-observability`, `cat-external` (text/icon colour) and the same with `-subtle` (13 % tint background). Use `ComponentIcon`, which applies them.

### Canvas language

| Concept | Tokens and classes |
|---|---|
| Boundaries | `ui-boundary` + `data-kind="region \| az \| vpc \| subnet-public \| subnet-private"`. Region: dashed 2 px grey, outermost. AZ: dashed blue. VPC: solid brand. Public subnet: warm tint, diagonal hatch, "Public" tag. Private subnet: cool tint, dot grid, "Private" tag. Variables `--boundary-*` |
| Container states | `data-state="default \| accepting \| dimmed \| violation"`: accepting = solid brand ring and tint; dimmed = faded and desaturated (also `aria-disabled`); violation = red border and tint with an icon |
| Node | `ui-node` + `data-selected`, `data-validation="warning \| error"`, `data-run="ok \| warn \| fail"`, `data-dimmed`. Validation is a dashed border plus an icon; run is a coloured border plus an icon |
| Edges | `ui-edge` + `data-kind="traffic \| route \| telemetry \| blocked"` (SVG), or `edgeStyle(kind)`. Traffic solid, route dashed brand, telemetry dotted violet, blocked red short dashes. Variables `--edge-*` |

### Type, space, radius, elevation, layers, motion

| Scale | Values |
|---|---|
| Fonts | `font-sans` Inter Variable (UI), `font-mono` JetBrains Mono Variable (CIDRs, ids, numbers) |
| Type | `text-xs` 12/16, `text-sm` 13/20, `text-base` 14/22 (default), `text-lg` 16/24, `text-xl` 18/28, `text-2xl` 22/30, `text-3xl` 28/36 |
| Spacing | 4 px scale: `p-1` = 4 px, `gap-2` = 8 px, `p-4` = 16 px. Scale steps only |
| Radius | `rounded-xs` 2, `sm` 4, `md` 6, `lg` 8, `xl` 12, `2xl` 16, `full` |
| Shadow | `shadow-xs`, `sm`, `md`, `lg`, `overlay` (deeper in dark) |
| Layers | `z-base`, `z-sticky`, `z-panel`, `z-canvas-overlay`, `z-dropdown`, `z-modal`, `z-popover`, `z-toast`, `z-tooltip` |
| Motion | `duration-fast` 100 ms, `duration-base` 160 ms, `duration-slow` 260 ms; `ease-standard`; `animate-fade-in`, `pop-in`, `slide-in-*`. Near zero under reduced motion |

## 4. Component inventory

### Actions and inputs

| Component | When to use |
|---|---|
| `Button` (`primary`, `secondary`, `subtle`, `ghost`, `danger`, `link`; `sm`, `md`, `lg`; `loading`, `asChild`) | Any action with a text label. One primary per view |
| `IconButton` (requires `label`) | Toolbar and row actions with only an icon; the label is its name and tooltip |
| `Field` + `Input`, `Textarea`, `NumberInput`, `SearchInput`, `Select`, `Combobox` | Every form control. `Field` wires label, hint, error, ids and ARIA |
| `NumberInput` | Counts, sizes, limits. Arrow keys step, Shift x10, Home/End to min/max |
| `Select` / `Combobox` | Short fixed list / list that needs search (more than about 8) |
| `Checkbox`, `Switch`, `RadioGroup` + `RadioItem` | Submitted choice / immediate setting / one of a few, all visible |
| `SegmentedControl` | One of 2 to 4 views or modes; always has a value |
| `Slider` | A value or range on a scale (load level) |

### Structure and feedback

| Component | When to use |
|---|---|
| `Tabs` (`line`, `pill`), `Accordion` | Switch panels / reveal sections one at a time |
| `Card`, `Separator`, `ScrollArea`, `Table` | Grouping, rules, styled scrolling, tabular data (always a caption) |
| `Badge`, `SeverityBadge` (`block`, `warn`, `info`) | Short status or label. Severity follows the rules engine |
| `Callout` (`info`, `warn`, `block`, `success`) | An inline message with an optional action |
| `EmptyState`, `Skeleton`, `Spinner`, `Progress`, `Meter` | Nothing yet / loading placeholder / busy / task progress / measured amount with ok-warn-fail thresholds |
| `Kbd` | A key or shortcut |
| `toast.success / error / warning / info` + `<Toaster />` | A short confirmation that needs no action. Never for something the learner must act on |
| `ResizablePanelGroup`, `ResizablePanel`, `ResizableHandle` | Resizable layout (a number is pixels, a string is a percentage) |

### Overlays

| Component | When to use |
|---|---|
| `Dialog` (`title` required) | A focused task that blocks the page |
| `ConfirmDialog` | Before a destructive or multi-item action (`alertdialog`, focus starts on Cancel) |
| `Sheet` (`right`, `left`, `bottom`) | A secondary task beside the canvas (a lesson, a long form) |
| `Popover` | Small interactive content anchored to a control |
| `Tooltip` | A label for a control. Never the only place information appears |
| `DropdownMenu`, `ContextMenu` | A list of commands from a button / from a right-click |
| `CommandPalette` | Search-and-run (Ctrl+K) |

### Domain visuals (no canvas library import)

| Component | When to use |
|---|---|
| `ComponentIcon` (`id`, `icon`, `category`, `tile`) | The icon of any AWS component, coloured by category; unknown ids get a fallback |
| `NodeCard` | A component on the canvas: icon, name, subtitle, `selected`, `validation`, `run`, `utilization`, `badge`, `dimmed` |
| `ContainerBoundary` | A Region, AZ, VPC or subnet: label tab, `state`, public/private style |
| `ExplanationBlock` | Every refusal or violation: what, why, "Open lesson" (opens through the shell), AWS doc link, `assumed` tag |
| `ViolationItem` | A row of the violations list (focuses the node, discloses the explanation) |
| `MiniDiagram` (`scope`) | "Where this component sits" in a lesson |
| `StatTile`, `MetricBar` | A headline number; utilisation with a status icon and word |
| `EdgeSample`, `edgeStyle(kind)` | Legend entries; stroke style for canvas edges |

## 5. App shell contract

The shell (`src/app`) renders what features contribute through `src/features/<name>/contributions.tsx` (see `docs/engineering/README.md` section 4): toolbar groups `file / edit / view / run / help` in `order`, panels by region (`left`, `right`, `bottom`) as resizable, collapsible panels with tabs, one `canvas` and always-mounted `overlays`. A panel with `defaultOpen` is open on first load; `openPanel(id)` and `openLesson()` work from anywhere (the shell moves an id to the region that owns it). A contribution that throws shows an error in its own slot and the rest keeps working. `Ctrl+K` opens a command palette; `#/design-system` is the gallery.

Panel icons are lucide names listed in `src/app/panelIcons.tsx` (`settings`, `book-open`, `alert-triangle`, `layout-grid`, ...); add one there if a feature needs another.

## 6. Rules for features

- Use `@/ui` components. If one is missing, add it to `src/ui` and to the gallery, then use it. Do not style a one-off locally.
- No raw colours or sizes: no hex, no `rgb()`, no `bg-blue-500` (it produces nothing), no `w-[313px]` for spacing. Use tokens and the spacing scale. Sizes the canvas needs (a container's pixel size) are data, not styling.
- Status always has an icon or a word. Never colour alone.
- Form controls go inside `Field`. Icon-only buttons are `IconButton` with a `label`.
- Text for the learner is English; user-visible strings that are not a rule `Explanation` go through `t()` (engineering guide).
- Check both themes before you hand back (toggle in the top bar).

## 7. How to add a primitive

1. Create `src/ui/primitives/<Name>.tsx`. Build on `radix-ui` when it has behaviour (focus, keyboard, open state); style only with semantic classes; use `cva` for variants and `cn()` to merge `className`.
2. Make the accessible name required in the type (`label`, `title`, `aria-label`) when a screen reader would otherwise get nothing.
3. Support controlled and uncontrolled use (`useControllableState`) if it holds a value.
4. Export it from `src/ui/index.ts` and add it, in all variants, sizes and states, to `src/app/gallery`.
5. Add a unit test for keyboard and ARIA behaviour (`src/ui/__tests__`). In happy-dom, `import './helpers'` first.
6. Run the gallery e2e (`npm run e2e -- e2e/design-system.spec.ts`): zero serious or critical axe violations in light and dark.
7. Add a row to the inventory above.

## 8. Accessibility checklist

- [ ] Reachable and usable with the keyboard alone; order follows the visual order; no keyboard trap except modal dialogs (Esc leaves).
- [ ] Visible focus ring (`focus-ring` utility or the global `:focus-visible` rule). Never `outline: none` without a replacement.
- [ ] Every control has an accessible name; icon-only controls use `aria-label` / `IconButton label`.
- [ ] Text contrast 4.5:1 (3:1 for large text and for control edges and icons); use token pairs from section 3, they are verified in both themes.
- [ ] Status and kind never rely on colour: icon, word or pattern too.
- [ ] Dialogs have a title, trap focus and return it on close.
- [ ] Errors are tied to their field (`Field` does it) and announced.
- [ ] Motion is optional: nothing essential happens only through animation; tokens collapse under `prefers-reduced-motion`.
- [ ] Decorative icons are `aria-hidden`; informative ones have a text alternative.
- [ ] Works at 1024 px width and at 200 % zoom without losing content.

## 9. Verification

| What | How |
|---|---|
| Token contrast | `src/ui/__tests__/contrast.test.ts` reads `tokens.css` and checks every pair (surfaces x text, status, categories, boundaries, edges) in both themes |
| Behaviour | `npm test`: `src/ui/__tests__` (keyboard, ARIA, controlled/uncontrolled, theme store) and `src/app/__tests__` (shell composition with fake contributions) |
| Whole gallery | `e2e/design-system.spec.ts`: axe (WCAG 2.0/2.1/2.2 A and AA) in light and dark, with overlays open |
| Shell | `e2e/shell.spec.ts` |
