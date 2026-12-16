# TRD-005 Component lessons (data layer, content lint, network lessons)

> Load this when you write or load a lesson, change the content lint, or build the lesson panel on top of the loader.

status: draft · owner: Matheus · reviewed: 2026-12-16 · PRD: ../../product/prds/PRD-005-component-lessons/README.md · ADR: ../../adr/0009-lessons-content.md

## 1. What exists

| Piece | Where |
|---|---|
| Types, loader, parser, content lint | `src/core/lessons/` (`types.ts`, `parse.ts`, `library.ts`, `glossary.ts`, `lint.ts`, `index.ts`) |
| Tests | `loader.test.ts` and `lint.test.ts` (fixtures in `__fixtures__/lessons/<lng>/`), `content.test.ts` (runs over the real content) |
| Glossary | `src/content/glossary/en.json` (term -> definition, documentation URL, aliases) |
| Lessons | `src/content/lessons/<lng>/<id>.md`; English network lessons `region`, `az`, `vpc`, `subnet`, `route-table`, `internet-gateway`, `nat-gateway`, `security-group`, `vpc-endpoint`, `vpc-peering` and `compare-nat-gateway-vpc-endpoint` |

The lesson panel (REQ-005.1, .5, .6, .7, .8) is a later round: it reads this layer and adds no parsing of its own.

## 2. Loader API (`@/core/lessons`)

| Call | Returns |
|---|---|
| `listLessons(lng?)` | `LessonSummary[]` (id, lng, title, kind, scope, summary, related), one per id, sorted by id, in `lng` where translated and in English otherwise |
| `getLesson(id, lng?)` | `Lesson` or `undefined`; looks in `lng`, then its base language (`pt-BR` -> `pt`), then `en` |
| `getSection(id, slug, lng?)` | one `LessonSectionBody` (`slug`, `heading`, `blocks`); slugs of a component lesson are the `LessonSection` values of `core/rules/types.ts` |
| `getGlossary(lng?)` / `getGlossaryEntry(term, lng?)` | case-insensitive lookup by term or alias with English fallback; `list()` for a glossary page |
| `createLessonLibrary(files)` / `createGlossaryLibrary(files)` | the same API over any `{ path: raw }` map; the app uses `import.meta.glob`, tests use fixtures |

Discovery follows the convention in the engineering guide: `import.meta.glob('/src/content/lessons/*/*.md', { query: '?raw', import: 'default', eager: true })`. A new language is a new folder, no code change (REQ-005.9). Language codes match case-insensitively (`pt-br`, `pt_BR`); `getSection` falls back to the English section when a translation lacks the slug. A file that cannot be parsed (bad or unknown frontmatter keys, `id` different from the file name) is skipped and listed in `lessonLibrary.problems`; other defects (duplicate section, text before the first `##`, a level-1 heading) are listed and the lesson still loads. The content suite fails on any problem, so the app never has to.

## 3. File format (additions to engineering guide section 6)

Component lessons are as specified there. Details the loader relies on:

- Frontmatter: `id` (must equal the file name), `title`, `kind` (`component` or `comparison`), `scope` (required for components), `summary`, `related` (lesson ids). No other key is accepted (a typo such as `relatd` is an error). Quote a `summary` that contains a colon.
- Translations keep the English slugs by writing them after the heading: `## Como funciona {#how-it-works}`. Without a suffix the slug is the lower-cased heading (`## How it works` -> `how-it-works`).
- A comparison has `kind: comparison`, no `scope`, and the headings `## Summary`, `## Decision table`, then one `## Choose <option> when` per option (at least two), then `## Sources`. The decision table has a criterion column and at least two option columns and three rows; put a source link in each row.
- A cross-link to another lesson is `[text](lesson:<id>)` or `[text](lesson:<id>#<section-slug>)`. `related` and `lesson:` links must name lessons that exist.
- A paragraph that starts with `Example:` is an invented scenario: addresses and ranges inside code spans are not checked as claims (section 5).

