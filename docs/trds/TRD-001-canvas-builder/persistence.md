# TRD-001 Canvas builder · Persistence (save, open, export, library, autosave)

> Load this when you work on saving, opening or exporting a design, the project library, or autosave. Decision record: `../../adr/0003-persistence-and-export.md`. Requirements: PRD-001 `02-manage.md` (REQ-001.11, REQ-001.13).

status: built · feature: `src/features/projects/` · owner: Matheus

## 1. What it is

One feature, `src/features/projects`, plugs into the shell through `contributions.tsx`:

| Contribution | Where | What |
|---|---|---|
| Toolbar `file` group, order 10 to 60 | top bar | New design, Open file…, Save (Ctrl+S), Export menu, Projects, "Unsaved changes" text |
| Overlay `projects-controller` | always mounted | autosave, restore prompt, Ctrl+S, drag and drop, leave-page warning, every dialog below |
| Dialog id `projects` | `useShellStore().openDialog('projects')` | the project library |

It reads and writes only through `core`: `useDesignStore` (`load`, `markSaved`, `dirty`), `parseDesignFile` / `saveDesignToFile` (`core/files`), `projectStorage` (`core/storage`) and `evaluateDesign` (`core/rules`). It changes nothing in `core` or `app`. The project name and the dirty dot in the top bar already belong to `app/ProjectName`; renaming there goes through `useDesignStore().rename` and therefore autosaves like any commit.

## 2. Flows

**Save.** `saveToFile()` downloads `<slug>.awsplayground.json` (the versioned envelope, pretty-printed) and calls `markSaved()`. Save is always a download; the browser decides the folder.

**Open.** "Open file…" and drag and drop both parse with `parseDesignFile`.
- A readable file loads through `load(design)` even when it has rule violations (REQ-001.11). The toast says `Opened with N problem(s) — see the Problems panel`, N being `evaluateDesign(design).length`; the inspector's violations panel lists them. A clean file says `Opened <name>`.
- An unreadable file never touches the canvas. A dialog shows a title, what happened, what to do and the core message with its `issues`, one copy per `FileError.code` (`messages.ts`).
- Open from the toolbar opens directly. A file dropped on the window asks `Open` or `Add to library` (the library copy gets a fresh id, so it never overwrites a project).
- Anything that replaces the design (New, Open, Open from library, a dropped file) goes through `guardUnsaved`: when `dirty`, a dialog offers Cancel, Discard changes, or Save file then continue.

**Project library** (`projectStorage`, `awsp:v1:*` in localStorage). The dialog lists name, last modified and component count, newest first, with open, rename, duplicate, delete (confirmed). "Save current to library" overwrites the project with the same id and marks the design saved, with one exception: when the library holds the same id with an `updatedAt` LATER than the working design's (typically an older `.awsplayground.json` of a project whose newer copy is stored), nothing is written and a `ConfirmDialog` asks "Replace the newer library copy?", showing both timestamps. It offers "Replace library copy", "Save as a new project" (new id, name suffix " (copy)", the canvas then shows that copy) and Cancel. The state lives in `useProjectsUi().libraryConflict`, so the toolbar's Export > "Save to project library" and the dialog's button both reach the same prompt (`LibraryConflictDialog`, mounted by `ProjectsController`; `resolveLibraryConflict` applies the answer). "Import file…" adds a file as a new project without opening it. Rename in the library changes the stored copy only. The library index (`awsp:v1:index`) is validated entry by entry with zod: a bad entry is dropped, never thrown on. A missing or unreadable index is REBUILT by scanning the `awsp:v1:project:*` keys (each parsed with `parseDesignFile`), as are projects whose entry was dropped, so one corrupt value cannot hide the saved projects; the next save rewrites the index with all of them. When the browser refuses a write (`quota`, `unavailable`) the dialog shows a block callout that says so, tells the learner to export a file, and offers the download; nothing throws.

**Autosave** (REQ-001.13). `startAutosave` subscribes to the design store and writes `saveAutosave` 800 ms after the last change (any change of the design object: commits, undo, `load`). It flushes on `pagehide` and when the page becomes hidden. The first refused write shows one warning toast per page load and autosave keeps trying silently. On start-up, when the editor is blank and the autosave holds a design with at least one node or edge, autosave stays paused and the "Restore your last design?" dialog asks; Esc and click-outside do not decide. Restore loads it as dirty (no file holds it yet) and goes through the same `guardUnsaved` check as Open, so unsaved changes are never replaced silently; Start fresh clears the autosave (rules below). A blank design replaces the autosave, so New design followed by a reload asks nothing. While the prompt shows, a file dropped on the window is ignored (the page is still kept from navigating to it), so a drop cannot replace the design behind the prompt or leave autosave paused.

