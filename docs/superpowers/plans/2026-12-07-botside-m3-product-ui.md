# Botside M3 — Product UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The product people use: a landing page, the report page with its scan trigger rule and streamed scan, static sample reports, the Shopify product data sample, methodology, check, tool, about, bot and privacy pages, Botside's own agent-facing files, and a design system that executes "two sides of the glass". Everything is proven end to end against a production build and the fixture sites.

**Architecture:** Server-rendered React Server Components on Next.js 16.5 with Cache Components. Server logic that decides whether a request may fetch a site lives in `lib/server/` (no Next.js imports) and is unit-tested; pages only map its decisions to components. A report is turned into a serialisable view model (`lib/report/view.ts`, highlighted code included) that synchronous components render, so components are tested with `renderToStaticMarkup`. `/report` is a blocking dynamic route: a cached report arrives as complete HTML and works without JavaScript; a scan the user started streams one `<Suspense>` row per fetch and then the report. Every other page except the two tool forms is fully static (`ensureStatic = 'navigation'`). Sample reports are real engine output, built at build time by running the engine over the bundled fixture sites through a file-backed `SafeFetch`: no network, no fixture server. Next.js renders a static page again, at request time, for the link-preview bots on its HTML-limited list (fact V7), so the fixture folders travel in every route's file trace.

**Tech Stack:** Next.js 16.5 (App Router, Cache Components, Partial Prefetching, Turbopack) · React 19.3 · TypeScript 5.9.3 · Tailwind CSS 4 · the Milestone 1 engine and the Milestone 2 fix kit · Vitest 5 (node environment, `react-dom/server` for components) · Playwright 1.63.0 · new, pinned exactly: `shiki` 4.6.0 (dependency), `@axe-core/playwright` 4.14.1 (devDependency). Font files for the share image are copied from `@fontsource/bricolage-grotesque` 5.3.0 and `@fontsource/jetbrains-mono` 5.3.0 with `npm pack`; they are not dependencies. (5.3.1 is the current release of both and holds the same two files; by ruling the plan stays on 5.3.0, the version the share image was rendered with.)

**Spec:** `docs/superpowers/specs/2026-12-05-botside-design.md` — read §3, §4, §5.1–5.3 (the pages, the report anatomy and the scan trigger rule), §6, §7.1, §11, §12, §13 (the design direction) and §14 before starting any task. §13 is binding.

**Base:** branch `m3-product-ui`, cut from `main` at `9916614`, which holds Milestones 1 and 2. This plan was drafted before Milestone 2 was built and has since been checked against that commit: every name, signature and path below is the code's, the Next.js facts were read in `node_modules/next/dist/docs/`, and the facts marked *measured* were measured in a scratch clone of the repository at that commit, with probe pages that ran the real engine. **If the code you find differs in a name or a signature, follow the code and say so in your report. If something this plan consumes does not exist at all, stop and report NEEDS_CONTEXT.**

## Contracts this plan builds on (verified on `main` at `9916614`)

| Contract | Where | Used by |
|---|---|---|
| `startAudit(rawUrl, deps)` → `StartedAudit` (`{ ok: true, input, plan, report }` or `{ ok: false, error }`; synchronous), `runAudit`, `runAuditWithCause`, `AuditDeps` (`fetch`, `selfOrigins`, `region?`, `now?`), `AuditOutcome` (`{ result, cause? }`) | `lib/audit/run-audit.ts` | Tasks 1, 10 |
| `CollectionPlan.tasks: Record<FetchId, Promise<FetchRecord \| null>>`: a record carries its own `id`, and `null` means the fetch does not apply to the site | `lib/types.ts`, `lib/audit/collect.ts` | Task 1 |
| `Runtime` (`fetch`, `cache`, `limiter`, `gate`, `region`, `peek`, `audit`), `createRuntime(env, overrides?)` whose override keys today are `fetch`, `cache` and `now`, `getRuntime()` | `lib/server/runtime.ts` | Tasks 1, 9, 12 |
| `normalizeInput`, `checkUrl` → `UrlVerdict` (`{ ok: true, url, normalized }` or `{ ok: false, code, reason }`), `isSelfScan(url, selfOrigins)` (it compares host names, under either scheme) | `lib/fetch/url-policy.ts` | Tasks 1, 2, 8, 10 |
| `KeyValueStore`, `memoryStore({ maxEntries?, now? })`, `runtimeStore('reports' \| 'counters')`, `createReportCache`, `sha256Hex` | `lib/cache/report-cache.ts` | Task 1 |
| `createRateLimiter(store, now?)` with `hit(key, limit, windowMs)`; `createConcurrencyGate(max)` with `tryEnter()` and `isFull()` | `lib/http/rate-limit.ts` | Task 1 |
| `problem(status, code, title, extra?)` | `lib/http/problem.ts` | Tasks 9, 12 |
| `logFailure(event, error, fields?)` | `lib/log.ts` | Tasks 1, 5, 12 |
| `reportSections(report)` → `ReportSections` (`fixList`, `google`, `handled`, `optional`, `passed`, `notAssessed`, `notApplicable`): each check is in exactly one list | `lib/report/sections.ts` | Task 5 |
| `fixesForReport(report)` → `ReportFix[]` (`{ fix, checkIds }`; the first check id is where the fix is printed), `generateFix(id, ctx)` (never throws), `FIXES`, `getFix` | `lib/fixes/registry.ts` | Tasks 2, 5, 7, 8 |
| `FIX_META`, `fixMeta(id)`: each fix's `title`, `effort`, `role` and `why`, the same for every context | `lib/fixes/meta.ts` | Tasks 5, 8 |
| `Fix`, `Snippet` (`kind`, `lang`, `filename?`, `code`, `caveats`), `FixContext` | `lib/types.ts` | Tasks 2, 5 |
| Instructions snippets: `instructions(steps, blocks)` writes `N. step` lines, then each fenced block after a blank line; `assertInstructions` checks them. The kit's instructions have 3 to 7 steps today, fences for `txt` and `liquid`, and no emphasis, links or continuation lines | `lib/fixes/instructions.ts`, `test/helpers/snippet-parsers.ts` | Task 2 |
| `safeOrigin(ctx)`, `safeUrl(url)`, `mdText`, `fence`, `PLACEHOLDER_ORIGIN` (`https://your-site.example`) | `lib/fixes/escape.ts` | Tasks 2, 4, 8 |
| `platformName`, `TRAINING_TOKENS`, `SEO_PLUGIN_NAMES` | `lib/fixes/vocabulary.ts` | Tasks 2, 4, 5, 8 |
| `PLATFORM_NAMES`, `clip`, `managingPlatform` | `lib/audit/wording.ts` | Task 2 |
| `sampleCatalog(origin, { fetch, now?, limits? })` → `CatalogSample`; `catalogSummary` | `lib/catalog/shopify.ts` | Tasks 10, 12 |
| `catalogCsv(sample: CatalogOk)`: it takes an `ok` sample only | `lib/catalog/csv.ts` | Task 12 |
| `CatalogRow`, `CatalogOk`, `CatalogFail`, `CatalogSample`, `FieldState` (`lib/types.ts`); `CatalogGapId`, `CATALOG_GAP_IDS` (`lib/ids.ts`); `CATALOG` (`lib/config.ts`) | | Tasks 2, 5, 10, 12 |
| `toMarkdown(report, { platform?, siteUrl? })`; `clientEmail(report, { platform?, siteUrl?, senderName?, recipientName? })` → `{ subject, body }` | `lib/report/to-markdown.ts`, `lib/report/client-email.ts` | Tasks 5, 9 |
| `AUTHOR` (today `{ hireUrl }`), `EXPORT`, `CACHE`, `RATE`, `LIMITS`, `THRESHOLDS`, `WEIGHT_VALUES`, `CATALOG` | `lib/config.ts` | Tasks 1, 2 |
| `SOURCES` (`title`, `publisher`, `url`, `confidence: 'doc' \| 'search'`), `PLATFORM_MANAGED` (per platform, a list of `{ checkId, note }`), `AI_BOTS` | `lib/data/` | Tasks 3, 5, 7, 11 |
| `makeReport(patch)`, `makeSnapshot`, `okFetch`, `failFetch`, `DeepPartial` | `test/helpers/report.ts`, `test/helpers/snapshot.ts` | Tasks 2, 5, 6 |
| `HOSTILE`, `HOSTILE_MARKERS`, `hostileContext(base?)`, `makeFixContext`, `FIXTURE_CONTEXTS` | `test/helpers/fix-context.ts` | Tasks 2, 5, 6 |
| `FIX_MATRIX` (`Record<FixId, Record<Platform, Cell>>`; a test helper, not library code) | `test/helpers/fix-contract.ts` | Task 2 |
| `startFixtureServer`, `FixtureServer`, `SiteDefinition`, `RouteResponse` (`fixtures/server.ts`); `createFixtureFetch(server)` (`test/helpers/fixture-fetch.ts`) | | Tasks 1, 2, 10 |
| The fix ids each fixture's report offers (`GOLDEN` in `lib/fixes/kit.test.ts`) and every check's status on every fixture (`GOLDEN` in `lib/audit/golden.test.ts`) | | Tasks 10, 13 |

## Not in Milestone 3

`/developers`, the MCP endpoint (`/api/mcp`) and the optional AI summary (`/api/explain`) are Milestone 4. Lighthouse, the self-audit of Botside's own pages, hostile-content and abuse end-to-end hardening (including `TRACE` → 405 through `proxy.ts` and a per-client concurrency cap), the README rewrite, the case study, the launch kit and calibration against real sites are Milestone 5. No task here adds a `proxy.ts`, an analytics script, a theme toggle or a database.

## Carry-forwards and rulings

What earlier milestones and the controller left for this plan, and where each item goes. A reviewer checks this table against the task it names.

| Item | From | Goes to |
|---|---|---|
| Wording gaps (a) to (d): (a) `reach.content-signals` on a site that could not be reached, (b) the Agents checks' "did not get a usable answer" when no request was sent, (c) one name for the sampled product page, (d) a not-assessable reason that is also true for a page cut off at the size limit | Milestone 1 fix wave; controller ruling | **Task 4, Step 4** (the ruling expected it to cost Milestone 2 export strings; at `9916614` only tests under `lib/audit/` quote the sentences, and Task 4 updates them) |
| The Next.js comment of `organization-jsonld` asks to check the name only; it should also ask to check the web address (`lib/fixes/organization-jsonld.ts`, `nextjsCode`) | Milestone 2 final re-review | **Task 4, Step 5** |
| The Webflow place name: three fixes say "Site settings, then SEO" and two say "Site settings, under SEO" | Milestone 2 final review | **Task 4, Step 5** (one constant, "Site settings, then SEO") |
| `mdText` does not escape a block start (`-`, `+`, `N.`, `---`) | Milestone 2 Task 8 review | **Task 4, Step 5** |
| The `reportOf` helper is copied in four test files | Milestone 2 final review | **Task 2, Step 11** (`test/helpers/fixture-reports.ts`) |
| `lib/fixes/kit.test.ts` reads a fixture file by a path relative to the working directory | Milestone 2 final review | **Task 2, Step 11** (`repoPath`) |
| `lib/report/sections.ts` uses `toSorted`: change it to `[...x].sort` if a client component calls it | Milestone 2 Task 1 review | **Task 2, Step 12**: no client component may import from `lib/` (rule U3, enforced), so none calls it and `toSorted` stays |
| `lib/log.ts` must never throw (a `name` or `message` that is not a string) and its scrub must keep its doc comment's promise | Milestone 1 re-review | **Milestone 5** hardening. This plan adds call sites (`scan-failed`, `view-failed`, `catalog-failed`); they pass real `Error` objects in tests |
| The catalog summary's "the first 49 products" (the count it gives when one of 50 listed products has no usable handle), and the product address of a handle that is `.` or `..` | Milestone 2 reviews | **Milestone 5** (`lib/catalog/` is not edited here) |
| `engines.node` stays `22.x`; the README names "Node 22.12 or later" for development | controller ruling | **Milestone 5** README |
| Fontsource files stay on 5.3.0 | controller ruling | Task 11, Step 5 |
| The Milestone 1 plan's fixture table stays as written (`docs/decisions.md` and `FixtureSite.aliases` record the `streamed` alias host) | controller ruling | nothing to do |
| The fixture folders (about 180 KB) go into every route's file trace | controller ruling | Task 1, Step 4; Milestone 5's bundle check revisits it |
| Decisions 1 to 15 at the end of this plan | accepted by the controller on the owner's behalf | the tasks named there; decisions 16 to 21 are new and wait for the same review |


## Global Constraints

Carried over from Milestones 1 and 2:

- Node 22.x, pnpm. `typescript` is pinned to exactly `5.9.3`. `@playwright/test` is pinned to exactly `1.63.0`. Never run `playwright install` in the build sandbox (`PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers` is preset).
- No network except `registry.npmjs.org`. Tests never contact real hosts: they use the fixture server, or the fixture files through the offline fetch of Task 10. `pnpm build` must succeed offline (no `next/font/google`), and from now on with the fixture server stopped.
- Fonts are self-hosted from npm packages and committed: the two variable `woff2` files already in `app/fonts/` (from `@fontsource-variable/*` 5.3.0, loaded with `next/font/local`) and, from Task 11 on, two static `woff` files for the share image (from `@fontsource/*` 5.3.0). Nothing fetches a font at build time, and no page loads a font, style sheet, script or image from another origin.
- `lib/` imports nothing from `next/*`. Only files under `lib/fetch/` may call `fetch`, `undici` or `dns`.
- Before writing Next.js code, read the relevant page under `node_modules/next/dist/docs/`. Next 16.5 traps: Cache Components is on; `params`, `searchParams`, `headers()` are async; segment config exports other than `maxDuration`, `instant` and `ensureStatic` are unsupported (`dynamicParams` included); `middleware.ts` is `proxy.ts`; `next lint` is gone (run `eslint .`); `error.tsx` receives `{ error, retry }`. pnpm keeps a package's own dependencies under `node_modules/.pnpm/`: only what `package.json` lists is at `node_modules/<name>`.
- A field that could not be read is `unknown`, never "missing". Checks, generators, the catalog sample and the exports never throw and never reject. The same holds for everything in `lib/server/`.
- Tests assert per-check statuses. Only `lib/audit/score.test.ts` asserts score numbers. (A test may compare against `report.score.score`, never against a literal.)
- Fixture brands are fictional and use `.example` hostnames. No real brand, client or person names anywhere in the repo. Exception: names of real platforms, themes, plugins, vendors and crawlers that Botside detects or documents are allowed where they describe real behaviour.
- The only user agent Botside sends is `botUserAgent()`. Never imitate another crawler.
- Conventional commit messages. Implementers commit their own work and never push.
- Unit tests sit beside the code as `*.test.ts` or `*.test.tsx`. Run one file with `pnpm test <path>`.
- Platform facts verified against documentation are in the spec's Appendix A. Items in Appendix B are unverified: treat them as soft signals and keep them easy to change.
- The snippet rules S1 to S8 of the Milestone 2 plan stay in force for `lib/fixes/`. Task 4 changes wording in the generators' own sentences and one escape in `mdText`; no other task edits `lib/fixes/`, and no task changes what a snippet does. **S8 (honest copy)** now covers every word the UI shows: titles, labels, page copy, the FAQ and the About page claim nothing beyond the evidence scope of the check they describe (spec §6), and never promise citations, rankings, traffic or sales. The words `boost`, `skyrocket`, `supercharge`, `dominate`, `unlock`, `guarantee`, `rank higher`, `more traffic`, `more sales`, `10x` and `game-changing` do not appear.

New in Milestone 3:

- **U1 — the scan trigger.** Only three places may cause a fetch of a scanned site: `decideScan` (the report page), `POST /api/audit` and `POST /api/catalog`. Each goes through `resolveTarget` and `takeSlot` (`lib/server/admission.ts`). A GET starts a scan only when it is the user's own navigation (`isOwnNavigation`: `Sec-Fetch-Site: same-origin` and `Sec-Fetch-Mode: navigate`, and no prefetch purpose). Links and forms that lead to `/report?…` are a plain `<a>` and a plain `<form method="get">`: never `next/link`, `next/form`, `router.push` or `fetch`. The `href` of such a link is always computed (`reportPath(…)`, a view's `href`): ESLint's `@next/next/no-html-link-for-pages` reports the internal links it can read (fact V25), and no file disables that rule. Links to Botside's static pages use `next/link`.
- **U2 — one HTML door.** `dangerouslySetInnerHTML` appears in exactly one file, `components/ui/code-block.tsx`, and receives only a string made by `lib/highlight.ts`. ESLint enforces it (`react/no-danger`, with one scoped override). Scanned text is only ever a React text child, or the `href` of a link whose URL the engine built or `checkUrl` accepted. It is never a `class`, `style`, `id`, `src` or event handler. No image, font, script, style sheet or frame is loaded from a scanned site.
- **U3 — server-rendered by default.** The only files with `'use client'` are `components/ui/copy-button.tsx`, `components/ui/print-button.tsx` and `app/error.tsx`, and they import from `react` and `next/link` only: nothing from `lib/`, `components/` or the rest of `next/*`. (So no client bundle can hold `reportSections`, and its `toSorted` stays as it is.) Every page works with JavaScript disabled, except copying and printing by button (hidden under `@media (scripting: none)`) and the streamed scan, which says so in a `<noscript>`.
- **U4 — static stays static.** Every page except `/report`, `/tools/ai-robots-txt` and `/tools/product-json-ld` exports `ensureStatic = 'navigation'`, and `next build` must list it as `○ (Static)`. For a route with a dynamic segment each generated page is a `○` line (the table prints the first few and counts the rest), and the route's own `◐` line is its fallback shell: a value outside `generateStaticParams()` still answers 404 (fact V5). Those three export `instant = false`, read their request data first and then `await connection()` before any clock, cache, limiter or highlighter call (facts V1, V3, V8). The bundled documentation prefers `io()` where waiting for a real request is not the point (`…/functions/io.md`); this plan uses `connection()` on all three pages, so that one rule covers them and nothing below it runs in a prerender or a prefetch. A static page is still rendered at request time for a link-preview bot (fact V7): whatever it reads must be there then.
- **U5 — who may highlight.** `lib/highlight.ts` reads the clock inside Shiki. Call it only inside a `'use cache'` scope or after `await connection()`.
- **U6 — tokens only.** Colours come from the tokens of `lib/design/tokens.ts` and `app/globals.css`. No hex colour and no `rgb()` in a component or page. No gradient, no blur, no drop shadow, no stock illustration, no icon library, no emoji. The only image files are `app/icon.svg` and the generated share image.
- **U7 — motion.** Only `[data-ui="bot-panel"][data-motion]` animates, and every animation sits under `@media (prefers-reduced-motion: no-preference)`.
- **U8 — accessibility.** One `h1` per page, landmarks, a label on every control, a visible focus outline, AA contrast (pinned by the token test), and zero violations from axe's default rules on every page.
- **U9 — personal data.** The only personal items are `AUTHOR.hireUrl` (`https://daveloper.space`) and `AUTHOR.name` (`Daev`), and they live in `lib/config.ts` only. No full name, e-mail address, phone number, employer, location, user handle or résumé detail anywhere. A link to the source repository comes from the `BOTSIDE_REPO_URL` environment variable or is not shown.
- **U10 — claims cite sources.** A factual claim about crawlers, search engines or studies renders a link to an entry of `lib/data/sources.ts` through `<Cite>`. Absolute URLs in UI code are only those entries, `AUTHOR.hireUrl` and `.example` placeholders. No number appears in copy unless it comes from `lib/config.ts` through `lib/data/policy-facts.ts`.
- **U11 — one voice.** Botside is "Botside" in the third person, the scanned page is "this page" or "this site". No `we`, `our` or `us` in any string the engine, the fix kit or the UI shows.
- **U12 — props are typed in the file.** Pages and layouts declare their own `params` and `searchParams` types. Do not use the generated `PageProps` and `LayoutProps` helpers: CI runs `tsc --noEmit` before any build.
- **Shared documents.** Tasks marked [P] do not edit `docs/decisions.md` or `README.md` (two tasks appending to one file collide). They state their rulings in their report under the heading `Rulings`; Tasks 1, 2 and 14 write to those files.
- **U13 — parallel end-to-end runs.** Every fixed port is shifted by `BOTSIDE_PORT_OFFSET` (0, 200 or 400). Your dispatch names your offset. Never pipe Playwright output into `head`; redirect it to a file.
- Leaf tasks (3 to 13) do not edit `package.json`, the lockfile, `next.config.ts`, `playwright.config.ts`, `vitest.config.mts`, `eslint.config.mjs`, `fixtures/manifest.ts`, `lib/ids.ts`, `lib/types.ts`, `lib/config.ts`, `lib/site.ts`, `lib/pages.ts`, `lib/highlight.ts`, `lib/design/tokens.ts`, `lib/data/policy-facts.ts`, `lib/fixes/generic-context.ts`, `lib/report/view-types.ts`, `lib/report/labels.ts`, `lib/report/params.ts`, `lib/report/instructions.ts`, `lib/server/admission.ts`, `lib/server/scan.ts`, `lib/server/runtime.ts`, `test/e2e/support.ts` or anything under `test/helpers/`. Only Task 4 edits `lib/audit/`, `lib/fixes/` and the tests and snapshots beside them; no leaf task edits `lib/catalog/`, `lib/report/sections.ts`, `lib/report/to-markdown.ts` or `lib/report/client-email.ts`. After Task 3, no later task edits `app/globals.css`, `app/layout.tsx` or `components/ui/`. If one of them needs changing, stop and report it with the exact change you propose.

## Review Focus