## 4. Markdown subset and the renderer decision

The parser reads a small dialect and returns an AST, never HTML: paragraphs, `###` headings, nested bullet and numbered lists, GFM tables, fenced code, block quotes, and inline `code`, `**strong**`, `*em*`, `[links](url)` and `{{term}}` / `{{term|shown text}}`. Raw HTML stays text. A link is kept only if it is `https://`, `http://`, `lesson:` or `#anchor`; anything else (`javascript:`, `data:`) is replaced by its label, so a renderer cannot be handed a dangerous URL.

Decision for the UI round: render the AST with React elements and design-system components (no `dangerouslySetInnerHTML`, no Markdown library at runtime). `term` nodes become a glossary tooltip (REQ-005.8), `link` nodes with `target.kind === 'lesson'` call `openLesson({ lessonId, section })`, external links open in a new tab. `Lesson.scope` selects the "where it sits" diagram (REQ-005.5). The parser is a few hundred lines, adds no dependency, and keeps `yaml` and `zod` (already installed) for frontmatter.

## 5. Source-link lint (REQ-005.3), precisely

The lint works on the parsed AST. A **unit** is a paragraph, a list item (its own paragraphs; nested items are their own units), or a table row (the header row included). For each unit in every section (`Sources` is not exempt: its entries are links, so they pass by themselves, and prose placed there is checked):

1. **Number rule.** The unit's text (code spans included) contains a digit that does not continue a letter or digit (`EC2`, `S3`, `IPv4`, `p99`, `use1-az1` pass; `5 per Region`, `/16`, `10.0.0.0/16`, `99.9%` hit). Masked before the test: `Route 53`, `RFC 1918`, Region and AZ names (`us-east-1a`, `ap-southeast-4`), and URLs.
2. **Claim-word rule.** The unit's prose (code spans removed) contains, as a whole word: must, cannot / can not / can't (plain or typographic apostrophe), never, always, only, limit, limits, limited, per, maximum, minimum, default, defaults, at most, at least, up to, no more than.
3. If either rule hits, the unit must contain a Markdown link whose URL is `https://` on `docs.aws.amazon.com` or `aws.amazon.com`, or on a listed vendor documentation host (`SOURCE_HOSTS` in `lint.ts`). A link to another lesson, to another site, or to an `aws.amazon.com` blog or announcement page does not count.
4. **Example exemption.** If a *paragraph* starts with `Example:`, numbers inside its code spans are ignored (rule 1 only); numbers outside code spans and all claim words still count. List items and table rows are never exempt.

Not checked, by design: the factual truth of the sentence (that is the independent review, PRD-005 goal 2), summaries in the frontmatter, headings, fenced code. The claim-word list is English and finite: a sentence such as "requires an Elastic IP" or "five zones" passes the lint, so the lint is a floor, not a proof, and each lesson still gets a review. A unit with several sentences is satisfied by one link; authors should still link each claim in the sentence it appears in (engineering guide section 6).

**Translations.** The claim words are English, so a translated lesson is checked differently: in every section it must keep every documentation link of its English original (`checkTranslationParity`). It may reword; it may not drop evidence.

Other checks in the suite: structure (`checkStructure`), every `{{term}}` resolves, `related` ids and `lesson:` links resolve (including `#section`), no raw HTML tags, glossary has at least 40 entries each with a documentation URL.

## 6. Coverage gating

`content.test.ts` reads section 7 of `docs/engineering/README.md`. Always required: a lesson for every PRD-002 id and `compare-nat-gateway-vpc-endpoint`. With `STRICT_LESSON_COVERAGE=1` it also requires a lesson for every PRD-003 and PRD-004 id and all six comparisons (REQ-005.4). Without the variable those ids are only listed (`console.info`), because the service lessons are written in parallel and the suite is green only when they are merged. CI for the integrated branch should set `STRICT_LESSON_COVERAGE=1`.