**Several tabs share one autosave slot** (`awsp:v1:autosave`). Next to it, `awsp:v1:autosave-meta` holds `{ tabId, writtenAt }`, written by every `saveAutosave` (a fresh `tabId` per page load). The restore prompt shows `writtenAt` as "Saved in this browser". Start fresh calls `clearOwnAutosave(shown)`, where `shown` is the record read when the prompt appeared: the autosave is deleted only when this tab wrote it, when no record exists (a copy from before the record), or when the record still equals `shown` (nobody wrote since the prompt). Otherwise another tab's newer copy is kept and a toast says so. This is deliberately minimal: tabs still overwrite each other's autosave when they edit, and there is no cross-tab notification; the slot is a "last design" safety net, not a session store.

**Leaving the page.** While `dirty`, a `beforeunload` handler asks the browser to confirm.

## 3. Export menu extension point

`exports.ts` is a registry other features can use without editing this feature:

```ts
import { registerExportEntry } from '@/features/projects/exports'
registerExportEntry({ id: 'terraform', label: 'Terraform (.zip)', order: 30, onSelect: (design) => … })
```

Entries appear under the built-ins (file download order 10, library 20 are fixed in the menu), sorted by `order`. A feature may also add its own `file` toolbar item through its own contributions; both are fine. Image export of the canvas belongs to the canvas feature.

## 4. Code map

| File | Role |
|---|---|
| `actions.ts` | plain functions: `saveToFile`, `guardUnsaved`, `newDesign`, `openFile`, `openFromPicker`, `openFromLibrary`, `saveToLibrary`, `applyOpenedDesign` |
| `library.ts` | pure library operations over a `ProjectStorage` (duplicate, rename, add, remove) |
| `autosave.ts` | `startAutosave`, `readRestorable`, `isBlankDesign` (take the storage and the store as arguments) |
| `hooks.ts` | `useAutosaveLifecycle`, `useUnsavedWarning`, `useSaveShortcut`, `useFileDrop(disabled)` |
| `core/storage/projectStorage.ts` | the `ProjectStorage` contract and its localStorage adapter: index validation and rebuild, the autosave record (`loadAutosaveMeta`, `clearOwnAutosave`) |
| `messages.ts` | the copy per file error code and per storage problem |
| `projectsUi.ts` | transient dialog state (discard prompt, file error, dropped file, drag overlay) |
| `ProjectsController.tsx`, `FileDialogs.tsx`, `ProjectsDialog.tsx`, `FileToolbar.tsx` | UI built from `@/ui` only |

## 5. Verification

| REQ | Evidence |
|---|---|
| REQ-001.11 | `core/__tests__/projectStorage.test.ts` (index validation and rebuild); `__tests__/library.test.tsx` (newer-copy prompt: replace, save as new project, cancel); `__tests__/autosave.test.tsx` (drop ignored while the restore prompt shows); `__tests__/files.test.tsx` (save → open round trip deep-equals, violations open with a count, every error code, unsaved guard, dropped file); `__tests__/library.test.tsx` (CRUD against a fake `ProjectStorage`, quota path); `e2e/projects.spec.ts` (File menu Save → parse the download → open it again, Ctrl+S, Export menu, corrupted files, drop, library flow, axe on every dialog) |
| REQ-001.13 | `__tests__/autosave.test.tsx` (debounce, pause, flush, one-time problem, restore prompt, Restore through the unsaved guard, two tabs and Start fresh, `beforeunload`); `core/__tests__/projectStorage.test.ts` (autosave record, `clearOwnAutosave`); `e2e/projects.spec.ts` (load a file, reload, restore; Start fresh; quota notice) |

The e2e builds designs through the file chooser because the canvas is another feature; the "two nodes" of REQ-001.13 are two nodes in the opened file, and the restore dialog shows the component count.

## 6. Decisions and open questions

- Save is a download, not "Save to the library"; the library is explicit (Export menu or the dialog). Reason: the file is the durable copy (ADR-0003).
- Library "Open" resets `dirty` to false (the stored copy is what is on the canvas); the same for Open file.
- `savedAt` and `appVersion` in the envelope are written by `core/files`; this feature adds nothing to the format.
- Open question: should Save use the File System Access API where it exists so the learner overwrites the same file? Not done; it is the progressive enhancement ADR-0003 allows.
- "Save as a new project" (library conflict) makes the canvas show the copy, as "Save as" does elsewhere; this clears undo history, like Open. Only a NEWER stored copy asks; saving over an equal or older one still overwrites silently.
- Open question: a real cross-tab story (a `storage` event to warn the first tab, or one autosave slot per tab) is not built; see the several-tabs paragraph in section 2.