1. **A GET that starts a scan nobody asked for.** Link unfurlers, crawlers, chat previews, a router prefetch or a same-origin `fetch` must never cause an outbound request. Only the user's own navigation may (U1): a same-origin form or link, or a reload of a page that was reached that way, never a typed, bookmarked or shared address and never its reload (fact V4), and `?platform=` must never turn a cache hit into a miss. → Task 1: `decideScan` asks before scanning for every caller that is not an own navigation and calls neither the fetch nor the limiter. Task 9: "a cold direct hit shows the fresh-scan form and fetches nothing", "a same-origin fetch that is not a navigation fetches nothing", "switching platform fetches nothing".
2. **A cached report that needs JavaScript to appear.** With Cache Components, anything behind a `<Suspense>` boundary arrives in a hidden element that a script swaps in (fact V2). If the cached report sits behind one, a reader without JavaScript sees a spinner forever. → the report page is a blocking route (V1). Task 9: "a cached report renders with JavaScript disabled" and "a cached report is in the HTML before any streamed segment".
3. **Scanned text that becomes markup.** A hostile title, JSON-LD name, robots.txt line or product title must stay text in every component, in the highlighted code and in the Flight payload. → U2. Task 2: `highlight` escapes hostile code in every language. Task 6: "renders a hostile report inert". Task 1: the lint-rule test. Task 9: "the hostile fixture renders inert".
4. **Sample pages that build today and fail for a crawler.** The build must not need the network or the fixture server. And "static" does not mean "never rendered again": Next.js renders a static page at request time for every user agent on its HTML-limited bots list, link-preview bots among them, and runs the page's `'use cache'` functions again in that process (fact V7); a deployment also regenerates a static page after 30 days (fact V6). So the fixture files must be in the function's file trace from the first day, and the file-backed fetch must answer exactly as the fixture server does. → Task 10: "answers like the fixture server for every sample request" and "a sample equals an audit through the fixture server". Task 13: "the sample routes trace their fixture files", "sample pages never call the fixture server", "a link-preview bot gets the whole sample page".
5. **New entry points that skip the abuse limits.** The page scan, the re-scan and the catalog sample are new ways to make Botside fetch. Each must refuse BotsideBot's own user agent and Botside's own origins (the request's host, `VERCEL_URL` and `VERCEL_BRANCH_URL` included), count against the same per-client and per-site limits and the same gate, release the gate when the audit settles, and honour the 60-second re-scan cooldown. → Task 1: the `admission` and `scan` tests (own bot, own origins by host and by environment, joined audits take no slot, the gate is free after the outcome, the cooldown on a fake clock). Task 12: the catalog route tests.

## File Structure

```
app/layout.tsx  globals.css  icon.svg  not-found.tsx  error.tsx  opengraph-image.tsx  robots.ts  sitemap.ts
app/page.tsx                         the landing page
app/report/page.tsx  _live.tsx       the report page and its streaming parts
app/report/sample/[slug]/page.tsx  [platform]/page.tsx  _banner.tsx   static sample reports
app/methodology/  checks/[id]/  tools/  tools/ai-robots-txt/  tools/product-json-ld/  about/  bot/  privacy/  styleguide/
app/llms.txt/route.ts                Botside's own llms.txt
app/api/audit/route.ts               (Milestone 1) now on lib/server/admission.ts
app/api/catalog/route.ts             POST: sample a store's product data; GET: the CSV of a cached sample
app/api/export/route.ts              GET: the Markdown of a cached report
app/_lib/metadata.ts                 pageMetadata()
app/_data/samples.ts  checks.ts      'use cache' builders for static pages
app/fonts/og/                        two woff files for the share image (their licences are the OFL texts in app/fonts/)
components/ui/                       stamp  status-pill  bot-panel  code-block  copy-button  print-button  platform-tabs
                                     disclosure  snippet  source-list  cite  url-form  button  notice  fact-chip
                                     page-shell  site-header  site-footer
components/report/                   report  report-header  report-actions  score-panel  bot-view  fix-list  check-card
                                     fix-card  google-panel  handled-list  optional-list  check-roll  catalog-section
                                     fetch-log  fetch-row  footer-cta  refusal-panel  fresh-scan  empty-state
components/marketing/                hero  sample-links  differentiators  evidence-policy  faq  author-cta
components/docs/                     check-doc  evidence-table  check-table
components/tools/                    tool-form  tool-output
components/og/share-card.tsx
lib/site.ts                          + selfOrigins()  repoUrl()
lib/types.ts                         + SafeFetchOptions.selfOrigins
lib/config.ts                        + AUTHOR.name, catalog cache keys
lib/pages.ts                         every page's path, title and description; path builders
lib/design/tokens.ts                 colour tokens and the contrast pairs they must keep
lib/highlight.ts                     Shiki, the only maker of HTML strings
lib/report/                          view-types.ts  snippet-view.ts  view.ts  catalog-view.ts  labels.ts  params.ts  instructions.ts
lib/fixes/generic-context.ts         a FixContext for pages that have no scan
lib/data/                            check-docs.ts  policy-facts.ts
lib/tools/params.ts                  query → FixContext for the two tools
lib/cache/catalog-cache.ts
lib/server/                          runtime.ts (+ start, inFlight, catalogs)  admission.ts  scan.ts  catalog.ts
lib/samples/                         registry.ts  build.ts  hero.ts
lib/site-files.ts                    the content of llms.txt, robots.txt and the sitemap
fixtures/resolve.ts  offline.ts      the fixture resolver shared by the server and the file-backed fetch
fixtures/sites/lumen/                + public/products.json  ajax/*.json  (three routes in site.ts)
fixtures/sites/selftest/site.ts      + /slow-page
test/helpers/                        render.tsx  source-strings.ts  report-view.ts  fixture-reports.ts  repo.ts  ui-rules.test.ts
test/lint.test.ts                    (fix wave) + the one override of react/no-danger
test/e2e/                            support.ts  styleguide  docs  tools  report  site-files  catalog  landing
                                     sample-report  build-output  a11y  headers (.spec.ts)  __snapshots__/
test/screenshots/capture.spec.ts  playwright.screenshots.config.ts
docs/decisions.md                    Milestone 3 rulings
```

## Execution order

Tasks 1 and 2 run alone, in that order: they hold every shared contract, dependency, configuration file and test helper. After them, tasks marked **[P]** touch disjoint files and may run in parallel, at most three at once, in these waves:

| Wave | Tasks | Needs |
|---|---|---|
| A | 3 (design system), 4 (copy pass), 5 (report view model) | 1, 2 |
| B | 6 (report components), 7 (methodology and checks), 8 (tools) | 3, 5 |
| C | 9 (report page), 10 (sample data), 11 (about, bot, privacy, site files) | 5, 6 |
| D | 12 (catalog sample), 13 (landing page and sample report pages) | 9, 10 |
| last | 14 (milestone verification, docs, screenshots) | everything |

Every task from 3 on runs `pnpm test:e2e` for its own spec files. Parallel tasks run in separate worktrees with different port offsets: the controller gives the first task of a wave `BOTSIDE_PORT_OFFSET=0`, the second `200`, the third `400`. The app then listens on 3100, 3300 or 3500, the fixture sites on 4100–4114 plus the offset and the control server on 4199 plus the offset.

## Verified facts (planner, 2026-12-06)

Read from the bundled Next.js documentation and the installed packages. Rows marked **measured** were measured on 2026-12-06 in a scratch clone of the repository at `9916614` (Next.js 16.5.0, React 19.3.1, Vitest 5.1.2, Tailwind CSS 4.3.3, Playwright 1.63.0 with Chromium revision 1243, and `shiki` 4.6.0 added), with probe pages that ran the real engine over the lumen fixture. Rows marked **carried** come from the draft's scratch app and were not measured again. Two rows are **corrected**: the draft had them wrong. Re-verify a fact before you rely on it; if one no longer holds, stop and report.

| # | Fact | Where to verify |
|---|---|---|
| V1 | **Measured.** A page that exports `instant = false` and awaits `searchParams`, `headers()` and `connection()` at its top builds as `ƒ (Dynamic)`. What it returns without a `<Suspense>` boundary arrives as complete HTML in document order, with no `<div hidden id="S:` in the response, so it is visible with JavaScript disabled. | `node_modules/next/dist/docs/messages/blocking-prerender-runtime.md` ("Allow blocking route"), `…/file-conventions/route-segment-config/instant.md`; `curl` the page |
| V2 | **Measured.** In such a page, `<Suspense>` boundaries around components that await later promises stream: the fallbacks and a `<template id="B:` for each are in the first chunk, and each boundary arrives as `<div hidden id="S:n">` plus a script that swaps it in when its promise settles (at +0.3, +0.9 and +1.5 s for promises of those delays). With JavaScript disabled the fallbacks stay on screen. | `…/docs/app/guides/streaming.md`; a script that reads the response body chunk by chunk |
| V3 | A clock read (`Date.now()`, `new Date()`) after `await headers()` can still log `Next.js encountered the unstable value Date.now() while prerendering`, because Partial Prefetching can resolve request data in a runtime prerender. `await connection()` before the read removes it, and code after `connection()` never runs in a prerender or a prefetch. **Measured:** with `connection()` first, the `next start` log had no such line. | `…/docs/app/api-reference/functions/io.md` ("Synchronous IO after request data"), `connection.md`; the `next start` log |
| V4 | **Measured, corrected.** Chromium sends `Sec-Fetch-Site: same-origin`, `Sec-Fetch-Mode: navigate`, `Sec-Fetch-Dest: document` for a same-origin form GET and for a plain link click. `page.goto()` (a typed address) sends `Sec-Fetch-Site: none`. `fetch()` sends `same-origin`, `cors`, `empty`. **A reload repeats what the page was first loaded with:** `same-origin` after a form or a link, `none` after a typed address. (The draft said a reload always sends `same-origin`.) | a page that prints its request headers, driven by Playwright |
| V5 | **Measured.** `ensureStatic = 'navigation'` with `generateStaticParams()` and `notFound()` for an unlisted value answers HTTP 404 for that value, for a link-preview user agent too, and lists the given values as `○`; the route's own line is `◐`, its fallback shell. `dynamicParams` is not available with Cache Components. | `…/route-segment-config/ensureStatic.md`, `dynamicParams.md`, `…/functions/generate-static-params.md`; `curl -o /dev/null -w '%{http_code}'` |
| V6 | **Measured.** The real `runAudit` runs inside a `'use cache'` function at build time over a file-backed `SafeFetch` (`node:fs/promises`), with Shiki in the same function; for the lumen product page it gave the fix list, the fixes and the fact chips of "Fixture facts for Milestone 3". `cacheLife('max')` means revalidate after 30 days and expire after one year: the route table shows `30d  1y`. A `'use cache'` function that is still filling after 50 seconds fails the build. | `…/functions/cacheLife.md`, `…/directives/use-cache.md`; the build's route table |
| V7 | **Measured, corrected.** For a user agent on Next's HTML-limited bots list (`Twitterbot`, `facebookexternalhit`, `Slackbot` and others) a static page is **not** served from the prerender: the response is rendered at request time (`Cache-Control: private, no-cache, no-store, …`), and a `'use cache'` function the page calls runs again in that server process (it returned a later timestamp than the build's). The page is complete and answers 200. (The draft said such a bot gets the prerender.) | `…/guides/streaming.md` ("Bots and crawlers", "Cache Components"); `node_modules/next/dist/shared/lib/router/utils/html-bots.js`; `curl -A 'Twitterbot/1.0'` and compare a rendered timestamp |
| V8 | **Measured.** Shiki 4.6.0 calls `Date.now()` while it tokenises (`@shikijs/vscode-textmate`). Highlighting inside a `'use cache'` function builds; in a static page outside one it fails the build with the error of V3; in a dynamic page it must follow `await connection()`. | `grep -c "Date.now" node_modules/.pnpm/@shikijs+vscode-textmate@*/node_modules/@shikijs/vscode-textmate/dist/index.js` |
| V9 | **Measured.** Shiki 4.6.0: `createHighlighterCore` and `createCssVariablesTheme` come from `shiki/core`, `createJavaScriptRegexEngine` from `shiki/engine/javascript`, grammars from `shiki/langs/<name>.mjs` (`liquid`, `php`, `json`, `html`, `tsx`). `codeToHtml` returns `<pre class="shiki botside" style="background-color:var(--shiki-background);color:var(--shiki-foreground)" tabindex="0"><code><span class="line">…`, writes `<` as `&#x3C;` and leaves `>` as it is, and colours tokens with `var(--shiki-token-constant \| -string \| -comment \| -keyword \| -parameter \| -function \| -string-expression \| -punctuation \| -link)`. The languages `text` and `txt` are built in. **`md` is not loaded and throws** (``Language `md` not found``), so `txt` and `md` must both be sent as `text`. | `node_modules/shiki/package.json` (`exports`); a one-file test |
| V10 | **Measured.** `ImageResponse` takes `ttf`, `otf` and `woff` fonts only. `@fontsource/bricolage-grotesque@5.3.0` and `@fontsource/jetbrains-mono@5.3.0` hold `files/bricolage-grotesque-latin-700-normal.woff` (27 KB) and `files/jetbrains-mono-latin-500-normal.woff` (28 KB). A root `app/opengraph-image.tsx` that reads both at module scope builds as `○ /opengraph-image` and serves a 1200 by 630 PNG. | `…/functions/image-response.md`, `…/file-conventions/metadata/opengraph-image.md`; `npm pack` and `tar -tzf` |
| V11 | **Measured.** Metadata merges shallowly. A page whose `metadata` sets `openGraph` without `images` loses the root's file-based share image and everything else in the root's `openGraph` (no `og:image`, no `og:site_name`). A page that sets no `openGraph` inherits it, with `og:image` as `<site>/opengraph-image?<hash>`. `openGraph.images: [{ url: '/opengraph-image', width: 1200, height: 630, alt }]` with `twitter: { card: 'summary_large_image', images: ['/opengraph-image'] }` puts the image back, resolved against `metadataBase`. `title.template` of the root layout applies to pages below the root, not to `app/page.tsx`. | `…/functions/generate-metadata.md` ("Merging", "template"), `…/metadata/opengraph-image.md` ("Precedence with metadata exports"); the built HTML's `<head>` |
| V12 | **Measured.** `app/robots.ts` prints a rule's `other: { 'Content-Signal': '…' }` as a line of that group, after its `Allow` and `Disallow` lines. `app/sitemap.ts` that uses `new Date()` is prerendered when it is `async` with `'use cache'` and `cacheLife('max')` (`○ /sitemap.xml  30d  1y`). A GET route handler that reads nothing from the request is prerendered and keeps its content type. | `…/file-conventions/metadata/robots.md` ("Non-standard directives"), `sitemap.md` ("Prerendering with Cache Components"), `…/getting-started/route-handlers.md` ("With Cache Components") |
| V13 | **Measured.** A static page answers with `Cache-Control: s-maxage=…` (30 days when it calls a `cacheLife('max')` function, one year otherwise); a dynamic one with `private, no-cache, no-store, max-age=0, must-revalidate`. | `curl -D -` |
| V14 | **Measured.** Vitest in the node environment runs `*.test.tsx` once the glob is in `include`, and renders synchronous components with `renderToStaticMarkup`, including ones that use `next/link`; cheerio reads the markup as a fragment with `load(html, null, false)`. An async Server Component cannot be rendered that way. | a one-file test |
| V15 | Playwright 1.63.0 has `expect(locator).toMatchAriaSnapshot()` and the config key `expect.toMatchAriaSnapshot.pathTemplate` (**measured** in its types). **Carried:** under `page.emulateMedia({ media: 'print' })` an ARIA snapshot leaves out `display: none` content and includes the content of a closed `<details>` when the print style sheet sets `details::details-content { content-visibility: visible }`; `@media (scripting: none)` applies in a context with `javaScriptEnabled: false`. | `node_modules/.pnpm/playwright@1.63.0/node_modules/playwright/types/test.d.ts`; a `page.setContent` probe |
| V16 | **Measured.** `@axe-core/playwright@4.14.1` is the current release, depends on `axe-core ~4.14.1` and needs Node 22.12 or later: `new AxeBuilder({ page }).analyze()` resolves `{ violations }`. `shiki@4.6.0` is the current release. Both install without a warning. | `npm view @axe-core/playwright version engines dependencies` |
| V17 | **Measured.** Turbopack's file tracing followed `path.join(process.cwd(), 'fixtures', 'sites', slug, …)` to every file under `fixtures/sites/` (all fifteen sites) for the page that reads them. That is a heuristic: `outputFileTracingIncludes` states what is needed, and the build-output test checks it. | `…/config/next-config-js/output.md`; `.next/server/app/**/page.js.nft.json` |
| V18 | **Carried.** On the first request after a server start, a dynamic page may stream its `<title>` into the body; later requests have it in the head. Do not assert the title's position. | `curl` twice |
| V19 | **Measured.** Tailwind CSS 4.3.3: `--color-*: initial;` inside `@theme` removes the default palette. With it, `bg-blue-500`, `text-red-600`, `bg-white` and `text-black` produce no rule, while utilities for the theme's own colours (`bg-paper`, `text-ink`, `border-rule`) and `bg-transparent` and `text-current` do. `@media (scripting: none)` and `details::details-content` pass through the build unchanged. | the built CSS under `.next/static/chunks/` |
| V20 | **Measured** for the key this plan uses: with `outputFileTracingIncludes: { '/': […] }` the trace of every route, pages and route handlers alike (`/api/audit` and `/robots.txt` included), lists the files of the named folders. **Carried:** a key is looked for anywhere in a route's entry name (`/page`, `/report/sample/[slug]/page`), so no key matches the landing page alone (a negated key and `'/index'` match nothing); `'/report/sample/**'` and the escaped `'/report/sample/\\[slug\\]'` match both sample routes, and the unescaped `'/report/sample/[slug]'` matches nothing, because the brackets are a character class. The traces are `.next/server/app/page.js.nft.json` and `.next/server/app/<route>/page.js.nft.json` (`route.js.nft.json` for a handler). | read the `.nft.json` files after a build |
| V21 | **Measured.** `next start` passes a client's `x-forwarded-for` through to `headers()` and to route handlers, and sets `x-forwarded-host` itself, to the request's `Host` value with its port. | a page that prints its request headers |
| V22 | **Measured.** With a fix context that holds no finding (the defaults of `genericFixContext`, Task 2) the 14 generators give 66 snippets, and none of their texts states a finding. A context with findings adds sentences that are true only after a scan: "Botside saw … on this site" (`seoPlugin`, `reviews.vendors`), "Botside found …" (`product`), "Botside did not detect WooCommerce on this site" (`platform: 'wordpress'` without `woocommerce`), "Your current … blocks …" (blocked crawlers). Three `why` texts of `FIX_META` state a finding whatever the context: `robots-unblock-policies` ("Your product page links to policy pages that robots.txt blocks…"), `app-shell-ssr` ("The HTML of this page is an empty shell…") and `bot-challenge` ("Botside's request got a bot challenge…"). | `lib/fixes/meta.ts`; grep `Botside saw\|Botside found\|did not detect\|Your current` in `lib/fixes/` |
| V23 | **Measured.** With `mdText` also escaping a leading `-` or `+` and the dot of a leading `N.` (Task 4, Step 5), every test under `lib/report` and `lib/fixes` passes unchanged: no export expectation or snapshot holds such a start today. | `pnpm test lib/report lib/fixes` |
| V24 | How a fetch that was never sent looks in a snapshot: no record at all (the fetch did not apply, or collection did not ask); a `robots-disallowed` failure whose `url` is the record's own `url`, with `ms` 0 (`disallowed(url)` in `lib/audit/gate.ts`: robots.txt disallows it, or robots.txt was unreachable and so disallows everything); or a `budget-exceeded` failure with `ms` 0 (`withBudget` refused the call). A `robots-disallowed` failure that names another URL is a redirect hop that was refused after a request was sent, and a `budget-exceeded` failure with `ms` above 0 is a request the deadline cut short. | `lib/audit/collect.ts` (`requestIfAllowed`), `lib/audit/gate.ts`, `lib/fetch/budget.ts` |
| V25 | **Measured.** `pnpm lint` reports `@next/next/no-html-link-for-pages` as an error for an `<a>` that leads to the landing page: `<a href="/">`, and a constant it can resolve (`const home = '/'`). In the probe it reported neither a literal link to a deeper page (`/methodology`, `/report?url=x`) nor a computed `href` (`href={reportPath(url)}`, `href={tab.href}`), and it does not look at `<form action>`. Do not lean on the gap for deeper pages: a link to one of Botside's static pages is a `next/link`, and a link into `/report?…` has a computed `href` (U1). | `pnpm exec eslint` on a probe file |

## Design language (binding; referenced by Tasks 3, 6, 7, 8, 11 and 13)

Spec §13, made concrete. A reviewer compares the built pages with this section.

**Concept.** Two sides of the glass. The human side is warm paper with ink text, set like a printed lab report: ruled lines, small capital labels, stamps. The bot side is a near-black panel in monospace: what a machine reads. Wherever Botside shows something a bot receives or a machine will run (the bot view, the fetch rows, fix code) it is a bot-side panel. Everything a person reads is on paper.

**Tokens.** Task 2 writes them to `lib/design/tokens.ts`, Task 3 mirrors them in `app/globals.css` under `@theme` as `--color-<name>`, and a test keeps the two equal.

| Token | Value | Use |
|---|---|---|
| `paper` | `#f6f4ee` | page background |
| `paper-2` | `#ece8dd` | raised surfaces: field strips, table headers |
| `paper-3` | `#e2ddcf` | pressed and hover surfaces (never under `ink-3` text) |
| `ink` | `#16150f` | text, strong rules, the primary button |
| `ink-2` | `#4a473d` | secondary text |
| `ink-3` | `#6b675a` | tertiary text, on `paper` and `paper-2` only |
| `rule` | `#d8d3c4` | hairlines |
| `rule-strong` | `#8f8a78` | input and control borders |
| `signal` | `#3ddc84` | the one accent, on the bot side: prompts, pass marks, the scanline, focus |
| `signal-ink` | `#0b6b3a` | the same accent on paper: links, the pass pill, the STRONG stamp |
| `signal-wash` | `#ddeee2` | pass pill background |
| `warn-ink` / `warn-wash` | `#8a5200` / `#f6e7c8` | warning status only |
| `fail-ink` / `fail-wash` | `#a3260f` / `#f8ddd6` | fail status only |
| `bot` | `#0e0f0c` | bot-side panel background |
| `bot-2` | `#1a1b16` | bot-side header strips |
| `bot-rule` | `#2a2b25` | bot-side hairlines |
| `bot-fg` | `#e6e3d8` | bot-side text |
| `bot-dim` | `#9a978a` | bot-side secondary text, code comments |
| `bot-warn` / `bot-fail` | `#f2b544` / `#ff8a75` | warning and fail marks on the bot side |
| `code-soft` | `#c9e8d4` | strings and constants in code |
| `code-punct` | `#b8b5a8` | punctuation in code |

Contrast pairs the token test pins (WCAG ratio, text on background, each at least 4.5): `ink`/`paper` 16.6 · `ink-2`/`paper` 8.4 · `ink-2`/`paper-2` 7.5 · `ink-2`/`paper-3` 6.8 · `ink-3`/`paper` 5.1 · `ink-3`/`paper-2` 4.6 · `signal-ink`/`paper` 6.0 · `signal-ink`/`paper-2` 5.4 · `signal-ink`/`signal-wash` 5.4 · `warn-ink`/`paper` 5.8 · `warn-ink`/`warn-wash` 5.2 · `fail-ink`/`paper` 6.7 · `fail-ink`/`fail-wash` 5.7 · `paper`/`signal-ink` 6.0 · `paper`/`ink` 16.6 · `ink`/`paper-2` 14.9 · `ink`/`signal-wash` 15.1 · `ink`/`warn-wash` 14.9 · `ink`/`fail-wash` 14.2 · `bot-fg`/`bot` 14.9 · `bot-fg`/`bot-2` 13.4 · `bot-dim`/`bot` 6.5 · `bot-dim`/`bot-2` 5.9 · `signal`/`bot` 10.7 · `signal`/`bot-2` 9.7 · `bot-warn`/`bot` 10.5 · `bot-warn`/`bot-2` 9.4 · `bot-fail`/`bot` 8.3 · `bot-fail`/`bot-2` 7.5 · `code-soft`/`bot` 14.6 · `code-punct`/`bot` 9.3. Non-text, at least 3: `rule-strong`/`paper` 3.1. The pair `ink-3`/`paper-3` is 4.17 and is forbidden. (Recomputed for this plan: every pair holds. The ratios are cut, not rounded, to one decimal, so the test compares each pair with its minimum, never with these numbers.)

**Type.** Bricolage Grotesque (`--font-sans`, weights 200–800) for everything a person reads; JetBrains Mono (`--font-mono`) for the bot side, code and small labels. Both are already loaded in `app/layout.tsx`. Landing `h1`: `clamp(2.5rem, 6vw, 4.5rem)`, weight 800, line-height 1.02, letter-spacing −0.03em. Page `h1`: `clamp(2rem, 4vw, 3rem)`, weight 700. `h2` 1.5rem and `h3` 1.125rem, weight 700. Body 1.0625rem with line-height 1.6, measure at most 68ch. Labels: mono, 0.75rem, uppercase, letter-spacing 0.08em. Bot-side text: mono, 0.84375rem, line-height 1.65.

**Shape.** Corner radius 2px everywhere. Rules are 1px `rule`; emphasis is a 1.5px `ink` rule, never a shadow. Page gutter 20px, 32px from 768px, 48px from 1280px; page width at most 72rem; the report column at most 56rem.

**Primitives** (Task 3 builds them; the `data-ui` value is the hook tests and the print style sheet use):

| Primitive | `data-ui` | Looks and behaves like |
|---|---|---|
| Evidence stamp | `stamp` + `data-level` | A rubber stamp from a lab report: the level word in mono capitals inside a 1.5px border, turned −1.5 degrees, with the scope beside it in small `ink-2` text. The four levels differ by border, not only by colour: REQUIRED a double `ink` border, STRONG a solid `signal-ink` border, EMERGING a dashed `ink-2` border, UNPROVEN a dotted `ink-3` border. |
| Status pill | `pill` + `data-status` | A small rectangle with a glyph and a word: Pass (`✓`, `signal-wash`/`signal-ink`), Warning (`▲`, `warn-wash`/`warn-ink`), Fail (`✕`, `fail-wash`/`fail-ink`), Info (`i`, `paper-2`/`ink-2`), Not applicable (`–`, dashed `rule-strong` border, `ink-3`), Unknown (`?`, `paper-2`/`ink-2`). The glyph is `aria-hidden`; the word is always there. |
| Bot panel | `bot-panel` + `data-motion` | `bot` background, `bot-fg` mono text. A header strip (`bot-2`) with a title in mono capitals and right-aligned meta items in `bot-dim`. The body scrolls inside the panel on screen (focusable, labelled) and is full height in print. `data-motion="scan"` runs one scanline sweep (a 2px `signal` line, top to bottom, 2.4s, once). `data-motion="type"` reveals the body line by line (a stepped clip, 1.6s, once). |
| Code block | `code-block` + `data-lang` | A bot panel whose strip shows the file name (or the language) and a Copy button; the body is Shiki's `<pre>`. Token colours: keywords and tags `signal`, strings and constants `code-soft`, comments `bot-dim`, punctuation `code-punct`, everything else `bot-fg`. No amber, no red and no blue in code. |
| Platform tabs | `tabs` | A `<nav>` with a list of links in mono capitals, separated by hairlines. The current one has `aria-current="true"` and a 2px `ink` underline; the detected platform carries a small "detected" tag. |
| Disclosure | `disclosure` | A native `<details>`; the summary has a `+` that turns into `−`, drawn in CSS. |
| Buttons and links | `button` | Primary: `signal-ink` background, `paper` text. Secondary: 1.5px `ink` border. Links: `ink` text with a `signal-ink` underline. Focus: a 2px `ink` outline with 2px offset on paper, a 2px `signal` outline on the bot side. |
| URL form | `url-form` | One labelled text field and one primary button in a single ruled box: a plain `<form method="get" action="/report">`. |
| Fact chip | `chip` + `data-state` | A small bot-side tag: `found` with a `signal` mark, `jsonld-only` and `missing` with `bot-warn` and `bot-fail` marks, `unknown` in `bot-dim`. Always with words. |

**Motion.** Only the two bot-panel animations exist (U7). Nothing else moves: no hover transitions longer than 120ms, no scroll effects.

**Print.** White background, `ink` text. The site header, the footer navigation, forms, tabs, the action bar and the Copy and Print buttons are not printed. Bot panels and code blocks print as white boxes with a 1px `ink` border and `ink` text. `<details>` print open. Check cards and code blocks avoid page breaks inside. Source links print their address after the link text.

**What it must not look like.** No centred hero over a gradient, no rounded-2xl cards with soft shadows, no three-icon feature row, no glassmorphism, no emoji bullets, no dark-mode toggle. If a section could sit unchanged on any SaaS template, redo it.

## Page map (referenced by Tasks 3 and 7 to 14)

| Route | Rendering | Notes |
|---|---|---|
| `/` | static | the hero reads the built `shopify-store` sample |
| `/report` | dynamic, blocking (`instant = false`) | `noindex` by header and metadata; the only page that can start an audit |
| `/report/sample/[slug]` and `/report/sample/[slug]/[platform]` | static | 3 slugs; the second route for each of the 5 platforms (the detected platform's tab links to the first route) |
| `/methodology`, `/checks/[id]` (18), `/tools`, `/about`, `/bot`, `/privacy` | static | |
| `/tools/ai-robots-txt`, `/tools/product-json-ld` | dynamic, blocking | server-rendered GET forms |
| `/styleguide` | static, `noindex`, not linked | every primitive in every state, for review and for axe |
| `/llms.txt`, `/robots.txt`, `/sitemap.xml`, `/opengraph-image` | static route handlers | |
| `POST /api/audit` | dynamic | Milestone 1 |
| `POST /api/catalog`, `GET /api/catalog` | dynamic | sample, then redirect; CSV of a cached sample |
| `GET /api/export` | dynamic | Markdown of a cached report |

Sample reports switch platform by path (`/report/sample/shopify-store/wordpress`), because a static page cannot read `?platform=`. Live reports use `?platform=` as the spec says.

## The report page (referenced by Tasks 1, 2, 5, 6, 9 and 12)

**Query parameters of `/report`.** `url` (what to audit) · `platform` (one of the five ids; anything else is ignored) · `rescan=1` (ask for a fresh scan of a cached URL) · `catalog` (a notice from the catalog route: `rate-limited`, `busy`, `no-report` or `not-shopify`) · `sort` (the product table: `gaps`, `title`, `words` or `images`). Only `url` reaches the cache key, through `normalizeInput`.

**States.** `decideScan` (Task 1) returns one of four decisions; the page shows:

| Decision | The page shows | Outbound requests |
|---|---|---|
| no `url` parameter | `empty-state`: the URL form | none |
| `refused` | `refusal`: one sentence per refusal code, and the URL form | none |
| `ask` | `fresh-scan`: "No report is cached for this address", why Botside asks first, and a same-origin GET form with the button **Run a fresh scan** | none |
| `report` | the full report as complete HTML (no `<Suspense>` above it); with `rescanWaitSeconds`, a notice that a re-scan is possible in that many seconds | none |
| `scanning` | `scan`: a bot panel with one row per fetch id, each in its own `<Suspense>`, then the report in a last `<Suspense>`; a `<noscript>` that says the scan is streaming and links to the same address | the audit |

The response status is 200 in every state: a streamed page has sent its status before the decision is known. No `loading.tsx` exists anywhere under `app/`: it would put a whole page behind a `<Suspense>` boundary, and a cached report would then need JavaScript to appear (Review Focus 2); `ui-rules.test.ts` checks that too.

**Report sections, top to bottom** (spec §5.2), with their hooks: `report-header` (host, detected platform with signals and confidence, the platform tabs, scanned time and region note, "N of M checks assessed") · `report-actions` (re-scan form, copy Markdown, client e-mail, print) · `score` · `bot-view` · `fix-list` (one `check` card per check, each with its `fix` cards) · `google` · `handled` · `optional` · three `check-roll` disclosures (passed, could not be assessed, not applicable) · `catalog` · `fetch-log` · `footer-cta`.

## End-to-end scan budget (referenced by Tasks 9, 12, 13 and 14)

One Playwright run starts one app server with empty counters. A cached report costs nothing; a scan counts against 6 per site and 10 per client address in ten minutes. Milestone 1's API tests already use up `behaviors.example` (the per-site limit test), 5 of `northlight-studio.example` and 5 of `streamed-meta.example`, and scan `tidewater.example` and `staging-brightside.example` once each. Browser tests therefore scan only these, each once per run, at fixed URLs so that a second test finds the report cached:

| Constant in `test/e2e/support.ts` | URL | Introduced by |
|---|---|---|
| `SCANS.lumen` | `https://lumen-candle.example/products/amber-glow-candle?e2e=1` | Task 9; Task 14's sweep also asks for its product data sample |
| `SCANS.slow` | `https://selftest.example/slow-page?e2e=1` | Task 9 |
| `SCANS.hostile` | `https://hostile.example/products/x?e2e=1` | Task 9 |
| `SCANS.closed` | `https://closed-door.example/?e2e=1` | Task 12 (a report that is not for a Shopify store) |
| `SCANS.cooldown` | `https://closed-door.example/?e2e=cooldown` | Task 9, inside its re-scan test (the cooldown is measured from the scan, so that test must make the scan itself) |
| `SCANS.tidewater` | `https://tidewater.example/?e2e=1` | Task 12 (one scan and one product data sample) |
| `SCANS.fernhill` | `https://fernhill-botanics.example/product/monstera-deliciosa/?e2e=1` | Task 13 |

A spec that needs a report calls `ensureReport(page, url)`, which submits the URL form and waits for the report: the first caller scans, later callers get the cache. Each spec file sets its own client address with `test.use(asClient(n))`: `198.51.100.<n>` with n from 21 up, because Milestone 1's API tests use `198.51.100.1`, `192.0.2.x` and `203.0.113.x`. No browser test scans `behaviors.example`, `northlight-studio.example`, `streamed-meta.example` or `staging-brightside.example`.

**A full run is alphabetical, not in task order** (`a11y`, `api-audit`, `build-output`, `catalog`, `docs`, `headers`, `landing`, `report` and so on, with one worker). No spec may rely on a scan that another spec makes, and none may use up state that another asserts is fresh: only `report.spec.ts` scans `SCANS.slow` and `SCANS.cooldown`; only `catalog.spec.ts` asks for tidewater's product data sample; `a11y.spec.ts` asks for lumen's. The busiest site is tidewater: one scan by the API tests, one by a browser test and one product data sample, three of its six. `a11y.spec.ts` and `headers.spec.ts` (Task 14) read the lumen report through `ensureReport`, each from a client address of its own.

## Fixture facts for Milestone 3 (referenced by Tasks 9, 10 and 13)

**Sample reports.** Built from three fixture sites, audited at a fixed clock (`2026-12-06T10:00:00.000Z`):

| Slug | Fixture | Audited URL | Detected | Fix-list checks, in order | Fixes offered (`GOLDEN` in `lib/fixes/kit.test.ts`) |
|---|---|---|---|---|---|
| `shopify-store` | `lumen` | `https://lumen-candle.example/products/amber-glow-candle` | shopify | `reach.robots-ai`, `read.key-facts`, `read.reviews-visible`, `read.semantic-html` (all warn) | `robots-ai-rules`, `robots-unblock-policies`, `reviews-server-rendered`, `semantic-html`, `product-jsonld`, `content-signals` |
| `webflow-site` | `northlight` | `https://northlight-studio.example/` | webflow | `read.metadata-in-head` (warn) | `meta-open-graph`, `organization-jsonld`, `content-signals`, `agents-files` |
| `wordpress-store` | `fernhill` | `https://fernhill-botanics.example/product/monstera-deliciosa/` | wordpress | none | `product-jsonld`, `content-signals`, `agents-files` |

The lumen report's bot view says `Product name: found`, `Price: jsonld-only`, `Availability: found`, `Description: found`. The landing page's hero is built from that report. The three rows were measured for lumen (fact V6) and equal `GOLDEN` in `lib/fixes/kit.test.ts` and `lib/audit/golden.test.ts` for all three. If the engine disagrees with a cell, the engine and the Milestone 1 golden table decide: correct the expectation and say so in your report.

**The lumen catalog** (Task 10 authors it; `/products.json` with 8 products in this order, and `/products/<handle>.js` for the first three, in the shapes of `fixtures/sites/tidewater/public/products.json` and `fixtures/sites/tidewater/ajax/*.json`). Vendor `Lumen Candle Co.`, product type `Candles` or `Accessories`, image URLs on `https://lumen-candle.example/cdn/shop/files/`. The handles of products 2 to 4 are the ones the product page already links to.

| # | handle | description | images | SKU | vendor | type | `.js` | barcode |
|---|---|---|---|---|---|---|---|---|
| 1 | `amber-glow-candle` | 40 words or more | 2 | `LUM-AMB-220` | set | set | exists | set |
| 2 | `cedar-and-sage-candle` | 40 or more | 2 | set | set | set | exists | **empty string** |
| 3 | `wick-trimmer` | **under 30 words** | **1** | set | set | set | exists | set |
| 4 | `candle-care-kit` | 35 or more | 2 | **empty string** | set | set | 404 | not readable |
| 5 | `sea-salt-and-fig-candle` | 40 or more | 2 | set | set | **empty string** | 404 | not readable |
| 6 | `amber-glow-refill` | **under 30 words** | **1** | set | **empty string** | set | 404 | not readable |
| 7 | `gift-set-trio` | 35 or more | 3 | set | set | set | 404 | not readable |
| 8 | `long-matches` | 30 or more | 2 | set | set | set | 404 | not readable |

Expected sample (the sentence follows `catalogSummary` in `lib/catalog/shopify.ts`, as `TIDEWATER_SUMMARY` in `lib/catalog/tidewater.test.ts` does for tidewater): 10 requests (robots.txt, the list and eight `.js` files); `detailsRead` 3; gaps by handle `cedar-and-sage-candle: [missing-barcode]`, `wick-trimmer: [thin-description, single-image]`, `candle-care-kit: [missing-sku]`, `sea-salt-and-fig-candle: [missing-product-type]`, `amber-glow-refill: [thin-description, single-image, missing-vendor]`; rows 4 to 8 have `unknown: [missing-barcode]`; summary exactly `Botside read 8 products from this store's public product data. 2 have a thin description, 2 have fewer than two images, 1 has a variant without a SKU, 1 has no vendor and 1 has no product type. Barcodes could be read for 3 of them, and 1 of those has a variant without one.`

**The slow page.** Task 1 adds to `fixtures/sites/selftest/site.ts` the route `'/slow-page': { file: 'public/index.html', delayMs: 1500 }`: the page that makes the order of a streamed scan observable (robots.txt answers at once, the page 1.5 seconds later). Its test sits beside the `/slow` test in `fixtures/server.test.ts`.

---

### Task 1: Server contracts: self-origins, live audits, admission and the scan decision

**Files:**
- Modify: `package.json`, `pnpm-lock.yaml`, `eslint.config.mjs`, `vitest.config.mts`, `playwright.config.ts`, `next.config.ts`, `fixtures/manifest.ts`, `fixtures/sites/selftest/site.ts`, `fixtures/server.test.ts`, `test/e2e/api-audit.spec.ts`, `lib/site.ts`, `lib/types.ts`, `lib/config.ts`, `lib/fetch/safe-fetch.ts`, `lib/cache/report-cache.ts`, `lib/report/build-report.ts`, `lib/server/runtime.ts`, `app/api/audit/route.ts`, `test/lint.test.ts`, `README.md`, `docs/decisions.md`
- Create: `lib/cache/catalog-cache.ts`, `lib/server/admission.ts`, `lib/server/scan.ts`, `test/e2e/support.ts`
- Test: `fixtures/manifest.test.ts`, `fixtures/server.test.ts`, `lib/site.test.ts`, `lib/fetch/safe-fetch.test.ts`, `lib/cache/catalog-cache.test.ts`, `lib/report/build-report.test.ts`, `lib/server/runtime.test.ts`, `lib/server/admission.test.ts`, `lib/server/scan.test.ts`; `app/api/audit/route.test.ts` and `test/e2e/api-audit.spec.ts` must pass without a changed assertion

**Interfaces:**
- Consumes: Milestone 1 (`startAudit`, `AuditOutcome`, `logFailure`, `normalizeInput`, `isSelfScan`, `createReportCache`, `KeyValueStore`, `runtimeStore`, `RATE`, `BOT_TOKEN`, `ConcurrencyGate.isFull`), Milestone 2 (`CatalogSample`, `AUTHOR`).
- Produces: everything below, verbatim. Later tasks build on these; they must not change them.

```ts
// lib/site.ts
export function selfOrigins(env?: Record<string, string | undefined>): string[];
export function repoUrl(env?: Record<string, string | undefined>): string | null;

// lib/types.ts — one new optional field
export interface SafeFetchOptions {
  /* accept, maxBytes, timeoutMs, signal, allowUrl as before */
  selfOrigins?: readonly string[]; // more origins of Botside itself for this call, beside the fetch's own
}

// lib/config.ts
export const AUTHOR = { hireUrl: 'https://daveloper.space', name: 'Daev' } as const;
export const CACHE = {
  reportTtlSeconds: 86_400, shortTtlSeconds: 600,
  keyPrefix: 'report:v1:', catalogKeyPrefix: 'catalog:v1:', maxMemoryEntries: 200,
} as const;

// lib/report/build-report.ts
export function fetchSummary(record: FetchRecord): FetchSummary; // private today, as fetchSummary(id, record)

// lib/cache/catalog-cache.ts
export interface CatalogCache {
  get(origin: string): Promise<CatalogSample | null>;
  set(origin: string, sample: CatalogSample): Promise<void>;
}
export function catalogKey(origin: string): string; // CACHE.catalogKeyPrefix + sha256 hex of the origin
export function createCatalogCache(store: KeyValueStore): CatalogCache;

// lib/server/runtime.ts
export interface LiveAudit {
  url: string;                                                   // the normalised URL
  rows: Readonly<Record<FetchId, Promise<FetchSummary | null>>>; // each settles when its request does; null: the fetch does not apply
  outcome: Promise<AuditOutcome>;                                // never rejects; a report is cached before it resolves
}
export interface AuditOptions { selfOrigins?: readonly string[] }
export type Started =
  | { ok: true; audit: LiveAudit; joined: boolean }
  | { ok: false; error: { code: AuditErrorCode; message: string } };
export interface Runtime {
  /* fetch, cache, limiter, gate, region, peek as before */
  catalogs: CatalogCache;
  inFlight(rawUrl: string): LiveAudit | null;
  start(rawUrl: string, options?: AuditOptions): Started;       // synchronous, never throws, never reads the cache
  audit(rawUrl: string, options?: AuditOptions): Promise<AuditOutcome & { cache: 'hit' | 'miss' }>;
}
// `catalogs`, `limiter` and `gate` join `fetch`, `cache` and `now` as override keys: a test brings its own stores and clock
export function createRuntime(
  env: Record<string, string | undefined>,
  overrides?: Partial<Pick<Runtime, 'fetch' | 'cache' | 'catalogs' | 'limiter' | 'gate'> & Pick<AuditDeps, 'now'>>,
): Runtime;

// lib/server/admission.ts
export interface Caller {
  ip: string;               // first x-forwarded-for entry, else x-real-ip, else 'unknown'
  host: string | null;      // the host the request came in on: lower case, no port
  userAgent: string;        // '' when absent
  fetchSite: string | null; // Sec-Fetch-Site
  fetchMode: string | null; // Sec-Fetch-Mode
  prefetch: boolean;        // Sec-Purpose or Purpose names a prefetch
}
export function callerFrom(headers: { get(name: string): string | null }, requestUrl?: string): Caller; // a Headers, or what next/headers gives
export function isCrossSite(caller: Caller): boolean;     // a browser says: from another site
export function isOwnNavigation(caller: Caller): boolean; // same-origin, navigate, not a prefetch
export function ownOrigins(caller: Caller, env?: Record<string, string | undefined>): string[];
export type Refusal =
  | { code: 'invalid-url' | 'blocked-url'; reason: string }
  | { code: 'self-scan'; reason: 'own-pages' | 'own-bot' }
  | { code: 'rate-limited'; scope: 'client' | 'site'; retryAfterSeconds: number }
  | { code: 'busy'; retryAfterSeconds: number }
  | { code: 'internal' };
export type Target = { ok: true; url: string; parsed: URL } | { ok: false; refusal: Refusal };
export function resolveTarget(rawUrl: string, caller: Caller, env?: Record<string, string | undefined>): Target;
export type Slot = { ok: true; release(): void } | { ok: false; refusal: Refusal };
export function takeSlot(runtime: Pick<Runtime, 'limiter' | 'gate'>, caller: Caller, hostname: string): Promise<Slot>;
export function rescanWaitSeconds(fetchedAt: string, now: number): number; // whole seconds left of RATE.rescanCooldownMs since that scan; 0 when it is over
export const BUSY_RETRY_AFTER_SECONDS = 5;

// lib/server/scan.ts
export type ScanDecision =
  | { kind: 'report'; report: AuditReport; rescanWaitSeconds: number | null }
  | { kind: 'scanning'; audit: LiveAudit }
  | { kind: 'ask'; url: string }
  | { kind: 'refused'; refusal: Refusal };
export interface ScanRequest {
  rawUrl: string; rescan: boolean; caller: Caller;
  now?: () => number; env?: Record<string, string | undefined>;
}
export function decideScan(runtime: Runtime, request: ScanRequest): Promise<ScanDecision>; // never rejects

// fixtures/manifest.ts
export function portOffset(value: string | undefined): number; // 0 for undefined or ''; 200, 400, 600, 800 as given; throws for anything else
export const PORT_OFFSET: number;                              // portOffset(process.env.BOTSIDE_PORT_OFFSET)
export const APP_PORT: number;                                 // 3100 + PORT_OFFSET
export const APP_ORIGIN: string;                               // `http://127.0.0.1:${APP_PORT}`
// CONTROL_PORT and every site's `port` are their old values plus PORT_OFFSET

// test/e2e/support.ts
export { APP_ORIGIN };
export const CONTROL_ORIGIN: string;
export const BOT_USER_AGENT: string;                           // botUserAgent(APP_ORIGIN)
export const SCANS: { lumen: string; slow: string; hostile: string; closed: string; cooldown: string; tidewater: string; fernhill: string }; // the "End-to-end scan budget" table
export function asClient(n: number): { extraHTTPHeaders: Record<string, string> }; // x-forwarded-for: 198.51.100.<n>
export function reportHref(url: string, platform?: string): string;                // `/report?url=<encoded>` [+ `&platform=`]
export function resetFixtureLog(request: APIRequestContext): Promise<void>;
export function fixtureLog(request: APIRequestContext): Promise<{ site: string; path: string; headers: Record<string, string> }[]>;
export function submitScan(page: Page, url: string): Promise<void>;   // opens /report, fills the URL field, submits; resolves once /report?url=… has committed
export function ensureReport(page: Page, url: string): Promise<void>; // submitScan, then waits up to 40 s for [data-ui="report"]
export function expectNoAxeViolations(page: Page): Promise<void>;     // axe's default rules; expects no violation
```

- [ ] **Step 1: Add the two dependencies.** Run `npm view shiki version` and `npm view @axe-core/playwright version` and note the answers in your report (4.6.0 and 4.14.1 were current when this plan was verified). Then `pnpm add --save-exact shiki@4.6.0` and `pnpm add -D --save-exact @axe-core/playwright@4.14.1`. `pnpm install` must print no warning; if it does, stop and report it. Confirm fact V9 from `node_modules/shiki/package.json` (its `exports` hold `./core`, `./engine/javascript` and `./*`, and `dist/langs/` holds the five grammars), and fact V8 with `grep -c "Date.now" node_modules/.pnpm/@shikijs+vscode-textmate@*/node_modules/@shikijs/vscode-textmate/dist/index.js` (pnpm keeps that package there, not at `node_modules/@shikijs/`); paste both into your report.

- [ ] **Step 2: Shift every fixed port by `BOTSIDE_PORT_OFFSET`.** In `fixtures/manifest.ts` add `portOffset`, `PORT_OFFSET`, `APP_PORT` and `APP_ORIGIN`, and add `PORT_OFFSET` to `CONTROL_PORT` and to every site's port (map over the literal list, so the literals stay readable). Write `fixtures/manifest.test.ts`: `portOffset(undefined)` and `portOffset('')` are `0`; `portOffset('200')` is `200`; `portOffset('7')`, `portOffset('abc')` and `portOffset('1000')` throw an error that names `BOTSIDE_PORT_OFFSET`; with the variable unset the tidewater port is `4101`, `CONTROL_PORT` is `4199`, `APP_PORT` is `3100`, and `hostMap()['https://tidewater.example']` is `http://127.0.0.1:4101`. In the same step add the slow page that Task 9's streaming test needs: the route `'/slow-page': { file: 'public/index.html', delayMs: 1500 }` in `fixtures/sites/selftest/site.ts`, and in `fixtures/server.test.ts`, beside its `waits delayMs before answering` test of `/slow`, the assertion that it answers 200 with the selftest page after at least 1,400 ms. (`fixtures/sites.test.ts` follows every route of every site, so it visits the new one without a change.)