## 7. Requirement trace

| REQ | Where proven |
|---|---|
| REQ-005.2 | `content.test.ts` "has the fixed section structure"; `lint.test.ts` structure cases |
| REQ-005.3 | `content.test.ts` "every number and behavioural claim carries a documentation link"; `lint.test.ts` heuristic cases |
| REQ-005.4 | `content.test.ts` coverage (network comparison always, all six in strict mode); `lint.test.ts` comparison structure |
| REQ-005.8 (data) | every `{{term}}` resolves; the tooltip itself is the UI round |
| REQ-005.9 | `loader.test.ts` "REQ-005.9 language folders" loads a stub `pt-BR` lesson and shows its text, with English fallback |
| REQ-005.1, .5, .6, .7 | UI round; the loader gives it `scope`, sections by slug and `lesson:` links |

## 8. Facts checked against the live AWS documentation (2026-12-16)

The PRD-002 rules match the docs, with these refinements to carry into the rules engine and the explanations:

| Topic | PRD text | What the documentation says | Source |
|---|---|---|---|
| Local route | "keep the local route for the VPC CIDR undeletable" | Every route table has a local route by default; AWS lets you replace its target and restore it, and does not document deleting it. Refusing deletion is a playground rule, so lessons label it as such | [Subnet route tables](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-route-tables.html), [Replace or restore a local route](https://docs.aws.amazon.com/vpc/latest/userguide/replace-local-route-target.html) |
| 172.17.0.0/16 | "warn" | Matches: allowed, but AWS Cloud9 and SageMaker AI use it, so AWS advises against it | [VPC CIDR blocks](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-cidr-blocks.html) |
| Regional NAT gateway | "regional mode at the VPC level serving every AZ" | Matches. It does not support private NAT, takes up to 60 minutes to expand to a new AZ, and has automatic and manual IP modes; it is billed per hour per AZ plus per GB | [Regional NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateways-regional.html) |
| Internet gateways | "at most one per VPC" | Matches ("only one internet gateway to a VPC at a time"); the quota is 5 per Region and rises with the VPC quota | [Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html) |
| Gateway endpoints | "only for S3 and DynamoDB" | Matches; also not usable from on-premises, from peered VPCs or through a transit gateway | [Gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html) |
| Peering and overlap | "refuse overlapping CIDRs" | Matches, including a secondary CIDR block that overlaps, even if you plan to use only the others | [How VPC peering works](https://docs.aws.amazon.com/vpc/latest/peering/vpc-peering-basics.html) |
| Subnet usable addresses | "block size minus 5" | Matches; a /28 is the smallest subnet (11 usable) | [Subnet CIDR blocks](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html) |
| AZ names | (not in the PRD) | Accounts created before November 2025 may see letters mapped to different physical zones; newer accounts see the same mapping. The AZ ID is the stable name | [AWS Availability Zones](https://docs.aws.amazon.com/global-infrastructure/latest/regions/aws-availability-zones.html) |

## 9. Decisions and open questions

| # | Item | Adopted default |
|---|---|---|
| 1 | Pricing numbers change; the lessons quote the US East (Ohio) rates the VPC pricing page lists on 2026-12-16 and say rates vary by Region | Re-check when a lesson is edited; the content lint cannot catch a stale price |
| 2 | The lint checks that a link exists, not that it supports the claim | The independent review per lesson (PRD-005 goal 2) |
| 3 | A comparison needs at least two `Choose <option> when` sections | Documented in section 3; adjust if the services agent finds a case with one |
| 4 | Lesson ids used only by `related` and `lesson:` links must exist when the suite runs | Network lessons link only to network lessons; service lessons may link to network ones |
| 5 | `{{term}}` display forms (`{{AZ|Availability Zones}}`) | Supported; the glossary also has aliases for plural and long forms |
