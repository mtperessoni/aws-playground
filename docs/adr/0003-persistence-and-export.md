# ADR-0003 Persistence and export without a back end

status: accepted · date: 2026-12-16 · owner: Matheus

## Context

The owner stated that there is no back end in the first release, that learners must be able to open and save the architectures they build, that browser storage is acceptable, and that exporting is important. PRD-001 REQ-001.11 and REQ-001.13 cover the file and the autosave.

## Decision

Three layers, all client side, all using the same versioned envelope:

1. **Autosave**: the working copy is written to `localStorage` (`awsp:v1:autosave`) on every committed change (debounced); on the next visit the app offers to restore it.
2. **Project library**: named projects in `localStorage` (`awsp:v1:index` + `awsp:v1:project:<id>`): list, open, rename, duplicate, delete. It sits behind the `ProjectStorage` interface so it can move to IndexedDB without touching callers when designs outgrow the ~5 MB quota. Quota and "storage unavailable" are reported as results, never thrown, and the UI tells the learner to export a file.
3. **Export / import**: `*.awsplayground.json`, the same envelope `{ format: 'aws-playground', formatVersion, appVersion, savedAt, design }`, pretty-printed so it diffs in git. Drag-and-drop or the file picker opens it. The file is the portable, durable copy and the only thing that survives clearing site data.

Rules for the file:

- Opening never refuses on **AWS rule violations**; it loads the design and lists the violations (REQ-001.11). It refuses only unreadable files, files from a newer format and structurally broken designs, each with a specific reason.
- Old files must open forever: changing the persisted shape needs a `MIGRATIONS[n]` entry and a test that opens a real old file.
- Module-owned data lives in `design.extensions[<module>]` and unknown extensions survive a round trip.
- Other exports (Terraform zip, PNG/SVG image of the canvas) are one-way outputs, not project files.

## Consequences

- No accounts, no sync, no sharing by URL in this release; sharing is "send the file".
- `localStorage` is synchronous and small: autosave is debounced and skipped (with a visible notice) on quota errors.
- Format versioning is a permanent obligation.

## Alternatives rejected

- IndexedDB first: more capacity, but async plumbing for designs that are tens of kilobytes; kept as the migration path behind `ProjectStorage`.
- File System Access API as the only path: not available in Firefox/Safari; used as a progressive enhancement only.
- Encoding the design in the URL: breaks on large designs.