- [ ] **Step 3: Rewire Playwright.** In `playwright.config.ts` keep `workers: 1` and the fresh app server, and change:

```ts
use: { baseURL: APP_ORIGIN },
expect: { toMatchAriaSnapshot: { pathTemplate: '{testDir}/__snapshots__/{arg}{ext}' } },
webServer: [
  { command: 'pnpm fixtures', url: `http://127.0.0.1:${CONTROL_PORT}/__health`, reuseExistingServer: !process.env.CI },
  {
    // The build runs here so that it and the server see one environment: static pages bake the site URL in.
    command: `pnpm build && pnpm start --port ${APP_PORT}`,
    url: APP_ORIGIN,
    timeout: 240_000,
    reuseExistingServer: false,
    env: { BOTSIDE_SITE_URL: APP_ORIGIN, BOTSIDE_FIXTURE_ORIGINS: fixtureOriginsEnv() },
  },
],
```

Set the script `"test:e2e": "playwright test"`. Write `test/e2e/support.ts` as specified above (`submitScan` uses `page.getByRole('textbox')` inside `[data-ui="url-form"]` and the form's submit button, which exist from Task 9 on). In `test/e2e/api-audit.spec.ts` replace the literal `http://127.0.0.1:4199` and the hand-written bot user agent (which holds `http://127.0.0.1:3100`) with `CONTROL_ORIGIN` and `BOT_USER_AGENT` from `./support`, and its own `resetFixtureLog` and `fixtureLog` with the shared ones if they are equal; replace the literal `http://127.0.0.1:3100/api/audit` that one test asks Botside to audit with `${APP_ORIGIN}/api/audit`; change no assertion. `smoke.spec.ts` goes through the base URL and needs no change. In `README.md`, keep the two places that describe `pnpm test:e2e` true: the production build now runs inside Playwright's web server command, and `BOTSIDE_PORT_OFFSET` (200, 400, 600 or 800) shifts port 3100 and the fixture ports, so that two checkouts can run their end-to-end tests at once.

- [ ] **Step 4: `next.config.ts`.** Add the file traces the landing page and the sample pages need (Review Focus 4) and one header rule; later tasks do not touch this file.

```ts
const SAMPLE_FIXTURES = ['./fixtures/sites/lumen/**/*', './fixtures/sites/northlight/**/*', './fixtures/sites/fernhill/**/*'];
// in nextConfig:
// A key is looked for anywhere in a route's name, so '/' is every route: no key names the landing page alone (fact V20).
// The landing page and the sample pages read these folders again when a deployment regenerates them.
outputFileTracingIncludes: { '/': SAMPLE_FIXTURES },
// in headers(), beside the /report rule:
{ source: '/styleguide', headers: [{ key: 'X-Robots-Tag', value: 'noindex' }] },
```

