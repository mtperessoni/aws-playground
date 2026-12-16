# ADR-0011 Testing strategy

status: accepted · date: 2026-12-16

## Decision

| Layer | Tool | Proves |
|---|---|---|
| Rules, CIDR, queueing, Terraform, file format | Vitest, fast-check | Each AWS rule has an allowed and a refused case; maths agree with Erlang C and Little's law within 5 %; save → open round-trips |
| Components and stores | Vitest + Testing Library + happy-dom | Keyboard, ARIA, state transitions |
| Whole product | Playwright, headless, against a production build | The PRD acceptance checks (drag a subnet, refusal text, reload and restore, axe in light and dark) |
| Content | Vitest content suite | Lesson headings, a source link on every claim, glossary terms resolve |
| Templates | Vitest + `scripts/validate-terraform.mjs` | Every template has zero violations, its load test matches its expected outcome, its Terraform validates |

Rules: a test is named after the REQ id it proves; a failing test is never loosened or its snapshot regenerated to pass; browsers run headless; long output goes to a file.

## Consequences

The requirement tables in the PRDs double as the test plan; the "Acceptance check" column is the test title.