Read `node_modules/next/dist/docs/app/api-reference/config/next-config-js/output.md` first, then fact V20, which is what the installed Next does with these keys. `'/'` puts the three folders (about 180 KB today, under 250 KB with Task 10's catalog files) into the trace of every page and every route handler; that is measured, and accepted by ruling. That is accepted: a narrower key such as `'/report/sample/**'` would leave out the landing page, whose hero and sample links are built from the same data, and no key matches that page alone. Task 13's build-output test reads the trace files and proves it.

- [ ] **Step 5: The lint rule for the one HTML door (U2).** The Milestone 1 fix wave made `react/no-danger` an error for every file in `eslint.config.mjs` and pinned it in `test/lint.test.ts`; its comment promises the code-block component a scoped override. Add that override as the next config object after the rule's own (in a flat config the later object wins), and correct the comment above the rule to name the file:

```js
{ files: ['components/ui/code-block.tsx'], rules: { 'react/no-danger': 'off' } },
```

Extend `test/lint.test.ts`, in the manner of its one test (`new ESLint().lintText(code, { filePath })`): the same probe reports `react/no-danger` at `components/report/x.tsx`, at `components/ui/snippet.tsx` and at `app/report/page.tsx`, and does not report it at `components/ui/code-block.tsx`. In `vitest.config.mts` add `'components/**/*.test.tsx'` and `'app/**/*.test.tsx'` to `include`; keep the DNS setup file and every other option.

- [ ] **Step 6: `selfOrigins` and `repoUrl`, with their tests.** `selfOrigins(env = process.env)` returns, without duplicates and in this order: `siteUrl(env)`, then `https://` + `VERCEL_PROJECT_PRODUCTION_URL`, `https://` + `VERCEL_URL`, `https://` + `VERCEL_BRANCH_URL`, each when it is set and is a bare host name (`URL.parse('https://' + value)?.host === value`). `repoUrl(env = process.env)` returns `BOTSIDE_REPO_URL` when it parses as an `https:` URL without credentials, else `null`.

```ts
expect(selfOrigins({})).toEqual(['http://localhost:3000']);
expect(selfOrigins({
  BOTSIDE_SITE_URL: 'https://botside.example/', VERCEL_PROJECT_PRODUCTION_URL: 'botside.example',
  VERCEL_URL: 'botside-abc123.vercel.app', VERCEL_BRANCH_URL: 'botside-git-main.vercel.app',
})).toEqual(['https://botside.example', 'https://botside-abc123.vercel.app', 'https://botside-git-main.vercel.app']);
expect(selfOrigins({ VERCEL_URL: 'a.example/path', VERCEL_BRANCH_URL: 'user@b.example' })).toEqual(['http://localhost:3000']);
expect(repoUrl({})).toBeNull();
expect(repoUrl({ BOTSIDE_REPO_URL: 'https://code.example/botside' })).toBe('https://code.example/botside');
for (const bad of ['http://code.example/x', 'javascript:alert(1)', 'not a url', 'https://user:pw@code.example/x']) {
  expect(repoUrl({ BOTSIDE_REPO_URL: bad })).toBeNull();
}
```

`VERCEL_URL` and `VERCEL_BRANCH_URL` are host names without a scheme in Vercel's system environment variables; the planner could not read Vercel's documentation from the sandbox, so list both names on the calibration list (Step 16).

- [ ] **Step 7: Per-call self-origins in `SafeFetch`.** Add the optional field to `SafeFetchOptions`, and in `lib/fetch/safe-fetch.ts` test each hop with `isSelfScan(url, [...deps.selfOrigins, ...(options.selfOrigins ?? [])])`. Two new cases in `lib/fetch/safe-fetch.test.ts`, with `deps.selfOrigins: ['https://botside.example']` and the host map holding `https://preview.example` and `https://t.example` (both on the test's own server): (1) with the option `selfOrigins: ['https://preview.example']`, a first URL `https://preview.example/report?url=x` is `self-scan` and the server saw no request; (2) a redirect from `https://t.example/go` to `https://preview.example/api/audit` is `self-scan` with the option and `ok` without it.

- [ ] **Step 8: Config, `fetchSummary` and the catalog cache.**
  - `lib/config.ts`: add `name: 'Daev'` to `AUTHOR`, and `shortTtlSeconds: 600` and `catalogKeyPrefix: 'catalog:v1:'` to `CACHE`. In `lib/cache/report-cache.ts` use `CACHE.shortTtlSeconds` in place of the private ten-minute constant the fix wave added for reports that could not be scored; its tests pass unchanged.
  - `lib/report/build-report.ts`: export `fetchSummary(record)`. Today it is private and takes `(id, record)`; a `FetchRecord` carries its own `id`, so drop the first parameter and change its one caller, `fetchSummaries`. Test: for `{ id: 'page', url, result: okFetch(url, '<html>x</html>') }` it is `{ id: 'page', url, status: 200, code: null, ms: 12, bytes: <the fetch's bytes> }`; for a `failFetch('timeout')` record `status` and `bytes` are `null` and `code` is `'timeout'`; neither result has a `body` or `headers` property.
  - `lib/cache/catalog-cache.ts`, modelled on `createReportCache`: `set` stores an `ok` sample for `CACHE.reportTtlSeconds` and a failed one for `CACHE.shortTtlSeconds`; `get` returns the stored value only when it is an object whose `origin` equals the requested origin and whose `ok` is a boolean; a store that rejects makes `get` resolve `null` and `set` resolve. Tests with `memoryStore({ now })` on a fake clock: `catalogKey('https://a.example')` matches `/^catalog:v1:[0-9a-f]{64}$/`; a stored `ok` sample is back until 86,400 s have passed; a failed one until 600 s; an entry stored under one origin is a miss for another; the two failing-store cases.

- [ ] **Step 9: Write the runtime tests** (add to `lib/server/runtime.test.ts`, with the fixture server and `createFixtureFetch` that file already uses).
  - `start('https://tidewater.example/')` is `{ ok: true, joined: false }`. `await audit.rows.robots` has `status: 200` and settles before `audit.outcome`. All nine rows settle; `JSON.stringify(await Promise.all(Object.values(audit.rows)))` contains neither `"body"` nor `"headers"`. `(await audit.outcome).result.ok` is `true`, and after it `peek` returns that report.
  - For the fernhill product URL (this file starts its fixture server with `tidewater` only: add `fernhill`) the rows `productsJson`, `productPage` and `agentsMd` resolve `null`.
  - **Review Focus 5:** while the first audit runs, `start('https://Tidewater.example/#x')` returns `joined: true` and the same `audit` object; the fixture server saw one audit's requests; `inFlight('https://tidewater.example/')` is that audit while it runs and `null` after `outcome` settles.
  - `start('http://127.0.0.1/')` is `{ ok: false }` with `error.code === 'blocked-url'`; `start('https://botside.example/report?url=x')` (the runtime's own site) is `self-scan`; nothing is fetched for either.
  - With a recording stub as `overrides.fetch`: after `start(url, { selfOrigins: ['https://preview.example'] })` every call's options carry `selfOrigins: ['https://preview.example']`; and `start('https://preview.example/report?url=x', { selfOrigins: ['https://preview.example'] })` is `self-scan` with no call. `createRuntime({ BOTSIDE_SITE_URL: 'https://botside.example', VERCEL_URL: 'botside-abc.vercel.app' })` refuses `https://botside-abc.vercel.app/api/audit` as `self-scan`.
  - A fetch that throws on every call: every row settles, `outcome` resolves (it does not reject), and `inFlight` is `null` afterwards.
  - `audit(url, { selfOrigins })` passes the option on, and every existing `audit` and `peek` test of the file still passes, the fix wave's in-flight race test included.
- [ ] **Step 10: Run** `pnpm test lib/server/runtime.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 11: Implement the runtime changes.** Build the `SafeFetch` and the audit dependencies with `selfOrigins(env)` instead of `[site]`. Keep one map of audits in flight, now holding `LiveAudit` values. `start` normalises the input (a refused URL returns what `startAudit` returns for it), returns the audit in flight for that URL with `joined: true`, and otherwise calls `startAudit` inside a `try` (a throw is logged with `logFailure('audit-failed', error)` and returned as the `internal` error). It maps every `plan.tasks[id]` through `fetchSummary` (a `null` record stays `null`; a rejection becomes `null`), and builds `outcome` from `started.report`: cache the report, then resolve `{ result: { ok: true, report } }`; a rejection resolves the `internal` result with its logged cause; in every case the map entry is deleted when `outcome` settles. When the options carry `selfOrigins`, the audit's dependencies get them appended, and its fetch is `(url, o) => fetch(url, { ...o, selfOrigins })`. `audit()` keeps the fix wave's order (join an audit in flight, read the cache, join again) on top of `start`. `catalogs` is `overrides.catalogs ?? createCatalogCache(runtimeStore('reports'))`: samples live in the store that holds the reports, never in the counters' store (the fix wave split the two). `limiter` and `gate` take their overrides the same way. The process-wide stores are shared by every runtime of a test file, so a test that counts scans or expects a cache miss passes its own `cache`, `catalogs`, `limiter` and `gate`, each over a `memoryStore({ now })` of its own; add one test that two runtimes built that way share neither a report nor a counter.
- [ ] **Step 12: Run** the file again. Expected: PASS.

- [ ] **Step 13: Write `lib/server/admission.test.ts`, then `admission.ts`.**

`callerFrom(new Headers(h), requestUrl?)`:

| Headers and URL | Expected |
|---|---|
| `x-forwarded-for: 203.0.113.7, 10.0.0.1` | `ip: '203.0.113.7'` |
| only `x-real-ip: 203.0.113.8` | `ip: '203.0.113.8'` |
| neither | `ip: 'unknown'` |
| `host: Botside.example:3100` | `host: 'botside.example'` |
| `x-forwarded-host: preview.example` and `host: internal:3000` | `host: 'preview.example'` |
| any headers, `requestUrl: 'https://b.example/api/audit'` | `host: 'b.example'` |
| no host header, no URL | `host: null` |
| `sec-purpose: prefetch;prerender`, or `purpose: prefetch` | `prefetch: true` |
| no `user-agent` | `userAgent: ''` |

`next start` sets `x-forwarded-host` itself, to the `Host` value with its port (fact V21), so on a page the `x-forwarded-host` row is the one that applies; a route handler passes `request.url`, which wins. `isCrossSite` is `true` for `fetchSite` `cross-site` and `same-site`, `false` for `same-origin`, `none` and `null`. `isOwnNavigation` is `true` only for `fetchSite: 'same-origin'`, `fetchMode: 'navigate'`, `prefetch: false` (test the seven other combinations of those three, and `fetchSite: null`). `ownOrigins(caller, env)` is `selfOrigins(env)` followed by `https://<caller.host>` when the host is not null.

`resolveTarget(raw, caller, env)` with `env = { BOTSIDE_SITE_URL: 'https://botside.example', VERCEL_URL: 'botside-abc.vercel.app', VERCEL_BRANCH_URL: 'botside-git-x.vercel.app' }`, checked in this order (it is the order of `POST /api/audit` today):

| Input | Expected |
|---|---|
| `''`, `'not a url'` | `invalid-url`, with the policy's reason |
| `http://127.0.0.1/`, `https://example.com:8443/` | `blocked-url` |
| `https://botside.example/report?url=x`, `https://botside.example/api/audit`, `https://botside-abc.vercel.app/report`, `https://botside-git-x.vercel.app/api/x` | `self-scan`, reason `own-pages` |
| `https://preview.example/api/audit` from a caller whose `host` is `preview.example` | `self-scan`, reason `own-pages` |
| `https://botside.example/` and `https://botside.example/bot` | `ok` (Botside may audit its other pages) |
| `https://tidewater.example/` from a caller whose user agent contains `BotsideBot` | `self-scan`, reason `own-bot` |
| `Tidewater.example/?utm_source=x#top` | `ok`, `url: 'https://tidewater.example/'`, `parsed.hostname: 'tidewater.example'` |

`takeSlot(runtime, caller, hostname)` with `createRateLimiter(memoryStore({ now }), now)` on a fake clock and `createConcurrencyGate(2)`:
  - a full gate → `busy` with `BUSY_RETRY_AFTER_SECONDS`, and `limiter.hit` was not called (a refused scan uses no budget);
  - the 11th call for one `ip` (ten sites) → `rate-limited`, `scope: 'client'`, `0 < retryAfterSeconds <= 600`, and the site counter was not hit by that call;
  - the 7th call for one host (seven addresses) → `rate-limited`, `scope: 'site'`;
  - an admitted call returns `release`; after it the gate has room again; a second `release()` changes nothing;
  - a gate that is not full at the first look but refuses `tryEnter()` → `busy`;
  - the keys are `ip:<caller.ip>` and `host:<hostname>`, as the API route uses them today, and both objects are reached through the `runtime` argument at call time (a `vi.spyOn(runtime.limiter, 'hit')` set after import is honoured).

`rescanWaitSeconds('2026-12-06T10:00:00.000Z', now)`: `60` at 10:00:00, `30` at 10:00:30, `1` at 10:00:59.5, `0` at 10:01:00 and later, `60` for a `now` before the scan, `0` for `'not a date'`.

- [ ] **Step 14: Write `lib/server/scan.test.ts`, then `scan.ts`.** `decideScan` applies the first row that fits:

| # | Condition | Decision |
|---|---|---|
| 1 | `resolveTarget` refuses | `refused` with that refusal |
| 2 | a report is cached, and the request is not (`rescan` and an own navigation) | `report`, `rescanWaitSeconds: null` |
| 3 | a report is cached, `rescan`, own navigation, and `rescanWaitSeconds(report.fetchedAt, now()) > 0` | `report` with that number |
| 4 | not an own navigation | `ask` with the normalised URL |
| 5 | an audit of the URL is in flight | `scanning` with it (no limit is counted, no slot is taken) |
| 6 | `takeSlot` refuses | `refused` |
| 7 | otherwise | `runtime.start(url, { selfOrigins: ownOrigins(caller, env) })`; on `ok`, release the slot when `audit.outcome` settles and decide `scanning`; on an error, release the slot at once and decide `refused` (`self-scan` as `own-pages`, anything else as `internal`) |

A throw anywhere is logged with `logFailure('scan-failed', error)` and decided as `refused` with `{ code: 'internal' }`. Tests, each with a runtime of its own from `createRuntime(env, { fetch, cache, catalogs, limiter, gate, now })` (the fixture fetch; every store a `memoryStore({ now })` on one fake clock, which the limiter and the audits share), and a helper `navigation()` that returns an own-navigation caller with its own `ip`:
  - **Review Focus 1.** For each of these callers and an uncached URL the decision is `ask`, the fetch was never called and `limiter.hit` was never called: no Fetch Metadata at all; `fetchSite: 'none'`; `'cross-site'`; `'same-site'`; `same-origin` with `fetchMode: 'cors'`; `same-origin` with `fetchMode: 'no-cors'`; `same-origin` and `navigate` with `prefetch: true`.
  - An own navigation → `scanning`; after `await audit.outcome`, `peek` returns the report and the gate has all its places again.
  - After that, every caller above gets `report` with `rescanWaitSeconds: null` and no fetch. Asking with other spellings of the URL (`HTTPS://Tidewater.example/#x`, a `utm_source` parameter) is the same cache hit.
  - Cooldown: `rescan: true` from an own navigation 30 s after `fetchedAt` → `report` with `rescanWaitSeconds: 30` and no fetch; at 60 s → `scanning`, and the report cached afterwards has a later `fetchedAt`. `rescan: true` from a caller that is not an own navigation → `report`, `rescanWaitSeconds: null`, no fetch.
  - **Review Focus 5.** Two own navigations for one URL at once → both `scanning` with the same audit; `limiter.hit` ran once per key and one gate place was taken. Eleven own navigations from one address for eleven sites → the eleventh is `refused`, `rate-limited`, `client`. A full gate → `refused`, `busy`, and no limiter hit.
  - Row 1 wins over the cache: a `BotsideBot` user agent gets `refused` (`own-bot`) even when the report is cached; a URL on the caller's own host under `/report` gets `own-pages`.
  - A runtime whose `peek` rejects → `refused`, `internal`, and one logged line.

- [ ] **Step 15: Put `POST /api/audit` on the shared admission.** In `app/api/audit/route.ts` replace the inline checks with `callerFrom(request.headers, request.url)`, `isCrossSite`, `resolveTarget`, `runtime.peek`, `takeSlot` and `runtime.audit(target.url, { selfOrigins: ownOrigins(caller) })`, releasing the slot in `finally` as today. Map refusals to the responses the route gives today: same statuses, same `code` values (`own-bot` is still `self-scan`), same sentences, same `Retry-After`. Self-origins are now the environment's and the request's in one list (the deferred alignment). `app/api/audit/route.test.ts` and `test/e2e/api-audit.spec.ts` pass with no assertion changed; if one fails, the refactor changed behaviour: fix the refactor.

- [ ] **Step 16: Record the rulings.** Append a `## Milestone 3, Task 1` section to `docs/decisions.md`, one line per ruling: the two pinned dependencies and why Shiki is a runtime dependency; `BOTSIDE_PORT_OFFSET`; the build inside Playwright's web server command; self-origins come from the environment (`VERCEL_URL` and `VERCEL_BRANCH_URL` included) and from each request's host, per call, so the shared fetch needs no mutable state; the page-scan trigger is `Sec-Fetch-Site: same-origin` and `Sec-Fetch-Mode: navigate` (stricter than the spec's wording, so that a router prefetch or a same-origin `fetch` cannot start a scan), and a reload repeats the Fetch Metadata the page was first loaded with, so reloading a report that was reached through Botside's own form or links counts as the user's navigation, while reloading a typed, bookmarked or shared address does not (fact V4); the re-scan cooldown is measured from the cached report's `fetchedAt`, with no extra state; a joined audit takes no slot and counts against no limit; `BOTSIDE_REPO_URL`. Start a `### Calibration list (Milestone 3)` with: the two Vercel variable names; whether Safari and Firefox send the same Fetch Metadata as fact V4 says for Chromium.

- [ ] **Step 17: Verify.** `pnpm lint && pnpm typecheck && pnpm test`, then `npx prettier --check .`, then `pnpm test:e2e` (the two Milestone 1 specs; it now builds first). Expected: all pass, output free of warnings. Then once more with `BOTSIDE_PORT_OFFSET=200 pnpm test:e2e > "<your scratch folder>/e2e-200.log" 2>&1`: it passes on the shifted ports.

- [ ] **Step 18: Commit** `feat: live audits, shared admission and the scan decision` (the dependency and tooling changes may be their own commit, `chore: add Shiki and axe, and shift e2e ports by an offset`).

---

### Task 2: UI contracts: pages, view types, labels, highlighting and test helpers

**Files:**
- Create: `lib/pages.ts`, `lib/design/tokens.ts`, `lib/data/policy-facts.ts`, `lib/report/view-types.ts`, `lib/report/labels.ts`, `lib/report/params.ts`, `lib/report/instructions.ts`, `lib/highlight.ts`, `lib/fixes/generic-context.ts`, `lib/server/catalog.ts` (two stubs), `test/helpers/render.tsx`, `test/helpers/source-strings.ts`, `test/helpers/report-view.ts`, `test/helpers/fixture-reports.ts`, `test/helpers/repo.ts`, `test/helpers/ui-rules.test.ts`
- Modify: `app/page.tsx` (one line: the placeholder page exports `ensureStatic`, Step 12); `lib/audit/golden.test.ts`, `lib/report/build-report.test.ts`, `lib/fixes/kit.test.ts` and `lib/report/exports.test.ts` (Step 11: each drops its own copy of `reportOf`); `docs/decisions.md`
- Test: `lib/pages.test.ts`, `lib/design/tokens.test.ts`, `lib/data/policy-facts.test.ts`, `lib/report/labels.test.ts`, `lib/report/params.test.ts`, `lib/report/instructions.test.ts`, `lib/highlight.test.ts`, `lib/fixes/generic-context.test.ts`, `test/helpers/render.test.ts`, `test/helpers/source-strings.test.ts`, `test/helpers/report-view.test.ts`

**Interfaces:**
- Consumes: Task 1; Milestone 2 (`FIXES`, `generateFix`, `PLACEHOLDER_ORIGIN`, `safeOrigin`, `platformName`, `CatalogGapId`, `FieldState`, `CATALOG`, `HOSTILE`, `HOSTILE_MARKERS`; `FIX_MATRIX` from `test/helpers/fix-contract.ts`); `SOURCES`; `checkUrl`.
- Produces: everything below, verbatim.

- [ ] **Step 1: Write `lib/report/view-types.ts`** (types only; everything is JSON-serialisable, because a view crosses a `'use cache'` boundary on static pages).

```ts
import type { CatalogGapId, CheckId, FetchId, FixId, Platform, SourceId } from '../ids';
import type { Detail, EvidenceLevel, FactState, FieldState, Snippet, Status } from '../types';

export type SnippetLang = Snippet['lang'];
export type Inline = { kind: 'text'; text: string } | { kind: 'code'; text: string };
/** `html` is made by lib/highlight.ts and by nothing else (U2). */
export interface HighlightedCode { lang: SnippetLang; code: string; html: string }
export interface SourceView { id: SourceId; title: string; publisher: string; url: string; searchLevel: boolean }
export interface PlatformTab { platform: Platform; label: string; href: string; current: boolean; detected: boolean }
export type SnippetView =
  | { kind: 'code'; platform: Platform; filename: string | null; code: HighlightedCode; caveats: string[] }
  | { kind: 'instructions'; platform: Platform; steps: Inline[][]; blocks: HighlightedCode[]; caveats: string[] };
export interface FixView {
  id: FixId; anchor: string;                 // 'fix-product-jsonld'
  title: string; effort: string; role: string; why: string;
  platformName: string;                      // the platform whose version is shown
  snippet: SnippetView | null;               // null: this fix has no version for that platform
  tabs: PlatformTab[];                       // the platforms this fix has a version for
}
export interface CheckView {
  id: CheckId; anchor: string;               // 'check-reach-fetch'
  title: string; status: Status; statusLabel: string;
  evidence: { level: EvidenceLevel; label: string; scope: string };
  weightNote: string;
  summary: string; details: Detail[];
  appliesTo: string | null;                  // 'Checked on the sampled product page.' or null
  sources: SourceView[];
  docsHref: string;                          // /checks/<id>
  managedNote: string | null;                // the platform's note when it handles this (lib/data/platform-managed.ts)
  fixes: FixView[];                          // printed under this check
  fixRefs: { title: string; anchor: string }[]; // offered here, printed under an earlier check
}
export interface FetchRowView {
  id: FetchId; label: string; state: 'pending' | 'done' | 'failed' | 'skipped';
  url: string | null; outcome: string; time: string | null; size: string | null;
}
export type ScoreView =
  | { assessable: true; score: number; reach: number | null; read: number | null; capNote: string | null; assessed: number; total: number }
  | { assessable: false; reason: string; assessed: number; total: number };
export interface ReportView {
  mode: 'live' | 'sample';
  url: string; href: string | null; host: string; scannedAt: string; region: string | null;
  platform: { detected: Platform; detectedName: string; confidence: string; signals: string[]; shown: Platform; shownName: string; overridden: boolean };
  tabs: PlatformTab[];
  samplePage: { url: string; href: string | null } | null;
  score: ScoreView;
  botView: { excerpt: string; truncated: boolean; wordCount: number; size: string; facts: { label: string; state: FactState; stateLabel: string }[] };
  fixList: CheckView[]; google: CheckView[]; handled: CheckView[]; optional: CheckView[];
  passed: CheckView[]; notAssessed: CheckView[]; notApplicable: CheckView[];
  googleVerdict: { state: 'eligible' | 'not-eligible' | 'not-assessed' | 'not-applicable'; label: string; missingRequired: string[]; missingRecommended: string[] }; // display labels (propertyLabel), not the engine's names
  fetches: FetchRowView[];
  actions: {
    rescan: { url: string; platform: Platform | null } | null;   // null on a sample
    rescanWait: string | null;                                   // 'You can re-scan in 30 seconds.'
    markdownHref: string | null;                                 // /api/export?…; null on a sample
    email: { subject: string; body: string } | null;             // null on a sample
  };
  hire: { url: string; name: string };
}
export type CatalogNotice = 'rate-limited' | 'busy' | 'no-report' | 'not-shopify';
export type CatalogSortKey = 'gaps' | 'title' | 'words' | 'images';
export interface CatalogRowView {
  handle: string; title: string; href: string | null;
  words: string; images: string; variants: string;               // a number as text, or 'not read'
  sku: FieldState; vendor: FieldState; productType: FieldState; barcode: FieldState;
  gaps: { id: CatalogGapId; label: string }[]; unknown: { id: CatalogGapId; label: string }[];
}
export type CatalogView =
  | { kind: 'none' }                                             // not a Shopify report: no section
  | { kind: 'offer'; url: string; platform: Platform | null }    // the form that asks for a sample
  | { kind: 'sample'; summary: string; sampledAt: string; rows: CatalogRowView[]; atLimit: boolean; csvHref: string | null;
      sort: { key: CatalogSortKey; hrefs: Record<CatalogSortKey, string> } | null }
  | { kind: 'unavailable'; summary: string }                     // the sample ran and could not read the data
  | { kind: 'refused'; message: string; url: string; platform: Platform | null };
```

- [ ] **Step 2: Write `lib/pages.ts` and its test.**

```ts
export const PAGES = {
  home:        { path: '/',                      title: 'Botside: see your site from the bot side', description: 'Paste a URL. Botside fetches the page the way an AI crawler that runs no JavaScript does, shows what it receives, and gives you fix code for your platform.' },
  report:      { path: '/report',                title: 'AI-readiness report', description: 'What an AI crawler that runs no JavaScript receives from a page, with evidence-rated checks and fix code.' },
  methodology: { path: '/methodology',           title: 'Methodology', description: 'How Botside fetches a page, what each evidence stamp means, how the score is calculated and what the method cannot see.' },
  tools:       { path: '/tools',                 title: 'Tools', description: 'Two generators from the Botside fix kit: a robots.txt for AI crawlers and Product structured data, for five platforms.' },
  toolRobots:  { path: '/tools/ai-robots-txt',   title: 'robots.txt for AI crawlers', description: 'Generate robots.txt rules that let AI search crawlers in, with an optional opt-out from AI training, for Shopify, WordPress, Webflow, Next.js or plain HTML.' },
  toolProduct: { path: '/tools/product-json-ld', title: 'Product JSON-LD', description: 'Generate Product structured data with the properties Google requires and recommends for merchant listings, for your platform.' },
  about:       { path: '/about',                 title: 'About', description: 'Why Botside exists, who builds it and how it is built.' },
  bot:         { path: '/bot',                   title: 'BotsideBot', description: 'What BotsideBot is, what it fetches, the limits it keeps and how to block it.' },
  privacy:     { path: '/privacy',               title: 'Privacy', description: 'What Botside fetches, what it caches and for how long, and what it does with addresses.' },
  styleguide:  { path: '/styleguide',            title: 'Style guide', description: 'Every Botside interface part in every state.' },
} as const;
export type PageId = keyof typeof PAGES;
export const HEADER_NAV: readonly PageId[] = ['methodology', 'tools', 'about'];
export const FOOTER_NAV: readonly PageId[] = ['methodology', 'tools', 'bot', 'privacy', 'about'];
export const SAMPLE_SLUGS = ['shopify-store', 'webflow-site', 'wordpress-store'] as const;
export type SampleSlug = (typeof SAMPLE_SLUGS)[number];
export function checkPath(id: CheckId): string;                              // '/checks/reach.fetch'
export function samplePath(slug: SampleSlug, platform?: Platform | null): string; // '/report/sample/shopify-store[/wordpress]'
export function reportPath(url: string, options?: { platform?: Platform | null; rescan?: boolean; catalog?: CatalogNotice | null; sort?: CatalogSortKey | null; hash?: string }): string;
export function exportPath(url: string, platform?: Platform | null): string; // '/api/export?url=…[&platform=…]'
export function catalogCsvPath(url: string): string;                         // '/api/catalog?url=…'
export function indexablePaths(): string[];                                  // every PAGES path except report and styleguide, the 18 check pages, the 3 sample reports
export function safeHref(url: string | null): string | null;                 // the URL when checkUrl accepts it, else null
```

Tests: `reportPath('https://a.example/p?x=1&y=2')` is `/report?url=https%3A%2F%2Fa.example%2Fp%3Fx%3D1%26y%3D2`; with `{ platform: 'webflow', rescan: true, catalog: 'busy', sort: 'title', hash: 'fix-sitemap' }` it ends `&platform=webflow&rescan=1&catalog=busy&sort=title#fix-sitemap`; a `null` platform, notice or sort adds nothing. `indexablePaths()` has 8 + 18 + 3 = 29 entries, all different, none starting with `/report?` or `/api/`. Every title is at most 60 characters and every description between 50 and 200. `safeHref` returns `null` for `javascript:alert(1)`, `data:text/html,x`, `HOSTILE`, `http://127.0.0.1/` and `null`, and the normalised URL for `https://a.example/x`.

- [ ] **Step 3: Write `lib/design/tokens.ts` and its test.** `TOKENS` is the "Tokens" table of "Design language" as a `Record` (keys as in the table, values lower-case hex). `contrastRatio(foreground: string, background: string): number` is the WCAG 2 formula. `CONTRAST_PAIRS: readonly [keyof typeof TOKENS, keyof typeof TOKENS, number][]` holds every pair listed under the table with its minimum (4.5, or 3 for `rule-strong` on `paper`). Test: `contrastRatio('#000000', '#ffffff')` is 21 and of a colour with itself 1; every pair meets its minimum; `contrastRatio(TOKENS['ink-3'], TOKENS['paper-3'])` is below 4.5 (so nobody adds that pair by mistake).

- [ ] **Step 4: Write `lib/data/policy-facts.ts` and its test.** One object that turns configuration into the numbers copy may show (U10): `POLICY = { maxRequests, requestTimeoutSeconds, totalBudgetSeconds, maxRedirects, maxHtmlMegabytes, maxAuxKilobytes, botViewChars, cacheHours, shortCacheMinutes, windowMinutes, scansPerClient, scansPerSite, concurrentScans, rescanCooldownSeconds, catalogProducts, catalogDetails, catalogRequests, thinTextWords, shellWords, redirectsOk, criticalCap, coverageFloorPercent, weights, botToken }`, each computed from `LIMITS`, `CACHE`, `RATE`, `CATALOG`, `THRESHOLDS`, `WEIGHT_VALUES` and `BOT_TOKEN`. Test: every numeric value is a positive integer; `cacheHours * 3600 === CACHE.reportTtlSeconds`; `shortCacheMinutes * 60 === CACHE.shortTtlSeconds`; `windowMinutes * 60_000 === RATE.windowMs`.

- [ ] **Step 5: Write `lib/report/labels.ts` and its test.** Constants, verbatim:

| Export | Values |
|---|---|
| `STATUS_LABELS` | pass `Pass` · warn `Warning` · fail `Fail` · info `Info` · na `Not applicable` · unknown `Unknown` |
| `EVIDENCE_LABELS` | `REQUIRED` · `STRONG` · `EMERGING` · `UNPROVEN` |
| `EVIDENCE_MEANINGS` (`{ meaning, scoreEffect }`) | required: `A documented rule of the system that consumes it, such as Google merchant listings or the robots standard.` / `Scored` · strong: `The mechanism is directly observable: a blocked bot cannot read, and a crawler that runs no JavaScript cannot see content that JavaScript renders.` / `Scored` · emerging: `A real specification with early adoption and low cost. Its payoff cannot be measured yet.` / `Scored at low weight, or informational` · unproven: `Widely recommended, but studies show no measurable effect.` / `Never scored` |
| `FACT_STATE_LABELS` | found `found` · jsonld-only `only in structured data` · missing `missing` · unknown `could not be read` |
| `FIELD_STATE_LABELS` | present `ok` · missing `missing` · unknown `not read` |
| `FETCH_LABELS` | robots `robots.txt` · page `The page` · sitemap `Sitemap` · llms `llms.txt` · agentsMd `agents.md` · ucp `UCP profile` · markdown `Markdown version` · productsJson `Product list` · productPage `Sampled product page` |
| `FETCH_FAILURE_LABELS` | invalid-url `not a valid address` · blocked-url `refused: not a public web address` · self-scan `refused: leads back to Botside` · dns `host not found` · blocked-address `refused: not a public address` · timeout `timed out` · too-many-redirects `too many redirects` · tls `TLS error` · network `network error` · bad-content-type `not read: unsupported file type` · budget-exceeded `skipped: the scan ran out of budget` · robots-disallowed `not fetched: robots.txt disallows it` |
| `EFFORT_LABELS` | minutes `A few minutes` · hour `About an hour` · half-day `About half a day` |
| `ROLE_LABELS` | owner `For the site owner` · developer `For a developer` · content `For whoever writes the content` |
| `GROUP_LABELS` | reach `Reach` · read `Read` · google `Google eligibility` · agents `Agent protocols` |
| `GAP_LABELS` | thin-description `thin description` · single-image `fewer than two images` · missing-sku `a variant without a SKU` · missing-vendor `no vendor` · missing-product-type `no product type` · missing-barcode `a variant without a barcode` |
| `CONFIDENCE_LABELS` | high `high confidence` · medium `medium confidence` · low `low confidence` |
| `CATALOG_NOTICES` | rate-limited `Too many scans from your address or of this site. Try the product data sample again in a few minutes.` · busy `Botside is running as many scans as it can. Try again in a few seconds.` · no-report `Scan the store first: the product data sample belongs to a report.` · not-shopify `The product data sample reads a Shopify store's public product data. This report is not for a Shopify store.` |
| `PRODUCT_PROPERTY_LABELS` (`Record<string, string>`: the names the two merchant-listing checks put into `fixContext.product`) | `Product` `Product structured data` · `name` `Name` · `image` `Image` · `offers.price` `Price above zero` · `offers.priceCurrency` `Currency` · `single Offer` `A single offer, not a price range` · `availability` `Availability` · `brand` `Brand` · `identifier` `GTIN, MPN or SKU` · `description` `Description` · `rating` `Ratings or reviews` · `shippingDetails` `Shipping details` · `hasMerchantReturnPolicy` `Return policy` |

Functions:

```ts
export function weightNote(group: Group, weight: Weight): string;
// google → 'Reported in the Google panel, outside the score.'; agents, or weight none → 'Informational: never scored.'; else `Counts toward the score (${weight} weight).`
export function refusalMessage(refusal: Refusal): string;
// invalid-url → `That is not an address Botside can fetch (${reason}).`
// blocked-url → `Botside only fetches public http and https addresses on their default ports (${reason}).`
// self-scan/own-pages → 'Botside does not audit its own report pages or API.'; own-bot → 'A request from BotsideBot cannot start an audit.'
// rate-limited/client → `Too many scans from your address. Try again in about ${waitText(s)}.`
// rate-limited/site → `This site has been scanned several times in the last ${POLICY.windowMinutes} minutes. Try again in about ${waitText(s)}.`
// busy → 'Botside is running as many scans as it can. Try again in a few seconds.'; internal → 'The scan could not be completed.'
export function waitText(seconds: number): string;      // '45 seconds', '1 minute', '7 minutes' (minutes rounded up)
export function formatScannedAt(iso: string): string;   // '2026-12-06 10:00 UTC'; 'an unknown time' for a string that is not a date
export function formatBytes(bytes: number): string;     // '0 B', '512 B', '61.2 KB', '2.0 MB'
export function formatMs(ms: number): string;           // '12 ms', '1.5 s'
export function anchorFor(kind: 'check' | 'fix', id: string): string; // 'check-reach-fetch', 'fix-product-jsonld'
export function propertyLabel(name: string): string;    // PRODUCT_PROPERTY_LABELS[name]; a name the table does not hold comes back as itself, cut with clip(name, 60)
```

Test each function with the examples in its comment, `waitText(59)`, `waitText(60)`, `waitText(61)` (`2 minutes`), `formatBytes(1024 * 1024 * 2)`, and that every label object has a non-empty entry for every member of its union (`CHECK`-style exhaustiveness through a `Record` type). `propertyLabel('offers.price')` is `Price above zero`, `propertyLabel('__proto__')` and `propertyLabel('toString')` come back as themselves (read the table with `Object.hasOwn`), and `propertyLabel(HOSTILE)` is the start of `HOSTILE`, at most 60 characters. No label contains a word of the S8 list or a first-person word.

- [ ] **Step 6: Write `lib/report/params.ts` and its test.**

```ts
export type RawParams = Record<string, string | string[] | undefined>;
export interface ReportParams { url: string | null; platform: Platform | null; rescan: boolean; catalogNotice: CatalogNotice | null; sort: CatalogSortKey }
export function firstValue(raw: RawParams, key: string): string | null; // the first value, trimmed; null when absent or empty
export function asPlatform(value: string | null): Platform | null;
export function readReportParams(raw: RawParams): ReportParams;
```

Tests: `{ url: ' example.com ' }` → `url: 'example.com'`; `{ url: ['a.example', 'b.example'] }` → the first; a missing or empty `url` → `null`; `platform: 'Shopify'`, `'evil'`, `'__proto__'` → `null`, `'webflow'` → `'webflow'`; `rescan` is `true` only for the value `'1'`; `catalog: 'busy'` → `'busy'`, `catalog: '1'` or `'<script>'` → `null`; `sort` falls back to `'gaps'`.

- [ ] **Step 7: Write `lib/report/instructions.ts` and its test.**

```ts
export interface ParsedInstructions { steps: Inline[][]; blocks: { lang: SnippetLang; code: string }[] }
export function parseInstructions(markdown: string): ParsedInstructions; // never throws
```

It reads what `instructions()` in `lib/fixes/instructions.ts` writes and `assertInstructions` in `test/helpers/snippet-parsers.ts` checks: lines `1. …`, `2. …` are steps, a line indented by three spaces continues the step before it, a backtick span inside a step is `{ kind: 'code' }`, and fenced blocks after the list become `blocks` (the fence's info string is the language, and an unknown one reads as `txt`; a fence closes at the next line that holds only backticks, at least as many as opened it). Anything else outside a fence becomes one more plain-text step, so no text is ever dropped. Tests: `'1. Open `robots.txt`.\n2. Save it.\n'` gives two steps, the first `[text 'Open ', code 'robots.txt', text '.']`; a continuation line joins its step with one space; a four-backtick fence that holds three backticks keeps them; `HOSTILE` as input gives one text step equal to `HOSTILE` (after white space collapses). **Against the real kit:** for every fix of `FIXES` and every platform, with `genericFixContext(platform)`: each `instructions` snippet parses into 2 to 7 steps, no text part holds a backtick, `**`, `__` or `](`, every block's language is a `Snippet` language, and the words of all parts and blocks together are the words of the Markdown. If this finds emphasis or links in real instructions, add the smallest `Inline` kind that renders them as text, and report it.

- [ ] **Step 8: Write `lib/highlight.ts` and its test.**

```ts
/** Botside-generated code as HTML: one `<pre class="shiki botside">`. The only maker of HTML strings (U2). Reads the clock (V8): call it inside 'use cache' or after connection() (U5). Never throws. */
export function highlight(code: string, lang: SnippetLang): Promise<string>;
```

One shared highlighter, made on first use with `createHighlighterCore({ themes: [createCssVariablesTheme({ name: 'botside', variablePrefix: '--shiki-', fontStyle: true })], langs: [import('shiki/langs/liquid.mjs'), import('shiki/langs/php.mjs'), import('shiki/langs/json.mjs'), import('shiki/langs/html.mjs'), import('shiki/langs/tsx.mjs')], engine: createJavaScriptRegexEngine() })`. `txt` and `md` use Shiki's built-in `text` language. If Shiki throws, return `<pre class="shiki botside" tabindex="0"><code>` + the code with `&`, `<`, `>`, `"` and `'` escaped + `</code></pre>`. Tests:
  - `highlight('{{ product.title | json }}\n', 'liquid')` starts with `<pre class="shiki botside"`, contains `var(--shiki-token-`, and its text content is the code.
  - **Review Focus 3.** For each of the seven languages, `highlight(HOSTILE, lang)` parsed with cheerio has no `script` element; only `pre`, `code` and `span` elements; only the attributes `class`, `style` and `tabindex`; every `style` value is a list of `color`, `background-color`, `font-style`, `font-weight` or `text-decoration` declarations with no `<`, `>`, `"` or `url(`; and its text content equals `HOSTILE`.
  - The 8,000-character upper bound of a snippet (a Liquid template repeated to that length) highlights in under 2 seconds.
  - With `createHighlighterCore` mocked to reject, the fallback HTML comes back, its text is the code, and nothing throws.

- [ ] **Step 9: Write `lib/fixes/generic-context.ts` and its test.**

```ts
/** A FixContext for pages that show a fix without a scan: the tools and the check pages. It holds no scanned string. */
export function genericFixContext(platform: Platform, overrides?: Partial<FixContext>): FixContext;
```

Defaults: `origin: PLACEHOLDER_ORIGIN`, `host: 'your-site.example'`, `siteName: null`, `theme: null`, `siteType: 'store'`, `pageType: 'product'`, `woocommerce: platform === 'wordpress'`, `seoPlugin: null`, `sitemapUrl: null`, `robots: { hasFile: true, blockedSearch: [], blockedUser: [], blockedTraining: [], policiesBlocked: false }`, `indexability: { metaNoindex: false, headerNoindex: false }`, `product: { missingRequired: [], missingRecommended: [] }`, `metadata: { missing: [], inBodyOnly: [] }`, `reviews: { vendors: [] }`, `appShell: false`, `challengeVendor: null`. Test: for every fix id and platform, `generateFix(id, genericFixContext(platform)).snippets[platform]` exists exactly where `FIX_MATRIX[id][platform]` is not null, its `code` is not empty and holds neither `undefined` nor a `HOSTILE_MARKERS` entry; each call returns a fresh object; overrides replace top-level keys. **No finding without a scan (fact V22):** across all of those snippets no `code` line and no caveat matches `/Botside (saw|found|did not detect)|Your current /`. That is why `seoPlugin` is `null`, `woocommerce` is true on WordPress and every list is empty: a page without a scan must not say what Botside saw. A caller that overrides one of those fields owns the sentence it adds.

- [ ] **Step 10: Write the two stubs of `lib/server/catalog.ts`** (Task 12 fills them in; Task 9 calls the first).

```ts
/** What the report's product data section shows. Task 12 replaces this stub. */
export async function catalogViewFor(
  runtime: Runtime,
  input: { report: AuditReport; shown: Platform; platform: Platform | null; notice: CatalogNotice | null; sort: CatalogSortKey },
): Promise<CatalogView> { return { kind: 'none' }; }

export type CatalogOutcome =
  | { kind: 'redirect'; location: string }
  | { kind: 'problem'; status: 400 | 403; code: string; message: string };
/** Samples a store's product data for a cached report, then says where to send the browser. Task 12 replaces this stub. */
export async function runCatalog(
  runtime: Runtime,
  input: { rawUrl: string; platform: string | null; caller: Caller; env?: Record<string, string | undefined> },
): Promise<CatalogOutcome> { return { kind: 'problem', status: 400, code: 'invalid-request', message: 'The product data sample is not available yet.' }; }
```

- [ ] **Step 11: Write the test helpers.**

```ts
// test/helpers/render.tsx
export function renderHtml(node: ReactElement): CheerioAPI;  // renderToStaticMarkup, loaded as a fragment
export function inertProblems($: CheerioAPI): string[];      // [] when nothing in the markup can run or load anything
// test/helpers/source-strings.ts
export interface SourceString { text: string; line: number; kind: 'string' | 'template' | 'jsx-text' }
export function sourceFiles(dirs: readonly string[], extensions?: readonly string[]): string[]; // repo-relative, sorted; no *.test.* file
export function sourceStrings(file: string): SourceString[]; // string literals, template chunks and JSX text; never comments, never import specifiers
export function jsxAttribute(file: string, tag: string, attribute: string): string[]; // the source text of that attribute's value, once per <tag>
export function hasDirective(file: string, directive: string): boolean;
// test/helpers/report-view.ts
export function makeFixView(overrides?: Partial<FixView>): FixView;
export function makeCheckView(overrides?: Partial<CheckView>): CheckView;
export function makeReportView(overrides?: DeepPartial<ReportView>): ReportView;
export function hostileReportView(): ReportView;
export function makeCatalogView(kind: CatalogView['kind']): CatalogView;
// test/helpers/fixture-reports.ts
export interface FixtureReports {
  fetch: SafeFetch;                              // the real SafeFetch through the fixture server; callable from the first test on
  auditOf(slug: string): Promise<AuditResult>;   // the audit of the site's entry page through its public origin, run once per slug
  reportOf(slug: string): Promise<AuditReport>;  // its report; rejects with `<slug>: <code>` when the audit was refused
}
export function useFixtureReports(sites: readonly string[]): FixtureReports; // starts the fixture server in beforeAll, closes it in afterAll
// test/helpers/repo.ts
export const REPO_ROOT: string;                        // the repository root, from this file's own URL
export function repoPath(...parts: string[]): string;  // an absolute path inside the repository
```

  - `inertProblems` reports one line for each: a `script`, `iframe`, `object`, `embed`, `img`, `picture`, `video`, `audio`, `link`, `base`, `meta` or `style` element; an attribute whose name starts with `on`; an `href`, `src`, `action`, `formaction` or `srcdoc` that starts with `javascript:`, `data:` or `vbscript:` (after trimming, any case); a `style` attribute outside `[data-ui="code-block"]`. Test it with one positive case per line and with `renderHtml(createElement('p', null, HOSTILE))`, which has no problem and whose text is `HOSTILE`.
  - `sourceStrings` uses the TypeScript compiler API (`ts.createSourceFile`, walking `StringLiteral`, `NoSubstitutionTemplateLiteral`, `TemplateHead`, `TemplateMiddle`, `TemplateTail` and `JsxText`). Test it on a small inline source written to your scratch folder: a string in a comment is not returned, an import path is not returned, the two halves of `` `a ${x} b` `` are.
  - `makeReportView()` is a live Shopify product report: `fixList` with a failed check that prints a code fix (Liquid, with a file name, two caveats and five tabs) and a warned check that prints an instructions fix (three steps, one fenced block) and refers to the first fix through `fixRefs`; four `google` checks with a `not-eligible` verdict and two missing names in each list; one `handled` check with a `managedNote`; one `optional` check; three `passed`, one `notAssessed`, one `notApplicable`; a bot view with four facts, one in each state; seven fetch rows covering `done`, `failed` and `skipped`; every action set; an assessable score with a cap note. Code `html` values are `<pre class="shiki botside" tabindex="0"><code>` + the escaped code + `</code></pre>`. `hostileReportView()` is the same view with `HOSTILE` in every field a scanned site can reach: `url`, `host`, `platform.signals`, `samplePage.url`, `botView.excerpt`, every check's `summary`, `details` labels and values and `evidence.scope`, both `googleVerdict` lists, every fetch row's `url`, and (to prove the components, not the generators) every fix `title`, `why`, caveat, step text and code; its `href` fields are `null`. Tests: both views survive `JSON.parse(JSON.stringify(view))` unchanged; `JSON.stringify(hostileReportView())` holds `{{ 7*7 }}` at least 20 times.
  - `useFixtureReports(sites)` is the one copy of the helper that four test files each wrote for themselves (a Milestone 2 carry-forward): `reportOf` in `lib/audit/golden.test.ts` (with `auditOf`), `lib/report/build-report.test.ts`, `lib/fixes/kit.test.ts` and `lib/report/exports.test.ts`. It registers `beforeAll(startFixtureServer({ sites }))` and `afterAll(close)`, audits `publicOrigin + entryPath` of the manifest's site with `{ fetch, selfOrigins: ['https://botside.example'] }` (the value all four copies use), keeps one promise per slug, and throws `Unknown fixture site: <slug>` for a slug the manifest does not have. `fetch` is a stable function that forwards to the server's fetch, so a test file may hold it before `beforeAll` has run. Replace the four copies with it, in one commit that changes no assertion: `pnpm test lib/audit/golden.test.ts lib/report lib/fixes/kit.test.ts` passes as before. Tasks 4 and 10 use it too.
  - `repoPath` builds on `fileURLToPath(new URL('../..', import.meta.url))`. `sourceFiles` uses it, Task 3's CSS test uses it, and `lib/fixes/kit.test.ts` now reads `repoPath('fixtures/sites/tidewater/public/robots.txt')` in place of a path relative to the working directory (the other carry-forward for that file).

- [ ] **Step 12: Write `test/helpers/ui-rules.test.ts`**, the static guard of the Global Constraints. It scans `app/` and `components/` (`.ts`, `.tsx`), plus `lib/pages.ts`, `lib/report/labels.ts`, `lib/data/policy-facts.ts` and `lib/data/check-docs.ts` where they exist. Each rule is one `it`, and each failure names the file and line:

| Rule | It fails when |
|---|---|
| S8 | a string or JSX text holds a word of the banned list |
| U11 | a string or JSX text holds `we`, `We`, `our`, `Our`, `ours`, `us`, `we're`, `we've`, `we'll` as a word (not inside a word, and not after a hyphen, so `en-us` passes) |
| U10 | a string holds an absolute `http://` or `https://` URL that is not a `SOURCES` URL, not on a `.example` host and not one of `http://www.w3.org/2000/svg`, `https://schema.org`; `AUTHOR.hireUrl` is read from `lib/config.ts`, so its literal must not appear |
| U9 | a string holds an e-mail address whose domain is not `.example`, or the words `Daev` or `daveloper` |
| U6 | a file under `components/` or `app/` holds a hex colour (`#` and 3, 6 or 8 hex digits as a whole token), `rgb(`, `hsl(`, `gradient`, `backdrop-blur`, `drop-shadow`, a Tailwind `shadow-` class other than `shadow-none`, or a class of Tailwind's default palette (`bg-`, `text-`, `border-`, `outline-`, `ring-`, `fill-`, `stroke-` or `decoration-` followed by a palette name such as `gray`, `green`, `amber`, `red`, `blue` and a number); `app/opengraph-image.tsx` and `components/og/` are exempt from the colour rule only |
| U3 | a file has the `'use client'` directive and is not one of the three allowed files; or one of those three has an import whose source is neither `react` nor `next/link` |
| U2 | the text `dangerouslySetInnerHTML` appears in a file other than `components/ui/code-block.tsx` |
| U1 | a file imports `next/form`; or a `<Link>` has an `href` whose source text holds `/report?`, `reportPath(` or `reportHref(` |
| U4 | an `app/**/page.tsx` exports neither `ensureStatic = 'navigation'` nor `instant = false`; or one that is not `app/report/page.tsx`, `app/tools/ai-robots-txt/page.tsx` or `app/tools/product-json-ld/page.tsx` exports `instant`; or a file named `loading.tsx` exists under `app/` |
| U12 | a file uses `PageProps<` or `LayoutProps<` |

With only the Milestone 1 placeholder page present, U4 fails for `app/page.tsx`: add `export const ensureStatic = 'navigation';` to that placeholder in this task. Prove the test bites: temporarily add the word "boost" to the placeholder's text, see S8 fail with the file and line, and remove it.

- [ ] **Step 13: Record the rulings.** Append a `## Milestone 3, Task 2` section to `docs/decisions.md`, one line per ruling: a view is plain JSON, because it crosses a `'use cache'` boundary; `lib/highlight.ts` is the only maker of HTML strings; the product properties of the Google panel are shown by label, and a name without a label is shown as text; `genericFixContext` holds no finding, so that a page without a scan says nothing about what Botside saw (fact V22); the four copies of `reportOf` are one helper, and test files find repository files through `repoPath`; **`reportSections` keeps `toSorted`**: the Milestone 2 review asked for `[...x].sort` only if a client component calls it, and rule U3 (a client file imports from `react` and `next/link` only, enforced by `ui-rules.test.ts`) means none can. A later milestone that lets a client file import from `lib/` makes that change first.
- [ ] **Step 14: Verify.** `pnpm lint && pnpm typecheck && pnpm test`, then `npx prettier --check .`, then `pnpm build` (the placeholder page must build as `○ /`). Expected: all pass, output free of warnings.
- [ ] **Step 15: Commit** `feat: freeze the UI contracts: pages, view types, labels and highlighting` (the helper move may be its own commit, `test: share one fixture-report helper and one repository path`).

---

### Task 3 [P]: Design system: tokens, primitives, layout and the style guide

**Files:**
- Modify: `app/globals.css`, `app/layout.tsx`, `app/page.tsx` (the placeholder moves into the new shell and keeps `<h1>Botside</h1>`, so the smoke test still passes; Task 13 replaces it)
- Delete: `app/favicon.ico` (the scaffold's placeholder)
- Create: `app/icon.svg`, `app/not-found.tsx`, `app/error.tsx`, `app/_lib/metadata.ts`, `app/styleguide/page.tsx`, and in `components/ui/`: `stamp.tsx`, `status-pill.tsx`, `bot-panel.tsx`, `code-block.tsx`, `copy-button.tsx`, `print-button.tsx`, `platform-tabs.tsx`, `disclosure.tsx`, `snippet.tsx`, `source-list.tsx`, `cite.tsx`, `url-form.tsx`, `button.tsx`, `notice.tsx`, `fact-chip.tsx`, `page-shell.tsx`, `site-header.tsx`, `site-footer.tsx`
- Test: `components/ui/ui.test.tsx`, `app/_lib/metadata.test.ts`, `lib/design/css.test.ts`, `test/e2e/styleguide.spec.ts`

**Interfaces:**
- Consumes: Task 2 (`TOKENS`, view types, labels, `PAGES`, `HEADER_NAV`, `FOOTER_NAV`, `highlight`, `renderHtml`, `inertProblems`, `makeReportView`, `repoPath`), Task 1 (`AUTHOR`, `repoUrl`, `siteUrl`, e2e support), `SOURCES`.
- Produces (every component is a synchronous Server Component unless marked; the `data-ui` hooks are those of "Design language"):

```tsx
export function Stamp(props: { level: EvidenceLevel; scope?: string }): ReactElement;                 // stamp.tsx
export function StatusPill(props: { status: Status }): ReactElement;                                    // status-pill.tsx
export function BotPanel(props: { label: string; title: string; meta?: string[]; motion?: 'scan' | 'type'; children: ReactNode }): ReactElement; // bot-panel.tsx
export function CodeBlock(props: { code: HighlightedCode; filename?: string | null; label: string }): ReactElement; // code-block.tsx: the one HTML door
export function CopyButton(props: { label: string; text?: string; from?: string }): ReactElement;      // copy-button.tsx, 'use client'
export function PrintButton(props: { label: string }): ReactElement;                                    // print-button.tsx, 'use client'
export function PlatformTabs(props: { tabs: PlatformTab[]; label: string }): ReactElement | null;       // platform-tabs.tsx; null for fewer than two tabs
export function Disclosure(props: { summary: ReactNode; open?: boolean; children: ReactNode }): ReactElement; // disclosure.tsx
export function SnippetBlock(props: { snippet: SnippetView; label: string }): ReactElement;             // snippet.tsx
export function SourceList(props: { sources: SourceView[] }): ReactElement | null;                      // source-list.tsx
export function Cite(props: { ids: SourceId[] }): ReactElement;                                         // cite.tsx
export function UrlForm(props: { label?: string; submitLabel?: string; defaultValue?: string; hidden?: Record<string, string> }): ReactElement; // url-form.tsx
export function ButtonLink(props: { href: string; variant?: 'primary' | 'secondary'; children: ReactNode }): ReactElement; // button.tsx: a plain <a>
export function SubmitButton(props: { variant?: 'primary' | 'secondary'; children: ReactNode }): ReactElement;             // button.tsx
export function Notice(props: { tone?: 'info' | 'warn'; children: ReactNode }): ReactElement;           // notice.tsx
export function FactChip(props: { label: string; state: FactState; stateLabel: string }): ReactElement; // fact-chip.tsx
export function PageShell(props: { title: string; lede?: ReactNode; width?: 'text' | 'report' | 'wide'; children: ReactNode }): ReactElement; // page-shell.tsx: <main id="main"> with the page's h1
export function SiteHeader(): ReactElement;                                                             // site-header.tsx
export function SiteFooter(): ReactElement;                                                             // site-footer.tsx
// app/_lib/metadata.ts
export function pageMetadata(page: { title: string; description: string; path: string; index?: boolean }): Metadata;
```

- [ ] **Step 1: Read first.** `node_modules/next/dist/docs/app/getting-started/css.md` and `fonts.md`, `…/api-reference/file-conventions/error.md` and `not-found.md`, `…/functions/generate-metadata.md` (sections "metadataBase" and "Merging"), `…/file-conventions/route-segment-config/ensureStatic.md`, `…/file-conventions/metadata/app-icons.md`. Read "Design language" above twice.

- [ ] **Step 2: Write `lib/design/css.test.ts`** (it reads `repoPath('app/globals.css')` as text):
  - for every key of `TOKENS` the file declares `--color-<key>: <value>` once, with the same value, and declares no other `--color-` property that is not a key of `TOKENS`;
  - the only `@keyframes` names are `scanline` and `reveal`;
  - the file contains `@media print`, `details::details-content`, `@media (scripting: none)` and `@media (prefers-reduced-motion: no-preference)`;
  - it contains no `gradient(`, no `box-shadow`, no `blur(` and no `@import` other than `'tailwindcss'`.

- [ ] **Step 3: Write `app/globals.css`.** Start from this skeleton and fill in the component rules:

```css
@import 'tailwindcss';

@theme {
  --color-*: initial; /* no default palette: only the tokens below exist */
  --color-paper: #f6f4ee;
  /* …one line per key of TOKENS, in the table's order… */
}

@layer base {
  html { background: var(--color-paper); color: var(--color-ink); }
  :focus-visible { outline: 2px solid var(--color-ink); outline-offset: 2px; }
  [data-ui='bot-panel'] :focus-visible, [data-ui='code-block'] :focus-visible { outline-color: var(--color-signal); }
}

[data-ui='code-block'] {
  --shiki-foreground: var(--color-bot-fg);
  --shiki-background: transparent;
  --shiki-token-keyword: var(--color-signal);
  --shiki-token-string: var(--color-code-soft);
  --shiki-token-string-expression: var(--color-code-soft);
  --shiki-token-constant: var(--color-code-soft);
  --shiki-token-comment: var(--color-bot-dim);
  --shiki-token-punctuation: var(--color-code-punct);
  --shiki-token-function: var(--color-bot-fg);
  --shiki-token-parameter: var(--color-bot-fg);
  --shiki-token-link: var(--color-signal);
}

@media (prefers-reduced-motion: no-preference) {
  [data-ui='bot-panel'][data-motion='scan']::after { animation: scanline 2.4s linear 1 both; }
  [data-ui='bot-panel'][data-motion='type'] [data-part='body'] { animation: reveal 1.6s steps(12, end) 1 both; }
}
@keyframes scanline { from { transform: translateY(0); opacity: 1; } to { transform: translateY(var(--panel-height, 100%)); opacity: 0; } }
@keyframes reveal { from { clip-path: inset(0 0 100% 0); } to { clip-path: inset(0); } }

@media (scripting: none) { [data-ui='copy'], [data-ui='print'] { display: none; } }

@media print {
  /* hide: [data-ui='site-header'], the footer's nav, form, [data-ui='tabs'], [data-ui='report-actions'], [data-ui='copy'], [data-ui='print'] */
  /* bot panels and code blocks: white background, ink text, 1px ink border, no max-height; the Shiki variables all become ink */
  details::details-content { content-visibility: visible; }
  /* [data-ui='check'], [data-ui='code-block'] { break-inside: avoid; }   [data-ui='sources'] a::after { content: ' (' attr(href) ')'; } */
}
```

The `--color-*: initial` reset drops Tailwind's default palette (fact V19): a class such as `bg-blue-500` then produces nothing, and so do `bg-white` and `text-black`, so white in the print rules is plain CSS, not a utility. The fonts keep the variables `--font-sans` and `--font-mono` that `app/layout.tsx` already sets. The dashed, dotted and double borders of the stamps are `border-style` values, and the scanline is a pseudo-element: no shadow and no gradient is needed anywhere.

- [ ] **Step 4: Write `components/ui/ui.test.tsx`** with `renderHtml`:
  - `Stamp`: for each level, one `[data-ui="stamp"]` with that `data-level` and the label of `EVIDENCE_LABELS` as text; the scope is rendered when given and absent when not.
  - `StatusPill`: for each of the six statuses, the word of `STATUS_LABELS` is in the text and the glyph element has `aria-hidden="true"`.
  - `BotPanel`: a `section` with the `aria-label`, the title, each meta item, a body `[data-part="body"]` with `tabindex="0"`; `data-motion` is present only when the prop is.
  - `CodeBlock`: holds exactly one `pre.shiki` that came from the `html` prop unescaped; `data-lang`; the file name when given, else the language; one `[data-ui="copy"]` button with an accessible name. With `html` from `await highlight(HOSTILE, 'liquid')`, `inertProblems` is empty and the `pre`'s text is `HOSTILE`.
  - `PlatformTabs`: a `nav` with the `aria-label`, one link per tab with its `href`, exactly one `a[aria-current="true"]`, the word `detected` on the detected tab only; `null` for one tab.
  - `Disclosure`: a `details` with a `summary`; the `open` attribute follows the prop.
  - `SnippetBlock`: for a code snippet a `CodeBlock` and a caveat list with one item per caveat under the heading `Before you use this`; for instructions an `ol` with one `li` per step, code parts in `code` elements, one `CodeBlock` per block; `data-kind` and `data-platform` on the root; a snippet without caveats renders no caveat heading.
  - `SourceList`: one link per source with `rel="noopener"`; a `†` after a search-level source, and the footnote `† Known from a search summary of this page; it is being re-checked against the page itself.` once when any source has it; `null` for an empty list.
  - `Cite`: one link per id to `SOURCES[id].url`, with the publisher as its text and `aria-label` `Source: <publisher>, <title>`.
  - `UrlForm`: `form[method="get"][action="/report"]`; an `input[name="url"][type="text"][inputmode="url"][required]` tied to a `label` (a `type="url"` field would refuse `example.com`, which Botside accepts); one hidden input per `hidden` entry; a submit button.
  - `ButtonLink` renders an `a` with the `href`; an absolute `https:` one gets `rel="noopener"`.
  - Every primitive rendered with `HOSTILE` as each of its text props has no `inertProblems` and shows `HOSTILE` as text.
- [ ] **Step 5: Run** `pnpm test components/ui lib/design/css.test.ts`. Expected: FAIL.
- [ ] **Step 6: Implement the primitives.** Tailwind utilities for layout and spacing, the component rules of `globals.css` for what "Design language" fixes. `CopyButton` copies `text` with `navigator.clipboard.writeText`; with `from` it fetches that same-origin URL and copies the response text (use `navigator.clipboard.write` with a `ClipboardItem` whose value is the promise of a `text/plain` Blob, so the copy still counts as part of the click in browsers that require that, and fall back to `writeText` after the fetch). It shows `Copied` for two seconds in a `role="status"` element, and `Copy failed` if the clipboard refuses. `PrintButton` calls `window.print()`. Both import from `react` only (U3).
- [ ] **Step 7: Run.** Expected: PASS.

- [ ] **Step 8: `pageMetadata` and its test.** `pageMetadata({ title, description, path, index })` returns `{ title, description, alternates: { canonical: path }, openGraph: { title, description, url: path, siteName: 'Botside', type: 'website', images: [{ url: '/opengraph-image', width: 1200, height: 630, alt: 'Botside: see your site from the bot side' }] }, twitter: { card: 'summary_large_image', title, description, images: ['/opengraph-image'] } }`, plus `robots: { index: false, follow: false }` when `index === false` (fact V11: without the explicit `images` a page that sets `openGraph` loses the share image). The share image itself arrives in Task 11; until then the URL answers 404, which no test of this task reads.

- [ ] **Step 9: The shell.** `app/layout.tsx` keeps the two local fonts and `lang="en"`, and gains: `metadata` (`metadataBase: new URL(siteUrl())`, `title: { default: PAGES.home.title, template: '%s · Botside' }`, and the `description`, `openGraph` and `twitter` fields of `pageMetadata(PAGES.home)`, but not its `alternates`: a canonical link belongs to each page), a skip link `Skip to content` to `#main` as the first focusable element, `SiteHeader`, `{children}`, `SiteFooter`. `SiteHeader` (`data-ui="site-header"`): the wordmark `Botside` linking to `/`, and a `nav` labelled `Site` with the `HEADER_NAV` pages (`next/link`). `SiteFooter` (`data-ui="site-footer"`): a `nav` labelled `Footer` with the `FOOTER_NAV` pages; the line `Built by <AUTHOR.name>.` with a link `Hire the author` to `AUTHOR.hireUrl`; a link `Source code` only when `repoUrl()` is not null; the line `Open source under the MIT licence. No accounts, no cookies, no analytics.` `app/not-found.tsx`: `PageShell` titled `Page not found`, one sentence and links (`next/link`) to `/` and `/methodology`. `app/error.tsx` (`'use client'`, props `{ error, retry }`): the heading `Something went wrong`, one sentence, a button `Try again` that calls `retry()`, and a `next/link` to `/` (fact V25). It imports from `react` and `next/link` only (U3), so it writes its own elements with the primitives' class names instead of importing them. `app/icon.svg`: a 32 by 32 square, left half `paper`, right half `bot`, a `signal` dot on the right half. Give the placeholder `app/page.tsx` the `PageShell`.

- [ ] **Step 10: The style guide.** `app/styleguide/page.tsx` (`ensureStatic = 'navigation'`, `pageMetadata({ …PAGES.styleguide, index: false })`) shows every primitive in every state under its own `h2`: the four stamps with and without scope; the six pills; a bot panel without motion, one with `scan`, one with `type`; code blocks for `liquid`, `php`, `tsx` and `txt` with and without a file name; platform tabs with five tabs; an open and a closed disclosure; a code snippet and an instructions snippet through `SnippetBlock`; a source list with one search-level source; a paragraph with a `Cite`; the URL form; both button variants; both notices; the four fact chips; a copy button with `text` and the print button. The highlighted code comes from a function in the same file that starts with `'use cache'` and `cacheLife('max')` and calls `highlight` (U5, fact V8).

- [ ] **Step 11: Write `test/e2e/styleguide.spec.ts`.**
  - `the style guide has no axe violations`: open `/styleguide`, `expectNoAxeViolations(page)`; the response has `x-robots-tag: noindex`.
  - `only the bot panel moves, and nothing moves under reduced motion`: every entry of `document.getAnimations()` has a target inside `[data-ui="bot-panel"]`; after `page.emulateMedia({ reducedMotion: 'reduce' })` and a reload `document.getAnimations()` is empty.
  - `focus is visible on every kind of control`: focus a link, a button, a `summary`, the text field and a `pre.shiki` in turn; each has a computed `outline-style` other than `none` and an `outline-width` of at least `2px`.
  - `the copy button copies the code`: in a context with the `clipboard-read` and `clipboard-write` permissions, click the first code block's copy button; `navigator.clipboard.readText()` equals that block's `code`, and the button's status says `Copied`.
  - `without JavaScript the copy and print buttons are hidden and disclosures still open`: a context with `javaScriptEnabled: false`; `[data-ui="copy"]` and `[data-ui="print"]` are not visible; clicking a closed `summary` shows its content.
  - `print hides the chrome and prints code on white`: after `page.emulateMedia({ media: 'print' })` the site header, the tabs and the form are not visible, a closed disclosure's content is visible, and a code block's `pre` has the computed background `rgb(255, 255, 255)`.
  - `nothing overflows at 390 pixels`: at a 390 by 844 viewport `document.documentElement.scrollWidth` is at most `clientWidth`.
- [ ] **Step 12: Run** `pnpm test:e2e test/e2e/styleguide.spec.ts test/e2e/smoke.spec.ts > "<your scratch folder>/e2e.log" 2>&1`. Expected: PASS. Fix the component or the CSS for any axe finding; do not disable a rule.
- [ ] **Step 13: Show your work.** With a ten-line Playwright script in your scratch folder, save full-page screenshots of `/styleguide` at 390 and 1440 pixels wide (`deviceScaleFactor: 2`) into your scratch folder, look at them against "Design language" yourself, and name the two files in your report for the reviewer.
- [ ] **Step 14: Verify.** `pnpm lint && pnpm typecheck && pnpm test`, `npx prettier --check .`. Expected: all pass. The build at the top of Step 12's log lists `○ /styleguide` and `○ /`.
- [ ] **Step 15: Commit** `feat: design system with tokens, primitives, layout and a style guide`.

---

### Task 4 [P]: Copy pass: one voice, the four wording items and the fix-kit carry-forwards

**Files:**
- Modify (Steps 1 to 4): the strings of `lib/audit/checks/*.ts`, `lib/audit/facts.ts`, `lib/audit/score.ts`, `lib/audit/merchant-listing.ts` and any other non-test file the test of Step 1 names, with the tests beside them that quote those strings
- Modify (Step 5): `lib/fixes/organization-jsonld.ts`, `lib/fixes/agents-files.ts`, `lib/fixes/sitemap.ts`, `lib/fixes/robots-ai-rules.ts`, `lib/fixes/robots-unblock-policies.ts`, `lib/fixes/content-signals.ts`, `lib/fixes/vocabulary.ts`, `lib/fixes/escape.ts`, the tests beside them, `lib/report/to-markdown.test.ts`, and the files under `lib/fixes/__snapshots__/` that hold a changed sentence
- Create: `lib/audit/voice.test.ts`

**Interfaces:**
- Consumes: `sourceFiles`, `sourceStrings`, `useFixtureReports` (Task 2); `fixesForReport`; `unreachableSite`, `fetchProblem` (`lib/audit/facts.ts`).
- Produces: no signature changes. Two additions: `notRequested(s, id)` in `lib/audit/facts.ts` and `WEBFLOW_SEO_SETTINGS` in `lib/fixes/vocabulary.ts`. Rule U11 holds for every string the engine, the fix kit and the Markdown export can show.

The ruling this task carries out: **Botside speaks of itself as "Botside", in the third person, and of the scanned page as "this page" or "this site". It never says "we", "our" or "us".** Reason: the tool is one developer's work, not a team's; a report is forwarded to clients, where "we" would read as the agency speaking; and the Milestone 2 texts already use "Botside". Every status and every `data` field stays exactly as it is. Steps 1 to 3 change words only. Step 4 settles the four wording items the Milestone 1 fix wave found and left (items (a) to (d) of "Carry-forwards and rulings"): there, `unknown` outcomes choose their sentence by a fetch record they already hold. Step 5 settles three items the Milestone 2 reviews left in the fix kit.

- [ ] **Step 1: Write `lib/audit/voice.test.ts`.**
  - `no string of the engine or the fix kit speaks in the first person`: for every file of `sourceFiles(['lib/audit', 'lib/report', 'lib/fixes', 'lib/catalog', 'lib/data', 'lib/server', 'lib/http'])`, no `sourceStrings` entry holds one of `we`, `We`, `our`, `Our`, `ours`, `us`, `we're`, `we've`, `we'll` as a word (the pattern of rule U11 in `test/helpers/ui-rules.test.ts`: not inside a word, not after a hyphen, so the `en-us` of a source URL passes). The failure message lists file, line and text for every hit.
  - `no sentence Botside writes about a fixture is in the first person`: with `useFixtureReports` over the 13 audited fixture sites (the list of `lib/report/exports.test.ts`), every check's `summary`, every detail's `label`, `score.reason`, and every `title`, `why` and caveat of `fixesForReport(report)` pass the same pattern. Detail values, the bot view and the Markdown export are left out on purpose: they quote the scanned page, whose own words may say "we" (lumen's product copy says "our coziest candle"). A hit that comes from a fixture's own words inside a summary is no finding: name that string in the test, and do not rewrite the fixture. The client e-mail speaks as its sender ("I ran…"), which the pattern allows.
- [ ] **Step 2: Run** `pnpm test lib/audit/voice.test.ts`. Expected: FAIL, with the list of strings to rewrite. On `main` at `9916614` they are 23 strings in nine files: `lib/audit/facts.ts` (3, among them the shared unreadable-page sentence of `unreadablePage`, which `lib/audit/registry.test.ts` pins for twelve checks), `lib/audit/score.ts` (2), and under `lib/audit/checks/`: `reach-fetch.ts` (5), `reach-robots-ai.ts` (5), `read-reviews-visible.ts` (3), `reach-sitemap.ts` (2), `reach-content-signals.ts`, `read-raw-text.ts` and `read-key-facts.ts` (1 each). `lib/fixes`, `lib/report` and `lib/catalog` have none.
- [ ] **Step 3: Rewrite each string**, and the expectation of every test that quotes it, in the same commit:

| Was | Becomes |
|---|---|
| `We could not read this page because <reason>, so we could not check <what>.` (the shared sentence) | `This page could not be read because <reason>, so Botside could not check <what>.` (the reason often starts with "it": a second "it" for Botside would be ambiguous) |
| `We could not …`, `We found no …` | `Botside could not …`, `Botside found no …` |
| `…, so we cannot tell …` / `so we could not check …` | `…, so Botside cannot tell …` / `so Botside could not check …` |
| `we treated every page as off-limits and did not load this one` | `Botside treated every page as off-limits and did not load this one` |
| `answered our crawler with a bot challenge` | `answered BotsideBot with a bot challenge` |
| `disallows this page for crawlers like ours, so we did not load it` | `disallows this page for BotsideBot, so Botside did not load it` |
| `which we do not scan` | `which Botside does not scan` |
| `AI search crawlers we check` | `AI search crawlers Botside checks` |
| `no review widget that we recognise` | `no review widget that Botside recognises` |
| `We could not complete enough of the checks, so a score would be misleading.` | `Botside could not complete enough of the checks, so a score would be misleading.` |
| a sentence that would now say "Botside" twice by its own words | keep the first; the second becomes "it", or the clause is merged. A shared sentence that meets a reason which names Botside ("…a file type Botside does not read…, so Botside could not check…") stays as it is |

  Keep every sentence one sentence, specific to the site, in plain words, and inside the 300-character summary limit. Do not touch a sentence the test does not name. The tests that quote these sentences are the thirteen under `lib/audit/` that `grep -rln "We could not\|we could not\|we cannot\|sample product\|usable answer" lib test app --include=*.test.ts` lists; no Milestone 2 test or snapshot quotes one today (the two not-assessable wordings that `lib/report/exports.test.ts` pins are the exporter's own). If one does by the time you run this, update it in the same commit; its diff must show that sentence and nothing else.
- [ ] **Step 4: Settle the four wording items the fix wave left.** Write the test for each first, see it fail, then change the sentence. No status changes, and the golden table stays as it is.
  - **(c) One name for the sampled page.** The checks say "the sample product page" and "The sample product" (`LISTING_NAMES` in `lib/audit/merchant-listing.ts`), "the sample product page" and the detail label `Sample product page` (`lib/audit/checks/google-jsonld-valid.ts`, three places), "We could not read the sample product page (…)" (`readableProductContext` in `lib/audit/facts.ts`), and "The sampled product page (…)" (`productPageName` in the same file). Use `the sampled product page` in every sentence, `The sampled product` for the product on it, and `Sampled product page` as the detail label (the name the report's labels use). Test, in `voice.test.ts`: no string of the directories of the first test holds `sample product` in any letter case.
  - **(d) The score's first reason** also covers a page cut off at the size limit, of which a part was read: `We could not read this page's content, so a score would be misleading.` becomes `Botside could not read enough of this page's content, so a score would be misleading.`
  - **(a) `reach.content-signals` on a site that could not be reached.** When `unreachableSite(s)` gives a reason (the rule `reach.robots-ai` already uses), the summary is `The site could not be reached (<reason>), so Botside cannot tell whether its robots.txt declares Content Signals.` instead of the sentence that blames robots.txt. Test: one case per code of `unreachableSite` (`dns`, `blocked-address`, `tls`, `network`), and a robots.txt that timed out keeps the robots.txt sentence (in its third-person form).
  - **(b) A request that was never sent.** `agents.ucp-profile`, `agents.discovery-files` and `agents.markdown-negotiation` say "the request did not get a usable answer" also when no request was made. Add one helper to `lib/audit/facts.ts`, by the rules of fact V24:

    ```ts
    /** Why Botside sent no request for one of a site's files, as a clause to put after the file's name ('' or ', because …'); null when a request was sent. */
    export function notRequested(s: Snapshot, id: FetchId): { why: string } | null;
    ```

    | `s.records[id]` | Result |
    |---|---|
    | no record | `{ why: '' }` |
    | a successful fetch, whatever its status | `null` |
    | `budget-exceeded` with `ms` 0 (the budget refused the call) | `{ why: ', because the scan reached its time or request limit first' }` |
    | `budget-exceeded` with `ms` above 0 (the deadline cut a request short) | `null` |
    | `robots-disallowed` whose `url` is another URL than the record's (a redirect hop was refused) | `null` |
    | `robots-disallowed` for the record's own URL, while `s.robots.state` is `unreachable` | `{ why: ', because ' + fetchProblem(s, result) }`: `, because robots.txt could not be fetched`, or `, because the site could not be reached (<reason>)` |
    | `robots-disallowed` for the record's own URL otherwise | `{ why: ", because this site's robots.txt does not allow BotsideBot there" }` |
    | any other failure (`timeout`, `network`, …) | `null` |

    The draft of this plan gave every `robots-disallowed` record the last sentence. That is false for the `flaky` fixture, whose robots.txt answers 503: nothing was disallowed, robots.txt could not be read. The sentences, each still `unknown`:
    - `agents.ucp-profile`: `Botside did not request /.well-known/ucp<why>, so it cannot tell whether this store publishes a UCP profile.`
    - `agents.discovery-files`, when none of its files was requested: `Botside did not request /llms.txt or /agents.md<why>, so it cannot tell whether this site publishes them.` (`/llms.txt` alone and `it` for a single file; `<why>` only when every file has the same one, else nothing). When at least one request was sent, the existing sentence stays.
    - `agents.markdown-negotiation`: `Botside did not ask for a Markdown version of this page<why>, so it could not tell whether there is one.`, which is its existing sentence for a missing record, now with the reason and for the other never-sent cases too.

    Tests: `notRequested` has one case per row of its table in `facts.test.ts`. Beside each check: one case per `why` with the exact sentence, and a request that was sent and timed out keeps the "did not get a usable answer" sentence. In `voice.test.ts`, on the live reports: `closed` (robots.txt disallows everything) says `…because this site's robots.txt does not allow BotsideBot there…` for `agents.discovery-files`, and `flaky` says `…because robots.txt could not be fetched…`.
- [ ] **Step 5: Settle the three fix-kit items the Milestone 2 reviews left.** Test first for each. These change snippet text, so regenerate the snapshot files that hold a changed sentence (`pnpm test lib/fixes -u`) and read the diff: it must show these sentences and nothing else.
  - **The Next.js organization comment.** `nextjsCode` in `lib/fixes/organization-jsonld.ts` says "Check that the name is the name of the business"; the HTML and Webflow comments (`CHECK_VALUES`) say "Check that the name and web address are those of the business". The web address matters as much: it is `https://your-site.example/` whenever `safeOrigin` refused the scanned origin. The comment becomes, in three lines of at most 80 characters: `// Organization and WebSite structured data for the home page. Check that the` / `// name and web address are those of the business, and replace any value that` / `// starts with REPLACE_WITH_.` Test, in `lib/fixes/organization-jsonld.test.ts`: the HTML, Webflow and Next.js snippets each hold `name and web address` once their line breaks and comment marks are folded to single spaces.
  - **One name for Webflow's SEO settings.** `robots-ai-rules`, `robots-unblock-policies` and `content-signals` say `Open Site settings, then SEO, and …`; `agents-files` says `Upload it in Site settings, under SEO, and publish the site.` and `sitemap` says `Turn on the generated sitemap in Site settings, under SEO.` Add `export const WEBFLOW_SEO_SETTINGS = 'Site settings, then SEO';` to `lib/fixes/vocabulary.ts` and build all five sentences with it. The two that change become `Open Site settings, then SEO, upload it there and publish the site.` and `Open Site settings, then SEO, and turn on the generated sitemap.` Test, in `lib/fixes/vocabulary.test.ts`: for every fix and `makeFixContext()`, a Webflow snippet that holds `Site settings` holds `WEBFLOW_SEO_SETTINGS`, and no snippet of any platform holds `under SEO`. Seven snapshot files change (four of `agents-files`, three of `sitemap`).
  - **Markdown block starts.** `mdText` escapes Markdown's inline characters, and `#`, `>`, `*`, `_`, `` ` ``, `~`, `|`, `[`, `<` and `N)` are covered by them. A text that starts with `-`, `+` or `N.` still starts a list, and `---` a rule, wherever `toMarkdown` puts a scanned text at the start of a block: a summary paragraph, a list item, the quoted excerpt. Add to the end of `mdText`'s chain: `.replace(/^[-+]/, '\\$&').replace(/^(\d+)\.(?= |$)/, '$1\\.')`. (`=` needs nothing: a setext underline needs a paragraph line directly above it, and every `mdText` output is a block of its own or follows a label.) Tests, in `lib/fixes/escape.test.ts`:

    | Input | `mdText` |
    |---|---|
    | `- item`, `+ item` | `\- item`, `\+ item` |
    | `---`, `- - -`, `-` | `\---`, `\- - -`, `\-` |
    | `  - padded` | `\- padded` |
    | `1. item`, `12. x`, `1.` | `1\. item`, `12\. x`, `1\.` |
    | `3.5 kg`, `2026-12-06`, `plain - text 1. two` | unchanged |
    | `1) item` | `1\) item` (as before) |

    Every other test under `lib/report` and `lib/fixes` passes unchanged (fact V23). Add one case to `lib/report/to-markdown.test.ts`: a `makeReport` patch makes `reach.sitemap` a `warn` whose summary is `- [x](https://evil.example) 1. two` and whose one detail has the value `---`; the export holds no list item, link or rule of the page's making: the summary line starts `\- ` and the detail line ends `: \---`.
- [ ] **Step 6: Run** `pnpm test`. Expected: PASS, the whole suite (the golden statuses cannot change: only sentences did).
- [ ] **Step 7: State the rulings** in your report under the heading `Rulings` (Task 14 writes them into `docs/decisions.md`): the voice rule above, its three reasons, and that the client e-mail keeps the sender's first person; the unreadable-page sentence's new form and why; the four items of Step 4, each with its sentence, and the rule of `notRequested`; the three items of Step 5 (Task 14 also corrects the Milestone 2 calibration line that quotes "Site settings, under SEO").
- [ ] **Step 8: Verify.** `pnpm lint && pnpm typecheck && pnpm test`, `npx prettier --check .`.
- [ ] **Step 9: Commit** `fix: speak of Botside in the third person in every check summary`; `fix: say when a file was not requested, and name the sampled page one way` for Step 4; `fix: settle the fix-kit wording and escape Markdown block starts` for Step 5.

---

### Task 5 [P]: Report view model

**Files:**
- Create: `lib/report/snippet-view.ts`, `lib/report/view.ts`, `lib/report/catalog-view.ts`
- Test: `lib/report/snippet-view.test.ts`, `lib/report/view.test.ts`, `lib/report/catalog-view.test.ts`

**Interfaces:**
- Consumes: Task 2 (view types, labels, `propertyLabel`, `parseInstructions`, `highlight`, `PAGES` helpers, `POLICY`, `safeHref`), Milestone 2 (`reportSections`, `fixesForReport`, `platformName`, `clientEmail`, `makeReport`, `hostileContext`, `HOSTILE`), `SOURCES`, `PLATFORM_MANAGED`, `PLATFORMS`, `AUTHOR`.
- Produces:

```ts
// snippet-view.ts — the one place a Snippet becomes a SnippetView; Tasks 7 and 8 use it too
export type Highlighter = (code: string, lang: SnippetLang) => Promise<string>;
export function snippetView(snippet: Snippet, platform: Platform, highlightFn?: Highlighter): Promise<SnippetView>; // never rejects
// view.ts
export interface ReportViewOptions {
  mode: 'live' | 'sample';
  platform: Platform | null;                                         // the platform asked for; null: the detected one
  tabHref: (platform: Platform, isDetected: boolean) => string;      // where a platform's tab leads, without a fragment
  siteUrl: string;
  rescanWaitSeconds?: number | null;
  highlight?: (code: string, lang: SnippetLang) => Promise<string>;  // default: lib/highlight.ts (U5 binds the caller)
}
export function buildReportView(report: AuditReport, options: ReportViewOptions): Promise<ReportView>; // never rejects
export function fetchRowView(id: FetchId, summary: FetchSummary | null | 'pending'): FetchRowView;
export function liveTabHref(url: string): ReportViewOptions['tabHref'];        // reportPath(url, { platform: isDetected ? null : platform })
export function sampleTabHref(slug: SampleSlug): ReportViewOptions['tabHref']; // samplePath(slug, isDetected ? null : platform)
// catalog-view.ts
export function sortCatalogRows(rows: readonly CatalogRow[], key: CatalogSortKey): CatalogRow[];
export function catalogView(
  sample: CatalogSample,
  options: { sort: CatalogSortKey; sortHref: ((key: CatalogSortKey) => string) | null; csvHref: string | null },
): CatalogView; // kind 'sample' for an ok sample, 'unavailable' for a failed one
```

How a report becomes a view:

| View field | Comes from |
|---|---|
| `url`, `host`; `href` | `report.url`, `report.host` as text; `safeHref(report.url)` |
| `scannedAt`, `region` | `formatScannedAt(report.fetchedAt)`; `report.region` |
| `platform` | `detected` is `report.detection.platform`; `shown` is `options.platform ?? detected`; names through `platformName`; `confidence` through `CONFIDENCE_LABELS`; `signals` are the first 8 detection signals; `overridden` is `shown !== detected` |
| `tabs` | the five `PLATFORMS` in order, `href: options.tabHref(p, p === detected)` |
| `samplePage` | `report.samplePage` with `safeHref` |
| `score` | the report's score; `capNote` is `` `A failed critical check caps the score at ${POLICY.criticalCap}.` `` when `capped` |
| `botView` | the report's bot view; `size` is `formatBytes(htmlBytes)`; each fact gets `FACT_STATE_LABELS` |
| the seven lists | `reportSections(report)`, each check through one private `checkView` |
| a check's `sources` | its `evidence.sourceIds` that `SOURCES` knows; `searchLevel` is `confidence === 'search'` |
| a check's `appliesTo` | `page === 'sample-product'` → `Checked on the sampled product page.`; `'site'` → `Checked for the whole site.`; else `null` |
| a check's `managedNote` | when `handledByPlatform`, the note `PLATFORM_MANAGED[detected]` holds for that check; else `null` |
| a check's `fixes`, `fixRefs` | from `fixesForReport(report)`: a fix is printed under the first of its `checkIds`; the other checks that offer it get a `fixRef` |
| a fix's `snippet` | `snippetView(fix.snippets[shown], shown, highlight)`: a code snippet keeps its file name and caveats and gets `html` from the highlighter; instructions go through `parseInstructions`, and each block is highlighted; a highlighter that rejects gives the escaped fallback of `lib/highlight.ts`; a platform without a snippet → `null` |
| a fix's `tabs` | the platforms the fix has a snippet for, `href: options.tabHref(p, p === detected) + '#' + anchor` |
| `googleVerdict` | from the status of `google.product-listing`: pass → `eligible`, `Eligible for Google merchant listings: every required property is present.` · fail → `not-eligible`, `Not eligible for Google merchant listings yet.` · na → `not-applicable`, `Merchant listings apply to product pages.` · anything else → `not-assessed`, `Could not be assessed.`; the two lists are `report.fixContext.product`'s, each name through `propertyLabel`, or empty |
| `fetches` | `report.fetches` through `fetchRowView` |
| `actions` | in `live` mode: `rescan: { url, platform: overridden ? shown : null }`, `rescanWait` (`` `You can re-scan in ${waitText(n)}.` `` when `rescanWaitSeconds` is above 0), `markdownHref: exportPath(url, overridden ? shown : null)`, `email: clientEmail(report, { platform: shown, siteUrl })`; in `sample` mode all four are `null` |
| `hire` | `AUTHOR` |

`fetchRowView`: `'pending'` → state `pending`, outcome `waiting`; `null` → `skipped`, outcome `not needed for this site`; a summary without a `code` → `done`, outcome is the status as text, with `formatMs` and `formatBytes`; the codes `robots-disallowed` and `budget-exceeded` → `skipped` with their `FETCH_FAILURE_LABELS` text; any other code → `failed` with its label (and the status in brackets when there is one).

- [ ] **Step 1: Write `lib/report/snippet-view.test.ts` and `lib/report/view.test.ts`.** For `snippetView`: a code snippet with a file name gives `{ kind: 'code', platform, filename, code: { lang, code, html }, caveats }` and one without gives `filename: null`; an instructions snippet with two steps and one fenced `txt` block gives the parsed steps and one highlighted block; a highlighter that rejects still resolves, with the escaped fallback as `html`. For the report view, unless a test says otherwise it injects `highlight: async (code, lang) => '<pre data-lang="' + lang + '"></pre>'`, so it does not depend on Shiki.
  - For `makeReport()`: the seven lists hold 18 check views with 18 different ids; every `anchor` of a check or a fix is unique in the view; the view survives `JSON.parse(JSON.stringify(view))` unchanged; two calls give equal views.
  - Fix printing, with `PATCH` of `lib/fixes/registry.test.ts` (`reach.sitemap` warn with `sitemap`, `read.raw-text` fail with `app-shell-ssr`, both Google product checks with `product-jsonld`, `reach.content-signals` info with `content-signals`): each of the four fixes is in exactly one `fixes` list; `product-jsonld` is printed under `google.product-listing`, and `google.product-recommended` has one `fixRef` with its title and anchor.
  - Platform: with `platform: null` on a Shopify report `shown` is `shopify`, `overridden` is `false`, and the Shopify tab is `current` and `detected`. With `platform: 'webflow'`: `shownName` is `Webflow`, `overridden` is `true`, the Webflow tab is `current`, the Shopify tab is `detected`, every printed fix has `snippet.platform === 'webflow'` or `snippet === null`, and `actions.rescan.platform` and the Markdown link carry `webflow`.
  - Tab links: with `tabHref: liveTabHref(report.url)` the detected tab's `href` has no `platform` parameter, the others end `&platform=<id>`, and a fix's tabs end `#fix-<id>`. With `sampleTabHref('shopify-store')` they are `/report/sample/shopify-store` and `/report/sample/shopify-store/<id>`.
  - A fix without a version for the shown platform (`next-metadata-in-head` shown for `shopify`): `snippet` is `null` and `tabs` holds only `nextjs`.
  - The door (Review Focus 3): every `html` in the view is exactly what the injected highlighter returned, and every `code.code` is the snippet's own code. With a highlighter that rejects, `buildReportView` still resolves, and every `html` is the escaped fallback `<pre class="shiki botside" tabindex="0"><code>…</code></pre>` whose text is the code.
  - With the real highlighter (no injection) and `makeReport({ fixContext: hostileContext(), … })` whose check summaries, details, `url` and `host` are `HOSTILE` (set on a clone): `view.href` is `null`; for every `HighlightedCode` in the view the parsed `html` has no `script` element and its text equals `code`.
  - Score: an assessable report gives the report's own numbers (compare with `report.score`, never a literal); a capped one has the `capNote`; a not-assessable one has `assessable: false` and the reason.
  - `googleVerdict` for each of the four states, with the lists of `fixContext.product` and with `product: null`. The lists hold labels: `missingRequired: ['offers.price', 'single Offer']` reads `['Price above zero', 'A single offer, not a price range']`, and a name without a label reads as itself.
  - Actions: `live` mode has all four; `rescanWaitSeconds: 30` gives `You can re-scan in 30 seconds.`; `sample` mode has four nulls.
  - `managedNote`: a handled `agents.discovery-files` on a Shopify report carries the Shopify note; the same check on a `html` report has `null`.
  - `fetchRowView`: one case per row of its rule above.
- [ ] **Step 2: Write `lib/report/catalog-view.test.ts`** with a hand-built `CatalogOk` of four rows and a `CatalogFail`:
  - `sortCatalogRows`: `gaps` puts the rows with more gaps first and keeps the sample's order among equals; `title` sorts with `localeCompare(…, 'en', { sensitivity: 'base' })`; `words` and `images` sort ascending with `null` last. The input array is not changed.
  - `catalogView(ok, { sort: 'gaps', sortHref: (k) => '/r?sort=' + k, csvHref: '/api/catalog?url=x' })`: kind `sample`; `summary` is the sample's; `sampledAt` is `formatScannedAt(fetchedAt)`; numbers are text and `null` reads `not read`; gap and unknown ids carry `GAP_LABELS`; `sort.key` is `gaps` and `sort.hrefs` has the four links; with `sortHref: null`, `sort` is `null`.
  - A row whose `title` is `HOSTILE` keeps it as text; a row whose `url` is `javascript:alert(1)` has `href: null`.
  - `catalogView(failed, …)` is `{ kind: 'unavailable', summary: failed.summary }`.
- [ ] **Step 3: Run** both files. Expected: FAIL.
- [ ] **Step 4: Implement.** `buildReportView` wraps its body so that an unexpected throw still resolves a view (log it with `logFailure('view-failed', error)` and fall back to a view without fixes). Highlight every snippet of the view with one `Promise.all`.
- [ ] **Step 5: Run.** Expected: PASS.
- [ ] **Step 6: Verify.** `pnpm lint && pnpm typecheck && pnpm test`.
- [ ] **Step 7: Commit** `feat: report and catalog view models`.

---

### Task 6 [P]: Report components

**Files:**
- Create, in `components/report/`: `report.tsx`, `report-header.tsx`, `report-actions.tsx`, `score-panel.tsx`, `bot-view.tsx`, `fix-list.tsx`, `check-card.tsx`, `fix-card.tsx`, `google-panel.tsx`, `handled-list.tsx`, `optional-list.tsx`, `check-roll.tsx`, `catalog-section.tsx`, `fetch-log.tsx`, `fetch-row.tsx`, `footer-cta.tsx`, `refusal-panel.tsx`, `fresh-scan.tsx`, `empty-state.tsx`
- Test: `components/report/report.test.tsx`

**Interfaces:**
- Consumes: Task 2 (view types, `makeReportView`, `hostileReportView`, `makeCatalogView`, `renderHtml`, `inertProblems`, labels, `POLICY`), Task 3 (every primitive).
- Produces (all synchronous Server Components; none renders an `h1`, the page owns it):

```tsx
export function Report(props: { view: ReportView; catalog: CatalogView; banner?: ReactNode }): ReactElement; // <article data-ui="report">
export function ReportHeader(props: { view: ReportView }): ReactElement;
export function ReportActions(props: { view: ReportView }): ReactElement;
export function ScorePanel(props: { score: ScoreView }): ReactElement;
export function BotViewPanel(props: { view: ReportView }): ReactElement;
export function FixList(props: { checks: CheckView[] }): ReactElement;
export function CheckCard(props: { check: CheckView }): ReactElement;
export function FixCard(props: { fix: FixView }): ReactElement;
export function GooglePanel(props: { view: ReportView }): ReactElement;
export function HandledList(props: { checks: CheckView[] }): ReactElement | null;
export function OptionalList(props: { checks: CheckView[] }): ReactElement | null;
export function CheckRoll(props: { kind: 'passed' | 'not-assessed' | 'not-applicable'; checks: CheckView[] }): ReactElement | null;
export function CatalogSection(props: { catalog: CatalogView }): ReactElement | null;
export function FetchLog(props: { rows: FetchRowView[] }): ReactElement;
export function FetchRow(props: { row: FetchRowView }): ReactElement;       // <li data-ui="fetch-row" data-row data-state>
export function FooterCta(props: { hire: ReportView['hire'] }): ReactElement;
export function RefusalPanel(props: { code: string; message: string; defaultUrl?: string }): ReactElement;
export function FreshScan(props: { url: string; platform: Platform | null }): ReactElement;
export function EmptyState(): ReactElement;
```

What each renders (hooks as in "The report page"; sentences verbatim):

| Component | Content |
|---|---|
| `Report` | the optional `banner`, then `ReportHeader`, `ReportActions`, and one `<section aria-labelledby>` each with an `h2`: `Score` · `What the bot received` · `Fix list` · `Google merchant-listing eligibility` · `Handled for you` · `Optional and unproven` · the three check rolls · `Product data sample` · `What Botside fetched`; then `FooterCta`. A section without entries is left out, except the score, the bot view and the fix list. An empty fix list says `Nothing in the checks that count toward the score needs fixing.` |
| `ReportHeader` | a definition list: `Page` (the URL, a link when `href` is set, with `rel="nofollow noopener"`), `Platform` (`Shopify, high confidence`; a disclosure `Detection signals` with the signals as a list; when overridden the line `Showing fixes for Webflow.`; for `html` with low confidence `No platform detected: showing plain HTML fixes.`), `Scanned` (the time, `, from <region>` when there is one, then `Prices and availability can differ by market.`), `Checks assessed` (`17 of 18`); when there is a sample page `Product checks ran on a sampled product page:` and its URL; `PlatformTabs` labelled `Show fixes for` |
| `ReportActions` | live mode: a GET form to `/report` with hidden `url`, `platform` (when set) and `rescan=1` and the button `Re-scan`; the `rescanWait` sentence in a `Notice` when set; `CopyButton` `Copy as Markdown` with `from={markdownHref}` and a plain link `Download Markdown`; a disclosure `E-mail for your client` with the subject, the body in `<pre data-ui="email-body">` and a `CopyButton` whose `text` is `Subject: <subject>` + two line breaks + the body; `PrintButton` `Print`. Sample mode: the print button only |
| `ScorePanel` | `data-ui="score"` with `data-assessable`. Assessable: the number, `out of 100 for Reach and Read`, `Reach <n>` and `Read <n>` (`not assessed` for null), the cap note, `<assessed> of <total> checks assessed`. Not assessable: `Not assessable`, the reason, and the same count. The number is `ink`: never green, amber or red |
| `BotViewPanel` | a `BotPanel` labelled `What the bot received`, titled with the host, meta `<n> words` and the size; the excerpt as text in a `<pre data-part="excerpt">` that wraps; `Excerpt cut at <POLICY.botViewChars> characters.` when truncated; one `FactChip` per fact; for an empty excerpt `Botside could not read any text from this page.` |
| `CheckCard` | `<article data-ui="check" data-check data-status id={anchor}>`: an `h3` with the title, `StatusPill`, `Stamp` with the scope, the summary, `appliesTo`, `managedNote`, the weight note; a disclosure `Details` with one row per detail (label, value, a small pill when the detail has a status); a disclosure `Why this is checked, and sources` with the `SourceList` and a link `How this check works` to `docsHref`; a `FixCard` per fix; per `fixRef` the line `Fix: see` + a link to `#<anchor>` with the title + `above.` |
| `FixCard` | `<section data-ui="fix" data-fix id={anchor}>`: an `h4` `Fix: <title>`, the line `<effort> · <role>`, the `why`, `PlatformTabs` labelled `Platform for <title>`, then `SnippetBlock` labelled `<platformName> version of <title>`, or `There is no <platformName> version of this fix.` |
| `GooglePanel` | the verdict label with `data-state`, the sentence `This panel is not part of the score.`, `Required and missing:` and `Recommended and absent:` with their lists of labels (left out when empty), then a `CheckCard` per Google check |
| `HandledList` | a list: per check its title, summary and `managedNote` |
| `OptionalList` | the sentence `Nothing in this section counts toward the score. The evidence for each item is early or negative, and its stamp says which.`, then a `CheckCard` per check |
| `CheckRoll` | a disclosure whose summary is `Passed (3)`, `Could not be assessed (1)` (open by default) or `Not applicable (1)`, with each check's title and summary |
| `CatalogSection` | `data-ui="catalog"` with `data-state`. `offer`: `Shopify stores publish product data at /products.json. Botside can read up to <POLICY.catalogProducts> products and list the gaps: thin descriptions, single images, missing SKUs, vendors and product types, and barcodes for the first <POLICY.catalogDetails>.`, a POST form to `/api/catalog` with hidden `url` and `platform` and the button `Sample this store's product data`, and `Uses up to <POLICY.catalogRequests> requests to the store and counts as one scan.` · `sample`: the summary, `Read <sampledAt>.`, `The store lists at least <POLICY.catalogProducts> products; these are the first.` when `atLimit`, the table, and the link `Download CSV` when `csvHref` is set · `unavailable`: the summary · `refused`: the message in a `Notice` and the offer form · `none`: `null` |
| the catalog table | inside a focusable, labelled scroll region: a `caption`, column headers `Product`, `Description words`, `Images`, `SKU`, `Vendor`, `Type`, `Barcode`, `Gaps` with `scope="col"`; when `sort` is set the four sortable headers are plain links and the active one has `aria-sort="ascending"` (`descending` for gaps); the title links to `href` when set (`rel="nofollow noopener"`); field cells show `FIELD_STATE_LABELS`; gaps are small tags, and rules that could not be checked follow as `not checked: <label>` |
| `FetchLog` | a disclosure `What Botside fetched (<n> requests)`, where `n` counts the rows whose state is `done` or `failed` (a skipped row was never sent), with `<ol data-ui="fetch-rows">` of `FetchRow` |
| `FetchRow` | the label, the URL as text, the outcome, the time and the size; `data-state` from the row |
| `FooterCta` | `data-ui="footer-cta"`: the heading `Want these fixes done for you?`, the sentence `Botside is built by <name>, a web developer who works on Shopify, Webflow, WordPress and Next.js sites.`, and a primary `ButtonLink` `Hire the author` |
| `RefusalPanel` | `<section data-ui="refusal" data-code>` with the message and a `UrlForm` (prefilled with `defaultUrl`) |
| `FreshScan` | `<section data-ui="fresh-scan">`: the heading `No report is cached for this address`, the URL as text, `Botside scans only when you ask from this page, so link previews and crawlers cannot make it fetch a site.`, a GET form to `/report` with hidden `url` (and `platform`) and the button `Run a fresh scan`, and the small print `If this button brings you back here, your browser does not send Fetch Metadata headers. Use a current browser.` |
| `EmptyState` | `data-ui="empty-state"`: `Enter the address of a page to see what an AI crawler receives from it.` and a `UrlForm` |

- [ ] **Step 1: Write `components/report/report.test.tsx`** with `renderHtml`:
  - `Report` with `makeReportView()` and `makeCatalogView('offer')`: the `h2` texts appear in the order of the table; there is no `h1`; heading levels never skip a level; every `id` in the markup is unique; there is one `[data-ui="check"]` per check of the fix list, the Google list and the optional list, each with one pill and one stamp.
  - A printed fix shows its tabs, its `SnippetBlock` and its caveats; the check that only refers to it has a link to `#fix-<id>`; a fix with `snippet: null` shows the "no version" sentence and no code block.
  - `ScorePanel` for an assessable, a capped and a not-assessable score.
  - `ReportActions`: in live mode the re-scan form has `method="get"`, `action="/report"` and the hidden fields `url` and `rescan` (`1`), plus `platform` only when `actions.rescan.platform` is set (test both); the Markdown link's `href` is `markdownHref`; the e-mail body is text inside the `pre`. In sample mode there is no form and no Markdown link.
  - `CatalogSection` for each of the five kinds; the offer form has `method="post"` and `action="/api/catalog"`; a sample with `sort` set has four header links and one `aria-sort`; with `sort: null` no header is a link.
  - `FetchRow` for each of the four states. `CheckRoll` returns `null` for an empty list.
  - `FreshScan`, `RefusalPanel` and `EmptyState` each hold exactly one form with `method="get"` and `action="/report"`.
  - Every table has a `caption` and `th[scope]`; every form control has a label or is hidden; every `nav` has an `aria-label`, and the labels differ.
  - **Review Focus 3, `renders a hostile report inert`:** for `Report` with `hostileReportView()` and a sample catalog whose titles and handles are `HOSTILE`, `inertProblems` is empty; no attribute value in the markup holds `<script`, `{{ 7*7 }}` or `<?php`; and the text of the article holds `HOSTILE` at least 20 times. The same for `FreshScan` and `RefusalPanel` with `HOSTILE` as the URL and the message.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement the components** from the table, with the primitives of Task 3 and the layout rules of "Design language": the header is a ruled "specimen label" with mono capital field names; check cards are separated by rules, not boxed in shadows; the Google panel and the product data section sit on `paper-2` strips; the bot view and all code are bot-side panels.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: See it.** Add a temporary page `app/styleguide/report-preview/page.tsx` that renders `Report` with `makeReportView()` and `makeCatalogView('sample')` (it exports `ensureStatic = 'navigation'`). Build, start the app on your port, and look at the page at 390 and 1440 pixels wide and with print media emulated; fix what breaks the design language. Save the two screenshots in your scratch folder, name them in your report, and delete the temporary page before you commit.
- [ ] **Step 6: Verify.** `pnpm lint && pnpm typecheck && pnpm test`, `npx prettier --check .`, `pnpm build`.
- [ ] **Step 7: Commit** `feat: report components`.

---

### Task 7 [P]: Methodology and the 18 check pages

**Files:**
- Create: `lib/data/check-docs.ts`, `app/_data/checks.ts`, `app/methodology/page.tsx`, `app/checks/[id]/page.tsx`, `components/docs/check-doc.tsx`, `components/docs/evidence-table.tsx`, `components/docs/check-table.tsx`
- Test: `lib/data/check-docs.test.ts`, `components/docs/docs.test.tsx`, `test/e2e/docs.spec.ts`

**Interfaces:**
- Consumes: Task 2 (`checkPath`, labels, `POLICY`, `genericFixContext`, view types), Task 5 (`snippetView`), Task 3 (primitives, `pageMetadata`), `CHECKS`, `getCheck`, `SOURCES`, `generateFix`, `FIX_META`, `platformName`, `PLATFORMS`.
- Produces:

```ts
// lib/data/check-docs.ts
export interface CheckDoc { tests: string; decides: string; limits: string }
export const CHECK_DOCS: Readonly<Record<CheckId, CheckDoc>>;
// app/_data/checks.ts
export interface CheckPageData {
  id: CheckId; title: string; group: string;
  evidence: { level: EvidenceLevel; label: string; scope: string }; weightNote: string;
  doc: CheckDoc; sources: SourceView[];
  fixes: { id: FixId; title: string; effort: string; role: string; versions: { platform: Platform; name: string; snippet: SnippetView }[] }[];
}
export function checkPageData(id: CheckId): Promise<CheckPageData>; // 'use cache' + cacheLife('max'): it highlights (U5)
// components/docs/
export function CheckDocView(props: { data: CheckPageData }): ReactElement;
export function EvidenceTable(): ReactElement; // the four levels: stamp, meaning, score effect
export function CheckTable(): ReactElement;    // the 18 checks by group: title (a link), stamp, weight note
```

**The check texts** (`CHECK_DOCS`, verbatim; a value in braces is read from `POLICY` and interpolated, never typed as a digit). Before you commit, read each check's `run` function and correct any sentence the code contradicts; list every correction in your report.

| Check | `tests` | `decides` | `limits` |
|---|---|---|---|
| `reach.fetch` | Botside requests the page as BotsideBot: one GET, no cookies, no JavaScript, and looks at what comes back. | Pass: an HTML page with a success status. Warning: a bot challenge instead of the page. Fail: an error status, or no connection at all. | Botside is an unverified client on a cloud network. A challenge shows how unknown clients are treated; verified AI crawlers may still get the page. |
| `reach.robots-ai` | Botside reads robots.txt and evaluates this page's path for every AI crawler it knows, the way the robots standard prescribes. | Fail: Googlebot or bingbot is blocked, or every AI search crawler is, or robots.txt answers with a server error, which crawlers must read as "everything disallowed". Warning: some AI search crawlers, or assistants that follow robots.txt, are blocked. Training crawlers are listed and never scored: that choice is yours. | robots.txt binds only crawlers that follow it. Botside does not test firewall rules or what a crawler does in practice. |
| `reach.indexability` | Botside looks for noindex and snippet limits in the page's robots meta tags and in the X-Robots-Tag header. | Fail: noindex. Warning: nosnippet, or a snippet length of zero. Pass otherwise. | It reads this one response. Rules addressed to crawlers other than Googlebot and Bingbot are not evaluated. |
| `reach.sitemap` | Botside fetches the sitemap that robots.txt names, or /sitemap.xml, and checks that it parses and lists pages or child sitemaps. | Pass: a sitemap with entries; the summary notes missing last-modified dates. Warning: none found, or one that does not parse. | Botside reads the first sitemap file only and does not check that every page is in it. |
| `reach.redirects-canonical` | Botside follows the page's redirects and compares the canonical link with the address the page ended on. | Fail: the final address is not HTTPS. Warning: more than {redirectsOk} redirects, or a canonical that points somewhere else. Pass otherwise. | One request from one region. Redirects that depend on location or cookies can differ. |
| `reach.content-signals` | Botside reports the Content-Signal preferences in the robots.txt group that applies to every crawler. | Always informational: it lists the preferences found, or says that none are declared. | Content Signals state a preference. Whether crawlers honour them cannot be measured yet. |
| `read.raw-text` | Botside extracts the visible text from the HTML as it was delivered, without scripts, styles and hidden elements, and counts the words. | Fail: an empty app shell, which is a root element with almost no text. Warning: fewer than {thinTextWords} words. Pass otherwise. | Botside does not run JavaScript, on purpose: it shows what a crawler that does not run it receives. A page larger than {maxHtmlMegabytes} MB is read up to that size, and too little text in that part is reported as unknown, not as a fail. |
| `read.key-facts` | On a product page Botside looks for the product's name, price, availability and description in the visible text, and for shipping and returns policy links that robots.txt lets crawlers read. On a store's home page it samples one product page. | Fail: a fact is in neither the text nor the structured data. Warning: a fact is only in structured data, or the policy pages are missing or blocked. Not applicable on a site that sells nothing. | Prices are found by pattern, which can miss an unusual format. One product page stands for the store. |
| `read.reviews-visible` | When a known review-widget script is on the page, Botside checks whether a rating or a review count is also in the HTML. | Warning: the widget loads in the browser and no rating is in the HTML. Pass: a rating is in the text or the structured data. Not applicable without a known widget. | Botside recognises a fixed list of widget vendors. The warning describes the page, not the vendor. |
| `read.metadata-in-head` | Botside looks for the title, the meta description and the Open Graph title, description and image, and whether they sit in the head or only in the body. | Fail: no title at all. Warning: an item is missing, or is only in the body, which happens with streamed metadata. Pass otherwise. | Botside checks presence and position, not wording or image quality. |
| `read.semantic-html` | Botside counts first-level headings, landmarks, the language attribute, image alt texts and labelled form fields. | Warning when one of them falls short. Never a fail, and a low weight in the score. | A count cannot judge whether headings and labels make sense to a person. |
| `google.jsonld-valid` | Botside parses every JSON-LD block on the page, and on the sampled product page, and lists the types it finds. | Fail: a block that does not parse. Pass: every block parses. Info: no JSON-LD. | It checks that the JSON parses, not that every property is valid vocabulary. |
| `google.product-listing` | Botside compares the product's structured data with what Google requires for merchant listings: a name, an image, and one offer with a price above zero and a currency. | Fail: a required property is missing. Pass: all are present. Not applicable off product pages. | Eligibility is necessary, not sufficient: Google decides what it shows. Botside reads JSON-LD and reports microdata as not read. |
| `google.product-recommended` | Botside lists which properties Google recommends for merchant listings are absent: availability, brand, an identifier, a description, a rating, shipping details and a return policy. | Warning: one or more are absent. Pass: all are present. | Recommended properties are optional. Add only what your pages can back up. |
| `google.organization` | On a home page Botside looks for Organization or LocalBusiness data with a name and a web address. | Warning: none found. Pass otherwise. Never a fail. | No effect of this data on AI citations has been measured. |
| `agents.ucp-profile` | On a store Botside requests /.well-known/ucp and reads the profile's version and capabilities. | Always informational. On Shopify it is listed under "Handled for you". | The protocol is new. Botside reads the profile leniently and does not test the endpoints it names. |
| `agents.discovery-files` | Botside requests /llms.txt, and /agents.md on Shopify, and checks their basic format. | Always informational. | Studies found that most llms.txt files are never fetched by AI crawlers, and found no link to AI citations. Botside reports the files; it does not recommend them as a fix. |
| `agents.markdown-negotiation` | Botside requests the page once more with the header Accept: text/markdown and reports whether Markdown came back. | Always informational. Most sites answer with HTML, which is normal. | Only the Accept header is tested. Other ways of serving Markdown are not. |

**The check page** (`/checks/<id>`, static): `PageShell` with the check's title as `h1` and, as lede, the group, the stamp with its scope and the weight note; then the sections `What it tests`, `How Botside decides`, `What this cannot tell you`, `Sources` (`SourceList` of the check's sources), `Fixes`. `Fixes` opens with `A report offers these fixes when this check finds a problem. The versions below are the general ones: a report fills in what it found on the site.` Then, per fix of the check's `fixIds`: the title, `<effort> · <role>`, and one `Disclosure` per platform that has a version (summary: the platform's name; content: `SnippetBlock`), all closed. **The page does not print a fix's `why`:** three of the fourteen state a finding ("The HTML of this page is an empty shell…", fact V22), which is true in a report and false on a page without a scan; the check's own three texts say why it matters. A check without fixes says `Botside offers no fix for this check: it reports what it finds.` The page ends with a link `All checks` to `/methodology#checks` and a `UrlForm` labelled `Check your own page`.

**The methodology page** (`/methodology`, static), sections in this order, sentences verbatim, `[id]` marking a `Cite`:
1. `What Botside does`: `Botside requests your page as BotsideBot: one GET, no cookies, no JavaScript. AI crawlers fetch HTML and do not run JavaScript [vercel-ai-crawler], so what Botside receives is close to what they receive. It then reads robots.txt, the sitemap and a few small files: at most {maxRequests} requests, and none that robots.txt disallows.` A link `More about BotsideBot` to `/bot`.
2. `Evidence levels`: `EvidenceTable`, then `Every check names its scope, and every claim on this site links its source.`
3. `The checks` (`id="checks"`): `CheckTable`.
4. `The score`: `The score counts Reach and Read checks only. Each check has a weight: critical {weights.critical}, high {weights.high}, medium {weights.medium}, low {weights.low}. A pass counts in full, a warning for half, a fail for nothing; the score is the weighted share out of 100. A failed critical check caps the score at {criticalCap}. Checks that are informational, not applicable or unknown are left out.` Then `Botside shows no score when less than {coverageFloorPercent}% of the applicable weight could be assessed, or when the page's text could not be read. A number would mislead.`
5. `What is not in the score`: `Google's merchant-listing rules have their own panel. They are requirements of Google's [google-merchant-listing], and a controlled study found no measurable effect of schema markup on AI citations [ahrefs-schema-study].` Then `Agent files and protocols are reported for information. Studies found that most llms.txt files are never fetched by AI crawlers [ahrefs-llms-study] [seranking-llms-study].`
6. `What the method cannot see`, a list: `Botside is an unverified client on a cloud network. Bot protection can treat verified AI crawlers differently.` · `It does not run JavaScript. That is the point, and it means Botside cannot tell you what a browser shows.` · `It reads one page and, on a store, one sampled product page. Other pages can differ.` · `It fetches once, from one region. Prices, availability and redirects can differ by market and by day.` · `It cannot measure whether an assistant cites or recommends a site.`
7. `Sources`: a `SourceList` of every entry of `SOURCES`.

- [ ] **Step 1: Read first.** `node_modules/next/dist/docs/app/api-reference/functions/generate-static-params.md` ("With Cache Components"), `…/file-conventions/dynamic-routes.md`, `…/functions/not-found.md`, and facts V5 and V8.
- [ ] **Step 2: Write `lib/data/check-docs.test.ts`.** Every `CheckId` has the three texts; each is 40 to 420 characters and ends with a full stop; each `decides` holds at least one of `Pass`, `Warning`, `Fail`, `informational`; `reach.fetch`'s `limits` holds `unverified`; `agents.discovery-files`'s `limits` holds `never fetched`; no text holds a `{` (every placeholder was interpolated); the three numbers in the table appear as `String(POLICY.redirectsOk)`, `String(POLICY.thinTextWords)` and `String(POLICY.maxHtmlMegabytes)`.
- [ ] **Step 3: Write `components/docs/docs.test.tsx`.** `CheckDocView` with a hand-built `CheckPageData` (two fixes, one with five versions and one with a single version): the five `h2` texts in order; one `details` per version, none `open`; the opening sentence of `Fixes` once; no text of `FIX_META[…].why` anywhere in the markup (render it for a `CheckPageData` built from the real `app-shell-ssr` and `bot-challenge` metadata); with `fixes: []` the "no fix" sentence. `EvidenceTable`: four rows, each with a stamp, the meaning and the score effect of `EVIDENCE_MEANINGS`. `CheckTable`: 18 links whose `href`s are `checkPath(id)` in `CHECK_IDS` order, under the four `GROUP_LABELS` headings.
- [ ] **Step 4: Run** both. Expected: FAIL.
- [ ] **Step 5: Implement.** `checkPageData(id)` begins with `'use cache'` and `cacheLife('max')`. For each fix id of `getCheck(id).fixIds` and each platform of `PLATFORMS`, it takes `generateFix(fixId, genericFixContext(platform)).snippets[platform]` and turns it into a `SnippetView` with `snippetView` (Task 5); title, effort and role come from the same fix. It passes `genericFixContext` no override (fact V22). `app/checks/[id]/page.tsx` exports `ensureStatic = 'navigation'`, `generateStaticParams()` returning the 18 ids, and `generateMetadata({ params })` returning `pageMetadata({ title: check.title, description: <the first 160 characters of doc.tests>, path: checkPath(id) })`, or `{}` for an id that is not a check. The page calls `notFound()` for such an id (fact V5: that is a real 404). Type `params` as `Promise<{ id: string }>` in the file (U12).
- [ ] **Step 6: Run.** Expected: PASS.
- [ ] **Step 7: Write `test/e2e/docs.spec.ts`.**
  - `every check page is static, has one h1 and no axe violations`: for each of `CHECK_IDS`: status 200, `cache-control` holds `s-maxage`, exactly one `h1` with the check's title, `expectNoAxeViolations`.
  - `an unknown check answers 404`: `request.get('/checks/not-a-check')` has status 404.
  - `a check page shows the fix for every platform it has`: on `/checks/reach.robots-ai` the fix has five disclosures; opening `WordPress` shows a `[data-ui="code-block"][data-lang="php"]`; on `/checks/reach.redirects-canonical` the "no fix" sentence shows.
  - `a check page works without JavaScript`: with `javaScriptEnabled: false`, a disclosure opens and shows code.
  - `the methodology page lists 18 checks and 4 levels`: 18 links to `/checks/…`, four stamps in the evidence table, every `[data-ui="cite"] a` leads to a `SOURCES` URL, `expectNoAxeViolations`, `cache-control` holds `s-maxage`.
  - `a link-preview bot gets a whole check page` (fact V7: Next.js renders the page again for it, and `checkPageData` highlights again at request time): `request.get('/checks/reach.robots-ai', { headers: { 'user-agent': 'Twitterbot/1.0' } })` answers 200 and its body holds `data-ui="code-block"` and `class="shiki botside"`; `request.get('/checks/not-a-check', …)` with the same header answers 404.
- [ ] **Step 8: Run** `pnpm test:e2e test/e2e/docs.spec.ts > "<your scratch folder>/e2e.log" 2>&1`. Expected: PASS. The build's route table lists `○` pages under `/checks/[id]` (the first few, then a count of the rest).
- [ ] **Step 9: Verify.** `pnpm lint && pnpm typecheck && pnpm test`, `npx prettier --check .`.
- [ ] **Step 10: Commit** `feat: methodology page and a page for each of the 18 checks`.

---

### Task 8 [P]: Tools

**Files:**
- Create: `lib/tools/params.ts`, `app/tools/page.tsx`, `app/tools/ai-robots-txt/page.tsx`, `app/tools/product-json-ld/page.tsx`, `components/tools/tool-form.tsx`, `components/tools/tool-output.tsx`
- Test: `lib/tools/params.test.ts`, `components/tools/tools.test.tsx`, `test/e2e/tools.spec.ts`

**Interfaces:**
- Consumes: Task 2 (`genericFixContext`, `RawParams`, `firstValue`, `asPlatform`, view types, `checkPath`), Task 5 (`snippetView`), Task 3 (primitives, `pageMetadata`), Milestone 2 (`generateFix`, `TRAINING_TOKENS`, `PLACEHOLDER_ORIGIN`, `platformName`), `normalizeInput`, `getCheck`, `parseRobots`, `isAllowed`.
- Produces:

```ts
// lib/tools/params.ts
export interface RobotsToolInput { platform: Platform; training: 'allow' | 'block'; site: string } // `site` as typed; '' when empty
export function readRobotsTool(raw: RawParams): RobotsToolInput;      // defaults: html, allow, ''
export function robotsToolContext(input: RobotsToolInput): FixContext;
export interface ProductToolInput { platform: Platform }
export function readProductTool(raw: RawParams): ProductToolInput;    // default: shopify
export function productToolContext(input: ProductToolInput): FixContext;
export interface ToolResult { title: string; why: string; effort: string; role: string; platformName: string; snippet: SnippetView | null }
export function toolResult(fixId: FixId, ctx: FixContext, highlightFn?: (code: string, lang: SnippetLang) => Promise<string>): Promise<ToolResult>;
// components/tools/
export function ToolForm(props: { action: string; legend: string; children: ReactNode }): ReactElement; // <form method="get">
export function PlatformField(props: { value: Platform }): ReactElement;                                // five radios in a fieldset
export function ToolOutput(props: { result: ToolResult }): ReactElement;
```

The tools are the fix kit without a scan. `robotsToolContext`: `genericFixContext(platform, …)` with `robots.blockedTraining` set to `[...TRAINING_TOKENS]` when `training` is `block` (the generator then writes the opt-out group) and `[]` otherwise; when `normalizeInput(site)` accepts the typed site, `origin` and `host` are that URL's and `sitemapUrl` is `<origin>/sitemap.xml`; otherwise they stay the placeholder and `null`. `productToolContext`: `genericFixContext(platform)`, with no override. The draft of this plan offered an SEO-plugin choice here; the generator answers a context with a plugin with the caveat "Botside saw Yoast SEO on this site…" (fact V22), which a tool without a scan must not say, so the tool never sets `seoPlugin` and the page says the general thing in its own sentence (below). Whatever is typed reaches a snippet only through the generators' own `safeOrigin` and `safeUrl` (rule S2).

- [ ] **Step 1: Write `lib/tools/params.test.ts`.**
  - `readRobotsTool({})` is `{ platform: 'html', training: 'allow', site: '' }`; `platform: 'evil'` falls back to `html`; `training: 'block'` is kept and anything else is `allow`; `site` is trimmed and cut at 2,048 characters.
  - `robotsToolContext` for `site: 'tidewater.example'` has `origin: 'https://tidewater.example'` and `sitemapUrl: 'https://tidewater.example/sitemap.xml'`; for `site: HOSTILE`, `'http://127.0.0.1'` and `''` it has `PLACEHOLDER_ORIGIN` and `sitemapUrl: null`; `JSON.stringify` of the context for `site: HOSTILE` holds no `HOSTILE_MARKERS` entry.
  - `toolResult('robots-ai-rules', robotsToolContext({ platform: 'html', training: 'block', site: '' }))`: a `code` snippet whose text, parsed with `parseRobots`, disallows `GPTBot` at `/` and allows `OAI-SearchBot` and `Googlebot`; with `training: 'allow'` it allows `GPTBot` too. For each of the five platforms the snippet is not `null`.
  - `readProductTool({})` is `{ platform: 'shopify' }`, and `platform: 'evil'` falls back to `shopify`; `productToolContext({ platform: 'wordpress' })` has `seoPlugin: null` and `woocommerce: true`. `toolResult('product-jsonld', …)` for `shopify` is Liquid with the file name `snippets/botside-product-jsonld.liquid`, for `wordpress` PHP. **No finding without a scan (fact V22):** for both tools and all five platforms, no caveat and no step of the result matches `/Botside (saw|found|did not detect)|Your current /`.
- [ ] **Step 2: Write `components/tools/tools.test.tsx`.** `ToolForm` renders `form[method="get"]` with the given `action`, a `fieldset` with the `legend`, and a submit button `Generate`. `PlatformField` renders five `input[type="radio"][name="platform"]` with labels from `platformName`, the given one `checked`. `ToolOutput` renders `<section data-ui="tool-output">` with the title, the `why` (the two fixes the tools use have a `why` that is true without a scan, fact V22), a `SnippetBlock`, and for `snippet: null` the sentence `There is no <platformName> version.` Everything rendered with `HOSTILE` as text has no `inertProblems`.
- [ ] **Step 3: Run** both. Expected: FAIL.
- [ ] **Step 4: Implement, pages included.** Read `node_modules/next/dist/docs/messages/blocking-prerender-runtime.md` and `…/functions/connection.md` first.
  - `/tools` (static, `ensureStatic = 'navigation'`): `PageShell` titled `Tools`, the sentence `These are the generators the report uses, without a scan.`, and two ruled entries that link to the tools with their `PAGES` descriptions.
  - `/tools/ai-robots-txt` (dynamic): `export const instant = false`; the page awaits `searchParams`, then `connection()` (U4, U5), builds the context and awaits `toolResult('robots-ai-rules', ctx)`. Content: `PageShell` with the `PAGES.toolRobots` title; a lede with the `Stamp` of `reach.robots-ai` and a link `How Botside checks this` to its check page; the form (platform radios; a radio pair `AI training crawlers`: `Leave them alone` and `Opt out of AI training`; an optional text field `Your site (optional): used for the Sitemap line`); then `ToolOutput`; then a `UrlForm` labelled `Check a page with Botside`.
  - `/tools/product-json-ld` (dynamic, same pattern): the stamp of `google.product-listing`; the form (platform radios only); `ToolOutput` for `product-jsonld`; when the platform is `wordpress`, the sentence `On WordPress, an SEO plugin such as Yoast SEO or Rank Math can replace WooCommerce's product data, and then this filter changes nothing: view the page source after adding it, and use the plugin's schema settings if the data is unchanged.`; the sentence `Fill in only what your pages say: structured data must match the visible page.` with a `Cite` of `google-ai-features`.
  - Both dynamic pages use static `metadata` from `pageMetadata(PAGES.…)`; `generateMetadata` must not read `searchParams`.
- [ ] **Step 5: Run.** Expected: PASS.
- [ ] **Step 6: Write `test/e2e/tools.spec.ts`.**
  - `the robots tool generates for the chosen platform without JavaScript`: with `javaScriptEnabled: false`, `/tools/ai-robots-txt` shows a `txt` code block that holds `User-agent: *`; choose `WordPress` and `Opt out of AI training`, submit; the address holds `platform=wordpress` and `training=block`, and a `[data-ui="code-block"][data-lang="php"]` holds `robots_txt`.
  - `a hostile site value never reaches the output`: open `/tools/ai-robots-txt?platform=webflow&site=` + the URL-encoded hostile string of the hostile fixture (Webflow, because its last step names the site's address; the Next.js and HTML versions name it only in a `Sitemap` line, which a refused site does not get); no dialog opens; the text of `[data-ui="tool-output"]` holds `https://your-site.example/robots.txt` and neither `alert(1)` nor `{{`. The same address with `site=tidewater.example` holds `https://tidewater.example/robots.txt`, and with `platform=html` a line `Sitemap: https://tidewater.example/sitemap.xml`.
  - `the product tool shows Liquid for Shopify and PHP for WordPress`.
  - `the tool pages fetch nothing and have no axe violations`: reset the fixture log, open the three pages (the two forms once more with parameters), `expectNoAxeViolations` on each; the log is empty; `/tools` has `s-maxage` in `cache-control`, the two forms `no-store`.
- [ ] **Step 7: Run** `pnpm test:e2e test/e2e/tools.spec.ts > "<your scratch folder>/e2e.log" 2>&1`. Expected: PASS; the `next start` log holds no `unstable value` error (fact V3).
- [ ] **Step 8: Verify.** `pnpm lint && pnpm typecheck && pnpm test`, `npx prettier --check .`.
- [ ] **Step 9: Commit** `feat: standalone robots.txt and Product JSON-LD tools`.

---

### Task 9 [P]: The report page

**Files:**
- Create: `app/report/page.tsx`, `app/report/_live.tsx`, `app/api/export/route.ts`, `test/e2e/report.spec.ts`
- Test: `app/api/export/route.test.ts`, `test/e2e/report.spec.ts`

**Interfaces:**
- Consumes: Task 1 (`getRuntime`, `decideScan`, `callerFrom`, `isCrossSite`, `resolveTarget`, `LiveAudit`, e2e support), Task 2 (`readReportParams`, `PAGES`, `reportPath`, `refusalMessage`, `catalogViewFor` stub, `FETCH_IDS` labels), Task 3 (`PageShell`, `BotPanel`, `pageMetadata`), Task 5 (`buildReportView`, `fetchRowView`, `liveTabHref`), Task 6 (`Report`, `FetchRow`, `RefusalPanel`, `FreshScan`, `EmptyState`), Milestone 2 (`toMarkdown`), `problem`, `siteUrl`.
- Produces: `/report` and `GET /api/export`.

`GET /api/export?url=…[&platform=…]` answers from the report cache only:

| Condition | Response |
|---|---|
| `Sec-Fetch-Site` says another site | `403` problem `cross-site` |
| no `url` | `400` problem `invalid-request` |
| the URL policy refuses it | `400` problem `invalid-url` or `blocked-url` |
| no cached report | `404` problem `not-found`, detail `No report is cached for this address. Scan it first.` |
| a cached report | `200`, `Content-Type: text/markdown; charset=utf-8`, `Content-Disposition: attachment; filename="botside-<host>.md"` (the host when it matches `/^[a-z0-9.-]+$/`, else `report`), `Cache-Control: no-store`, `X-Robots-Tag: noindex`; the body is `toMarkdown(report, { platform, siteUrl: siteUrl() })` with the `platform` parameter when it is a platform id |

It never calls `runtime.audit`, `runtime.start` or the limiter.

- [ ] **Step 1: Read first.** Facts V1 to V4 and V18; `node_modules/next/dist/docs/app/guides/streaming.md` ("The HTTP contract", "Nested boundaries"); `…/messages/blocking-prerender-runtime.md` ("Allow blocking route"); `…/functions/connection.md`; `…/file-conventions/route-segment-config/maxDuration.md`.
- [ ] **Step 2: Confirm the slow page.** `fixtures/sites/selftest/site.ts` has the route `/slow-page` (Task 1 added it) and `pnpm test fixtures/sites.test.ts` passes. This task changes no fixture.
- [ ] **Step 3: Write `app/api/export/route.test.ts`** in the manner of `app/api/audit/route.test.ts` (import `GET`, spy on `getRuntime()`'s `peek`): one test per row of the table; the body for `platform=webflow` equals `toMarkdown(report, { platform: 'webflow', … })`; a report whose host is `{{7*7}}.example` gets the file name `botside-report.md`; spies on `runtime.audit`, `runtime.start` and `runtime.limiter.hit` were never called.
- [ ] **Step 4: Run.** Expected: FAIL. **Implement the route** (`export function GET(request: Request)`; read the URL with `new URL(request.url).searchParams`). Run again. Expected: PASS.
- [ ] **Step 5: Write the page.**

```tsx
// app/report/page.tsx
export const instant = false;   // a blocking route on purpose: a cached report must be complete HTML (fact V1)
export const maxDuration = 60;
export const metadata: Metadata = pageMetadata({ ...PAGES.report, index: false });

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function ReportPage({ searchParams }: { searchParams: SearchParams }) {
  const params = readReportParams(await searchParams);
  const caller = callerFrom(await headers());
  await connection(); // nothing below runs in a prerender or a prefetch (fact V3)
  if (params.url === null) return <PageShell title={PAGES.report.title} width="report"><EmptyState /></PageShell>;
  const decision = await decideScan(getRuntime(), { rawUrl: params.url, rescan: params.rescan, caller });
  switch (decision.kind) {
    case 'refused': /* PageShell + RefusalPanel with refusalMessage(decision.refusal), prefilled with params.url */
    case 'ask':     /* PageShell titled with the host + FreshScan */
    case 'report':  /* PageShell titled with the host + <CachedReport …/>: awaited in place, no Suspense above it */
    case 'scanning':/* PageShell titled with the host + <ScanStream …/> */
  }
}
```

`app/report/_live.tsx` holds the asynchronous parts, which only wrap synchronous components:

```tsx
export async function CachedReport(props: { report: AuditReport; params: ReportParams; rescanWaitSeconds: number | null }): Promise<ReactElement>;
// buildReportView(report, { mode: 'live', platform: params.platform, tabHref: liveTabHref(report.url), siteUrl: siteUrl(), rescanWaitSeconds })
// then catalogViewFor(getRuntime(), { report, shown: view.platform.shown, platform: params.platform, notice: params.catalogNotice, sort: params.sort })
// then <Report view={view} catalog={catalog} />
export function ScanStream(props: { audit: LiveAudit; params: ReportParams }): ReactElement;
export async function LiveRow(props: { id: FetchId; row: Promise<FetchSummary | null> }): Promise<ReactElement>; // <FetchRow row={fetchRowView(id, await row)} />
export async function LiveReport(props: { audit: LiveAudit; params: ReportParams }): Promise<ReactElement>;      // awaits audit.outcome; a report → CachedReport; an error → RefusalPanel
```

`ScanStream` renders `<section data-ui="scan">`: a `BotPanel` (`motion="scan"`, label `Scan progress`, title `BotsideBot is fetching <host>`) with `<ol data-ui="fetch-rows">` holding, for each of `FETCH_IDS`, `<Suspense fallback={<FetchRow row={fetchRowView(id, 'pending')} />}><LiveRow id={id} row={audit.rows[id]} /></Suspense>`; then `<noscript>` with `This scan streams its progress and needs JavaScript to show it. Without JavaScript, open this address again in about half a minute: a finished report needs none.` and a plain link to `reportPath(audit.url, { platform: params.platform })`; then `<Suspense fallback={<p data-ui="report-pending">The report appears here when the last request has finished.</p>}><LiveReport audit={audit} params={params} /></Suspense>`. The page title's host is `URL.parse(url)?.host`, shown as text. Every state answers 200 (see "The report page").

- [ ] **Step 6: Write `test/e2e/report.spec.ts`** (`test.use(asClient(21))`; a fresh `?never=<n>` address stands for "never scanned"; scans happen only where a test says so. A test that needs "the cached lumen report" first calls `ensureReport(page, SCANS.lumen)` with the default page, also when it then opens a context without JavaScript, and resets the fixture log after it: for a cached address that fetches nothing and counts against no limit, so every test also passes when it runs alone):
  1. `a cold direct hit shows the fresh-scan form and fetches nothing` (Review Focus 1): reset the fixture log; `page.goto(reportHref(<never-scanned address on brightside-ceramics.example>))`; `[data-ui="fresh-scan"]` is visible and `[data-ui="report"]` is absent; the fixture log is `[]`; the response has `x-robots-tag: noindex`; after `page.reload()` the form is still there and the log is still `[]` (fact V4: the reload of a typed address repeats `Sec-Fetch-Site: none`).
  2. `a same-origin fetch that is not a navigation fetches nothing` (Review Focus 1): with `request.get` and each of these header sets, the body holds `data-ui="fresh-scan"` and the log stays `[]`: `sec-fetch-site: same-origin` with `sec-fetch-mode: cors`; `sec-fetch-site: cross-site` with `navigate`; `same-origin` with `navigate` and `sec-purpose: prefetch`; no Fetch Metadata at all.
  3. `a request from BotsideBot is refused`: `request.get` with `user-agent: BOT_USER_AGENT`, `sec-fetch-site: same-origin` and `sec-fetch-mode: navigate` shows `data-ui="refusal"` with `data-code="self-scan"`; the log is `[]`.
  4. `a same-origin submit streams the rows, then the report`: `submitScan(page, SCANS.slow)`; wait for `[data-row="robots"][data-state="done"]`; at that moment `[data-ui="report"]` has count 0 and `[data-row="page"][data-state="pending"]` is visible; then `[data-ui="report"]` becomes visible within 20 s and no `[data-state="pending"]` row is left; the fixture log starts with `/robots.txt` and holds `/slow-page`.
  5. `a cached report is in the HTML before any streamed segment` (Review Focus 2): `ensureReport(page, SCANS.lumen)`; reset the log; the text of `request.get(reportHref(SCANS.lumen))` holds `data-ui="report"` and `data-ui="fix"`, and the first `data-ui="report"` comes before the first `<div hidden id="S:` (or there is none); the log is `[]`.
  6. `a cached report renders with JavaScript disabled` (Review Focus 2): in a context with `javaScriptEnabled: false`, the cached lumen report shows `[data-ui="report"]`, the score and a `pre.shiki`; a `Details` summary opens on click; the header tab `Webflow` leads to an address with `platform=webflow` and Webflow snippets; `[data-ui="copy"]` is not visible; the log is `[]`.
  7. `switching platform fetches nothing and changes the snippets` (Review Focus 1): on the cached lumen report, for each of `wordpress`, `webflow`, `nextjs` and `html`: the header tab gets `aria-current="true"`, every `[data-ui="snippet"]` has that `data-platform`, and for `wordpress` a `[data-lang="php"]` code block exists; `platform=evil` shows the detected platform as current; the log stays `[]`.
  8. `a fix's own tab keeps the reader at that fix`: a tab inside `#fix-product-jsonld` leads to an address that ends `#fix-product-jsonld`, and that element is in the viewport.
  9. `a site that cannot be assessed says so, and a re-scan inside the cooldown waits`: `ensureReport(page, SCANS.cooldown)` (this test makes the scan itself, so the cooldown is running) shows `[data-ui="score"][data-assessable="false"]` with `Not assessable`; reset the log; click `Re-scan`; the address holds `rescan=1`, the page shows the cached report and a notice matching `/You can re-scan in \d+ seconds?\./`; the log is `[]`.
  10. `the hostile fixture renders inert` (Review Focus 3): collect `dialog` events; `ensureReport(page, SCANS.hostile)`; then each of the five platforms; no dialog opened; `[data-ui="report"] script` has count 0; no element inside the report has an attribute that starts with `on`; the report's text holds `</script><script>alert(1)</script>`; the body of `request.get(exportPath(SCANS.hostile))` holds none of `<script>alert`, `{{ 7*7 }}`, `<?php echo 1`.
  11. `the report sends the security headers and no CORS header`: for the cached lumen report: `x-robots-tag: noindex`, a `content-security-policy` that holds `default-src 'self'`, `x-content-type-options: nosniff`, a `referrer-policy`, `cache-control` holding `no-store`, no `access-control-allow-origin`; the page has `meta[name="robots"]` whose content holds `noindex`.
  12. `copying the Markdown and the client e-mail works`: with clipboard permissions, `Copy as Markdown` puts text that starts `# AI-readiness report: lumen-candle.example` on the clipboard; the e-mail disclosure's copy button puts text that starts `Subject: ` there.
  13. `the empty state and a refused address`: `/report` shows `[data-ui="empty-state"]`; submitting `http://127.0.0.1/` through its form shows `[data-ui="refusal"][data-code="blocked-url"]`; the log is `[]`.
  14. `the report states have no axe violations`: the empty state, the fresh-scan state and the cached lumen report each pass `expectNoAxeViolations`; at a 390 by 844 viewport the cached report does not overflow sideways.
- [ ] **Step 7: Run** `pnpm test:e2e test/e2e/report.spec.ts > "<your scratch folder>/e2e.log" 2>&1`. Expected: PASS. Then read the app server's part of the log: no `unstable value` error and no `blocking` error. The build's route table lists `ƒ /report`.
- [ ] **Step 8: State the rulings** in your report under the heading `Rulings` (Task 14 writes them into `docs/decisions.md`): `/report` is a blocking dynamic route so that a cached report needs no JavaScript; it answers 200 in every state, refusals included, because a streamed page has sent its status first; a scan in progress needs JavaScript to show its rows, and says so; an address that holds `rescan=1`, reloaded after the cooldown by the visitor who made the re-scan, scans again and counts against that visitor's limits, while anybody who opens the same address from outside gets the cached report (fact V4); the Markdown export is a cache-only GET route, so "copy" and "download" share one source and the page does not carry the Markdown twice.
- [ ] **Step 9: Verify.** `pnpm lint && pnpm typecheck && pnpm test`, `npx prettier --check .`, then the whole `pnpm test:e2e`.
- [ ] **Step 10: Commit** `feat: the report page with its scan trigger rule and streamed scan`.

---

### Task 10 [P]: Sample data: the file-backed fetch, the lumen catalog and the built samples

**Files:**
- Create: `fixtures/resolve.ts`, `fixtures/offline.ts`, `fixtures/sites/lumen/public/products.json`, `fixtures/sites/lumen/ajax/amber-glow-candle.json`, `fixtures/sites/lumen/ajax/cedar-and-sage-candle.json`, `fixtures/sites/lumen/ajax/wick-trimmer.json`, `lib/samples/registry.ts`, `lib/samples/build.ts`, `lib/samples/hero.ts`, `app/_data/samples.ts`
- Modify: `fixtures/server.ts` (answer through the resolver), `fixtures/sites/lumen/site.ts` (three `.js` routes), `fixtures/sites.test.ts` (the lumen catalog)
- Test: `fixtures/offline.test.ts`, `lib/samples/registry.test.ts`, `lib/samples/build.test.ts`, `lib/samples/hero.test.ts`

**Interfaces:**
- Consumes: Task 2 (`SAMPLE_SLUGS`, `SampleSlug`, `samplePath`, view types), Task 5 (`buildReportView`, `sampleTabHref`, `catalogView`), `useFixtureReports` (Task 2), Milestone 2 (`sampleCatalog`, `fixesForReport`, `platformName`), `runAudit`, `checkUrl`, `LIMITS`, `FIXTURE_SITES`, `startFixtureServer`, `createFixtureFetch`, `siteUrl`.
- Produces:

```ts
// fixtures/resolve.ts — moved out of server.ts; bodies unchanged
export interface ResolvedResponse { status: number; headers: Record<string, string>; body: Buffer | string | undefined; delayMs?: number; stallAfterHeaders?: boolean }
export function resolveFixture(
  site: { dir: string; definition: SiteDefinition },
  request: { path: string; query: URLSearchParams; headers: Record<string, string> },
): Promise<ResolvedResponse>; // routes, then public/, then fallback, then 404; headers merged as the server merges them

// fixtures/offline.ts
export interface OfflineSite { publicOrigin: string; dir: string; definition: SiteDefinition }
export function createOfflineFetch(sites: readonly OfflineSite[], options?: { userAgent?: string }): SafeFetch; // reads files, opens no socket, never throws

// lib/samples/registry.ts
export const SAMPLE_CLOCK = '2026-12-06T10:00:00.000Z';
export interface SampleEntry { slug: SampleSlug; fixture: 'lumen' | 'northlight' | 'fernhill'; url: string; brand: string; title: string; blurb: string }
export const SAMPLES: Readonly<Record<SampleSlug, SampleEntry>>;
export const HERO = { slug: 'shopify-store', productName: 'Amber Glow Candle', price: '$34.00' } as const;

// lib/samples/build.ts
export interface SampleData { report: AuditReport; catalog: CatalogSample | null }
export function sampleSites(root?: string): OfflineSite[];                         // the three sites under <root>/fixtures/sites; root defaults to process.cwd()
export function buildSample(slug: SampleSlug, root?: string): Promise<SampleData>; // rejects when the audit is refused: a sample that cannot be built must fail the build

// lib/samples/hero.ts
export interface HeroDemo {
  brand: string; host: string; path: string; productName: string; price: string;
  excerpt: string;                                                  // the start of the bot view's excerpt, cut at a word, at most 420 characters
  chips: { label: string; state: FactState | 'not-in-html'; text: string }[];
  sampleHref: string;
}
export function heroDemoFrom(data: SampleData): HeroDemo;
export interface SampleTeaser { slug: SampleSlug; title: string; brand: string; platformName: string; finding: string; href: string }
export function teaserFrom(entry: SampleEntry, data: SampleData): SampleTeaser;

// app/_data/samples.ts — each function starts with 'use cache' and cacheLife('max')
export interface SamplePage { entry: SampleEntry; view: ReportView; catalog: CatalogView }
export function samplePage(slug: SampleSlug, platform: Platform | null): Promise<SamplePage>;
export function heroDemo(): Promise<HeroDemo>;
export function sampleTeasers(): Promise<SampleTeaser[]>;
```

`SAMPLES`, verbatim (URLs as in "Fixture facts for Milestone 3"):

| Slug | `brand` | `title` | `blurb` |
|---|---|---|---|
| `shopify-store` | `Lumen Candle Co.` | `A Shopify product page` | `A candle shop whose price exists only in structured data, whose reviews load in the browser, and whose robots.txt turns some AI crawlers away.` |
| `webflow-site` | `Northlight Studio` | `A Webflow business site` | `An architecture studio's home page: readable and open to crawlers, with one metadata gap.` |
| `wordpress-store` | `Fernhill Botanics` | `A WordPress and WooCommerce product page` | `A plant shop where every scored check passes. Botside says so, and lists what Google still recommends.` |

How the build reads fixtures (the decision this task carries out): **the engine runs at build time over the bundled fixture folders through `createOfflineFetch`, which answers each request from `fixtures/sites/<slug>/` with the same resolver the fixture server uses.** No socket is opened, so `pnpm build` needs neither the network nor `pnpm fixtures`. The functions of `app/_data/samples.ts` are `'use cache'` scopes, so the pages that call them are static (fact V6), and `next.config.ts` (Task 1) puts the three folders into every route's file trace (fact V20), because Next.js runs these functions again at request time: for every link-preview bot (fact V7), and when a deployment regenerates a page after 30 days.

`createOfflineFetch`, per call: `checkUrl` (a refusal keeps its code) → an origin that is not one of the sites is `{ ok: false, code: 'dns', ms: 0 }` → `resolveFixture` with the headers `user-agent` (default `BotsideBot/1.0 (offline sample)`) and `accept` (the option, else `*/*`) → `stallAfterHeaders` is `timeout`; `delayMs` is ignored → a 301, 302, 303, 307 or 308 with a `location` is followed (resolved against the current URL, `options.allowUrl` asked for the hop and a refusal returned as `robots-disallowed` with its `url`, at most `LIMITS.maxRedirects` hops, else `too-many-redirects`) → otherwise `{ ok: true, finalUrl, status, headers, body, bytes, truncated, redirects, ms: 0 }` with lower-case header names, the body as UTF-8 text cut at `options.maxBytes ?? LIMITS.maxHtmlBytes`, and `bytes` the byte length of what was kept. Any throw becomes `{ ok: false, code: 'network', ms: 0 }`. It refuses nothing by content type: every file of the three sample sites is HTML, text, XML or JSON, which `SafeFetch` reads, and the parity tests below would show a difference.

- [ ] **Step 1: Move the resolver.** Move `routeResponse`, `staticResponse`, the content-type table, `contentTypeFor` and `mergeHeaders` from `fixtures/server.ts` into `fixtures/resolve.ts` behind `resolveFixture`, and make `answerSite` call it. In the server today `answerSite` picks the response (`routeResponse`, then `staticResponse`, then the site's `fallback`, then `NOT_FOUND`) and `send` reads the file and merges the headers: those two parts become the resolver; `send` keeps the delay, the stall and the socket, and `SITES_DIR`, `loadSite` and the control server stay where they are. `SiteDefinition` and the route types move with them and stay re-exported from `fixtures/server.ts`, so no site file changes its import (the site files import the type only, which is why `lib/samples` can import a site definition without pulling the HTTP server into the build). Move, do not rewrite: `pnpm test fixtures` passes without a changed test.
- [ ] **Step 2: Author the lumen catalog** exactly as the table "The lumen catalog" says, in the shapes of the tidewater files; add the three routes `'/products/<handle>.js': { file: 'ajax/<handle>.json' }` to `fixtures/sites/lumen/site.ts`. Descriptions are natural product copy; write the short ones with fewer than 30 words and count them. In `fixtures/sites.test.ts` add: lumen's `/products.json` parses with 8 products whose handles are the table's, in order; `/products/wick-trimmer.js` parses and `/products/candle-care-kit.js` answers 404; every image URL in the list is on `https://lumen-candle.example`. The existing lumen assertions and every golden cell stay as they are (an audit of the product page never requests the product list).
- [ ] **Step 3: Write `fixtures/offline.test.ts`.**
  - **Review Focus 4, `answers like the fixture server for every sample request`:** start the fixture server for `lumen`, `northlight` and `fernhill`; with `real = createFixtureFetch(server)` and `offline = createOfflineFetch(sampleSites())`, for every one of these requests both results have the same `ok`, `status`, `finalUrl`, `body`, `bytes`, `truncated` and `redirects`, and the same `content-type`, `powered-by` and `x-shopid` headers: per site `/robots.txt`, the entry path, the entry path with `accept: 'text/markdown'`, `/llms.txt`, `/agents.md`, `/.well-known/ucp`, `/sitemap.xml`, `/wp-sitemap.xml`, `/nope`; for lumen also `/products.json?limit=50`, `/products/amber-glow-candle.js` and `/products/candle-care-kit.js`.
  - With the `selftest` site: `/moved` is followed to `/` with `redirects: ['https://selftest.example/']`; with `allowUrl: () => false` it is `robots-disallowed` and names that URL; `/stall` is `timeout`; `maxBytes: 10` gives `truncated: true` and `bytes: 10`.
  - `https://unknown.example/` is `dns`; `http://127.0.0.1/` is `blocked-url`; `'not a url'` is `invalid-url`; a site whose folder does not exist answers 404 and does not throw.
  - `fixtures/offline.ts` and `fixtures/resolve.ts`, read as text, hold none of `node:http`, `node:net`, `node:dns`, `undici` and `fetch(`.
- [ ] **Step 4: Write `lib/samples/registry.test.ts`, `build.test.ts` and `hero.test.ts`.**
  - Registry: the keys are `SAMPLE_SLUGS`; each `url` is its fixture's `publicOrigin` plus `entryPath` from `fixtures/manifest.ts`; `HERO.productName` and the digits of `HERO.price` (`34.00`) occur in the lumen product page's HTML.
  - **Review Focus 4, `a sample equals an audit through the fixture server`:** for each slug, `buildSample(slug)`'s report deep-equals the report of `runAudit(url, { fetch: createFixtureFetch(server), selfOrigins: [], now: () => new Date(SAMPLE_CLOCK) })` once every `fetches[].ms` is set to 0 on both sides.
  - Per slug, against "Fixture facts for Milestone 3": the detected platform; the ids of `reportSections(report).fixList` in order; `fixesForReport(report).map((f) => f.fix.id)`. The blurbs are true: lumen's bot view has `Price` as `jsonld-only`, and `read.reviews-visible` and `reach.robots-ai` are `warn`; northlight's fix list is exactly `read.metadata-in-head`; fernhill's fix list is empty and `google.product-recommended` is `warn`.
  - The lumen catalog: `requestCount` 10, `detailsRead` 3, the gaps by handle and the summary sentence of the table; northlight and fernhill have `catalog: null`.
  - Determinism: two builds are deep-equal; `report.fetchedAt` is `SAMPLE_CLOCK`; the data survives a JSON round trip and is under 500 KB. `buildSample('shopify-store', '/nonexistent')` rejects with an error that names the slug.
  - Hero: `heroDemoFrom(await buildSample('shopify-store'))` has an `excerpt` of at most 420 characters that ends with `…`, starts like the report's excerpt, contains `HERO.productName` and does not contain `34.00`; its chips are the four facts with their states (`Price` is `jsonld-only`, text `only in structured data`) plus `{ label: 'Reviews', state: 'not-in-html', text: 'not in the HTML' }`, present because `read.reviews-visible` warned; `sampleHref` is `samplePath('shopify-store')`. `teaserFrom`: the finding is `4 checks to fix` for lumen, `1 check to fix` for northlight and `Nothing to fix in the scored checks` for fernhill (counted from the report, never typed).
- [ ] **Step 5: Run** the four files. Expected: FAIL.
- [ ] **Step 6: Implement** `fixtures/offline.ts`, `lib/samples/*` and `app/_data/samples.ts`. `sampleSites` imports the lumen definition statically (`import { site as lumen } from '@/fixtures/sites/lumen/site'`; northlight and fernhill have no `site.ts`, so their definition is `{}`) and builds each `dir` as `path.join(root, 'fixtures', 'sites', slug)`. `buildSample` runs `runAudit(entry.url, { fetch, selfOrigins: [], now: () => new Date(SAMPLE_CLOCK) })` and, for the Shopify sample, `sampleCatalog(report.origin, { fetch, now })`. `samplePage` builds the view with `mode: 'sample'`, `tabHref: sampleTabHref(slug)` and `siteUrl: siteUrl()`, and the catalog with `catalogView(sample, { sort: 'gaps', sortHref: null, csvHref: null })` or `{ kind: 'none' }`. `app/_data/samples.ts` has no unit test (it needs Next's cache scope); Task 13 proves it through the build and the browser.
- [ ] **Step 7: Run.** Expected: PASS.
- [ ] **Step 8: Prove the build is offline.** Add a temporary page `app/styleguide/sample-preview/page.tsx` that awaits `samplePage('shopify-store', null)` and prints `view.host` and `view.fixList.length` (`ensureStatic = 'navigation'`). With no fixture server running, `pnpm build` succeeds and lists that page as `○` with `30d  1y`. Delete the temporary page before you commit; paste the route line into your report. Before you delete it, run `pnpm start` on a free port and request the page with `curl -A 'Twitterbot/1.0'`: it answers 200 with the same host and count, rendered at request time (fact V7).
- [ ] **Step 9: State the rulings** in your report under the heading `Rulings` (Task 14 writes them into `docs/decisions.md`): how the build reads fixtures and why (above); the Shopify sample is the lumen product page, because its report shows the most fixes and is the hero's subject; lumen gained a product list so that the sample can show the product data section; `lib/samples` is the first `lib/` module that imports from `fixtures/`; samples carry a fixed clock and zero request times, and the sample page says it is a sample.
- [ ] **Step 10: Verify.** `pnpm lint && pnpm typecheck && pnpm test`, `npx prettier --check .`, `pnpm test:e2e` (existing specs still pass with the moved resolver).
- [ ] **Step 11: Commit** `feat: sample reports built from the bundled fixtures without a network`.

---

### Task 11 [P]: About, Bot and Privacy pages, and Botside's own agent-facing files

**Files:**
- Create: `lib/site-files.ts`, `app/about/page.tsx`, `app/bot/page.tsx`, `app/privacy/page.tsx`, `app/llms.txt/route.ts`, `app/robots.ts`, `app/sitemap.ts`, `app/opengraph-image.tsx`, `components/og/share-card.tsx`, `app/fonts/og/bricolage-grotesque-latin-700-normal.woff`, `app/fonts/og/jetbrains-mono-latin-500-normal.woff`
- Test: `lib/site-files.test.ts`, `test/e2e/site-files.spec.ts`

**Interfaces:**
- Consumes: Task 2 (`PAGES`, `indexablePaths`, `checkPath`, `samplePath`, `POLICY`, `TOKENS`, `highlight`), Task 3 (primitives, `pageMetadata`), Task 1 (`AUTHOR`, `repoUrl`), `CHECKS`, `EVIDENCE_LABELS`, `botUserAgent`, `siteUrl`, `AI_BOTS`, `parseRobots`, `isAllowed`, `contentSignalsFor`, `textFileFromFetch`.
- Produces:

```ts
// lib/site-files.ts — plain data; the three route files only hand it to Next
export function llmsTxt(site: string): string;
export function robotsFile(site: string): { rules: { userAgent: string; allow: string; disallow: string[]; other: Record<string, string> }[]; sitemap: string };
export function sitemapEntries(site: string, lastModified: Date): { url: string; lastModified: Date }[];
```

- `robotsFile(site)`: one rule `{ userAgent: '*', allow: '/', disallow: ['/api/'], other: { 'Content-Signal': 'search=yes, ai-input=yes' } }` and `sitemap: site + '/sitemap.xml'`. `/report` is not disallowed: its `noindex` header must stay readable to crawlers.
- `sitemapEntries`: one entry per `indexablePaths()`.
- `llmsTxt(site)`: `# Botside`, a block quote (`> Botside fetches a web page the way an AI crawler that runs no JavaScript does, shows what the crawler receives, rates each finding by the strength of its evidence and gives fix code for Shopify, WordPress, Webflow, Next.js and plain HTML.`), then three sections of Markdown links with absolute URLs: `## Use` (the landing page as `Scan a page`, the three sample reports, the two tools), `## How it works` (methodology, BotsideBot, privacy, about), `## Checks` (the 18 checks, each `- [<title>](<url>): <EVIDENCE LABEL>, <scope>`). LF only, one final newline.

**The pages** (static; `PageShell` with the `PAGES` title; sentences verbatim; `{x}` is `POLICY.x`; `[id]` is a `Cite`).

`/about`. Put the comment `{/* OWNER REVIEW: this paragraph describes the author. Confirm or replace it before launch. */}` above the second section.
1. `Why it exists`: `Free scanners that grade a site for AI crawlers exist, Shopify's own [shopify-readiness-scanner] and Cloudflare's [cloudflare-agent-readiness] among them. They end with a score. Botside starts where they stop: it gives the fix for your platform, and it labels every check with how much evidence stands behind it.`
2. `Who builds it`: `Botside is built by {AUTHOR.name}, a web developer who works on Shopify, Webflow, WordPress and Next.js sites: themes and Liquid, CMS builds, storefront fixes and the technical side of search.` and a primary `ButtonLink` `Hire the author`.
3. `How it is built`, a list: `Next.js with React Server Components, TypeScript and Tailwind CSS.` · `No database, no accounts, no cookies, no analytics.` · `Every fix snippet is parsed in tests, and the Liquid and TypeScript ones are also run.` · `The fetcher refuses private addresses, checks every redirect again and obeys robots.txt.` · `Open source under the MIT licence.` with a link `Read the source` only when `repoUrl()` is not null.
4. `What it is not`: `Botside does not track what assistants say about a brand, does not render JavaScript and does not promise results. It reports what can be verified from outside.`

`/bot`.
- Lede: `BotsideBot is the crawler behind Botside. It fetches a page only when a person asks Botside to check it.`
- `How to recognise it`: a `CodeBlock` (`txt`) with `botUserAgent()`; `Its robots.txt token is {botToken}. It has no published address range: its requests come from the hosting provider's network.`
- `What it fetches`, a list: `robots.txt first. If robots.txt cannot be read (a server error, a timeout), nothing else is requested.` · `The page that was entered, then the sitemap and /llms.txt.` · `On a store also /.well-known/ucp and, when the entered page is not a product page, one product page.` · `On Shopify also /agents.md and, to find that product page, the start of the store's public product list.` · `The page once more with the header Accept: text/markdown.` · `At most {maxRequests} requests per scan, {requestTimeoutSeconds} seconds each and {totalBudgetSeconds} seconds in all. Pages are read up to {maxHtmlMegabytes} MB.` · `For a Shopify store, when a person asks for the product data sample: up to {catalogRequests} more requests.`
- `What it never does`, a list: `It does not run JavaScript, send cookies, fill in forms or log in.` · `It does not load images, style sheets or scripts.` · `It never requests an address that the site's robots.txt disallows for it, redirect targets on that site included.` · `It does not pretend to be another crawler.` · `It does not crawl on its own or follow links beyond the files above.`
- `How often`: `A finished report is kept for {cacheHours} hours, so scanning the same page again fetches nothing. One site is scanned at most {scansPerSite} times in {windowMinutes} minutes.`
- `How to block it`: a `CodeBlock` (`txt`) with `User-agent: BotsideBot` and `Disallow: /`; `BotsideBot follows its own group when robots.txt has one, and the * group otherwise.`
- `Questions`: `Questions about BotsideBot go to the author.` and a `ButtonLink` to `AUTHOR.hireUrl`.

`/privacy`.
- Lede: `Botside has no accounts, sets no cookies and runs no analytics. This page says what it fetches, what it keeps and for how long.`
- `What Botside fetches`: `When you enter an address, BotsideBot requests that page and a few small files from the same site: at most {maxRequests} requests in all. Enter only pages that are public.` A link `What BotsideBot fetches` to `/bot`.
- `What is kept, and for how long`, a list: `The report: the address, the check results, an excerpt of up to {botViewChars} characters of the page's visible text and a summary of each request. No raw HTML is kept.` · `A report is kept for {cacheHours} hours. A report that could not be scored is kept for {shortCacheMinutes} minutes.` · `A product data sample is kept for {cacheHours} hours, or for {shortCacheMinutes} minutes when the data could not be read.` · `Reports are stored under a SHA-256 hash of the address, in the hosting platform's cache, or in the server's memory where there is none.`
- `Reports are not private`: `Anyone who has a report's link can open it while it is kept. That is what makes a report easy to hand to a client. Do not scan pages that should stay confidential.`
- `Your IP address`: `Botside uses your IP address for one thing: to limit how many scans one address can start ({scansPerClient} in {windowMinutes} minutes). It stores a SHA-256 hash of the address as the key of a counter, never the address itself, and the counter expires when its {windowMinutes}-minute window ends. A hash of an IP address is pseudonymous, not anonymous: someone who holds the hash could find the address by trying every possible one. Botside's own code writes no IP address to its logs. The hosting provider keeps access logs that Botside's code does not control.`
- `What Botside does not do`: `No cookies. No analytics or tracking scripts. No requests from your browser to other sites: fonts and scripts come from this one. No accounts, so there is nothing to delete.`
- `Questions`: `Questions about this page go to the author.` and a `ButtonLink` to `AUTHOR.hireUrl`.

Before you commit, check the Privacy and Bot sentences against the code they describe (`lib/http/rate-limit.ts`, `lib/cache/report-cache.ts`, `lib/cache/catalog-cache.ts`, `lib/log.ts`, `lib/audit/collect.ts`) and correct any that the code contradicts; list every correction in your report. (The `What it fetches` list above was already corrected against `gather` in `lib/audit/collect.ts`: the product page is sampled on every store, not only on Shopify, and `/agents.md` is requested on every Shopify site.)

- [ ] **Step 1: Read first.** `node_modules/next/dist/docs/app/api-reference/file-conventions/metadata/robots.md`, `sitemap.md` ("Prerendering with Cache Components"), `opengraph-image.md`, `…/functions/image-response.md`, `…/getting-started/route-handlers.md` ("With Cache Components"); facts V10 to V12.
- [ ] **Step 2: Write `lib/site-files.test.ts`.** With `site = 'https://botside.example'`:
  - robots: write the rule out as robots.txt text by the documented mapping (`User-Agent`, `Allow`, `Disallow`, the `other` lines, a blank line, `Sitemap`) and parse it with `parseRobots`: every `AI_BOTS` token and `Googlebot` is allowed at `/`, `/checks/reach.fetch`, `/report/sample/shopify-store` and `/report?url=x`; every one is disallowed at `/api/audit`; `BotsideBot` gets the same verdicts; `contentSignalsFor(file, '*')` equals `{ search: 'yes', 'ai-input': 'yes' }`; the sitemap is `https://botside.example/sitemap.xml`.
  - sitemap: 29 entries, each URL starts with the site and is unique, none holds `/report?`, `/api/` or `/styleguide`, each has the given date.
  - llms.txt: `textFileFromFetch(okFetch(site + '/llms.txt', llmsTxt(site)))` is `present` with `hasTitle: true` and `linkCount: 28`; every link target starts with the site; the text has no CR, no banned word, and is under 20 KB.
- [ ] **Step 3: Run.** Expected: FAIL. **Implement `lib/site-files.ts`.** Run. Expected: PASS.
- [ ] **Step 4: The three files.** `app/robots.ts` returns `robotsFile(siteUrl())` typed as `MetadataRoute.Robots`. `app/sitemap.ts` is `async`, starts with `'use cache'` and `cacheLife('max')`, and returns `sitemapEntries(siteUrl(), new Date())` (fact V12). `app/llms.txt/route.ts` exports `GET()` that returns `llmsTxt(siteUrl())` as `text/plain; charset=utf-8`; it reads nothing from the request, so it is prerendered.
- [ ] **Step 5: The share image.** In your scratch folder run `npm pack @fontsource/bricolage-grotesque@5.3.0 @fontsource/jetbrains-mono@5.3.0` (`npm view` will show 5.3.1 or later as current: stay on 5.3.0, the version fact V10 was measured with, and note what you saw), and copy `files/bricolage-grotesque-latin-700-normal.woff` and `files/jetbrains-mono-latin-500-normal.woff` into `app/fonts/og/` (fact V10: `ImageResponse` cannot read the woff2 files the site uses). The two OFL texts in `app/fonts/` cover both families. `components/og/share-card.tsx` exports `ShareCard()`: a 1200 by 630 flex layout in inline styles with colours from `TOKENS`; the left half `paper` with the wordmark `Botside` and the line `See your site from the bot side.` in Bricolage; the right half `bot` with four mono lines: `> GET /your-page`, `> user-agent: BotsideBot/1.0`, `> 200 text/html, no JavaScript run`, `> what did the bot receive?`. `app/opengraph-image.tsx` follows the documentation's example: `alt`, `size`, `contentType`, both fonts read at module scope with `readFile(join(process.cwd(), 'app/fonts/og/…'))`, and `new ImageResponse(<ShareCard />, { ...size, fonts })`.
- [ ] **Step 6: The three pages**, each with `ensureStatic = 'navigation'` and `pageMetadata(PAGES.…)`. The Bot page's two code blocks are highlighted in a `'use cache'` function in the same file (U5).
- [ ] **Step 7: Write `test/e2e/site-files.spec.ts`.**
  - `robots.txt lets every crawler in and keeps the API out`: the served text parses with `parseRobots`; `GPTBot` and `Googlebot` are allowed at `/` and disallowed at `/api/audit`; it has a `Content-Signal` line and a `Sitemap` line that ends `/sitemap.xml`.
  - `sitemap.xml lists the 29 indexable pages, and those that exist answer`: 29 `<loc>` values, the paths of `indexablePaths()` on `APP_ORIGIN`; a GET of each path that does not start with `/report/sample/` answers 200 (the sample pages arrive with Task 13, and Task 14's sweep opens all 29).
  - `llms.txt is a titled text file whose links answer`: `content-type` starts `text/plain`; it starts `# Botside`; it has 28 links, and each whose path does not start with `/report/sample/` answers 200.
  - `the share image is a 1200 by 630 PNG and pages point at it`: `/opengraph-image` answers `image/png` whose IHDR chunk says 1200 by 630; `/about` has an `og:image` that ends `/opengraph-image` and `twitter:card` `summary_large_image`.
  - `about, bot and privacy are static, accurate and accessible`: each answers 200 with `s-maxage`, has one `h1` and passes `expectNoAxeViolations`; `/bot` holds `BotsideBot/1.0` and `User-agent: BotsideBot`; `/privacy` holds `pseudonymous`, `SHA-256`, `24 hours` and `10 minutes`; `/about` and `/privacy` each have a link whose `href` is `AUTHOR.hireUrl` (import `AUTHOR`; do not type the address).
  - `the about page gives no personal detail beyond the display name`: its text matches neither an e-mail pattern nor a phone-number pattern.
- [ ] **Step 8: Run** `pnpm test:e2e test/e2e/site-files.spec.ts > "<your scratch folder>/e2e.log" 2>&1`. Expected: PASS; the route table lists `○ /robots.txt`, `○ /sitemap.xml`, `○ /llms.txt`, `○ /opengraph-image`.
- [ ] **Step 9: State the rulings** in your report under the heading `Rulings` (Task 14 writes them into `docs/decisions.md`): one share image for every page, generated at build time; the two woff files and where they came from; Botside's own robots.txt allows every crawler, keeps `/api/` out and states `search=yes, ai-input=yes` while leaving `ai-train` unstated (an owner decision); `/report` is `noindex` and deliberately not disallowed; the About paragraph awaits the owner's review.
- [ ] **Step 10: Verify.** `pnpm lint && pnpm typecheck && pnpm test`, `npx prettier --check .`.
- [ ] **Step 11: Commit** `feat: about, bot and privacy pages, llms.txt, robots.txt, sitemap and share image`.

---

### Task 12 [P]: The product data sample

**Files:**
- Modify: `lib/server/catalog.ts` (replace the two stubs of Task 2)
- Create: `app/api/catalog/route.ts`, `test/e2e/catalog.spec.ts`
- Test: `lib/server/catalog.test.ts`, `app/api/catalog/route.test.ts`

**Interfaces:**
- Consumes: Task 1 (`Runtime`, `resolveTarget`, `takeSlot`, `ownOrigins`, `callerFrom`, `isCrossSite`, `getRuntime`, e2e support), Task 2 (`reportPath`, `catalogCsvPath`, `asPlatform`, `CATALOG_NOTICES`, `refusalMessage`, view types), Task 5 (`catalogView`), Task 6 (`CatalogSection`, already on the page through Task 9), Milestone 2 (`sampleCatalog`, `catalogCsv`), `problem`.
- Produces: the bodies of `catalogViewFor` and `runCatalog` (signatures as Task 2 wrote them), `POST /api/catalog` and `GET /api/catalog`.

The sample is user-triggered by a POST and shown from the cache (post, redirect, get): a GET of the report never fetches product data, so the trigger rule of the report page needs no second form of itself, and the table works without JavaScript.

`runCatalog`, first row that fits:

| # | Condition | Outcome |
|---|---|---|
| 1 | `resolveTarget` refuses (URL policy, Botside's own pages, BotsideBot's user agent) | `problem`, status 400, the refusal's code, `refusalMessage` |
| 2 | no report is cached for the URL | `redirect` with the notice `no-report` |
| 3 | `asPlatform(platform) ?? report.detection.platform` is not `shopify` | `redirect` with `not-shopify` |
| 4 | a sample for `report.origin` is cached | `redirect`, no notice |
| 5 | `takeSlot(runtime, caller, <host of report.origin>)` refuses | `redirect` with `rate-limited` or `busy` |
| 6 | otherwise | `sampleCatalog(report.origin, { fetch })`, where `fetch` is `runtime.fetch` with `selfOrigins: ownOrigins(caller, env)` added to every call's options; store the result in `runtime.catalogs` whether it is `ok` or not; release the slot in a `finally`; `redirect`, no notice |

Every redirect goes to `reportPath(report?.url ?? target.url, { platform: asPlatform(platform), catalog: <notice>, hash: 'product-data' })`. A throw is logged with `logFailure('catalog-failed', error)` and answered as row 5's `busy` redirect.

`catalogViewFor`, first row that fits: `shown` is not `shopify` → `{ kind: 'none' }` · a sample is cached for `report.origin` → `catalogView(sample, { sort, sortHref: (key) => reportPath(report.url, { platform, sort: key, hash: 'product-data' }), csvHref: sample.ok ? catalogCsvPath(report.url) : null })` · `notice` is set → `{ kind: 'refused', message: CATALOG_NOTICES[notice], url: report.url, platform }` · otherwise `{ kind: 'offer', url: report.url, platform }`. It never rejects: a cache that fails reads as "no sample".

The route (`export const maxDuration = 60`):

| Request | Response |
|---|---|
| any method, `Sec-Fetch-Site` says another site | `403` problem `cross-site` |
| `POST`, content type other than `application/x-www-form-urlencoded` | `415` problem `invalid-request` |
| `POST`, body over 8 KB | `413` problem `invalid-request` |
| `POST`, no `url` field | `400` problem `invalid-request` |
| `POST`, `runCatalog` says `problem` | that problem |
| `POST`, `runCatalog` says `redirect` | `303` with `Location` and `Cache-Control: no-store` |
| `GET` without `url`, or with a URL the policy refuses | `400` problem |
| `GET`, no cached report, or no cached `ok` sample for its origin | `404` problem `not-found` |
| `GET`, a cached `ok` sample | `200`, `Content-Type: text/csv; charset=utf-8`, `Content-Disposition: attachment; filename="botside-products-<host>.csv"` (host as in Task 9's export route), `Cache-Control: no-store`; the body is `catalogCsv(sample)` |
| any other method | `405` with `Allow: GET, POST` |

The GET never fetches a site and counts against no limit.

- [ ] **Step 1: Write `lib/server/catalog.test.ts`** each test with a runtime of its own, built as in Task 1's scan tests (`createRuntime(env, { fetch, cache, catalogs, limiter, gate, now })` over the fixture fetch for `tidewater` and `northlight`, every store its own `memoryStore({ now })` on a fake clock), an own-navigation caller per test, and the reports put into the cache by `runtime.audit`:
  - One test per row of `runCatalog`. Row 6: the fixture server saw `/robots.txt` first, then `/products.json` with `limit=50`, then ten `.js` requests, all with the `BotsideBot` user agent; `runtime.catalogs.get('https://tidewater.example')` holds an `ok` sample whose `summary` is the sentence `lib/catalog/tidewater.test.ts` pins as `TIDEWATER_SUMMARY` (restate it; do not import a test file); the gate has all its places again; the outcome's `location` is `reportPath('https://tidewater.example/', { hash: 'product-data' })`.
  - **Review Focus 5.** A `BotsideBot` user agent → `problem`, `self-scan`, nothing fetched. A full gate → the `busy` redirect, nothing fetched, `limiter.hit` not called. With the host's six scans of the window used up (six `takeSlot` calls for that host from six addresses, each released) → the `rate-limited` redirect, and nothing is fetched. A second call for the same origin → row 4: nothing fetched, no limit counted. With a recording stub as the runtime's fetch, every call of row 6 carries `selfOrigins` that include the caller's host.
  - A report that is not Shopify (northlight) → `not-shopify`, nothing fetched. The same with `platform: 'shopify'`: the sample runs, fails as `not-found`, is cached as failed, and `catalogViewFor` then gives `{ kind: 'unavailable' }` with its summary.
  - `catalogViewFor`: one test per row; the sort links hold `sort=<key>` and end `#product-data`; the CSV link is `catalogCsvPath(report.url)`; a `catalogs.get` that rejects → `offer`.
- [ ] **Step 2: Write `app/api/catalog/route.test.ts`** in the manner of the audit route's test (the real runtime, spies on `peek`, `catalogs.get`, `catalogs.set`, `fetch`, `limiter.hit`): one test per row of the route table; the 303's `Location` starts `/report?url=` and ends `#product-data`; the CSV body equals `catalogCsv(sample)` and its first line is the header row.
- [ ] **Step 3: Run** both. Expected: FAIL.
- [ ] **Step 4: Implement** `lib/server/catalog.ts` and the route. Read the POST body with a cap, as the audit route reads its JSON (do not edit that route; a small reader of your own in this file is fine).
- [ ] **Step 5: Run.** Expected: PASS.
- [ ] **Step 6: Write `test/e2e/catalog.spec.ts`** (`test.use(asClient(31))`):
  - `a Shopify report offers the sample, and asking for it shows the table`: `ensureReport(page, SCANS.tidewater)`; `[data-ui="catalog"][data-state="offer"]` is visible; reset the log; click `Sample this store's product data`; the browser lands on an address that ends `#product-data` with `[data-ui="catalog"][data-state="sample"]`, 12 rows and the tidewater summary sentence (`TIDEWATER_SUMMARY`); the fixture log starts with `/robots.txt` and holds `/products.json` and ten `.js` paths.
  - `the table, its sorting and the CSV come from the cache`: reset the log; open the same report by address; the table is there; the header link `Product` leads to `sort=title` with `aria-sort` on that header and the rows in alphabetical order; `request.get(<the Download CSV href>)` answers `text/csv` with 13 lines, and the `house-espresso-1kg` line holds `missing-sku; missing-barcode`; the log is `[]`.
  - `the table works without JavaScript`: with `javaScriptEnabled: false` the cached table and the CSV link are there.
  - `the route refuses what it must`: `request.post('/api/catalog', { form: { url: SCANS.tidewater }, headers: { 'sec-fetch-site': 'cross-site' }, maxRedirects: 0 })` is 403; with the `BotsideBot` user agent 400 `self-scan`; for a never-scanned address a 303 whose `Location` holds `catalog=no-report`; for `SCANS.closed` (scanned first with `ensureReport`) a 303 with `catalog=not-shopify`; the log is `[]` throughout.
  - `the report with the table has no axe violations`, and at 390 pixels the page does not overflow sideways (the table scrolls inside its own region).
- [ ] **Step 7: Run** `pnpm test:e2e test/e2e/catalog.spec.ts > "<your scratch folder>/e2e.log" 2>&1`. Expected: PASS.
- [ ] **Step 8: State the rulings** in your report under the heading `Rulings` (Task 14 writes them into `docs/decisions.md`): the sample is a POST that redirects to the report (no fetch on a GET, no client script, works without JavaScript); it needs a cached report and a Shopify platform, detected or chosen; it counts as one scan against both limits and the gate; samples are cached by origin, failed ones for ten minutes; the CSV is a cache-only GET; the table sorts on the server through `?sort=`.
- [ ] **Step 9: Verify.** `pnpm lint && pnpm typecheck && pnpm test`, `npx prettier --check .`, then the whole `pnpm test:e2e`.
- [ ] **Step 10: Commit** `feat: Shopify product data sample with a server-sorted table and CSV`.

---

### Task 13 [P]: Landing page and sample report pages

**Files:**
- Modify: `app/page.tsx` (replace the placeholder), `test/e2e/smoke.spec.ts` (the heading it expects)
- Create: `components/marketing/hero.tsx`, `sample-links.tsx`, `differentiators.tsx`, `evidence-policy.tsx`, `faq.tsx`, `author-cta.tsx`, `app/report/sample/_banner.tsx`, `app/report/sample/[slug]/page.tsx`, `app/report/sample/[slug]/[platform]/page.tsx`, `test/e2e/landing.spec.ts`, `test/e2e/sample-report.spec.ts`, `test/e2e/build-output.spec.ts`, `test/e2e/__snapshots__/sample-shopify-print.aria.yml` (generated, then committed)
- Test: `components/marketing/marketing.test.tsx`

**Interfaces:**
- Consumes: Task 10 (`samplePage`, `heroDemo`, `sampleTeasers`, `SAMPLES`, `HeroDemo`, `SampleTeaser`), Task 6 (`Report`), Task 3 (primitives, `pageMetadata`), Task 2 (`PAGES`, `SAMPLE_SLUGS`, `samplePath`, `indexablePaths`, `POLICY`, `EVIDENCE_MEANINGS`), `AUTHOR`, `PLATFORMS`.
- Produces:

```tsx
export function Hero(props: { demo: HeroDemo }): ReactElement;                 // components/marketing/hero.tsx
export function SampleLinks(props: { teasers: SampleTeaser[] }): ReactElement; // sample-links.tsx
export function Differentiators(): ReactElement;
export function EvidencePolicy(): ReactElement;
export function Faq(): ReactElement;
export function AuthorCta(): ReactElement;
export function SampleBanner(props: { brand: string; host: string }): ReactElement; // app/report/sample/_banner.tsx
```

**The landing page**, top to bottom (sentences verbatim; `{x}` is `POLICY.x`; `[id]` is a `Cite`):

1. `Hero`. The eyebrow `AI-readiness, with the fix code`. The `h1`: `See your site from the bot side.` The lede: `AI crawlers fetch your HTML and do not run JavaScript [vercel-ai-crawler]. Botside fetches your page the same way, shows you what arrived, and gives you copy-paste fixes for Shopify, WordPress, Webflow, Next.js or plain HTML.` A `UrlForm` (label `Page to check`, button `Scan this page`) with the small print `Free, no account. BotsideBot makes at most {maxRequests} requests and obeys robots.txt.` Then the split `<figure data-ui="hero">`, two equal halves that touch along a 1px `ink` seam (side by side from 900px, stacked below, the human side first):
   - `data-ui="hero-human"`, on paper, under the label `WHAT YOUR CUSTOMERS SEE`: a product card drawn with type and rules only: the brand, the product name as a heading-sized line, the price, a row of five small outlined circles beside the words `Customer reviews` (no number: the fixture has none), and a button-shaped box `Add to cart`. It is an illustration: `aria-hidden` shapes, real text, no control.
   - `data-ui="hero-bot"`, under the label `WHAT THE BOT SEES`: a `BotPanel` with `motion="type"`, titled `GET <demo.path>`, with the host as meta, the excerpt as text, and one `FactChip` per chip.
   - the `figcaption`: `Sample: <brand>, a fictional Shopify store. The right side is Botside's real output for its product page.` and a link `Open the full sample report` to `demo.sampleHref`.
2. `SampleLinks`, under the `h2` `Sample reports`: one ruled entry per teaser with the title, `<brand> · <platformName>`, the finding and a link `Open the report`.
3. `Differentiators`, under the `h2` `Fixes, not scores. Evidence, not hype.`, four entries with an `h3` each:
   - `Fix code for your platform`: `Every check that fails comes with code or exact steps for the platform Botside detects: a Liquid template, a WordPress filter, a Webflow setting, a Next.js file.`
   - `Evidence on every line`: `Each check is stamped REQUIRED, STRONG, EMERGING or UNPROVEN, says what the stamp covers and links its sources. Unproven items never touch the score.`
   - `It knows what your platform already does`: `Shopify serves agents.md, llms.txt and a commerce profile on its own [shopify-agents-md] [shopify-ucp-profiles]. Botside lists those under "Handled for you" instead of raising an alarm.`
   - `A report you can hand over`: `Share the link, copy the report as Markdown, print it, or copy a short e-mail for your client.`
4. `EvidencePolicy`, under the `h2` `What the stamps mean`: the four stamps, each with its meaning and score effect from `EVIDENCE_MEANINGS`, and a link `How the score is calculated` to `/methodology`.
5. `Faq`, under the `h2` `Questions`: eight native disclosures.
   - `Does Botside tell me whether an AI assistant will recommend my store?` → `No. Nobody outside those companies can measure that. Botside checks what can be verified from outside: whether crawlers are let in, whether your content is in the HTML they receive, and whether your product data meets Google's published rules.`
   - `Why did my site get a bot-challenge warning?` → `Botside is an unverified client on a cloud network, so bot protection treats it like any unknown script. Verified AI crawlers may be treated differently. The report says so instead of failing you.`
   - `Do I need an llms.txt file?` → `It is optional. Studies found that most llms.txt files are never fetched by AI crawlers, and found no link to AI citations [ahrefs-llms-study] [seranking-llms-study]. Botside reports the file as UNPROVEN and never scores it.`
   - `Does schema markup help with AI answers?` → `Product structured data is required by Google for merchant listings [google-merchant-listing]. A controlled study found no measurable effect of schema markup on AI citations [ahrefs-schema-study]. Botside reports Google eligibility in its own panel, outside the score.`
   - `What does Botside fetch from my site?` → `The page you enter, robots.txt, the sitemap and a few small files: at most {maxRequests} requests as BotsideBot, and nothing that robots.txt disallows.` with a link `About BotsideBot` to `/bot`.
   - `Is my report private?` → `No. A report is kept for {cacheHours} hours, and anyone who has its link can open it. Do not check pages that are not public.`
   - `Which platforms get fix code?` → `Shopify, WordPress with WooCommerce, Webflow, Next.js and plain HTML. Where a platform has no code for a fix, Botside gives the steps.`
   - `How is the score calculated?` → `Only the Reach and Read checks count, by weight. A failed critical check caps the score at {criticalCap}, and when too little could be assessed there is no score at all.` with a link `Methodology` to `/methodology`.
6. `AuthorCta`, under the `h2` `Built by <AUTHOR.name>`: `Botside is built by <AUTHOR.name>, a web developer who works on Shopify, Webflow, WordPress and Next.js sites. If you would rather have these fixes done for you:` and a primary `ButtonLink` `Hire the author`.

**The sample pages.** `/report/sample/[slug]` shows the sample for its detected platform; `/report/sample/[slug]/[platform]` shows it for another one. Both: `ensureStatic = 'navigation'`; `generateStaticParams()` (the 3 slugs; the 3 slugs times the 5 platforms); `generateMetadata` returning `pageMetadata({ title: 'Sample report: ' + entry.title, description: entry.blurb, path: samplePath(slug) })` (the platform route keeps the base path, so its canonical link points at the base page), or `{}` for an unknown value; `notFound()` for an unknown slug or platform (fact V5). The page: `PageShell` (`width="report"`, title `Sample report: <brand>`), then `<Report view catalog banner={<SampleBanner … />} />` from `await samplePage(slug, platform)`, then a `UrlForm` labelled `Run this on your own page`. `SampleBanner` (`data-ui="sample-banner"`) is a `Notice`: `Sample report. <brand> is a fictional site that ships with Botside, and <host> does not exist. Everything below is the engine's real output for it.`

- [ ] **Step 1: Read first.** Facts V5 to V7, V11, V15 and V17; `node_modules/next/dist/docs/app/guides/incremental-static-regeneration-cache-components.md`; `…/guides/streaming.md` ("Bots and crawlers").
- [ ] **Step 2: Write `components/marketing/marketing.test.tsx`** with `renderHtml`: `Hero` with a hand-built `HeroDemo` has exactly one `h1` with the tagline, one `form[action="/report"]`, both halves, one chip per chip, a `figcaption` that holds `fictional`, no `img`, and with `HOSTILE` as the excerpt no `inertProblems`; `SampleLinks` has one link per teaser to its `href`; `Differentiators` has four `h3`; `EvidencePolicy` has four stamps; `Faq` has eight `details`, each with a non-empty answer, and every `[data-ui="cite"] a` leads to a `SOURCES` URL; `AuthorCta` links to `AUTHOR.hireUrl`. No component renders a number that is not from `POLICY`.
- [ ] **Step 3: Run.** Expected: FAIL. **Implement** the six components, the banner, `app/page.tsx` (`ensureStatic = 'navigation'`, `pageMetadata(PAGES.home)`, data from `heroDemo()` and `sampleTeasers()`) and the two sample routes. Run. Expected: PASS. Change `test/e2e/smoke.spec.ts` to expect the `h1` `See your site from the bot side.`
- [ ] **Step 4: Write `test/e2e/landing.spec.ts`** (`test.use(asClient(41))`):
  - `the landing page is static and complete`: 200 with `s-maxage`; the document title is exactly `PAGES.home.title` (the layout's title template applies to pages below the root only; `/about` is titled `About · Botside`); the `h1`; both hero halves visible; three sample links that answer 200; eight questions; a link to `AUTHOR.hireUrl`; `expectNoAxeViolations`; no sideways overflow at 390 pixels; under `reducedMotion: 'reduce'` no animation runs; loading it leaves the fixture log `[]`.
  - `the hero shows the sample's real finding`: the bot side holds `Amber Glow Candle` and not `34.00`; a chip reads `Price` with `only in structured data`.
  - `scanning from the landing form reaches a report`: fill the form with `SCANS.fernhill` and submit; `[data-ui="report"]` appears; its fix list says `Nothing in the checks that count toward the score needs fixing.`
  - `the landing page works without JavaScript`: after `ensureReport(page, SCANS.fernhill)` with the default page (so the report is cached even when this test runs alone), in a context with `javaScriptEnabled: false` a question opens, and submitting the form with `SCANS.fernhill` shows the report.
- [ ] **Step 5: Write `test/e2e/sample-report.spec.ts`.**
  - `each sample report is static, labelled and accessible`: for the three slugs: 200 with `s-maxage`; the banner holds `fictional`; `[data-ui="report"]` is there; there is no `Re-scan` button and no Markdown link; `expectNoAxeViolations`.
  - **Review Focus 4, `sample pages never call the fixture server`:** reset the log, open the three samples and two platform variants; the log is `[]`.
  - **Review Focus 4, `a link-preview bot gets the whole sample page`** (fact V7: Next.js renders the page again for it, at request time, and runs `samplePage` again): `request.get('/report/sample/shopify-store', { headers: { 'user-agent': 'Twitterbot/1.0' } })` answers 200, and its body holds what the browser's page holds: `data-ui="report"`, the four `data-check` values of the fix list in order, a product data table with 8 rows, and an `og:image`. The same for `/` with the hero's `Amber Glow Candle`. Reset the fixture log first: it stays `[]`.
  - `the Shopify sample shows what its fixture is about`: the fix list's `data-check` values are `reach.robots-ai`, `read.key-facts`, `read.reviews-visible`, `read.semantic-html` in that order; the `Price` chip says `only in structured data`; a code block names `templates/robots.txt.liquid`; the product data table has 8 rows and the lumen summary sentence; there is no CSV link.
  - `platform tabs on a sample are static pages`: the `WordPress` tab leads to `/report/sample/shopify-store/wordpress`, which answers with `s-maxage`, shows snippets with `data-platform="wordpress"`, and has a canonical link that ends `/report/sample/shopify-store`; `/report/sample/shopify-store/not-a-platform` and `/report/sample/not-a-sample` answer 404.
  - `a sample works without JavaScript`: disclosures open and the tabs navigate.
  - `the printed sample is a clean client document`: on `/report/sample/shopify-store` with `page.emulateMedia({ media: 'print' })`: the site header, the tabs, every form and the copy and print buttons are not visible; a code block's `pre` has the background `rgb(255, 255, 255)`; `await expect(page.locator('main')).toMatchAriaSnapshot({ name: 'sample-shopify-print.aria.yml' })`; `page.pdf()` returns more than 10 KB. Create the snapshot with `--update-snapshots`, read it (it is the client document as a screen reader would read the print), and commit it.
- [ ] **Step 6: Write `test/e2e/build-output.spec.ts`** (it reads the `.next` folder the web server command has just built):
  - **Review Focus 4, `the sample routes trace their fixture files`:** each of `.next/server/app/page.js.nft.json`, `.next/server/app/report/sample/[slug]/page.js.nft.json` and `.next/server/app/report/sample/[slug]/[platform]/page.js.nft.json` lists a file that ends with each of `fixtures/sites/lumen/public/products/amber-glow-candle/index.html`, `fixtures/sites/lumen/public/products.json`, `fixtures/sites/northlight/public/index.html` and `fixtures/sites/fernhill/public/product/monstera-deliciosa/index.html`. These are the paths the installed Next writes (fact V20). If a fixture file is missing from a trace, stop and report it with the trace's content: `next.config.ts` is Task 1's file.
  - `static pages are static and the three dynamic pages are not`: every path of `indexablePaths()` except the two tool forms answers 200 with `s-maxage` in `cache-control`; `/report`, `/tools/ai-robots-txt` and `/tools/product-json-ld` answer with `no-store` (fact V13).
- [ ] **Step 7: Run** `pnpm test:e2e test/e2e/landing.spec.ts test/e2e/sample-report.spec.ts test/e2e/build-output.spec.ts test/e2e/smoke.spec.ts > "<your scratch folder>/e2e.log" 2>&1`. Expected: PASS. Then stop every fixture server and run `pnpm build` alone: it succeeds, and the route table shows `○ /` and `○` pages under `/report/sample/[slug]` and `/report/sample/[slug]/[platform]`.
- [ ] **Step 8: State the rulings** in your report under the heading `Rulings` (Task 14 writes them into `docs/decisions.md`): sample reports switch platform by path; platform variants point their canonical link at the base sample; the hero is the lumen sample's real bot view beside a drawn product card, with the card's name and price pinned to the fixture by a test and no review number shown; the print snapshot is an ARIA snapshot under print media, not a pixel image, so it is the same on every machine.
- [ ] **Step 9: Verify.** `pnpm lint && pnpm typecheck && pnpm test`, `npx prettier --check .`, then the whole `pnpm test:e2e`.
- [ ] **Step 10: Commit** `feat: landing page and static sample reports`.

---

### Task 14: Milestone verification, documentation and screenshots

**Files:**
- Create: `test/e2e/a11y.spec.ts`, `test/e2e/headers.spec.ts`, `playwright.screenshots.config.ts`, `test/screenshots/capture.spec.ts`
- Modify: `package.json` (the script `screenshots`), `README.md`, `docs/decisions.md`, and whatever file the sweeps below prove wrong (with a test that pins the fix)

**Interfaces:**
- Consumes: everything.
- Produces: the script `pnpm screenshots`; the Milestone 3 sections of `docs/decisions.md` and `README.md`; no new product code.

- [ ] **Step 1: Collect the rulings.** Read the `Rulings` heading of every task report from 3 to 13 and write each ruling into `docs/decisions.md` under `## Milestone 3, Task <n>`, one line each, in task order. Task 4's Webflow ruling also changes one older line: in the Milestone 2 calibration list, the entry that quotes "Site settings, under SEO" now quotes "Site settings, then SEO".
- [ ] **Step 2: Write `test/e2e/a11y.spec.ts`** (`test.use(asClient(51))`).
  - `every page has no axe violations, one h1, a main landmark and a skip link`: for every path of `indexablePaths()` (each answers 200), plus `/styleguide`, `/report`, a never-scanned report address (the fresh-scan state), `/tools/ai-robots-txt?platform=wordpress&training=block`, a 404 page, and the lumen report (`ensureReport`) for `shopify`, for `webflow`, and once more with its product data table (click `Sample this store's product data` when the offer shows; the table then has 8 rows): `expectNoAxeViolations`; exactly one `h1`; one `main`; `html[lang="en"]`; the first focusable element is the skip link. The sweep asks for lumen's product data and leaves tidewater's alone: `catalog.spec.ts` must find tidewater unsampled, and it runs after this file (see "End-to-end scan budget").
  - `the three busiest pages pass at 390 pixels too`: `/`, the lumen report and `/report/sample/shopify-store` at a 390 by 844 viewport: no axe violation, no sideways overflow.
  - `every internal link answers`: collect every `a[href^="/"]` from every page of the first test (leave out `/api/`), every `<loc>` of `/sitemap.xml` and every link of `/llms.txt`, and GET each distinct address once: none answers 400 or above.
- [ ] **Step 3: Write `test/e2e/headers.spec.ts`** (`test.use(asClient(61))`; the lumen report through `ensureReport`).
  - `every page sends the security headers and no CORS header`: for `/`, `/methodology`, `/report/sample/shopify-store`, `/report` and the lumen report: a `content-security-policy` that holds `default-src 'self'` and `frame-ancestors 'none'`, `x-content-type-options: nosniff`, `referrer-policy: strict-origin-when-cross-origin`, no `access-control-allow-origin`, no `set-cookie`.
  - `noindex is on the report, the API and the style guide, and nowhere else`: `x-robots-tag: noindex` on `/report`, on a report address, on `/styleguide`, on `GET /api/export` and `GET /api/catalog` (their 400 answers) and on a `POST /api/audit`; no `x-robots-tag` on `/`, `/methodology`, `/checks/reach.fetch` and `/report/sample/shopify-store`.
  - `pages load nothing from another origin`: on `/`, a sample report and the lumen report, every request the page makes (`page.on('request')`) goes to `APP_ORIGIN` or is a `data:` URL, and every font request is for a file under `/_next/static/` (the self-hosted fonts).
  - `every indexable page answers a link-preview bot` (fact V7: each is rendered again at request time, so this is the request that proves the fixture files, the clock rules and the site URL also hold outside the build): for every path of `indexablePaths()`, `request.get(path, { headers: { 'user-agent': 'Twitterbot/1.0' } })` answers 200 with exactly one `<h1` and an `og:image` in its body; the fixture log stays `[]`, and the app server's log gains no error line.
- [ ] **Step 4: Run the whole milestone.** `pnpm lint && pnpm typecheck && pnpm test`, `npx prettier --check .`, `pnpm test:e2e > "<your scratch folder>/e2e-all.log" 2>&1`. Then, with no fixture server running, `pnpm build`. Expected: all pass, output free of warnings, and the app server's log holds no `unstable value` and no `blocking` error. Fix each finding in the file that is wrong, with a test that pins it. `git status` is clean afterwards.
- [ ] **Step 5: Look at it as a stranger would.** Open `/`, a sample report, the lumen report, a check page and a tool at 390, 820 and 1440 pixels wide, and the sample in print preview. Compare with "Design language", above all "What it must not look like". Check the constraints the tests cannot: the stamps read as stamps; the two sides read as two sides; nothing reads as a template. Fix what does not hold, or list it in your report with a screenshot.
- [ ] **Step 6: Update `README.md`.** Replace "What works today" with what Milestone 3 delivers: the pages and what each is for; the report's scan trigger rule in two sentences; the three routes under `/api/`; the environment variables (`BOTSIDE_SITE_URL`, which must be set when the site is built, because static pages bake it in, and when it runs, because link-preview bots get those pages rendered at request time (fact V7), unless the host sets `VERCEL_PROJECT_PRODUCTION_URL`; `BOTSIDE_REPO_URL`; `BOTSIDE_FIXTURE_ORIGINS`; `BOTSIDE_PORT_OFFSET`); the commands (`pnpm test:e2e` builds first; `pnpm screenshots`). Keep it short: the full README, the case study and the launch kit are Milestone 5.
- [ ] **Step 7: Complete `docs/decisions.md`.** Add this task's own rulings, and the final `### Calibration list (Milestone 3)`: Fetch Metadata headers in Safari and Firefox, for a form, a link and a reload (fact V4 was measured in Chromium only); how each host's proxy sets `x-forwarded-host` (fact V21 is `next start`); Next's HTML-limited bots list and what it does for those bots (re-check fact V7 on every Next.js upgrade); the two Vercel variable names; `details::details-content` and `@media (scripting: none)` in Safari and Firefox; Shiki's clock read (re-check facts V8 and V9 on every upgrade); the file traces on the real host (after the first deployment, request a sample page with a link-preview user agent, and again after 30 days); the share image in real link previews; the copy buttons in Safari and Firefox; the status 200 of refusals on the report page; the About paragraph and the Content-Signal choice, both waiting for the owner.
- [ ] **Step 8: Screenshots for the owner.** Write `playwright.screenshots.config.ts` (the web servers of `playwright.config.ts`, `testDir: 'test/screenshots'`, `use: { baseURL: APP_ORIGIN, deviceScaleFactor: 2, reducedMotion: 'reduce' }`) and `test/screenshots/capture.spec.ts`: it throws at once unless `BOTSIDE_SHOTS_DIR` is set to a folder outside the repository; then, for the viewports `mobile` 390 by 844, `tablet` 820 by 1180 and `desktop` 1440 by 900, it saves full-page PNGs of `/` (`landing-<viewport>.png`), `/report/sample/shopify-store` (`sample-report-<viewport>.png`) and the lumen fixture report after `ensureReport` (`live-report-<viewport>.png`), each after `document.fonts.ready`; and `sample-report-print.pdf` from `page.pdf()` under print media. Add the script `"screenshots": "playwright test -c playwright.screenshots.config.ts"`. Run `BOTSIDE_SHOTS_DIR="<your scratch folder>/shots" pnpm screenshots`, look at all ten files, and list their full paths in your report for the controller to send to the owner. Never commit a screenshot.
- [ ] **Step 9: Commit** `test: sweep every page for accessibility, headers and links`, `docs: describe the product UI and its calibration list`, `chore: add a screenshot script`.

---

## Decisions for the owner

Rulings this plan makes on the owner's behalf. Each is recorded in `docs/decisions.md` by the task that carries it out, and each is cheap to reverse before launch. The controller accepted decisions 1 to 15 on the owner's behalf when it reviewed the draft; 16 to 21 were made while the draft was checked against the code and are new.

1. **Voice.** Botside calls itself "Botside", never "we" (Task 4).
2. **The Shopify sample is the lumen product page**, not the tidewater home page: it shows four fix-list items, and the landing hero is built from it. The lumen fixture gains a small product list so that the sample can show the product data section (Task 10).
3. **Sample reports switch platform by path** (`/report/sample/shopify-store/wordpress`); live reports by `?platform=` (Task 13).
4. **The page-scan trigger is stricter than the spec's sentence**: `Sec-Fetch-Site: same-origin` and `Sec-Fetch-Mode: navigate`. The draft added "a browser reload counts as the user's own navigation"; measured, that holds only for a page that was reached through Botside's own form or links. The reload of a typed, bookmarked or shared address sends `Sec-Fetch-Site: none` and starts nothing, which is the stricter and the intended behaviour (Task 1, fact V4).
5. **The report page answers 200 in every state**, rate-limit refusals included, and a scan in progress needs JavaScript to show its rows; only cached reports work without it, as the spec asks (Task 9).
6. **The product data sample is a POST that redirects**, its table sorts on the server, and the CSV is a plain download link: no client script for either (Task 12).
7. **Copying Markdown uses a small cache-only route** (`/api/export`) and a `Download Markdown` link beside it. **Printing has a small client button.** These two and the copy button are all the client JavaScript there is (Tasks 3 and 9).
8. **A style guide page** (`/styleguide`, `noindex`, not linked) ships for review and for accessibility tests. Delete it before launch if you prefer.
9. **Botside's own robots.txt** lets every crawler in, keeps `/api/` out and states `Content-Signal: search=yes, ai-input=yes`. It says nothing about AI training: that line is yours to add (Task 11).
10. **The source link** appears only when `BOTSIDE_REPO_URL` is set, so no account name sits in the repository (Task 1).
11. **Sources known only from search summaries carry a `†`** and one footnote, until calibration has re-read them (Task 3). Today that is 28 of the 35 sources.
12. **The About paragraph** describes the stack and the kind of work in general terms and waits for your review (Task 11). No statistic appears anywhere in the copy: "most llms.txt files are never fetched" stands in for the study's figure until calibration has re-read the study.
13. **One share image** serves every page (Task 11). A share image per report would need a dynamic image route: Milestone 5, if wanted.
14. **IP hashing stays plain SHA-256**, described on `/privacy` as pseudonymous. A keyed hash (an optional secret in the environment) was considered in Milestone 1's review and is not in this plan.
15. **The copy pass goes one step past words** (Task 4, Step 4). It settles the four wording items the Milestone 1 fix wave reported and left: one name for the sampled product page, a score reason that is also true for a cut-off page, and two sets of `unknown` sentences that blamed robots.txt or "a request" when the site was unreachable or no request was sent. Those choose their sentence by a fetch record; no status changes. A report that shows "not fetched: robots.txt disallows it" beside "the request did not get a usable answer" would contradict itself, which is why the step is here.
16. **The Product JSON-LD tool has no SEO-plugin choice.** With a plugin in its context the generator writes "Botside saw Yoast SEO on this site", which a tool without a scan must not say. The tool page says the general thing about SEO plugins in a sentence of its own (Task 8).
17. **A check page does not print a fix's `why`.** Three of the fourteen state a finding ("The HTML of this page is an empty shell…"), true in a report and false on a page without a scan. The page introduces the fixes with one sentence and shows the general versions (Task 7).
18. **The Google panel names missing properties by label** ("Price above zero", "GTIN, MPN or SKU"), not by the engine's names (`offers.price`, `identifier`, `single Offer`) (Tasks 2 and 5).
19. **Step 4 names the product as it names the page**: "The sampled product is eligible…" beside "the sampled product page", where the code says "The sample product" today (Task 4).
20. **"Did not request" is said only where no request was sent**, and its reason is the true one: robots.txt disallows the file, robots.txt itself could not be read, or the scan's budget was used up. A redirect that robots.txt stopped, and a request the deadline cut short, keep "did not get a usable answer" (Task 4, fact V24).
21. **`mdText` escapes every leading `-` and `+`**, also where no list would follow ("-5 °C" is written `\-5 °C`, and renders the same). One rule that cannot miss a case was preferred to several that follow Markdown's list grammar (Task 4).

## What the planner could not verify

- **Fetch Metadata outside Chromium** (fact V4), `details::details-content` and `@media (scripting: none)` in a real print or script-less session outside Chromium (fact V15), and Vercel's `VERCEL_URL` and `VERCEL_BRANCH_URL` (the Vercel documentation was not reachable from the sandbox). All are on the calibration list.
- **File tracing and request-time rendering on the real host.** Facts V7, V17 and V20 were measured with `next build` and `next start` locally. That a serverless function carries the fixture folders, and that a link-preview bot gets a whole sample page there, is proven only by the build-output test's reading of the trace files and by the post-deployment check on the calibration list.
- **The carried rows of "Verified facts"** (the second halves of V15 and V20, and V18) were not measured again.
- **The copy button outside Chromium.** `navigator.clipboard.write` with a `ClipboardItem` whose value is the promise of a Blob was tried in Chromium only (by the draft's planner), where it copied a text fetched 400 ms after the click. Safari and Firefox are on the calibration list, and the `writeText` fallback is there for them.
- **Every sentence of the copy against the code it describes.** The check texts (Task 7) and the Bot and Privacy pages (Task 11) were read against the checks and the collector for this plan, and the sentences found wrong were corrected here; both tasks still end with the instruction to check each sentence against the code and to list every correction.
