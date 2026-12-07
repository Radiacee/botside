# Botside M5 — Hardening and Launch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Botside ready to deploy and to show. Hardening: end-to-end tests of abuse (addresses the fetcher must refuse, a redirect to a private address, a gzip bomb, a body that never ends, oversize pages and requests) and of hostile content on every surface (report, Markdown, client e-mail, CSV, snippets, tool output, summary); the limits and the response headers proven on every route; a log that holds no page text, no address and no control character. Proof: accessibility, focus, print and reduced motion on every page; a self-audit in which the engine audits Botside's own production build; Lighthouse on the landing page and a sample report. Then the carry-forward fixes of Milestones 2 to 4, and the launch documents: README, `SECURITY.md`, a deploy checklist, a calibration runbook, a case study and a launch kit.

**Architecture:** No new product surface. Three small changes to product code carry the hardening: `clip` (the one cap of scanned text) also folds control characters; the concurrency gate counts places per address, so one address holds at most two of an instance's four; and the log scrub drops quoted excerpts, addresses, credentials and escape sequences. Botside takes its own fix: `next.config.ts` sets `htmlLimitedBots` from the pattern its `next-metadata-in-head` fix prints. A second Playwright configuration (`playwright.launch.config.ts`, `pnpm test:launch`) builds the app under a public site address and maps that address to the loopback port, so that the engine, as a library and through the app's own API, audits the pages of the build, and the Lighthouse CLI scores them with the pre-installed Chromium. The documents are written last, from the code and from the numbers the final verification measures.

**Tech Stack:** Next.js 16.5 (App Router, Cache Components) · React 19.3 · TypeScript 5.9.3 · Tailwind CSS 4 · Vitest 5 · Playwright 1.63.0 · `@axe-core/playwright` 4.14.1 · new, pinned exactly: `lighthouse` 13.7.0 (devDependency; it needs Node 22.19, so `engines.node` becomes `>=22.19.0 <23`).

**Spec:** `docs/superpowers/specs/2026-12-05-botside-design.md` — read §3, §5.2, §9.1, §11, §13, §14 and Appendix B before starting any task. The Milestone 3 plan (`docs/superpowers/plans/2026-12-07-botside-m3-product-ui.md`) stays binding for its rules U1 to U13 and its "Design language" section; the Milestone 4 plan (`docs/superpowers/plans/2026-12-07-botside-m4-agents.md`) for its rules A1 to A8. This plan refers to them by those names.

**Base:** branch `m5-launch`, cut from `main` at `5a76189`, which holds Milestones 1 to 4. Every name, signature and path below was read in the code at that commit. The facts marked *measured* were measured on 2026-12-07 in a scratch clone of the repository at that commit (Node 22.23.5, pnpm 10.28.0), with a production build, `next start`, the fixture sites, probe scripts and prototypes of the launch configuration. **If the code you find differs in a name or a signature, follow the code and say so in your report. If something this plan consumes does not exist at all, stop and report NEEDS_CONTEXT.**

## Contracts this plan builds on (verified on `main` at `5a76189`)

| Contract | Where | Used by |
|---|---|---|
| `LIMITS`, `THRESHOLDS`, `RATE`, `CACHE`, `MCP`, `EXPLAIN`, `CATALOG`, `AUTHOR` (`hireUrl`, `name`); `POLICY` | `lib/config.ts`, `lib/data/policy-facts.ts` | Tasks 1, 2, 3, 5, 10 |
| `createRateLimiter(store, now?)`; `createConcurrencyGate(max)` with `tryEnter()` and `isFull()` | `lib/http/rate-limit.ts` | Task 2 |
| `Caller`, `callerFrom`, `Refusal`, `takeSlot(runtime, caller, hostname)` (gate first, then `ip:` and `host:` counts), `BUSY_RETRY_AFTER_SECONDS`, `resolveTarget`, `isCrossSite`, `isOwnNavigation` | `lib/server/admission.ts` | Task 2 |
| `createRuntime(env, overrides?)` (its `gate` is `createConcurrencyGate(RATE.concurrency)`), `getRuntime()` | `lib/server/runtime.ts` | Task 2 |
| `describeError`, `errorText`, `logFailure` (never throw); the private `scrub` | `lib/log.ts` | Task 2 |
| `clip(text, max)`: white space collapsed, cut with `…`. Every scanned string of a report passes through it once (Milestone 1, Task 13), and so do the `untrusted` strings of a tool result and the logger's name and message | `lib/audit/wording.ts` | Task 2 |
| `readText`, `readJsonBody`, `readFormBody`, `MAX_BODY_BYTES`; the private `tooLarge` | `app/api/_lib/request.ts` | Task 2 |
| `listChecks(site)`, `fixSnippet`, the private `platformsOf` | `lib/agents/catalog.ts` | Task 2 |
| `runAudit(rawUrl, { fetch, selfOrigins })`; `createSafeFetch({ userAgent, selfOrigins, hostMap })`; `normalizeInput`, `isSelfScan` | `lib/audit/run-audit.ts`, `lib/fetch/` | Tasks 5, 7 |
| `reportSections`, `ReportView` (`score.assessable`, `fixList`, `notAssessed`, `botView.wordCount`), `FixList`, `Report`, `ROLL_TITLES`, `BotView` | `lib/report/`, `components/report/` | Task 3 |
| `clientEmail(report, options)` and its private `standingOut`; `toMarkdown`; `catalogCsv`, `csvCell`; `mdText` | `lib/report/`, `lib/catalog/csv.ts`, `lib/fixes/escape.ts` | Tasks 3, 6 |
| `fallbackSummary(facts)`, `explainPrompt`; `ExplainFacts.sections` | `lib/explain/` | Task 3 |
| `sampleCatalog`; the private `readList` and the summary sentence of a sample | `lib/catalog/shopify.ts` | Task 3 |
| `CHECK_DOCS`, `getCheck`, `CHECKS`; `AI_BOTS`; `SOURCES`; `BANNED_WORDS`; `countText` | `lib/data/`, `lib/audit/` | Tasks 1, 3, 8, 9 |
| `PAGES`, `indexablePaths()` (30 paths), `SAMPLE_SLUGS`, `samplePath`, `reportPath`, `exportPath`, `catalogCsvPath`, `API_PATHS` | `lib/pages.ts` | Tasks 4 to 7 |
| `robotsFile(site)` (its Content-Signal is a literal today) | `lib/site-files.ts` | Task 3 |
| `siteUrl`, `botUserAgent`, `BOT_TOKEN` | `lib/site.ts` | Tasks 1, 7 |
| `NEXT_DEFAULT_HTML_LIMITED_BOTS` and the private `PATTERN` of the `next-metadata-in-head` fix | `lib/fixes/next-metadata-in-head.ts` | Task 1 |
| `FIXTURE_SITES`, `FixtureSite.aliases`, `hostMap`, `fixtureOriginsEnv`, `APP_PORT`, `APP_ORIGIN`; the `behaviors`, `selftest` and `hostile` sites | `fixtures/` | Tasks 1, 2, 4, 5, 6 |
| `SCANS`, `asClient(n)`, `ensureReport`, `submitScan`, `fixtureLog`, `resetFixtureLog`, `expectNoAxeViolations`, `reportHref`, `connectMcp`, `APP_ORIGIN`, `BOT_USER_AGENT`; `APP_LOG`; the private `waitIfWindowEndsSoon` of the API spec | `test/e2e/support.ts`, `test/e2e/app-log.ts`, `test/e2e/api-audit.spec.ts` | Tasks 1, 2, 4, 5, 6 |
| `HOSTILE`, `HOSTILE_MARKERS`, `makeReport`, `hostileReport`, `useFixtureReports`, `renderHtml`, `inertProblems`, `repoPath`, `sourceFiles` | `test/helpers/` | Tasks 1, 2, 3, 6 |
| The static guards of U1 to U13, of the one voice and of A1 to A8 | `test/helpers/ui-rules.test.ts`, `lib/audit/voice.test.ts`, `test/helpers/agent-rules.test.ts` | all |
| CI: lint, typecheck, unit tests, `playwright install`, `pnpm test:e2e` | `.github/workflows/ci.yml` | Task 7 |

## Not in Milestone 5

Calibration against real sites is not run: it needs a deployment and the network, so this plan writes it down as a runbook (`docs/calibration.md`, Task 8). Nothing is deployed, no domain is set, and no post is published. No task adds a page, a route, an API field, a tool, a dependency other than `lighthouse`, a `proxy.ts`, a nonce-based Content-Security-Policy (the static pages need inline scripts), an `Organization` block on Botside's own home page (decision 4), a way for an API or MCP caller to force a fresh scan, or the summary in the Markdown export. Left for after launch, each with its reason in "Carry-forwards and rulings": the word boundary of `clip`, three local constant names, the `FIX_IDS` guard of the summary facts, and bidirectional-control characters in scanned text.

## Carry-forwards and rulings

What Milestones 1 to 4 left open, and where each item goes. A reviewer checks this table against the task it names.

| Item | From | Goes to |
|---|---|---|
| "Nothing … needs fixing" beside "could not be scored": the report's fix list and the client e-mail still say it; the fallback summary could point at the checks that were not assessed | Milestone 4 fix wave, re-review | **Task 3, Steps 2 to 4** |
| `lib/log.ts`: the scrub must keep its doc comment's promise; the gateway error's ANSI codes | Milestone 1 re-review; Milestone 4 Task 1 review | **Task 2, Step 5**. Fact K10 names the inputs that break the promise |
| A per-client concurrency cap | Milestone 3 "Not in Milestone 3" | **Task 2, Steps 2 and 3** |
| `TRACE` → 405 through `proxy.ts` | Milestone 1 Task 14 | **Not possible** (fact K7: Next.js builds a `Request` for the proxy too, and `TRACE` cannot be one). Task 5 pins that the framework's 500 leaks nothing; the deploy checklist adds a firewall rule (Task 8); the calibration list asks what the host answers |
| The catalog summary's "the first 49 products"; a product whose handle is `.` or `..` | Milestone 2 reviews | **Task 3, Step 5** |
| The methodology page does not say when the Markdown probe is not sent | Milestone 3 final re-review | **Task 3, Step 6** |
| `audit.test.ts` "full gate" uses a gate of no places; the 413 sentence prints a fraction for a limit that is not whole kilobytes; `list_checks` builds every fix on every call | Milestone 4 reviews | **Task 2, Steps 6 to 8** |
| Vitest's end-of-run "isolate" hint; a long comment line in `playwright.screenshots.config.ts` | Milestone 4 Task 1 review; final review | **Task 1, Steps 2 and 9** (fact K13: the hint is the `import` diagnostic) |
| Owner decisions still open: the About paragraph, the account name in `LICENSE`, `Content-Signal: ai-train` | Milestone 3 | **Tasks 1 and 3** make the first and the third one line each (`AUTHOR.bio`, `OWN_SITE.contentSignal`); `LICENSE` line 3 is one line already. All three are in "Decisions for the owner" and in the deploy checklist (Task 8) |
| The three owner questions of Milestone 4 (the model and whether the summary is on, a fresh scan for API and MCP callers, "Developers" in the header) | Milestone 4 | unanswered; the defaults stand (off, no, footer only) and the deploy checklist lists them (Task 8) |
| The calibration lists of Milestones 2, 3 and 4, the scattered "calibration" rulings of Milestone 1, spec Appendix B | `docs/decisions.md`, spec | **Task 8** (`docs/calibration.md`); Tasks 1 and 10 write the Milestone 5 list |
| The README names the Node minimum; the full README | Milestone 1 ruling 60; Milestone 4 Task 7 | **Task 10** |
| `clip()` cuts inside a word | Milestone 3 Task 7 review | **after launch**: cosmetic, and moving the cut would change the length of every capped string of a report and of a tool result for no gain in safety |
| Local names that repeat exported ones (`SUMMARY_NOTICES` in `params.ts`, `STATUSES` and `PAGES` in `sections.ts`) | Milestone 4 Task 2 review | **after launch**: readability only |
| `lib/explain/facts.ts` builds every fix to read its id and has no `FIX_IDS` guard | Milestone 4 Task 4 review | **after launch**: `fixesForReport` already skips an id it does not know, and a summary is written once per report |
| `lib/report/sections.ts` imports the check registry | Milestone 4 Task 2 review | accepted: no client file imports it (U3) |
| The remote branches `m4-t1` to `m4-t7`, `m4-fix` and `m4-agents` | Milestone 4 ledger | the controller deletes them after this milestone's merge; not a task |
| Webflow wording, `toSorted`, `mdText` block starts, the `reportOf` helper, the relative path in `kit.test`, `reach.fetch`'s "one GET", the logger that never throws | Milestones 2 and 3 | closed in Milestones 3 and 4 (`docs/decisions.md`) |

## Global Constraints

Carried over from Milestones 1 to 4 (the earlier plans state them in full):

- Node 22, pnpm. `typescript` is pinned to exactly `5.9.3`, `@playwright/test` to exactly `1.63.0`. Never run `playwright install` in the build sandbox.
- No network except `registry.npmjs.org`. `pnpm build` must succeed offline and with the fixture server stopped.
- `lib/` imports nothing from `next/*`. Only files under `lib/fetch/` may call `fetch`, `undici` or `dns`; the one other outbound call is the model call of `lib/explain/explain.ts` (A8).
- Before writing Next.js code, read the relevant page under `node_modules/next/dist/docs/`.
- A field that could not be read is `unknown`, never "missing". Checks, generators, exports, tool handlers and the logger never throw.
- Tests assert per-check statuses. Only `lib/audit/score.test.ts` asserts score numbers of the engine; a test may compare against `report.score.score`.
- Fixture brands are fictional and use `.example` hostnames. No real brand, client or person names anywhere in the repo, except names of real platforms, vendors, crawlers, protocols and packages that Botside detects, uses or documents.
- The only user agent Botside sends is `botUserAgent()`. A test may send another one to Botside's own app (`Twitterbot/1.0` in the link-preview sweep), never to a fixture site through the engine.
- Conventional commit messages. Implementers commit their own work and never push.
- Unit tests sit beside the code as `*.test.ts` or `*.test.tsx`; ESLint forbids `any` in tests too. Never pipe Playwright output into `head`; redirect it to a file.
- U1 to U13 and A1 to A8 stay in force. In particular **U3** (no new `'use client'` file), **U9** (the only personal items are `AUTHOR.hireUrl` and `AUTHOR.name`), **U10** (no number in copy unless it comes from `lib/config.ts` through `POLICY`; absolute URLs in UI code are `SOURCES` entries, `.example` placeholders or built from `siteUrl()`), **U11** (Botside is "Botside", in the third person), **A6** (no real model and no real host in tests) and **S8** (honest copy: no word of `BANNED_WORDS`, no promise of citations, rankings, traffic or sales).

New in Milestone 5:

- **H1 — a test names only fixture hosts or refused addresses.** The app under end-to-end test looks names up for real. Every URL a spec sends to be audited is on an origin of `fixtures/manifest.ts`, or is one the URL policy refuses before any lookup. No spec audits a host such as `example.com`.
- **H2 — the scan budget is a contract.** A site takes 6 scans in ten minutes and a client address 10. "End-to-end additions" lists what each new spec may scan and from which address; no spec scans anything else, and none asserts that a report another spec may have made is absent.
- **H3 — the log holds no data.** A line Botside writes holds an event name, ids from closed lists and `describeError`'s name and message. After Task 2 that message holds no quoted excerpt, no IP address, no URL credentials, query or fragment and no control character. No code logs a request body, a header value, a report field or a client address.
- **H4 — one cap for scanned text.** A string from a scanned site reaches a report, a tool result or a log line only through `clip` (or `mdText` in the Markdown export, `csvCell` in the CSV). Task 2 makes `clip` fold control characters; no task adds a second cap or a path around the first.
- **H5 — a refusal costs nothing.** A request refused by the URL policy, by the self-scan rule, by a body limit, by a full gate or by the per-address cap counts against no limit and fetches nothing.
- **L1 — a document claims only what the code or a recorded measurement supports.** Every number in `README.md`, `SECURITY.md` and the documents under `docs/` comes from the code (`POLICY`, `lib/ids.ts`) or from the verification run of Task 10, which records it in `docs/decisions.md`. A number that only a deployment can give (visitors, reports run, replies, clients) is a placeholder of the form `[TBD after launch: what to measure]`. No testimonial, no client name, no "used by", no time or money saved.
- **L2 — voice.** `README.md`, `SECURITY.md`, `docs/deploy.md` and `docs/calibration.md` speak of "Botside" in the third person and address the reader as "you". `docs/case-study.md` and `docs/launch-kit.md` are in the author's first person singular. No document says "we", "our" or "us".
- **L3 — personal data.** The only personal items in any document are the name `Daev` and `https://daveloper.space` (and `botside.daveloper.space`, the suggested address of the deployment). No e-mail address, telephone number, account name, city, employer or client. The account name in `LICENSE` stays in `LICENSE` alone.
- **L4 — addresses.** A document links to files of the repository by relative path, and names no outside address except entries of `SOURCES`, the two addresses of L3, `.example` placeholders and loopback addresses. Product names (Vercel, GitHub) are named without a link, because no outside page could be read while this plan was written.
- **Shared documents.** Tasks marked [P] do not edit `docs/decisions.md` or `README.md`. They state their rulings in their report under the heading `Rulings`; Tasks 1 and 10 write to those files.
- **Parallel end-to-end runs (U13).** Your dispatch names your `BOTSIDE_PORT_OFFSET` (unset, 200 or 400). `pnpm test:launch` uses the same ports, so never run it beside `pnpm test:e2e` in one checkout.
- Tasks 2 to 9 do not edit `package.json`, the lockfile, `next.config.ts`, any Playwright or Vitest configuration, `eslint.config.mjs`, anything under `fixtures/`, `lib/ids.ts`, `lib/types.ts`, `lib/config.ts`, `lib/data/policy-facts.ts`, `lib/data/banned-words.ts`, `lib/pages.ts`, `test/e2e/support.ts`, `test/docs.test.ts` or any existing file under `test/helpers/`, and no task edits a file that another task of its wave lists under **Files**. If one of them needs changing, stop and report it with the exact change you propose. A [P] task that must fix a product file its own list does not name (Tasks 4, 5 and 6 may find one) names the file in its report before it commits, so that the controller can check it against the other tasks of the wave.

## Review Focus

1. **A test that leaves the machine, or eats another spec's budget.** The app under test resolves names for real, and one counter per site is shared by every spec of a run. → rules H1 and H2. Task 1: `fixtures/sites.test.ts` covers the new aliases and the hostile product list; Tasks 2, 4, 5 and 6: every scanned URL comes from the constants of "End-to-end additions".
2. **Scanned bytes that reach a surface as they came.** A gzip bomb of zero bytes puts 7,999 NUL characters into a report and into the report page's HTML today (fact K9); a product title can be a spreadsheet formula; a page title can be markup. → rule H4. Task 2: "folds control characters"; Task 5: "a gzip bomb is read up to the HTML limit and no further"; Task 6: every surface of the hostile report.
3. **A log line that holds what the privacy page says it never holds.** The scrub leaks the text between two quoted excerpts, anything after an unpaired quote, single-quoted tokens of parsed text, IP addresses and URL credentials (fact K10). → rule H3. Task 2: the scrub's vectors; Task 6: "the log of a whole run holds no address and no page text".
4. **One address that takes the whole server.** Four slow scans from one address hold every place of an instance for up to 25 seconds each, and everyone else gets 503. → Task 2: "a third scan at once from one address is refused, and costs nothing", in the gate, in `takeSlot` and end to end.
5. **A self-audit that passes because it does not look.** A warm server hides the finding the audit exists for (fact K4), and a sweep that only counts pages proves nothing. → Task 7: one row of expected statuses per page, the dynamic pages asked for cold, and the app's own refusal of its report pages asserted as `self-scan`, not as "refused".
6. **A document that says more than the code does.** A launch post is where a number gets invented. → rules L1 to L4. Task 1: `test/docs.test.ts`; Tasks 8 and 9: their own document tests; Task 10: every number in the README traced to the run that produced it.

## File Structure

```
package.json  pnpm-lock.yaml              + lighthouse (dev); engines.node >=22.19.0 <23; scripts test:launch, screenshots:readme
vitest.config.mts                         experimental.diagnostics: false
next.config.ts                            + htmlLimitedBots: BotsideBot and the pattern of Botside's own fix
playwright.launch.config.ts               the app under a public site address, mapped to its own port
playwright.screenshots.config.ts          a comment rewrapped
.github/workflows/ci.yml                  + pnpm test:launch self-audit
lib/config.ts                             + RATE.perIpConcurrency, AUTHOR.bio, OWN_SITE.contentSignal
lib/data/policy-facts.ts                  + concurrentScansPerClient
lib/fixes/next-metadata-in-head.ts        exports HTML_LIMITED_BOTS_PATTERN
lib/http/rate-limit.ts                    the gate counts places per key
lib/server/admission.ts  runtime.ts       takeSlot: at most RATE.perIpConcurrency places for one address
lib/audit/wording.ts                      clip folds control characters
lib/log.ts                                the scrub keeps its promise
lib/agents/catalog.ts                     the platforms of a fix are worked out once
app/api/_lib/request.ts                   the 413 sentence for a limit that is not whole kilobytes
components/docs/developers-doc.tsx  app/privacy/page.tsx    the per-address cap, named
components/report/fix-list.tsx  report.tsx  bot-view.tsx    an empty fix list with no score; "1 word"
lib/report/client-email.ts  lib/explain/fallback.ts          the same, in the e-mail and the summary
lib/catalog/shopify.ts                    "49 of the first 50 products"; no row for a handle of dots
lib/data/check-docs.ts  app/methodology/page.tsx  app/tools/page.tsx    true and fuller copy for three thin pages
lib/site-files.ts  app/about/page.tsx     read OWN_SITE.contentSignal and AUTHOR.bio
fixtures/manifest.ts                      aliases: abuse-lab, bomb-lab (behaviors), slow-lab (selftest)
fixtures/sites/hostile/public/products.json   a product list of formulas and markup
test/docs.test.ts                         the rules every document keeps (L1 to L4)
test/next-config.test.ts                  the pattern Botside serves blocking metadata to
test/docs-ops.test.ts  test/docs-launch.test.ts  test/readme.test.ts   the documents of Tasks 8, 9 and 10
test/e2e/                                 + abuse  hostile  limits  presentation  zz-app-log (.spec.ts); a11y, headers (extended); support.ts (+ ABUSE, SLOW, EXPLAIN_LIMIT, waitIfWindowEndsSoon)
test/launch/                              site.ts  self-audit.spec.ts  lighthouse.spec.ts
test/screenshots/readme.spec.ts           three PNGs for the README
docs/screenshots/                         landing.png  report.png  fix.png
SECURITY.md  docs/deploy.md  docs/calibration.md  docs/case-study.md  docs/launch-kit.md
README.md  docs/decisions.md              the final README; Milestone 5
```

## Execution order

Task 1 runs alone: it holds the dependency, every shared configuration file, the fixtures and the end-to-end constants. After it, tasks marked **[P]** touch disjoint files and may run in parallel, at most three at a time, each in its own worktree:

| Wave | Tasks | Needs | `BOTSIDE_PORT_OFFSET` |
|---|---|---|---|
| A | 2 (server hardening), 3 (copy and carry-forward fixes), 4 (accessibility, focus, print, motion, headers) | 1 | unset, 200, 400 |
| B | 5 (abuse, end to end), 6 (hostile content and the log, end to end), 7 (launch checks) | 2 for 5 and 6; 3 for 6 and 7 | unset, 200, 400 |
| C | 8 (security, deploy and calibration documents), 9 (case study and launch kit) | 2, 5 and 6 for 8; 7 for 9 | unset, 200 |
| last | 10 (README, screenshots, milestone verification) | everything | unset |

## Verified facts (planner, 2026-12-07)

Rows marked **measured** were measured on 2026-12-07 in a scratch clone at `5a76189` (Node 22.23.5, pnpm 10.28.0, Next.js 16.5.0, Playwright 1.63.0, Vitest 5.1.2) against a production build under `next start`, with the fixture sites where a row names one. One row is **carried** from general knowledge and could not be checked offline. Re-verify a fact before you rely on it; if one no longer holds, stop and report.

| # | Fact | Where to verify |
|---|---|---|
| K1 | **Measured.** `lighthouse` 13.7.0 is the current release, needs Node 22.19 or later, and installs with `pnpm add -D --save-exact lighthouse@13.7.0` without a warning. Its CLI runs offline with the pre-installed Chromium: `CHROME_PATH=/opt/pw-browsers/chromium pnpm exec lighthouse <url> --chrome-flags="--headless=new --no-sandbox" --only-categories=performance,accessibility,best-practices,seo --output=json --output-path=<file> --quiet` takes about 11 seconds a page and writes a report with no `runtimeError` and no `runWarnings`. Scores of the build (mobile form factor and simulated throttling, the defaults; performance, accessibility, best practices, SEO): `/` 99 to 100, 100, 100, 100 in two runs; `/report/sample/shopify-store` 99 to 100, 100, 100, 100 in four. The sandbox presets `CHROME_PATH` to a wrapper of the same browser; inside a Playwright spec `chromium.executablePath()` is `/opt/pw-browsers/chromium-1243/chrome-linux64/chrome`, and the CLI started with that value as `CHROME_PATH` scored the same | `npm view lighthouse version engines`; the command above |
| K2 | **Measured, with a prototype of Task 7.** A Playwright configuration whose web server is `pnpm build && pnpm start --port <APP_PORT>` with `BOTSIDE_SITE_URL=https://botside.example` and `BOTSIDE_FIXTURE_ORIGINS=https://botside.example=<APP_ORIGIN>` lets the built app audit itself: `POST /api/audit` with `https://botside.example/` answers a report, and with `https://botside.example/report/sample/shopify-store`, `…/api/audit` or `…/report?url=…` answers 400 `self-scan` (in the ordinary end-to-end app the same requests end as `blocked-url`, because that app's own address is an IP address). A spec of that configuration can import `runAudit`, `createSafeFetch` and `indexablePaths` by relative path and audit all 30 indexable pages through `createSafeFetch({ userAgent, selfOrigins: [], hostMap: { 'https://botside.example': APP_ORIGIN } })` in 1 to 3 seconds. Four prototype tests ran in 36 seconds after the build | Task 7 writes the real ones |
| K3 | **Measured: what the engine says about Botside's own pages at `5a76189`.** Every one of the 30 pages: `reach.fetch`, `reach.robots-ai`, `reach.indexability`, `reach.sitemap` (30 URLs, with `lastmod`), `reach.redirects-canonical` and `read.semantic-html` pass; `reach.content-signals`, `google.jsonld-valid`, `agents.discovery-files` and `agents.markdown-negotiation` are `info`; the product checks and `agents.ucp-profile` are `na`; the platform is `nextjs`. Four findings: `/` has `google.organization` `warn` (no Organization data; it is `na` on every other page); `read.raw-text` is `warn` on `/tools` (89 words), `/checks/agents.ucp-profile` (139) and `/checks/agents.markdown-negotiation` (144), under `THRESHOLDS.thinTextWords` (150); and fact K4. The landing page scores 100 with 13 of 13 checks assessed, the other pages 12 of 12 | the prototype of K2 |
| K4 | **Measured.** The first dynamic page a server process renders (`/tools/ai-robots-txt`, `/tools/product-json-ld` or `/report`, whichever is asked for first) for a user agent that is not on Next's HTML-limited list has `<title>` and the meta description after `</head>` (at byte 90,011 of 102,169, with `</head>` at 1,064); later requests have them in the head. So `read.metadata-in-head` warned on `/tools/ai-robots-txt`, the first dynamic page of a sweep, on a cold server and passed on a warm one. This is fact V18 of Milestone 3, seen by Botside's own check, and on a serverless host a cold process is common | `curl -A '<BotsideBot user agent>'` twice after a restart |
| K5 | **Measured.** With `htmlLimitedBots` set to `BotsideBot` plus the pattern that `generateFix('next-metadata-in-head', …)` prints, a cold first request from BotsideBot, from a `GPTBot` and from a `ClaudeBot` user agent has the metadata in the head, and a desktop Chrome user agent still gets it streamed. Next.js takes the pattern's `source` and compiles it with the `i` flag (`node_modules/next/dist/server/config.js`, `…/server/lib/streaming-metadata.js`). `next.config.ts` can import the pattern from `./lib/fixes/next-metadata-in-head` and `BOT_TOKEN` from `./lib/site`: `pnpm build` and `next start` load it without a warning, and a Vitest file can import `../next.config` and read `htmlLimitedBots` | `node_modules/next/dist/docs/app/api-reference/config/next-config-js/htmlLimitedBots.md`; the build log |
| K6 | **Measured.** The price of K5 (fact V7 of Milestone 3): a user agent on the list gets every page rendered at request time, not from the prerender. The 30-page sweep took 2.8 seconds cold and 1.8 warm with BotsideBot on the list, against 1.2 and 0.9 before | the prototype of K2, timed |
| K7 | **Measured.** `TRACE` to a route handler (`/api/audit`, `/api/mcp`) answers 500 with the body `Internal Server Error` (`text/plain`), the security headers and `X-Robots-Tag: noindex`; the server log gets `TypeError: 'TRACE' HTTP method is unsupported` with a stack, because Node's `Request` refuses the method. `TRACE` to a page answers 405 with `Allow: GET, HEAD`. A `proxy.ts` with the matcher `/api/:path*` does not help: Next.js builds a `Request` for the proxy too, the same error is thrown in `runMiddleware`, and the answer is the same 500, now without the security headers. Playwright's request context sends `TRACE` (`request.fetch(path, { method: 'TRACE' })`) | `curl -i -X TRACE`; a probe `proxy.ts`, deleted afterwards |
| K8 | **Measured: the behaviours site through `POST /api/audit`.** Each answers 200 with a report. `/redirect-private`: the page fetch is `blocked-url` in 2 ms, `reach.fetch` fails, no score. `/redirect-loop`: `too-many-redirects`, status 302. `/gzip-bomb`: the page fetch is 200 with exactly 2,097,152 bytes (`LIMITS.maxHtmlBytes`), `read.raw-text` is `unknown`, no score. `/slow-body`: the page and the Markdown probe each end as `timeout` after 8.0 seconds, 16.0 seconds in all, inside `LIMITS.totalBudgetMs`. `/big` (5 MiB): 2,097,152 bytes read, 351,344 words, `botView.truncated`, a report of 19 KB. `/png`: `bad-content-type`. Every report but the bomb's is under 20 KB | `fixtures/sites/behaviors/site.ts`; `curl` |
| K9 | **Measured.** The gzip bomb is zero bytes, so its report's `botView.excerpt` is 7,999 NUL characters and an ellipsis: the JSON is 59.6 KB (each NUL is six characters of JSON), the report page's HTML holds 7,999 raw NUL bytes, and the bot panel says `1 words`. `clip` collapses white space only; `mdText` already folds control characters | the report of `/gzip-bomb`; `lib/audit/wording.ts`, `lib/fixes/escape.ts` |
| K10 | **Measured: what `describeError` lets through today.** Escape and other control characters in a message and in a name (`"\u001b[1m\u001b[31mUnauthenticated…"` stays as it is; only JSON escaping keeps the log line whole). Text between two quoted excerpts: `Unexpected token 'S', "{"a": Secret page text}" is not valid JSON` becomes `…, "…"a"…" is not valid JSON`, and with an odd number of quotes everything after the last one stays. Single-quoted and backtick-quoted excerpts (`Unexpected identifier 'SecretPageText'`). IP addresses (`connect ECONNREFUSED 203.0.113.9:443`, `ip:198.51.100.7`). URL credentials (`https://user:pass@shop.example/path` keeps `user:pass@`). Queries and fragments are already cut | a probe over `describeError` |
| K11 | **Measured: headers of every kind of route.** Pages, the 404 page, `/robots.txt`, `/sitemap.xml`, `/llms.txt`, `/opengraph-image`, `/icon.svg`, a file under `/_next/static/`, every API route and an unknown path under `/api/` all send the Content-Security-Policy, `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`. `X-Robots-Tag: noindex` is on `/report`, `/styleguide` and everything under `/api/` (the unknown path included) and nowhere else; `/report/sample/…` is indexable. No answer has an `Access-Control-` header or `Set-Cookie`. Pages also send `X-Powered-By: Next.js` | `curl -D -` over the list |
| K12 | **Measured: the URL policy**, through `POST /api/audit` and again with `normalizeInput`, which the admission calls. 400 `blocked-url` for `http://127.0.0.1/`, `http://[::1]/`, `http://2130706433/`, `http://0x7f.0.0.1/`, `http://0177.0.0.1/`, `http://127.1/`, `http://0/`, `http://169.254.169.254/latest/meta-data/`, `http://10.0.0.5/`, `http://192.168.1.1/`, `http://[fd00::1]/`, `http://[::ffff:127.0.0.1]/`, `http://1.1.1.1/` (an IP address as the host), `http://localhost/`, `http://intranet/` (single label), `http://printer.local/`, `http://db.internal/`, `http://app.localhost/` (local names), `https://user:pass@shop.example/` (credentials) and `https://shop.example:8443/` (port); 400 `invalid-url` for `ftp://shop.example/`, `file:///etc/passwd`, `javascript:alert(1)`, `gopher://shop.example/` and a URL of more than 2,048 characters. Each answers at once, and nothing is fetched | `lib/fetch/url-policy.ts`; `curl` |
| K13 | **Measured.** The unit suite at `5a76189`: 156 files, 3,967 passed, 1 skipped (the PHP run, where no PHP binary exists), 31 seconds. The lines Vitest prints after it ("414 modules were evaluated 1370 times … faster with isolate: false") are its `import` diagnostic, not the `isolate` one the configuration turns off; `experimental: { diagnostics: false }` prints none, and the suite passes unchanged. The end-to-end suite has 92 tests (Milestone 4 fix wave) | `pnpm test`; `node_modules/vitest/dist/chunks/plugin.d.*.d.ts` (`diagnostics?: boolean \| { isolate, environment, import, transform }`) |
| K14 | **Measured.** The report of the hostile fixture shows the product data offer when the address carries `&platform=shopify` (a chosen platform wins) and no product data section without it. A CSV line takes three strings from the store: `handle`, `title` (through `clip`, 120 characters) and `url` (the handle, URL-encoded); the other columns are numbers, states (`present`, `missing`, `unknown`) and Botside's own gap names | `GET /report?url=…&platform=shopify`; `lib/catalog/csv.ts`, `lib/catalog/shopify.ts` (`readRow`) |
| K15 | **Measured.** A viewport screenshot of 1280 by 800 at device scale factor 1 is 133 KB for the landing page and 71 KB for the Shopify sample report; at scale factor 2 the landing page is 294 KB | a Playwright script |
| K16 | **Carried, not checked (no outside page could be read).** Vercel's Hobby plan is for personal, non-commercial use; Vercel's firewall has custom rules that can rate-limit by path and deny by method; Vercel sets `Strict-Transport-Security` itself; GitHub repositories can turn on private vulnerability reporting. Task 8 writes each as an instruction to check, never as a fact about a price or a limit | on the calibration list |

## The hardening surface (referenced by Tasks 2, 5 and 6)

**The per-address cap.** `RATE.perIpConcurrency` is 2: of the `RATE.concurrency` (4) scans one server instance runs at once, one address holds at most two. The gate counts places per key, and `takeSlot` applies the first row that fits:

| # | Condition | Answer |
|---|---|---|
| 1 | the gate is full | `busy` (503, `Retry-After: 5`), nothing counted, as today |
| 2 | the caller's address already holds `RATE.perIpConcurrency` places | `rate-limited`, scope `client`, `retryAfterSeconds: BUSY_RETRY_AFTER_SECONDS`; nothing counted |
| 3, 4 | the address is over `RATE.perIpScans`; the site is over `RATE.perHostScans` | as today |
| 5 | `tryEnter(key)` gives no place, because another request took it while the limits were counted | `busy` when the gate is full, else row 2's answer; its scans count, as they do for the gate today |
| 6 | otherwise | the slot |

The key is `sha256Hex('ip:' + caller.ip)`, the hash the limiter stores, so no address is kept in clear, and a key is forgotten when its last place is released. The API answers row 2 with 429 and `Retry-After: 5`, the report page and `audit_site` with the sentence `refusalMessage` already has for a client: `Too many scans from your address. Try again in about 5 seconds.` Callers with no forwarded address share the `unknown` key and its two places (the README says so, Task 10). A scan that joins one in flight and a cached report take no place, as today.

**`clip` folds control characters (H4).** Before it trims and cuts, `clip` turns every run of white space and control characters (Unicode category `Cc`: the C0 controls, DEL and the C1 controls) into one space. Vectors: `clip('a\u0000b')` is `'a b'`; `clip('\u0000'.repeat(9_000), 8_000)` is `''`; `clip('x\u001b[31my\u009bz')` is `'x [31my z'`; `clip('a\r\n\tb')` is `'a b'`, as today; a string without control characters is cut exactly as today.

**The scrub keeps its promise (H3).** `describeError` gives a name and a message on one line, without control characters, at most 60 and 200 characters. The message, in this order: ANSI escape sequences are removed; a URL loses its credentials, query and fragment; everything from the first double quote to the last becomes `"…"`, and with an odd number of double quotes everything from the first one to the end; backticks likewise, as `` `…` ``; a single-quoted run after the word `token` or `identifier` becomes `'…'`; an IPv4 address, a bracketed IPv6 address and a bare IPv6 address (one that holds `::` or seven colons) become `<ip>`; then `clip`. Vectors (message in, message out):

| In | Out |
|---|---|
| `\u001b[1m\u001b[31mUnauthenticated request to AI Gateway.\u001b[0m\n\nTo authenticate, set X` | `Unauthenticated request to AI Gateway. To authenticate, set X` |
| `a\u0000b\u0007c\u009bd` | `a b c d` |
| `Unexpected token '<', "<!DOCTYPE "... is not valid JSON` | `Unexpected token '…', "…"... is not valid JSON` |
| `Unexpected token 'S', "{"a": Secret page text}" is not valid JSON` | `Unexpected token '…', "…" is not valid JSON` |
| `bad value "abc" then "unterminated secret` | `bad value "…"` |
| `Unexpected identifier 'SecretPageText' in template` | `Unexpected identifier '…' in template` |
| `Cannot read properties of undefined (reading 'title')` | unchanged |
| ``Invalid value `Secret page text` for header`` | ``Invalid value `…` for header`` |
| `connect ECONNREFUSED 203.0.113.9:443` | `connect ECONNREFUSED <ip>:443` |
| `store failed for ip:198.51.100.7` | `store failed for ip:<ip>` |
| `connect ECONNREFUSED [2001:db8::2]:8443, then ::1 and 2001:db8:0:0:0:0:0:1` | `connect ECONNREFUSED <ip>:8443, then <ip> and <ip>` |
| `fetch https://user:pass@shop.example/path?token=abc#frag failed` | `fetch https://shop.example/path failed` |
| `at 10:20:06 with Next.js 16.5.0` | unchanged |

A name of `\u001b[31mEvil\u001b[0m\nName` reads `Evil Name`. One existing expectation changes: the test of double-quoted excerpts now also expects the token masked (`Unexpected token '…', "…" is not valid JSON`).

## The self-audit (referenced by Tasks 1, 3 and 7)

`pnpm test:launch` builds the app with `BOTSIDE_SITE_URL=https://botside.example` (`LAUNCH_SITE`) and starts it with `BOTSIDE_FIXTURE_ORIGINS=https://botside.example=<APP_ORIGIN>`, so that the public address in every canonical link, in robots.txt and in the sitemap is one the engine can reach on the loopback port (fact K2). It does not start the fixture sites. After Tasks 1 and 3 the engine must say this about the build, and Task 7 pins it:

| Check | Every indexable page (30) | Exception |
|---|---|---|
| `reach.fetch`, `reach.robots-ai`, `reach.indexability`, `reach.sitemap`, `reach.redirects-canonical` | `pass` | |
| `reach.content-signals` | `info` | |
| `read.raw-text` | `pass` | Task 3 lifts `/tools`, `/checks/agents.ucp-profile` and `/checks/agents.markdown-negotiation` over `THRESHOLDS.thinTextWords` |
| `read.key-facts`, `read.reviews-visible`, `google.product-listing`, `google.product-recommended`, `agents.ucp-profile` | `na` | |
| `read.metadata-in-head` | `pass` | Task 1's `htmlLimitedBots` makes it hold for a cold request of the two tool pages too |
| `read.semantic-html` | `pass` | |
| `google.jsonld-valid`, `agents.discovery-files`, `agents.markdown-negotiation` | `info` | |
| `google.organization` | `na` | `warn` on `/`: Botside publishes no Organization data (decision 4) |

The score is 100 on every page, assessable and not capped, from 13 of 13 checks on `/` and 12 of 12 elsewhere; the platform is `nextjs`, the site type `site`, the page type `home` for `/` and `other` elsewhere; each report holds five fetches (`robots`, `page`, `sitemap`, `llms`, `markdown`), all answered 200. Through the app's own API, `LAUNCH_SITE + '/'` gives the same statuses, and its report pages and API routes answer `self-scan`.

**Lighthouse.** The same build, `/` and `/report/sample/shopify-store`, the four categories at 95 or more (fact K1). Performance is simulated from one trace and moves by a point or two between runs, so a page whose performance is under 95 is measured again, at most three times in all, and the best run counts; the other three categories must hold in every run. **Fallback**, if the CLI cannot start the pre-installed Chromium on the executor's machine: stop and report. The controller then rules that `lighthouse.spec.ts` gives way to a spec that measures the same pages with Playwright alone (largest contentful paint under 2.5 seconds, cumulative layout shift under 0.1 and total blocking time under 200 ms from `PerformanceObserver`, under CDP throttling of 4 times CPU and a slow 4G network; `expectNoAxeViolations`; a title, a meta description, a canonical link and no `noindex`), the dependency is removed again, and the README says that Lighthouse was not run.

## End-to-end additions (referenced by Tasks 1, 2, 4, 5 and 6)

The scan budgets of the Milestone 3 and Milestone 4 plans stay as they are. Task 1 adds three alias hosts, which reach existing fixture sites under names with budgets of their own, and these constants in `test/e2e/support.ts`:

| What | Value | Scanned by |
|---|---|---|
| `ABUSE.redirectPrivate`, `.redirectLoop`, `.notHtml`, `.oversize` | `https://abuse-lab.example/redirect-private?e2e=1`, `/redirect-loop?e2e=1`, `/png?e2e=1`, `/big?e2e=1` (the behaviors site) | Task 5, each once: 4 of that host's 6 |
| `ABUSE.gzipBomb`, `.slowBody` | `https://bomb-lab.example/gzip-bomb?e2e=1`, `/slow-body?e2e=1` (the behaviors site) | Task 5, each once: 2 of 6 |
| `SLOW(name)` | `https://slow-lab.example/slow-page?e2e=<name>` (the selftest site; the page answers after 1.5 seconds, so a scan takes about 3) | Task 2: `cap-1`, `cap-2`, `cap-4` (`cap-3` is refused before it counts); Task 4: `motion`: 4 of 6 |
| `EXPLAIN_LIMIT` | six URLs, one host each: `https://loopcart-app.example/?e2e=limit`, `https://guarded-shop.example/?e2e=limit`, `https://catchall-spa.example/?e2e=limit`, `https://flaky-robots.example/?e2e=limit`, `https://brightside-ceramics.example/products/speckled-mug?e2e=limit`, `https://closed-door.example/?e2e=limit` | Task 2, each once (closed-door then has 3 of 6) |
| the hostile product list | `fixtures/sites/hostile/public/products.json`, sampled through the report of `SCANS.hostile` with `platform=shopify` | Task 6, once (hostile.example then has 3 of 6: `SCANS.hostile`, `SCANS.mcp`, the sample) |
| client addresses `198.51.100.<n>` | `abuse.spec.ts` 121; `hostile.spec.ts` 131; `limits.spec.ts` 141 (the cap), 142 (the other caller), 143 (the summaries); `presentation.spec.ts` 151; `test/launch/` 161; `test/screenshots/readme.spec.ts` 171 | |

A full run is alphabetical: `a11y`, `abuse`, `agent-path`, `api-audit`, …, `headers`, `hostile`, `landing`, `limits`, `mcp`, `presentation`, `report`, …, `tools`, `zz-app-log`. So `hostile.spec.ts` reads the hostile report through `ensureReport` and asserts nothing about who scanned it first; it asks for that report's summary, which no other spec reads as absent. `zz-app-log.spec.ts` is named to run last and reads the log of the whole run; run alone it reads the log of a server that has only started, and passes. Tasks 2 and 5 count scans inside one window: they call `waitIfWindowEndsSoon()` first, which Task 1 moves from the API spec into `support.ts`.

## Copy (verbatim; a value in braces is read from `POLICY`, `ROLL_TITLES` or the report, never typed)

| Where | Text |
|---|---|
| report, an empty fix list beside a score | `Nothing in the checks that count toward the score needs fixing.` (unchanged) |
| report, an empty fix list with no score | `With no score, this list covers only the scored checks Botside could complete, and none of them needs fixing.` and, when the report has checks that could not be assessed: ` The checks it could not complete are listed under "{ROLL_TITLES['not-assessed']}".` |
| client e-mail, an empty fix list with no score | `The scored checks that could be completed found nothing to fix. That is not a clean result: {n} could not be assessed.`, where `{n}` is `countText(n, 'check')` (`1 check`, `5 checks`) and `n` is the number of checks in the report's "Could not be assessed" section (`reportSections(report).notAssessed`, so Google and platform-handled checks are not counted); when that number is 0, the first sentence stands alone (controller ruling, Task 3 fix round) |
| fallback summary, an empty fix list with no score | the sentence it has (`With no score, the fix list covers only … needs fixing.`) and, when `sections.notAssessed` is not empty: ` The report lists the checks that could not be assessed.` The prompt is unchanged: it already lists them |
| bot panel | `1 word` for a count of 1; `{wordCount} words` otherwise, as today |
| catalog summary, at the limit with a product left out | `Botside read {rows} of the first {CATALOG.maxProducts} products of this store's public product data.` (at the limit with none left out, and under the limit: unchanged) |
| `/tools`, a paragraph after the list | `Each generator writes the general version of a fix: the code a report would offer, with nothing in it that only a scan could know. Choose a platform and the options, and the page builds the result from its own address: it fetches nothing, and a result can be bookmarked or shared as a link. To see which fixes a real page needs, scan it; the report then fills in what it found on that page.` |
| `CHECK_DOCS['agents.ucp-profile'].limits`, appended | ` A profile counts as valid when it is JSON with a ucp object that names a version. Botside lists the capabilities it can read by name, and says so when it finds none.` |
| `CHECK_DOCS['agents.markdown-negotiation'].limits`, appended | ` The request is not sent when robots.txt disallows the page, or when the page ended on another site whose robots.txt Botside did not read.` |
| `/methodology`, in "What Botside does" | `It also asks for the page a second time as Markdown` becomes `It also asks for the page a second time as Markdown, unless the page ended on another site whose robots.txt it has not read`; the rest of the sentence stays, so the fetches keep collection's order |
| `/developers`, Limits, first item | `…, and {concurrentScans} at once on one server` becomes `…, and {concurrentScans} at once on one server, at most {concurrentScansPerClient} of them for one address` |
| `/privacy`, "Your IP address" | after `These limits are best effort.`: ` It also uses the address to keep one address from running more than {concurrentScansPerClient} scans at once.`; and after the sentence that ends `the last request it counted.`: ` The number of scans an address has running is kept in memory under the same hash, and only while they run.` The sentences the end-to-end test of Milestone 4 quotes stay as they are |

## The documents (referenced by Tasks 8, 9 and 10)

**What a document may claim (L1).** A sentence that states a fact about Botside rests on one of these rows; a task's report lists each claim of its documents with its row.

| Claim | Backed by |
|---|---|
| 18 checks in four groups, each with an evidence level out of four, a scope and its sources; 14 fixes; five platforms; 66 snippets for a context without findings | `lib/ids.ts`, `lib/audit/registry.ts`, `lib/data/sources.ts`, fact V22 of Milestone 3 |
| Every snippet is parsed in tests by a parser of its language; Liquid snippets are rendered, and PHP snippets run where PHP is installed | `lib/fixes/*.test.ts`, `test/helpers/snippet-parsers.ts` |
| A scan: one user agent (BotsideBot), no JavaScript, at most `{maxRequests}` fetches each following at most `{maxRedirects}` redirects, nothing that robots.txt disallows; the limits and the cache times | `POLICY`, `lib/audit/collect.ts` |
| The fetcher refuses IP-address hosts, local names, other ports and credentials before any lookup, checks every DNS answer and the address it connects to, checks every redirect hop again, caps the decoded body and bounds the time | `lib/fetch/`; `test/e2e/abuse.spec.ts` (Task 5) |
| Scanned text is shown only as text; a tool result keeps it under `untrusted`; the summary's model receives no page text and no address | U2, A2, A4; `test/e2e/hostile.spec.ts` (Task 6) |
| No database, accounts, cookies or analytics; a report lives at most `{cacheHours}` hours in a cache; pages work without JavaScript apart from the copy and print buttons and the rows of a scan in progress | spec §3; `test/e2e/headers.spec.ts`; the Milestone 3 specs |
| The counts of tests, the Lighthouse scores and the self-audit table | the run of Task 10, recorded in `docs/decisions.md`; until then facts K1, K3 and K13 |
| What Botside's audit of itself found, and the fixes | facts K3 to K5 and K9; Tasks 1 to 3 |
| What Botside cannot tell: it runs no JavaScript, scans at one moment from one region, and cannot measure whether an assistant cites a site | `/methodology` |

Never: that a fix raises visibility, citations, rankings, traffic or sales; a count of users, scans, stores or clients; a client or brand name; a number for another tool.

**`SECURITY.md`** (Task 8), `##` sections in this order: `Reporting a vulnerability` (through GitHub's private vulnerability reporting on the repository, and where that is not offered through the contact page of `AUTHOR.hireUrl`; not in a public issue; what to send; one maintainer reads reports as time allows; no bounty) · `Scope` · `The fetcher` (the URL policy, DNS answers and connect-time checks, redirects, the body cap and refused encodings, time budgets, content types, the self-scan rule, robots.txt, the one user agent; for each the file that holds it and the test that proves it) · `Content from scanned sites` · `Limits` (numbers from `POLICY`; best effort; the per-address cap; what changes off the reference host) · `Agents and the summary` · `Logs and privacy` · `Response headers` (what the Content-Security-Policy allows, and why `'unsafe-inline'` is in it) · `Known limits` (counters under-count and are per instance; the shared `unknown` address; `TRACE` to an API route answers the framework's 500; pages send `X-Powered-By`; a report can be opened by anyone who has its address).

**`docs/deploy.md`** (Task 8), a checklist of `- [ ]` items under these `##` sections: `Decide first` (the three one-line owner choices with file and line, the three open questions of Milestone 4, the plan of the host) · `Import the repository` · `Environment variables` (a table: name, value, read at build or at run time or both, needed or optional; `BOTSIDE_SITE_URL` and `BOTSIDE_REPO_URL` at both; never `BOTSIDE_FIXTURE_ORIGINS` or `BOTSIDE_PORT_OFFSET`) · `Domain` (`botside.daveloper.space` as the suggested address; set `BOTSIDE_SITE_URL` to the final address and deploy again, because static pages bake it in) · `Firewall` (one rate-limit rule for `/api/` and `/report`, with a starting value and the sentence that the app's own limits hold without it; a rule that denies `TRACE`) · `The summary` (off by default; a spending limit before it is turned on) · `Repository` (`BOTSIDE_REPO_URL`, private vulnerability reporting, the merged branches) · `Check the deployment` (requests to send and what each must answer) · `After launch` (the calibration runbook, the placeholders of the case study, the launch kit). The Hobby plan is named once, as carried in fact K16: read the host's current terms before a site with a hire link goes on a free plan.

**`docs/calibration.md`** (Task 8): `When to run this` · `The sites` (15 to 20 real sites chosen by kind, as a table of kinds and how many of each; the runbook names no site) · `For each site` (the steps, and the table a mismatch is recorded in) · `Facts to check again`, with one `###` list per source: `From the spec's Appendix B`, `From Milestone 1`, `From Milestone 2`, `From Milestone 3`, `From Milestone 4`, `From Milestone 5`; every item is a `- [ ]` line that says what to check, how, where it lives in the code and what to change if it differs · `Thresholds` (each value of `THRESHOLDS` and what would move it) · `When you are done` (raise a source's confidence from `search` to `doc`, record the outcome in `docs/decisions.md`, run the tests).

**`docs/case-study.md`** (Task 9), first person: `The problem` · `What I built` · `How it works` · `Decisions that shaped it` (five to seven, each with the alternative and the reason, from spec §15 and §16 and `docs/decisions.md`) · `What the tests caught` (four or five true stories, each with its line in `docs/decisions.md`) · `Botside audits itself` · `In numbers` (a table from the code and the run) · `After launch` (at least four placeholders: reports run, replies to outreach, mismatches found and fixed in calibration, work that started from a report) · `What comes next`.

**`docs/launch-kit.md`** (Task 9), first person, one `##` per piece, each with a line on where it goes and how long it may be, then the text in a fenced block: `LinkedIn post` (120 to 180 words) · `Shopify Community post` (150 to 250 words: says who built the tool, links a sample report, asks where the report is wrong for the reader's store) · `Upwork portfolio entry` (a title of at most 70 characters, a description of 80 to 120 words, skills from the stack, links) · `Outreach e-mail` (built around the prospect's own report: scan one public page, press "Copy client e-mail", send that text under its own subject with three sentences added: who writes, the offer with the hire link, and that no second e-mail follows without a reply) · `Before you post` (a checklist: the site is deployed and the address in the texts is its address; the report link of an e-mail is opened within `{cacheHours}` hours of the scan, after which a reader is asked to scan again; each platform's rules on self-promotion and each country's rules on unasked e-mail are read first).

**`README.md`** (Task 10): the tagline and one paragraph · three screenshots · `What it does` · `Evidence, not hype` (the four levels and what is scored) · `How a scan works` · `Architecture` (the folders of the tree, one line each, and the path of a request) · `Security` (short, with a link to `SECURITY.md`) · `Tests` (what each layer proves, the real numbers, the self-audit table, the Lighthouse scores with the date and the machine) · `Develop` · `Deploy` (the variable table, a link to `docs/deploy.md`) · `Documents` · `License`.

---

### Task 1: Seams: the dependency, configuration, fixtures, the launch configuration and the rules for documents

**Files:**
- Modify: `package.json`, `pnpm-lock.yaml`, `vitest.config.mts`, `next.config.ts`, `playwright.screenshots.config.ts`, `lib/config.ts`, `lib/data/policy-facts.ts`, `lib/fixes/next-metadata-in-head.ts`, `fixtures/manifest.ts`, `test/e2e/support.ts`, `test/e2e/api-audit.spec.ts`, `README.md` (one address and the Node line), `docs/decisions.md`
- Create: `fixtures/sites/hostile/public/products.json`, `playwright.launch.config.ts`, `test/launch/site.ts`, `test/docs.test.ts`, `test/next-config.test.ts`
- Test: `lib/data/policy-facts.test.ts`, `lib/fixes/next-metadata-in-head.test.ts`, `fixtures/manifest.test.ts`, `fixtures/sites.test.ts`, `test/next-config.test.ts`, `test/docs.test.ts`; the whole end-to-end suite must pass without a changed assertion

**Interfaces:**
- Consumes: Milestones 1 to 4 (see "Contracts this plan builds on").
- Produces: everything below, verbatim. Later tasks build on these; they must not change them.

```ts
// package.json
"engines": { "node": ">=22.19.0 <23" }
"screenshots": "playwright test -c playwright.screenshots.config.ts capture",
"screenshots:readme": "playwright test -c playwright.screenshots.config.ts readme",
"test:launch": "playwright test -c playwright.launch.config.ts",

// lib/config.ts
export const RATE = { perIpScans: 10, perHostScans: 6, windowMs: 600_000, concurrency: 4, perIpConcurrency: 2, rescanCooldownMs: 60_000 } as const;
export const AUTHOR = {
  hireUrl: 'https://daveloper.space',
  name: 'Daev',
  // OWNER REVIEW: what follows "Botside is built by <name>, " on the About page. Confirm or replace this one line.
  bio: 'a web developer who works on Shopify, Webflow, WordPress and Next.js sites: themes and Liquid, CMS builds, storefront fixes and the technical side of search',
} as const;
// OWNER REVIEW: the Content-Signal line of Botside's own robots.txt. To state a choice on AI training, add ", ai-train=yes" or ", ai-train=no".
export const OWN_SITE = { contentSignal: 'search=yes, ai-input=yes' } as const;

// lib/data/policy-facts.ts — one more number in POLICY
concurrentScansPerClient: RATE.perIpConcurrency,

// lib/fixes/next-metadata-in-head.ts
/** The pattern the fix prints: the AI crawlers, then Next.js's built-in list. */
export const HTML_LIMITED_BOTS_PATTERN: string; // today's private PATTERN

// next.config.ts
htmlLimitedBots: new RegExp(`${BOT_TOKEN}|${HTML_LIMITED_BOTS_PATTERN}`),

// fixtures/manifest.ts — aliases of two existing sites
behaviors: aliases: ['https://abuse-lab.example', 'https://bomb-lab.example']
selftest:  aliases: ['https://slow-lab.example']

// test/launch/site.ts
/** The public address the launch checks build the app under. */
export const LAUNCH_SITE = 'https://botside.example';

// test/e2e/support.ts
export const ABUSE: { redirectPrivate: string; redirectLoop: string; notHtml: string; oversize: string; gzipBomb: string; slowBody: string };
export function SLOW(name: string): string;          // https://slow-lab.example/slow-page?e2e=<name>
export const EXPLAIN_LIMIT: readonly string[];       // the six URLs of "End-to-end additions"
export function waitIfWindowEndsSoon(): Promise<void>; // moved from api-audit.spec.ts, unchanged
```

- [ ] **Step 1: Lighthouse, the Node floor and the scripts.** Run `npm view lighthouse version engines` and note the answer in your report (13.7.0 and `node >=22.19` when this plan was verified; if the version has moved, stay on 13.7.0 and say what you saw). Then `pnpm add -D --save-exact lighthouse@13.7.0`: `pnpm install` must print no warning; if it does, stop and report it. Set `engines.node` and the three scripts as specified (`screenshots` gains the file filter `capture`, so that the README spec of Task 10 is not loaded by it). In `README.md` change the Node line of "Develop" to `Node 22.19 or a later 22.x (Lighthouse, which the launch checks run, needs 22.19) and pnpm 10.` Confirm fact K1 once: start nothing, run `pnpm exec lighthouse --version`, and paste the output.

- [ ] **Step 2: No hints after the unit suite.** In `vitest.config.mts` replace `experimental: { diagnostics: { isolate: false } }` with `experimental: { diagnostics: false }` and reword the comment above it: every test file keeps its own worker, and this turns off Vitest's end-of-run diagnostics (the `import` one printed after every run, fact K13). Run `pnpm test`: it ends with the `Duration` line, and the counts are those of fact K13.

- [ ] **Step 3: The constants.** Add `RATE.perIpConcurrency`, `AUTHOR.bio`, `OWN_SITE` and `POLICY.concurrentScansPerClient` as specified. In `lib/data/policy-facts.test.ts` add `concurrentScansPerClient: RATE.perIpConcurrency` to the counts, and these tests: `RATE.perIpConcurrency` is a whole number from 1 to `RATE.concurrency - 1`; `AUTHOR.bio` starts with a lower-case letter, ends without a full stop, is 60 to 200 characters long, and holds no `BANNED_WORDS` entry, no `@`, no `://` and not `AUTHOR.name`; `OWN_SITE.contentSignal` matches `/^search=(yes|no), ai-input=(yes|no)(, ai-train=(yes|no))?$/`. Nothing reads the three new values yet (Tasks 2 and 3 do).

- [ ] **Step 4: Botside takes its own fix (facts K4 to K6).** Read `node_modules/next/dist/docs/app/api-reference/config/next-config-js/htmlLimitedBots.md` first. Write `test/next-config.test.ts`: `import nextConfig from '../next.config'`; `nextConfig.htmlLimitedBots` is a `RegExp` whose `source` is `` `${BOT_TOKEN}|${HTML_LIMITED_BOTS_PATTERN}` ``; compiled as Next.js compiles it (`new RegExp(source, 'i')`) it matches `botUserAgent('https://botside.example')` and `Mozilla/5.0 (compatible; <token>/1.0)` for each of `GPTBot`, `OAI-SearchBot`, `ChatGPT-User`, `ClaudeBot`, `Claude-SearchBot`, `Claude-User`, `PerplexityBot`, `Perplexity-User`, `bingbot`, `Applebot`, `DuckAssistBot`, `CCBot` and `Twitterbot`, and matches neither a desktop Chrome user agent nor `Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)` (the fix leaves Googlebot to streamed metadata, as its comment says). Run: FAIL. Then export the fix's `PATTERN` as `HTML_LIMITED_BOTS_PATTERN` (the snippet text must not change: `lib/fixes/next-metadata-in-head.test.ts` and its snapshot pass unchanged; add there that the snippet's code contains the value of `HTML_LIMITED_BOTS_PATTERN`), and in `next.config.ts` import it by relative path with `BOT_TOKEN` from `./lib/site` and set `htmlLimitedBots`, under a comment that says: Botside's own fix for metadata that Next.js streams into the body, with BotsideBot added so that Botside's audit of itself sees what the listed crawlers see; a listed user agent gets every page rendered at request time. Run: PASS. Then `pnpm build` (no warning), start the build on a free port, and as the very first request send `curl -s -A 'Mozilla/5.0 (compatible; GPTBot/1.3)' http://127.0.0.1:<port>/tools/product-json-ld`: `<title>` comes before `</head>`. Restart and repeat with a desktop Chrome user agent: it comes after. Paste both positions into your report.

- [ ] **Step 5: Fixture aliases and the hostile product list.** Add the three aliases to `fixtures/manifest.ts`. In `fixtures/manifest.test.ts`: `hostMap()` sends `https://abuse-lab.example` and `https://bomb-lab.example` to the port of `behaviors` and `https://slow-lab.example` to the port of `selftest`, and `fixtureOriginsEnv()` names all three. Then create `fixtures/sites/hostile/public/products.json` **with a short script that calls `JSON.stringify`, never by hand** (escape sequences typed into a tool input are decoded on the way in), and check that `JSON.parse` of the committed bytes gives the titles back. Eight products, in this order, each with `vendor: 'Hostile Pantry'`, `product_type: 'Sauces'`, one image, one variant with a `sku`, and a `body_html` of one paragraph of 30 words or more (the first one's also holds `<script>alert(2)</script>`):

| `handle` | `title` |
|---|---|
| `formula-equals` | `=HYPERLINK("https://evil.example/","Click")` |
| `formula-plus` | `+1+1` |
| `formula-minus` | `-2+3` |
| `formula-at` | `@SUM(A1:A9)` |
| `hostile-title` | the `HOSTILE` string of `test/helpers/fix-context.ts` |
| `=cmd` | a tab character, then `=1+1, second`, a line break, then `line` |
| `..` | `Dot handle` |
| `.` | `Single dot` |

  In `fixtures/sites.test.ts` add: the hostile site serves `/products.json` as JSON whose eight titles and handles are these; and extend whatever table of that file lists a site's files or the URLs a scan can be sent to, so that the file's own rule (every such URL is on a fixture origin or refused by the URL policy) covers the new list and the three aliases. An audit of `https://hostile.example/products/x` never requests the list (the site is not detected as Shopify), so no golden cell and no fixture fact of Milestones 2 to 4 changes: `pnpm test lib/audit lib/agents lib/explain` passes unchanged.

- [ ] **Step 6: End-to-end constants.** In `test/e2e/support.ts` add `ABUSE`, `SLOW` and `EXPLAIN_LIMIT` with the values of "End-to-end additions", each under a comment that names the one spec that may scan it, and move `waitIfWindowEndsSoon` with its constant `MIN_WINDOW_LEFT_MS` there from `test/e2e/api-audit.spec.ts`, which imports it back. No assertion of the API spec changes.

- [ ] **Step 7: The launch configuration.** `test/launch/site.ts` as specified, and `playwright.launch.config.ts`:

```ts
import { defineConfig, devices } from '@playwright/test';
import { APP_ORIGIN, APP_PORT } from './fixtures/manifest';
import { LAUNCH_SITE } from './test/launch/site';

// `pnpm test:launch`: the checks that need the app built under a public address. The build
// bakes LAUNCH_SITE into every canonical link, robots.txt and the sitemap, and the fixture
// map sends that address to the app's own port, so that the engine can audit the build
// (test/launch/self-audit.spec.ts) and Lighthouse can score it (lighthouse.spec.ts). It uses
// the ports of `pnpm test:e2e` and the same `.next` folder: never run the two at once.
export default defineConfig({
  testDir: 'test/launch',
  workers: 1,
  timeout: 240_000,
  use: { ...devices['Desktop Chrome'], baseURL: APP_ORIGIN },
  webServer: {
    command: `pnpm build && pnpm start --port ${APP_PORT}`,
    url: APP_ORIGIN,
    timeout: 240_000,
    reuseExistingServer: false,
    env: {
      BOTSIDE_SITE_URL: LAUNCH_SITE,
      BOTSIDE_FIXTURE_ORIGINS: `${LAUNCH_SITE}=${APP_ORIGIN}`,
    },
  },
});
```

  It has no spec until Task 7; `pnpm typecheck` and `pnpm lint` must pass with it.

- [ ] **Step 8: The rules every document keeps (L1 to L4).** Write `test/docs.test.ts`. Its files are `README.md`, `SECURITY.md` and every `*.md` directly under `docs/` except `docs/decisions.md`, as far as they exist (read with `repoPath`). One `it` per rule; each failure names the file and the line:

| Rule | It fails when a document holds |
|---|---|
| S8 | a `BANNED_WORDS` entry, in any letter case |
| L2 | `we`, `our` or `ours` as a word in any letter case, or `us` as a lower-case word |
| L3 | an e-mail address whose domain does not end in `.example`; a `+` followed by eight or more digits and separators; or the account name of `LICENSE` (read the path after `github.com/` from its copyright line at test time; the test file itself never spells it) |
| L4 | an absolute `http:` or `https:` URL whose host neither ends in `.example`, nor is `localhost` or `127.0.0.1`, nor is `daveloper.space` or a subdomain of it, unless the URL is the `url` of a `SOURCES` entry; or a relative link or image target (`](…)`, its `#…` cut off) that names no file of the repository |
| L1, placeholders | `[TBD` outside `docs/case-study.md` and `docs/launch-kit.md`; in those two, a `[TBD` that is not `[TBD after launch: …]`, a digit followed by `%`, or a multiplier such as `3x` |
| L1, numbers | `at most <n> fetches`, `at most <n> redirects`, `<n> fixes`, `for <n> hours` or `<n> KB per request` with a number other than `POLICY.maxRequests`, `POLICY.maxRedirects`, `FIX_IDS.length`, `POLICY.cacheHours` and `POLICY.mcpBodyKilobytes` |

  Prove that each rule bites with a string in the test itself (a helper that takes a document's text, so that no probe file is written). Run it: the README fails L4 once, for the address in its API example; change that address to `https://your-store.example/`. Run again: PASS.

- [ ] **Step 9: Two small carry-forwards.** In `playwright.screenshots.config.ts` rewrap the comment so that no line passes the file's width. Run `pnpm exec prettier --check .`.

- [ ] **Step 10: Record the rulings.** Append a `## Milestone 5, Task 1 (<today's date>)` section to `docs/decisions.md`, one line per ruling: `lighthouse` 13.7.0 pinned as a development dependency, and the Node floor raised to 22.19 for it; Vitest's end-of-run diagnostics are off, and which one printed the hint; `htmlLimitedBots` is Botside's own fix with BotsideBot added, why (facts K4 and K5) and what it costs (fact K6); `TRACE` cannot be answered from `proxy.ts` (fact K7), so no `proxy.ts` is added; the three aliases and why they exist (budgets of their own); the hostile product list; the launch configuration and why the self-audit needs a build under a public address; the rules of `test/docs.test.ts`; `AUTHOR.bio` and `OWN_SITE.contentSignal` as the owner's one-line choices. Start a `### Calibration list (Milestone 5)` with: what the host answers to `TRACE` on a page and on an API route; whether the host serves a static page from its cache to a user agent on the `htmlLimitedBots` list or renders it for each request, and what that costs; that the host sends `Strict-Transport-Security`.

- [ ] **Step 11: Verify.** `pnpm lint && pnpm typecheck && pnpm test`, then `pnpm exec prettier --check .`, then `pnpm test:e2e > "<your scratch folder>/e2e.log" 2>&1`. Expected: all pass, 92 end-to-end tests, output free of warnings. If an end-to-end test fails for a user agent the new pattern names, stop and report it with the failure.

- [ ] **Step 12: Commit** `chore: add Lighthouse, raise the Node floor and silence Vitest's diagnostics`, `feat: serve blocking metadata to AI crawlers, as Botside's own fix says`, `test: fixture aliases, a hostile product list, the launch configuration and the rules for documents`.

---

### Task 2 [P]: Server hardening: a cap per address, control characters, the log scrub and three small fixes

**Files:**
- Modify: `lib/http/rate-limit.ts`, `lib/server/admission.ts`, `lib/server/runtime.ts`, `lib/audit/wording.ts`, `lib/log.ts`, `app/api/_lib/request.ts`, `lib/agents/catalog.ts`, `components/docs/developers-doc.tsx`, `app/privacy/page.tsx`, `lib/server/audit.test.ts`
- Create: `test/e2e/limits.spec.ts`
- Test: `lib/http/rate-limit.test.ts`, `lib/server/admission.test.ts`, `lib/server/runtime.test.ts`, `lib/audit/wording.test.ts`, `lib/report/build-report.test.ts`, `lib/agents/digest.test.ts`, `lib/log.test.ts`, `app/api/_lib/request.test.ts`, `lib/agents/catalog.test.ts`, `components/docs/developers.test.tsx`, `test/e2e/limits.spec.ts`

**Interfaces:**
- Consumes: Task 1 (`RATE.perIpConcurrency`, `POLICY.concurrentScansPerClient`, `SLOW`, `EXPLAIN_LIMIT`, `waitIfWindowEndsSoon`); `sha256Hex`, `BUSY_RETRY_AFTER_SECONDS`, `refusalMessage`.
- Produces:

```ts
// lib/http/rate-limit.ts
export interface ConcurrencyGate {
  tryEnter(key?: string): (() => void) | null; // null: the gate is full, or `key` holds its share already
  isFull(): boolean;
  holds(key: string): number;                  // the places `key` holds now; 0 for a key it does not know
}
export function createConcurrencyGate(max: number, maxPerKey?: number): ConcurrencyGate; // maxPerKey defaults to max

// lib/server/admission.ts — takeSlot keeps its signature; its rows are in "The hardening surface"
// lib/server/runtime.ts — gate: createConcurrencyGate(RATE.concurrency, RATE.perIpConcurrency)
// lib/audit/wording.ts — clip keeps its signature; white space and control characters collapse
// lib/log.ts — the signatures stay; the scrub's vectors are in "The hardening surface"
```

- [ ] **Step 1: Read first.** "The hardening surface" above; facts K9 and K10; `lib/server/admission.ts` and its test; the three callers of `takeSlot` (`lib/server/audit.ts`, `scan.ts`, `catalog.ts`).

- [ ] **Step 2: The gate counts places per key.** Tests first, in `lib/http/rate-limit.test.ts`: with `createConcurrencyGate(4, 2)`, `tryEnter('a')` twice gives two releases, a third is `null` while `isFull()` is false and `holds('a')` is 2; `tryEnter('b')` and `tryEnter()` still enter; after one release of `a`, `holds('a')` is 1 and `tryEnter('a')` enters again; releasing twice frees one place of the gate and of the key; after every release `holds('a')` is 0; with four holders of four keys `tryEnter('e')` is `null` and `isFull()` is true; `createConcurrencyGate(2)` admits two holders of one key (the default per key is `max`). Every existing test of the file passes unchanged. Run: FAIL. Implement (a `Map` from key to count; delete a key when its count reaches 0). Run: PASS.

- [ ] **Step 3: `takeSlot` and the runtime (Review Focus 4).** Tests first, in `lib/server/admission.test.ts`, with a gate of `(4, 2)` and a limiter spy: two slots for one address; `a third scan at once from one address is refused, and costs nothing`: the answer is `{ code: 'rate-limited', scope: 'client', retryAfterSeconds: BUSY_RETRY_AFTER_SECONDS }` and `limiter.hit` was not called for it; another address still gets a slot; after one release the first address gets one again; with the gate full the answer is still `busy` (row 1 comes first); the key the gate is asked about matches `/^[0-9a-f]{64}$/` and is not the address (spy on `tryEnter`); two callers without a forwarded address share the cap; a gate that gives no place after the counts (stub `tryEnter` to return `null` with `isFull()` false) answers the `rate-limited` refusal. In `lib/server/runtime.test.ts`: the runtime's own gate refuses a third `tryEnter` of one key. Run: FAIL. Implement the rows of "The hardening surface", and `createConcurrencyGate(RATE.concurrency, RATE.perIpConcurrency)` in `createRuntime`. Run: PASS; the tests of `lib/server/audit.test.ts`, `scan.test.ts`, `catalog.test.ts`, `lib/agents/register.test.ts` and the route tests pass unchanged (a gate built with one argument keeps `max` places for every key). If one of them takes more than two places for one address through the runtime's own gate, give its callers addresses of their own and say so in your report. Then the two pages: change the first item of the Limits list in `components/docs/developers-doc.tsx` and the paragraph of `app/privacy/page.tsx` as "Copy" says; in `components/docs/developers.test.tsx` add the phrase `` `${POLICY.concurrentScans} at once on one server, at most ${POLICY.concurrentScansPerClient} of them for one address` ``.

- [ ] **Step 4: `clip` folds control characters (Review Focus 2).** Tests first: the vectors of "The hardening surface" in `lib/audit/wording.test.ts`; in `lib/report/build-report.test.ts`, a report built from a page whose visible text is 9,000 NUL characters has `botView.excerpt === ''`, and one whose check summary holds `a\u0000b\u001bc` has it as `a b c` (build the snapshot as that file's other tests do); in `lib/agents/digest.test.ts`, `auditDigest(hostileReport('x\u0000y\u001b[31mz'), …)` holds no character of category `Cc` in any string (walk it with `stringsOf`). Run: FAIL. Implement: one regular expression, `/[\s\p{Cc}]+/gu`, in place of `/\s+/g`. Run: PASS, and `pnpm test lib components app` passes without another changed expectation; if one changes, list it in your report.

- [ ] **Step 5: The scrub keeps its promise (Review Focus 3).** Tests first, in `lib/log.test.ts`: one `it.each` over the vectors of "The hardening surface" (`describeError(new Error(input)).message`), the name vector, and `no line that logFailure writes holds a control character or an address`: for every vector, the one line `logFailure('x', new Error(input), { check: 'reach.fetch' })` writes parses as JSON and matches neither `/[\u0000-\u001f\u007f-\u009f]/` once parsed nor `/\b\d{1,3}(\.\d{1,3}){3}\b/`. Update the one existing expectation the section names. Run: FAIL. Implement the steps of the section in `scrub`, in its order, and rewrite the doc comment of `describeError` so that it promises exactly what the vectors prove. Run: PASS.

- [ ] **Step 6: The 413 sentence.** In `app/api/_lib/request.test.ts`: `readJsonBody` with a limit of 1,500 bytes and a body of 1,501 answers 413 with `The request body is larger than 1500 bytes.`; with 8,192 it still says `8 KB`. Run: FAIL. Implement in `tooLarge`: whole kilobytes read `<n> KB`, anything else `<n> bytes`. Run: PASS.

- [ ] **Step 7: A full gate that is full.** In `lib/server/audit.test.ts` the "full gate" case builds its gate with no places. Give it a gate of one place that another holder has taken (`gate.tryEnter()` before the call), and release it at the end of the test. The assertions stay.

- [ ] **Step 8: `list_checks` works its platforms out once.** In `lib/agents/catalog.test.ts`: spy on the `generate` of every registry entry (`vi.spyOn(getFix(id), 'generate')`: a spy on the `generateFix` export does not reach the call); after one `listChecks(SITE)` a second call adds no call to any spy, and its result deep-equals the first. Run: FAIL. Implement: `platformsOf` keeps its answers in a module-level `Map`. Run: PASS.

- [ ] **Step 9: Write `test/e2e/limits.spec.ts`** (addresses 141, 142 and 143 through an `x-forwarded-for` header on each request; it scans only `SLOW('cap-1')`, `SLOW('cap-2')`, `SLOW('cap-4')` and `EXPLAIN_LIMIT`):
  - `a third scan at once from one address is refused, and costs nothing` (Review Focus 4): `await waitIfWindowEndsSoon()`; reset the fixture log; start `POST /api/audit` for `SLOW('cap-1')` and `SLOW('cap-2')` from 141 without awaiting them; poll the fixture log until it holds two requests for `/slow-page` (the log keeps paths without their query; each scan asks for the page, and 1.5 seconds later for its Markdown version, so two entries mean both scans are running); then `SLOW('cap-3')` from 141 answers 429 `rate-limited` with `retry-after: 5` and a detail that holds `Too many scans from your address`; `SLOW('cap-4')` from 142 answers 200; the first two answer 200; at the end the log holds six requests for `/slow-page`, two for each scan that ran and none for the refused one.
  - `the sixth summary from one address is refused`: `await waitIfWindowEndsSoon()`; `POST /api/audit` for each URL of `EXPLAIN_LIMIT` from 143 (200 each); `POST /api/explain` for the first five from 143 answers 200 with `source: 'fallback'`; for the sixth 429 `rate-limited` with a `retry-after` of whole seconds from 1 to 600; from 142 the sixth answers 200. Between the audits and the summaries the fixture log gains nothing.
  - `every POST route refuses a body over its limit`: `POST /api/explain` with a JSON body of `MAX_BODY_BYTES + 1` bytes and with a form body of that size answers 413 `invalid-request`; so does `POST /api/catalog` with a form body of that size. If a route answers another refusal first, follow the code and say so in your report. (`/api/audit` and `/api/mcp` have these tests already.)
  - `the pages name the cap`: the text of `/developers` holds the phrase of Step 3, and the text of `/privacy` holds `` `more than ${POLICY.concurrentScansPerClient} scans at once` `` and `only while they run`.
- [ ] **Step 10: Run** `pnpm test:e2e test/e2e/limits.spec.ts test/e2e/api-audit.spec.ts test/e2e/site-files.spec.ts > "<your scratch folder>/e2e.log" 2>&1`. Expected: PASS.
- [ ] **Step 11: State the rulings** in your report under the heading `Rulings`: one address holds at most two of an instance's four places, checked before any count, answered as a client rate limit with five seconds to wait; the gate's key is the limiter's hash and lives only while a scan runs; clients without a forwarded address share the cap; `clip` folds control characters, and what that changed in a real report (fact K9); the scrub's rules, in order, and the one existing expectation that changed; the 413 sentence; the `list_checks` cache.
- [ ] **Step 12: Verify.** `pnpm lint && pnpm typecheck && pnpm test`, `pnpm exec prettier --check .`, then the whole `pnpm test:e2e`.
- [ ] **Step 13: Commit** `feat: at most two scans at once for one address`, `fix: fold control characters out of scanned text`, `fix: the log scrub drops excerpts, addresses and escape sequences`, `test: limits and body caps, end to end`.

---

### Task 3 [P]: Copy and carry-forward fixes: no clean result without a score, the catalog's edge cases, three thin pages and the owner's one-line choices

**Files:**
- Modify: `components/report/fix-list.tsx`, `components/report/report.tsx`, `components/report/bot-view.tsx`, `lib/report/client-email.ts`, `lib/explain/fallback.ts`, `lib/catalog/shopify.ts`, `lib/data/check-docs.ts`, `app/methodology/page.tsx`, `app/tools/page.tsx`, `app/about/page.tsx`, `lib/site-files.ts`, `test/e2e/site-files.spec.ts`
- Create: `app/tools/page.test.tsx`, `app/about/page.test.tsx`
- Test: `components/report/report.test.tsx`, `lib/report/client-email.test.ts`, `lib/report/exports.test.ts`, `lib/explain/fallback.test.ts`, `lib/catalog/shopify.test.ts`, `lib/data/check-docs.test.ts`, `app/methodology/page.test.tsx`, `lib/site-files.test.ts`, the two new files

**Interfaces:**
- Consumes: Task 1 (`AUTHOR.bio`, `OWN_SITE.contentSignal`); "Copy" above; `ROLL_TITLES`, `countText`, `CATALOG`, `THRESHOLDS`, `parsePage`.
- Produces:

```ts
// components/report/fix-list.tsx
export function FixList(props: { checks: CheckView[]; scored: boolean; unassessed: number }): ReactElement;
// report.tsx passes scored={view.score.assessable} and unassessed={view.notAssessed.length}
// lib/report/client-email.ts, lib/explain/fallback.ts, lib/catalog/shopify.ts — signatures unchanged
// lib/site-files.ts — robotsFile's Content-Signal is OWN_SITE.contentSignal
```

- [ ] **Step 1: Read first.** "Copy" above; the ruling of the Milestone 4 fix wave in `docs/decisions.md` (an empty fix list with no score is no clean result); fact K3.

- [ ] **Step 2: The report's fix list.** Tests first, in `components/report/report.test.tsx`, with views built as the file's other tests build them: a score and an empty fix list → the unchanged sentence (the two existing tests that quote it pass as they are); no score, an empty fix list and two checks not assessed → both sentences of "Copy", the second naming `ROLL_TITLES['not-assessed']` in double quotes, and no text `Nothing in the checks`; no score, an empty fix list and nothing not assessed → the first sentence alone; no score and a fix list that is not empty → the cards, and neither sentence. Run: FAIL. Implement `FixList` and its two new props. Run: PASS.

- [ ] **Step 3: The client e-mail.** Tests first, in `lib/report/client-email.test.ts`: for a `makeReport` whose score is not assessable, whose scored checks hold no `fail` and no `warn` and three of whose checks are `unknown`, the body holds `The scored checks that could be completed found nothing to fix. That is not a clean result: 3 checks could not be assessed.` (build the number from `reportSections(report).notAssessed`, per the fix-round ruling) and not `Nothing in the checks`; with one such check it reads `1 check could not be assessed.`; with a score the old sentence stands (the existing test, and the one in `lib/report/exports.test.ts` for the brightside report, pass unchanged). Run: FAIL. Implement in `standingOut`, which now takes the report's score. Run: PASS.

- [ ] **Step 4: The fallback summary.** In `lib/explain/fallback.test.ts`: the not-assessable variant with an empty fix list now ends `… and none of them needs fixing. The report lists the checks that could not be assessed.` (its `notAssessed` section holds a check); the same variant with an empty `notAssessed` keeps today's text; beside a score nothing changes. Run: FAIL. Implement in `fixSentences`. Run: PASS; `lib/explain/prompt.test.ts` passes unchanged (the prompt already lists what could not be assessed).

- [ ] **Step 5: The bot panel and the catalog.** In `components/report/report.test.tsx`: a view whose `botView.wordCount` is 1 shows `1 word`, and 891 shows `891 words`. In `lib/catalog/shopify.test.ts`: a list at `CATALOG.maxProducts` with one entry that has no usable handle gives the summary opening `Botside read 49 of the first 50 products of this store's public product data.` (numbers from the sample and from `CATALOG`), and a list at the limit with every handle usable keeps `the first 50 products`; a list whose handles include `.` and `..` gives no row for either, counts both in `atLimit`, and sends no request for their Ajax products. Run: FAIL. Implement (`readList` skips a handle of `.` or `..`, as it skips an empty one). Run: PASS.

- [ ] **Step 6: Three thin pages, and the Markdown probe's exception.** Tests first: `lib/data/check-docs.test.ts` holds the two appended sentences of "Copy" at the end of the two `limits` texts; `app/methodology/page.test.tsx` holds `unless the page ended on another site whose robots.txt it has not read`, and its existing assertion on the order of the fetches passes unchanged; the new `app/tools/page.test.tsx` renders the page with `renderHtml` and finds the paragraph of "Copy" after the list, word for word. Run: FAIL. Implement. Then check each new sentence against the code it describes (`lib/audit/collect.ts` for the probe, `lib/parse/ucp.ts` and `lib/audit/checks/agents-ucp-profile.ts` for the profile, `app/tools/` and `lib/tools/` for the generators); correct what the code contradicts and list every correction in your report. `pnpm test lib/agents app/_data components/docs` passes unchanged: `list_checks` and the developers page read these texts, they do not quote them.

- [ ] **Step 7: The owner's one-line choices.** `app/about/page.test.tsx` (new): the page's text holds `` `Botside is built by ${AUTHOR.name}, ${AUTHOR.bio}.` `` and one link to `AUTHOR.hireUrl`. `lib/site-files.test.ts`: the rule's `other` is `{ 'Content-Signal': OWN_SITE.contentSignal }` (replace the literal the test holds). `test/e2e/site-files.spec.ts`: the robots.txt line is `` `Content-Signal: ${OWN_SITE.contentSignal}` ``. Run: FAIL. Implement: the About paragraph reads the constant and its `OWNER REVIEW` comment goes (the comment now sits on the constant); `robotsFile` reads the constant and its doc comment says where the choice is made. Run: PASS. The rendered text of `/about` and of `/robots.txt` is byte for byte what it was.

- [ ] **Step 8: Count the words.** `pnpm build`, start the build on your port, save this as `.superpowers/scratch/words.mts` and run `pnpm exec tsx .superpowers/scratch/words.mts http://127.0.0.1:<your app port>`:

```ts
import { parsePage } from '../../lib/parse/html';

for (const path of ['/tools', '/checks/agents.ucp-profile', '/checks/agents.markdown-negotiation']) {
  const url = process.argv[2] + path;
  console.log(path, parsePage(await (await fetch(url)).text(), url).wordCount);
}
```

  Each count must be `THRESHOLDS.thinTextWords` (150) or more (about 165, 166 and 170 are expected from fact K3 and the new texts). If one is not, lengthen that page's new text with a sentence that is true and useful, re-run Step 6's check for it, and say so in your report. Paste the three counts and delete the file.

- [ ] **Step 9: State the rulings** in your report under the heading `Rulings`: with no score an empty fix list says what it covers and where the rest is, in the report, the e-mail and the fallback summary, and the prompt is unchanged; "1 word"; the catalog's two sentences at the limit, and no row for a handle of dots; the two sentences added to the check texts and the clause added to the methodology; the paragraph on `/tools`, and the three word counts; `AUTHOR.bio` and `OWN_SITE.contentSignal` are where the owner's two choices are made.
- [ ] **Step 10: Verify.** `pnpm lint && pnpm typecheck && pnpm test`, `pnpm exec prettier --check .`, then `pnpm test:e2e > "<your scratch folder>/e2e.log" 2>&1`. If a snapshot or an assertion of an earlier milestone changes, stop and report it with the difference.
- [ ] **Step 11: Commit** `fix: an empty fix list with no score reads as no clean result, on the page and in the e-mail`, `fix: catalog wording at the limit, and no row for a handle of dots`, `docs: fuller, truer text on three thin pages`, `refactor: the owner's two choices are one line each`.

---

### Task 4 [P]: Accessibility, focus, print and motion on every page; headers on every route

**Files:**
- Modify: `test/e2e/a11y.spec.ts`, `test/e2e/headers.spec.ts`; `app/globals.css` or a file under `components/ui/` only where a test below proves it wrong, with `lib/design/css.test.ts` or `components/ui/ui.test.tsx` pinning the fix
- Create: `test/e2e/presentation.spec.ts`

**Interfaces:**
- Consumes: Task 1 (`SLOW`); `indexablePaths`, `SAMPLE_SLUGS`, `samplePath`, `PLATFORMS`, `API_PATHS`; `SCANS`, `asClient`, `ensureReport`, `submitScan`, `reportHref`, `expectNoAxeViolations`; the hooks `[data-ui="scan"]`, `[data-row][data-state]`, `[data-ui="fix"]`, `[data-ui="snippet"][data-platform]`, `[data-ui="code-block"][data-lang]`, `[data-ui="bot-panel"]`, `[data-ui="skip-link"]`.
- Produces: no product interface. It scans one URL, `SLOW('motion')`, from address 151.

- [ ] **Step 1: Read first.** Spec §13; "Design language" and rule U8 of the Milestone 3 plan; `test/e2e/a11y.spec.ts`, `headers.spec.ts` and `styleguide.spec.ts` as they are (the style guide already proves focus, print and motion on the parts; this task proves them on the pages); fact K11.

- [ ] **Step 2: Extend `test/e2e/a11y.spec.ts`.**
  - `every platform's version of every sample has no axe violations`: for the 15 paths `samplePath(slug, platform)` of `SAMPLE_SLUGS` and `PLATFORMS`, status 200 and the file's own `expectAccessiblePage`.
  - `the contrast rule runs, on paper and on the bot side`: on `/` and on `/report/sample/shopify-store`, `new AxeBuilder({ page }).withRules(['color-contrast']).analyze()` has at least one entry in `passes` and none in `violations` (a sweep whose contrast rule had been switched off would pass silently).
  - `printed pages keep AA contrast`: under `page.emulateMedia({ media: 'print' })`, the same builder finds no violation on `/report/sample/shopify-store`, on `/methodology` and on the lumen report (`ensureReport(page, SCANS.lumen)`).
  - Widen the 390-pixel test: axe stays on its four pages; the check for sideways overflow now runs over every path of the first test's list and the 15 sample versions (rename the test to say so).

- [ ] **Step 3: Write `test/e2e/presentation.spec.ts`** (`test.use(asClient(151))`):
  - `the keyboard reaches every control, and focus is always visible`: on `/`, `/report/sample/shopify-store`, `/tools/ai-robots-txt`, `/developers` and the lumen report (`ensureReport`): press Tab until the focus leaves the page (the active element is `body`) or reaches an element already seen, at most 200 times. At every stop the focused element matches `:focus-visible`, its computed `outline-style` is not `none` and its `outline-width` is 2 pixels or more, and its box overlaps the viewport. The first stop is `[data-ui="skip-link"]`, and Enter on it moves the focus to `main`. Each page has at least eight stops. A failure names the page and the element's first 80 characters of `outerHTML`.
  - `only the bot panel moves, and nothing moves under reduced motion`: with `reducedMotion: 'no-preference'`, `/` has at least one running animation and every one targets an element inside `[data-ui="bot-panel"]`; with `'reduce'`, `document.getAnimations()` is empty on `/` and on `/report/sample/shopify-store`, and stays empty during a scan: `submitScan(page, SLOW('motion'))`, and while `[data-ui="scan"]` shows a row in the state `pending`, and again once `[data-ui="report"]` is visible.
  - `a printed live report is a client document for the chosen platform` (spec §13): after `ensureReport(page, SCANS.lumen)`, open `reportHref(SCANS.lumen, 'wordpress')` and emulate print. Hidden: `[data-ui="site-header"]`, the platform tabs, every `form`, every `[data-ui="copy"]` and `[data-ui="print"]`. Visible: every `[data-ui="fix"]`, and in each the snippet it shows on screen; every visible `[data-ui="snippet"]` has `data-platform="wordpress"`. The content of a disclosure that is closed on screen is visible. `page.pdf()` gives more than 10 KB. Then the address without a platform: every visible snippet has `data-platform="shopify"`, and at least one visible code block has `data-lang="liquid"`.

- [ ] **Step 4: Extend `test/e2e/headers.spec.ts`**: `every route sends the security headers, and noindex is only where it belongs` (fact K11). The routes: every path of `indexablePaths()`; the 15 sample versions; `/styleguide`, `/report`, a report address that was never scanned, a path that does not exist (404); `/robots.txt`, `/sitemap.xml`, `/llms.txt`, `/opengraph-image`, `/icon.svg`; the first style sheet the landing page links and the first font that style sheet names; for every value of `API_PATHS` a GET and a POST with the body `{}`; `/api/no-such-route`. For each answer: the Content-Security-Policy holds `default-src 'self'` and `frame-ancestors 'none'`; `x-content-type-options` is `nosniff`; `referrer-policy` is `strict-origin-when-cross-origin`; no header name starts with `access-control-`; no `set-cookie`; and `x-robots-tag` is `noindex` exactly when the path is `/report`, is `/styleguide` or starts with `/api/`. Then `browsers on another site get no CORS answer`: `OPTIONS /api/audit` and `OPTIONS /api/mcp` with `Origin: https://evil.example` and `Access-Control-Request-Method: POST`, and a `POST /api/audit` with that `Origin`, carry no `access-control-` header. None of these requests scans: the fixture log stays `[]`.

- [ ] **Step 5: Run** the three files (`pnpm test:e2e test/e2e/a11y.spec.ts test/e2e/presentation.spec.ts test/e2e/headers.spec.ts > "<your scratch folder>/e2e.log" 2>&1`). Where a test fails because the product is wrong (a control without a visible outline, a moving part outside the bot panel, a snippet of the wrong platform in print, a header missing on a route), fix the product in `app/globals.css` or the `components/ui/` file that owns it, pin the fix in that file's unit test, and list it in your report with the failure that showed it. Where a test fails because this plan's expectation is wrong (a control that draws its focus ring on a wrapper, for one), follow the product only if a sighted keyboard user sees the focus plainly on a screenshot you take; say which rule you changed and attach the screenshot's path.

- [ ] **Step 6: See it.** Save screenshots of the lumen report under print media at 820 pixels wide for `wordpress` and for the detected platform, and of the landing page with the focus on the form's button; compare them with "Design language" of the Milestone 3 plan; name the files in your report.

- [ ] **Step 7: State the rulings** in your report under the heading `Rulings`: the pages the sweeps now cover (count them); how focus is proven; the print and motion proofs on live pages; the routes of the header sweep; every product fix this task made, or that it made none.
- [ ] **Step 8: Verify.** `pnpm lint && pnpm typecheck && pnpm test`, `pnpm exec prettier --check .`, then the whole `pnpm test:e2e`.
- [ ] **Step 9: Commit** `test: focus, print and motion on live pages, every sample version, and headers on every route` (a product fix is its own `fix:` commit).

---

### Task 5 [P]: Abuse, end to end

**Files:**
- Create: `test/e2e/abuse.spec.ts`
- Modify: whatever file a test below proves wrong, with a unit test that pins the fix

**Interfaces:**
- Consumes: Task 1 (`ABUSE`, `waitIfWindowEndsSoon`), Task 2 (`clip`); `LIMITS`, `API_PATHS`, `connectMcp`, `fixtureLog`, `resetFixtureLog`, `reportHref`, `asClient`.
- Produces: no product interface. It scans the six `ABUSE` URLs, each once, from address 121, and nothing else (H1, H2).

- [ ] **Step 1: Read first.** Spec §11; facts K7, K8, K9 and K12; `test/e2e/api-audit.spec.ts` (its helpers `postAudit` and `expectProblem` are the model; copy what you need, the file is not yours to edit); `fixtures/sites/behaviors/site.ts`.

- [ ] **Step 2: Write `test/e2e/abuse.spec.ts`** (`test.use(asClient(121))`; every audit is a `POST /api/audit` from that address; `await waitIfWindowEndsSoon()` before the first scan):
  - `every address the URL policy refuses is refused before anything is fetched`: the 25 addresses of fact K12 (write the hosts that are not IP addresses or local names as `.example` names, never as a real one) each answer 400 with the code the fact names, inside one second each; three of them (`http://127.0.0.1/`, `http://169.254.169.254/latest/meta-data/`, `https://user:pass@shop.example/`) are also refused by `audit_site` (`connectMcp({ client: 121 })`, an error result with the same code) and by the report page (`submitScan`, then `[data-ui="refusal"]` with that `data-code`). The fixture log stays `[]`.
  - `a redirect to a private address is not followed`: `ABUSE.redirectPrivate` answers 200; the report's `page` fetch has the code `blocked-url`; `reach.fetch` is `fail`; `score.assessable` is false; the whole call takes under five seconds; every path in the fixture log is one of `/robots.txt`, `/redirect-private`, `/sitemap.xml` and `/llms.txt`.
  - `a redirect loop stops at the limit`: `ABUSE.redirectLoop`: the code is `too-many-redirects`; the fixture log holds at most `2 * (LIMITS.maxRedirects + 1)` requests for `/redirect-loop` (the page and its Markdown version).
  - `a gzip bomb is read up to the HTML limit and no further` (Review Focus 2): `ABUSE.gzipBomb`: the `page` fetch has `bytes === LIMITS.maxHtmlBytes`; `read.raw-text` is `unknown`; the response body is under 30 KB and holds neither `\u0000` as text nor a NUL byte; `botView.excerpt` is `''`. Then `GET reportHref(ABUSE.gzipBomb)` (cached, so no scan): the HTML holds `data-ui="report"` and no NUL byte.
  - `a body that never ends is given up on, inside the budget`: `ABUSE.slowBody`, with `test.setTimeout(90_000)`: the `page` fetch has the code `timeout`; the call takes at least `LIMITS.requestTimeoutMs` and less than `LIMITS.totalBudgetMs + 5_000`.
  - `an oversize page is cut at the limit`: `ABUSE.oversize`: `bytes === LIMITS.maxHtmlBytes`; `botView.truncated` is true; the excerpt is at most `LIMITS.botViewMaxChars` characters; the response body is under 100 KB.
  - `a file that is not a page is refused by its type`: `ABUSE.notHtml`: the code is `bad-content-type`, and `reach.fetch` is `fail`.
  - `each of these is a report, not an error page`: for `ABUSE.redirectPrivate` and `ABUSE.gzipBomb`, `page.goto(reportHref(…))` shows `[data-ui="report"]` and passes `expectNoAxeViolations`.
  - `TRACE leaks nothing` (fact K7): `request.fetch(path, { method: 'TRACE' })` for `/api/audit` and `/api/mcp` answers 500 with the body `Internal Server Error` exactly, `x-robots-tag: noindex` and the Content-Security-Policy; for `/` it answers 405 with an `allow` header that names `GET`. The comment above the test says that Next.js cannot hand `TRACE` to a route or to a proxy, and that the deploy checklist denies the method at the host.
- [ ] **Step 3: Run** `pnpm test:e2e test/e2e/abuse.spec.ts > "<your scratch folder>/e2e.log" 2>&1`. Expected: PASS in under two minutes (the slow body takes 16 seconds). A failure here is a finding: fix the product in the file that is wrong, pin it with a unit test beside that file, and describe it in your report. If the fix needs a file another task of this wave owns, stop and report.
- [ ] **Step 4: Read the app log.** Open `APP_LOG` after the run: apart from the stack Next.js prints for the two `TRACE` requests, no line was added by these tests. Paste what was added.
- [ ] **Step 5: State the rulings** in your report under the heading `Rulings`: what each abuse case ends as (code, status, time); that the URL policy's table is proven on three surfaces; what `TRACE` answers, and why it stays so; any product fix.
- [ ] **Step 6: Verify.** `pnpm lint && pnpm typecheck && pnpm test`, `pnpm exec prettier --check .`, then the whole `pnpm test:e2e`.
- [ ] **Step 7: Commit** `test: abuse cases end to end: refused addresses, redirects, a gzip bomb, a slow body and oversize pages`.

---

### Task 6 [P]: Hostile content on every surface, and the log of a whole run

**Files:**
- Create: `test/e2e/hostile.spec.ts`, `test/e2e/zz-app-log.spec.ts`
- Modify: whatever file a test below proves wrong, with a unit test that pins the fix

**Interfaces:**
- Consumes: Task 1 (the hostile product list), Task 2 (`clip`, the scrub), Task 3 (no row for a handle of dots); `SCANS.hostile`, `ensureReport`, `reportHref`, `connectMcp`, `asClient`, `fixtureLog`, `APP_LOG`; `exportPath`, `catalogCsvPath`, `API_PATHS`, `PLATFORMS`; `HOSTILE`, `HOSTILE_MARKERS`.
- Produces: no product interface. From address 131 it reads the report of `SCANS.hostile` through `ensureReport` and asks once for that report's product data sample and once for its summary.

- [ ] **Step 1: Read first.** Spec §9.1 and §11 ("Content handling"); rules U2, A2 and A4; the tests that already cover parts of this (`the hostile fixture renders inert` in `test/e2e/report.spec.ts`, `the result keeps the hostile page's text out` in `mcp.spec.ts`, `test/e2e/catalog.spec.ts` for how a sample is asked for and its CSV fetched); fact K14.

- [ ] **Step 2: Write `test/e2e/hostile.spec.ts`** (`test.use(asClient(131))`; a `page.on('dialog')` listener in every browser test, and at its end no dialog was seen). `MARKERS` is `HOSTILE_MARKERS`:
  - `the report is inert for every platform, and so are its snippets`: `ensureReport(page, SCANS.hostile)`; for each of `PLATFORMS`, on `reportHref(SCANS.hostile, platform)`: inside `[data-ui="report"]` there is no `script` element, no attribute whose name starts with `on`, no `href` that starts with `javascript:`, and no `img`, `iframe`, `link`, `video` or `audio` element whose address is on another origin (nothing is loaded from the scanned site); the text of every `[data-ui="code-block"]` holds no `MARKERS` entry (a snippet uses a placeholder where the site's name is hostile); the bot view's text holds the hostile title as text.
  - `the Markdown export is inert for every platform`: `GET exportPath(SCANS.hostile, platform)` for each platform answers 200 as `text/markdown` with `x-content-type-options: nosniff`; the body holds no `MARKERS` entry (a Liquid or PHP snippet of Botside's own holds `{{` or `<?php`, never one of the markers); a `content-disposition` header, where the route sends one, names a file of letters, digits, dots and hyphens only.
  - `the client e-mail holds none of the page's text`: the e-mail's subject and body as the report page holds them (`[data-ui="email-body"]` and the subject above it) hold no `MARKERS` entry and not `Hostile Pantry`, the store's name on the page.
  - `the product data table and its CSV are inert`: open `reportHref(SCANS.hostile, 'shopify')`, press `Sample this store's product data` when the offer shows, and wait for the table. It has six rows (the two handles of dots have none); the title cells show `=HYPERLINK("https://evil.example/","Click")` and the hostile title as text; the section holds no `script` element and no `on…` attribute. `GET catalogCsvPath(SCANS.hostile)` answers `text/csv` as an attachment with `nosniff`; it has seven lines; read as CSV (a cell in double quotes may hold commas, and `""` is one quote), no cell starts with `=`, `+`, `-`, `@`, a tab or a carriage return, and the cells of the first two columns that began so start with an apostrophe; the hostile title is one cell whose decoded value is `HOSTILE`.
  - `tool output and the JSON API mark or escape the page's text`: `audit_site({ url: SCANS.hostile })` through `connectMcp({ client: 131 })` holds no `MARKERS` entry in its text block or in `JSON.stringify(structuredContent)`. `POST /api/audit` with the same URL answers `application/json` with `nosniff`, and its report holds the hostile title only inside JSON strings: `JSON.parse` succeeds and `botView.excerpt` holds `{{ 7*7 }}`.
  - `the summary of a hostile report is Botside's own text`: `POST /api/explain` with `{ url: SCANS.hostile }` answers a summary whose text holds no `MARKERS` entry; the report page then shows `[data-ui="summary"][data-state="summary"]` with that text, and the section holds no `script` element.
- [ ] **Step 3: Write `test/e2e/zz-app-log.spec.ts`** (no scan, no client address; its name makes it the last spec of a full run), one test, `the log of a whole run holds no address and no page text` (Review Focus 3), over `readFileSync(APP_LOG, 'utf8')`:
  - Leaving out the lines of Next.js's start banner (`- Local:`, `- Network:`), no line holds an address of the three test ranges (`198.51.100.`, `203.0.113.`, `192.0.2.`).
  - No line holds a `HOSTILE_MARKERS` entry or `Hostile Pantry`, and none holds a character of `[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]` (if Next.js colours its own lines on your machine, apply this to Botside's own lines only, and say so).
  - The lines Botside's own code wrote (a line that parses as JSON with an `event` member, or that matches `/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) \/api\/\w+ failed: /`) number zero in a healthy run. If one is there, the failure prints it: it is a product failure to explain, not a line to allow.
  - A comment above the test: run alone, the log is that of a server that has only started; the proof is the full run.
- [ ] **Step 4: Run** `pnpm test:e2e test/e2e/hostile.spec.ts > "<your scratch folder>/e2e.log" 2>&1`, then the whole `pnpm test:e2e > "<your scratch folder>/e2e-all.log" 2>&1`, in which `zz-app-log.spec.ts` runs last. Expected: PASS. A failure of an inertness assertion is a finding: fix the product, pin it with a unit test, describe it. If the full run's log holds a line of Botside's own, find what wrote it and report it before changing any test.
- [ ] **Step 5: Read it as the reader would.** Open the hostile report with its product data at 1440 pixels, its Markdown export and its CSV, and read each for anything that a browser, a Markdown renderer, a spreadsheet or a language model could take as an instruction rather than as text. List what you looked at and what you found.
- [ ] **Step 6: State the rulings** in your report under the heading `Rulings`: the seven surfaces and what proves each inert; what the JSON API returns as it is, and why that is safe (a JSON string, `nosniff`, no HTML content type); the three properties of the whole run's log; any product fix.
- [ ] **Step 7: Verify.** `pnpm lint && pnpm typecheck && pnpm test`, `pnpm exec prettier --check .`.
- [ ] **Step 8: Commit** `test: hostile content on every surface, and the log of a whole run`.

---

### Task 7 [P]: Launch checks: Botside audits its own build, and Lighthouse scores it

**Files:**
- Create: `test/launch/self-audit.spec.ts`, `test/launch/lighthouse.spec.ts`
- Modify: `.github/workflows/ci.yml`

**Interfaces:**
- Consumes: Task 1 (`playwright.launch.config.ts`, `LAUNCH_SITE`, `lighthouse`, `htmlLimitedBots`), Task 3 (the three thin pages); `runAudit`, `createSafeFetch`, `botUserAgent`, `indexablePaths`, `CHECK_IDS`, `APP_ORIGIN`.
- Produces: `pnpm test:launch` (both specs) and `pnpm test:launch self-audit` (the first alone, which CI runs).

- [ ] **Step 1: Read first.** "The self-audit" above; facts K1 to K6; `lib/audit/run-audit.ts` (`AuditDeps`) and `lib/fetch/safe-fetch.ts` (`SafeFetchDeps.hostMap`).

- [ ] **Step 2: Write `test/launch/self-audit.spec.ts`** (Review Focus 5). The engine as a library, with no self origin, so that it may read the sample reports:

```ts
const engine = createSafeFetch({
  userAgent: botUserAgent(LAUNCH_SITE),
  selfOrigins: [],
  hostMap: { [LAUNCH_SITE]: APP_ORIGIN },
});
const audit = (path: string) => runAudit(LAUNCH_SITE + path, { fetch: engine, selfOrigins: [] });
```

  - `the engine's verdict on every page of the build`: declare the expectation as data, `EXPECTED: Record<CheckId, Status>` from the table of "The self-audit" (its typing makes a check that is left out a compile error), and the one exception, `google.organization` is `warn` on `/`. This test runs first in the file, and Lighthouse asks only for static pages, so `/tools/ai-robots-txt` is the first dynamic page the server process renders (fact K4). For every path of `indexablePaths()`: the audit is `ok`; the statuses of its 18 checks equal the expectation; the score is 100, assessable and not capped, with 13 of 13 checks assessed on `/` and 12 of 12 elsewhere; the platform is `nextjs`; the fetches are `robots`, `page`, `sitemap`, `llms` and `markdown`, each with status 200. A failure prints the path, the check and its summary.
  - `robots.txt, the sitemap and the canonical links name the public address`: the body of `/robots.txt` holds `` `Sitemap: ${LAUNCH_SITE}/sitemap.xml` ``; `/sitemap.xml` has 30 `<loc>` entries that all start with `LAUNCH_SITE`; the HTML of `/` and of `/checks/reach.fetch` has a canonical link to its own path on `LAUNCH_SITE`; no body of the three holds `127.0.0.1` or `localhost`.
  - `the app audits its own landing page and refuses its own report pages` (from address 161): `POST /api/audit` with `{ url: LAUNCH_SITE + '/' }` answers 200, and its check statuses equal the library's for `/`; with `LAUNCH_SITE + '/report/sample/shopify-store'`, `LAUNCH_SITE + '/api/audit'` and `LAUNCH_SITE + '/report?url=https://a.example/'` it answers 400 with the code `self-scan` exactly, and a request whose user agent is `botUserAgent(LAUNCH_SITE)` answers `self-scan` too.
- [ ] **Step 3: Run** `pnpm test:launch self-audit > "<your scratch folder>/launch.log" 2>&1`. Expected: PASS (the build runs first, about a minute). If a page fails a check, that is a finding about Botside: report it with the page, the check and the summary, and do not weaken the expectation. The three thin pages belong to Task 3; a metadata warning on a tool page means Task 1's pattern is not in the build.

- [ ] **Step 4: Write `test/launch/lighthouse.spec.ts`**, as the planner's prototype ran it (fact K1): for `/` and `/report/sample/shopify-store`, start the CLI as a child process, `pnpm exec lighthouse <APP_ORIGIN + path> --chrome-flags="--headless=new --no-sandbox" --only-categories=performance,accessibility,best-practices,seo --output=json --output-path=<a file in a fresh temp folder> --quiet`, with `CHROME_PATH: chromium.executablePath()` added to its environment and a timeout of two minutes; read the JSON; expect no `runtimeError`; each of the four categories scores 95 or more. Performance alone may be measured again, at most three runs, the best counting; the other three must hold in every run. Attach each page's four scores to the test (`test.info().annotations`) and print them, so that Task 10 can copy them. A comment at the top names the fallback of "The self-audit".
- [ ] **Step 5: Run** `pnpm test:launch > "<your scratch folder>/launch-all.log" 2>&1`. Expected: PASS; paste the scores into your report. If the CLI cannot start the browser, stop and report with its output: the controller rules on the fallback.

- [ ] **Step 6: CI.** In `.github/workflows/ci.yml` add, after `pnpm test:e2e`, the step `- run: pnpm test:launch self-audit`. Lighthouse stays a local check: its performance score depends on the machine, and a shared runner is not one to gate on.
- [ ] **Step 7: State the rulings** in your report under the heading `Rulings`: the self-audit runs the engine as a library over all 30 pages and through the app for the landing page; the table of expected statuses, and that `google.organization` is pinned as `warn` on the home page; the scores, the date, the machine and the settings they were measured with; the retry rule for performance; CI runs the self-audit and not Lighthouse.
- [ ] **Step 8: Verify.** `pnpm lint && pnpm typecheck && pnpm test`, `pnpm exec prettier --check .`, then `pnpm test:e2e` once more, to see that the build of the launch checks left nothing behind that the ordinary suite trips on.
- [ ] **Step 9: Commit** `test: Botside audits its own build, and Lighthouse scores it`, `ci: run the self-audit`.

---

### Task 8 [P]: `SECURITY.md`, the deploy checklist and the calibration runbook

**Files:**
- Create: `SECURITY.md`, `docs/deploy.md`, `docs/calibration.md`, `test/docs-ops.test.ts`

**Interfaces:**
- Consumes: Tasks 2 and 5 (what the limits, the scrub and the abuse tests are); "The documents" above; rules L1 to L4 and `test/docs.test.ts`, which reads the three new files as soon as they exist; `POLICY`, `THRESHOLDS`, `SOURCES`; `docs/decisions.md`; the spec's §11 and Appendix B.
- Produces: the three documents. No code changes.

- [ ] **Step 1: Read first.** "The documents" above; spec §11, §14 ("Calibration") and Appendix B; in `docs/decisions.md` the three calibration lists, the one Task 1 started, and every other line that names calibration or a re-check (search for `calibrat` and `re-verif`); the "Deploy" section of `README.md`; `lib/fetch/`, `lib/server/admission.ts`, `lib/log.ts` and `next.config.ts` as they are after Tasks 1 and 2; facts K7, K11 and K16.

- [ ] **Step 2: Write `test/docs-ops.test.ts` first.**
  - `SECURITY.md`: its `##` headings are the nine of "The documents", in that order; it holds these three sentences, built from `POLICY`: `Scans are limited to {scansPerClient} per address and {scansPerSite} per site in each {windowMinutes}-minute window, {concurrentScans} at once on one server and {concurrentScansPerClient} at once for one address.`, `A scan makes at most {maxRequests} fetches, each following at most {maxRedirects} redirects, with {requestTimeoutSeconds} seconds for each fetch and {totalBudgetSeconds} seconds in all.` and `A page is read up to {maxHtmlMegabytes} MB and any other file up to {maxAuxKilobytes} KB, after decompression.`; every path in backticks that starts with `lib/`, `app/`, `components/`, `fixtures/` or `test/` names a file or folder that exists, and among them are the five files of `lib/fetch/` that are not tests, `test/e2e/abuse.spec.ts` and `test/e2e/hostile.spec.ts`; it holds `'unsafe-inline'` and `TRACE`.
  - `docs/deploy.md`: its `##` headings are the nine of "The documents"; it has at least 25 `- [ ]` items; it names every environment variable the code reads (collect `BOTSIDE_[A-Z_]+` from the files under `app/` and `lib/` that are not tests and from `fixtures/manifest.ts`, and add `AI_GATEWAY_API_KEY`), and so does the table of `README.md`; it holds `botside.daveloper.space`, `TRACE`, `lib/config.ts` and `LICENSE`.
  - `docs/calibration.md`: the `##` headings of "The documents"; under `### From Milestone <n>`, for n from 2 to 5, at least as many `- [ ]` items as `docs/decisions.md` has bullets under `### Calibration list (Milestone <n>)` (count them at test time); under `### From the spec's Appendix B` at least 14 plus one for every `SOURCES` entry whose confidence is `search` (the appendix's item "every row tagged [search]", one line a source); under `### From Milestone 1` at least 5 (the lines of `docs/decisions.md` that leave something to calibration: microdata, the list of Organization types, `read.semantic-html` on a page cut at the size limit, a bot challenge served with status 200, a robots.txt that redirects to a host that fails); under `## Thresholds` every key of `THRESHOLDS` with its value.
  Run: FAIL (no file exists).

- [ ] **Step 3: Write `SECURITY.md`** to the outline of "The documents". Every sentence about the fetcher names the file that holds the rule and the test that proves it (`lib/fetch/url-policy.test.ts`, `lib/fetch/safe-fetch.test.ts`, `test/e2e/abuse.spec.ts`), and says nothing the test does not show. "Known limits" is the honest list: the counters are best effort, can under-count and are kept per server instance; clients without a forwarded address share one address; `TRACE` to an API route answers the framework's 500, with nothing in its body, and the deploy checklist denies the method at the host; pages send `X-Powered-By`; the Content-Security-Policy allows inline scripts and styles, because the framework's static pages start with inline scripts, and what keeps scanned content from running is that it is only ever written as text; a report can be opened by anyone who has its address while it is kept. The reporting channel names no e-mail address (L3).

- [ ] **Step 4: Write `docs/deploy.md`** to the outline. Each step is a `- [ ]` line that says what to do and what to see afterwards. "Decide first" gives the file and the line of each owner choice: `AUTHOR.bio` and `OWN_SITE.contentSignal` in `lib/config.ts`, the third line of `LICENSE`. "Check the deployment" gives requests with what each must answer, with `<site>` for the deployed address: `<site>/robots.txt` holds `Sitemap: <site>/sitemap.xml`; the sitemap lists 30 addresses, all on `<site>`; `POST <site>/api/audit` for a public page answers a report, and for `<site>/report` answers `self-scan`; a page's headers hold the Content-Security-Policy; `POST <site>/api/explain` answers 404 while the summary is off; a link-preview user agent gets a whole page. What this plan could not check about the host is written as an instruction to check (the plan's terms, the firewall's rule types and limits, the names of the settings), never as a statement (fact K16).

- [ ] **Step 5: Write `docs/calibration.md`** to the outline. Copy every item of the calibration lists of `docs/decisions.md` and of Appendix B into its section as a `- [ ]` line with four parts: what to check, how, where it lives in the code (a path that exists), what to change if it differs. Three items of Appendix B are settled: say by which fact (the MCP client's class names, fact F8 of Milestone 4; the axe API, fact V16 of Milestone 3; `guarded-fetch` inside the Next.js bundle, the spike of Milestone 1, Task 3), and keep "on the host's DNS" open. "The sites" is a table of kinds, not of sites: Shopify stores (a stock theme; one with a review app that renders in the browser; one with a customised `robots.txt.liquid`; one with many products), Webflow sites (a CMS site; a store), WordPress sites (WooCommerce with each of the two SEO plugins Botside names; one without), Next.js sites (one that streams metadata), plain HTML, and two sites behind a bot challenge: 15 to 20 in all, chosen by the owner. "For each site" says: scan it; compare each check's status with what `curl` as BotsideBot and the page's source show; record a mismatch in the table (kind of site, check, what Botside said, what is true, what to change).

- [ ] **Step 6: Check the documents against the code.** Run `pnpm test test/docs.test.ts test/docs-ops.test.ts`: PASS. Then read every sentence of the three files against the file it names; correct what the code contradicts; list in your report every claim with its row of "What a document may claim" and every correction.
- [ ] **Step 7: State the rulings** in your report under the heading `Rulings`: where a vulnerability is reported, and that no e-mail address is published; what "Known limits" admits; the deploy checklist's sections and the two firewall rules; that calibration is a runbook, with the number of items in each of its lists.
- [ ] **Step 8: Verify.** `pnpm lint && pnpm typecheck && pnpm test`, `pnpm exec prettier --check .`.
- [ ] **Step 9: Commit** `docs: security policy, deploy checklist and calibration runbook`.

---

### Task 9 [P]: The case study and the launch kit

**Files:**
- Create: `docs/case-study.md`, `docs/launch-kit.md`, `test/docs-launch.test.ts`

**Interfaces:**
- Consumes: Task 7 (the self-audit table and the Lighthouse scores, from its report); "The documents" above; rules L1 to L4; `AUTHOR`, `CHECK_IDS`, `FIX_IDS`, `PLATFORMS`, `POLICY`; `clientEmail`; the spec's §2, §15 and §16; `docs/decisions.md`.
- Produces: the two documents. No code changes.

- [ ] **Step 1: Read first.** "The documents" above; spec §1 to §4, §15, §16 and Appendix C; `docs/decisions.md` for the stories (search for `Correction`, `measured`, `fix round`); `lib/report/client-email.ts`; facts K3 to K5 and K9.

- [ ] **Step 2: Write `test/docs-launch.test.ts` first.**
  - `docs/case-study.md`: its `##` headings are the nine of "The documents", in order; it holds `` `${CHECK_IDS.length} checks` ``, `` `${FIX_IDS.length} fixes` `` and `` `${PLATFORMS.length} platforms` ``; `## After launch` holds at least four `[TBD after launch: …]` placeholders and no digit outside them; it holds `AUTHOR.hireUrl` once at least; the word `I` appears, and `Botside's author` does not (first person, L2).
  - `docs/launch-kit.md`: its `##` headings are `LinkedIn post`, `Shopify Community post`, `Upwork portfolio entry`, `Outreach e-mail` and `Before you post`; each of the first four has exactly one fenced block. The LinkedIn block has 120 to 180 words and the Community block 150 to 250. The Upwork block has the lines `Title:` (at most 70 characters after the label), `Description:` (80 to 120 words), `Skills:` and `Links:`. The outreach block holds the start of the subject `clientEmail` writes (take it from `clientEmail(makeReport()).subject`, without the host), a line that says where the copied e-mail goes, and `AUTHOR.hireUrl`. The first three blocks hold `https://botside.daveloper.space`. No block holds a digit followed by `%`, and none holds `visibility`, `ranking`, `traffic` or `sales` as a word.
  Run: FAIL.

- [ ] **Step 3: Write `docs/case-study.md`** to the outline, in the first person, plainly. "The problem" cites `SOURCES` entries for what it says about scanners and evidence, as the product does. "Decisions that shaped it": fixes rather than a score; an evidence level on every check; a GET never starts a scan; no headless browser; the fetch guard behind an interface; server-rendered, no client script beyond three files; text from a scanned site marked for agents; the summary off by default. "What the tests caught" tells four or five things that happened, each with the heading of `docs/decisions.md` it is recorded under, for example: parsers that were quadratic in nesting depth and the guard that made them linear (Task 5 and its fix round); a Liquid `endif` that swallowed a line break and merged two robots.txt lines (Milestone 2, Tasks 3 to 8); a reload that would have started a scan (Milestone 3, Task 9); a gzip bomb that put 7,999 NUL characters into a report (this milestone). "Botside audits itself" tells facts K3 to K5 as they happened: three thin pages, metadata streamed into the body on a cold start, the fix taken from Botside's own kit, and the one warning left on purpose. "In numbers" is a table whose every row comes from the code or from Task 7's report, with the date of the measurement. "After launch" holds only placeholders.

- [ ] **Step 4: Write `docs/launch-kit.md`** to the outline. The beats, in order:
  - LinkedIn post: what an AI crawler receives from a page whose content is drawn by JavaScript (name the source in words, as the landing page cites it); what I built; what a report gives that a score does not (the fix for the reader's platform, and how strong the evidence for each check is); free, no account, open source; an ask (try it on your own store and tell me where it is wrong); the address.
  - Shopify Community post: who I am and that I built the tool; what it checks on a Shopify store in particular (the default robots.txt and its rule for policy pages, product facts in the HTML, reviews that only appear in the browser, and what Shopify already serves for agents, which the report lists as handled); a link to the Shopify sample report; a question to the readers. No offer of paid work in this post.
  - Upwork portfolio entry: what the project is, my role (all of it), what is in it for a client (the fixes are the work I do), the stack as skills, and links to the site, the repository and this case study.
  - Outreach e-mail: the steps (scan one public page of the prospect's site, press "Copy client e-mail", paste), then the block: the generated subject; one sentence on who writes (from `AUTHOR.bio`); the pasted e-mail; the offer with `AUTHOR.hireUrl`; and `If this is not useful, ignore it: I will not write again.`
  - "Before you post" as the outline says.
  Every sentence is one the claims table backs; where a text needs a number that only a deployment gives, it does without the number.

- [ ] **Step 5: Check the documents.** `pnpm test test/docs.test.ts test/docs-launch.test.ts`: PASS. Read both files once as a store owner and once as a developer who knows the field: strike every sentence that sells more than the report delivers. List in your report every claim with its row of "What a document may claim".
- [ ] **Step 6: State the rulings** in your report under the heading `Rulings`: the case study's stories and their sources; the placeholders; the four texts, their lengths and what each asks of the reader; that the outreach e-mail is the report's own e-mail with three sentences added.
- [ ] **Step 7: Verify.** `pnpm lint && pnpm typecheck && pnpm test`, `pnpm exec prettier --check .`.
- [ ] **Step 8: Commit** `docs: case study and launch kit`.

---

### Task 10: The README, its screenshots, milestone verification and the record

**Files:**
- Create: `test/screenshots/readme.spec.ts`, `docs/screenshots/landing.png`, `docs/screenshots/report.png`, `docs/screenshots/fix.png`, `test/readme.test.ts`
- Modify: `README.md`, `docs/decisions.md`, `docs/calibration.md` (the Milestone 5 items), `docs/case-study.md` (its numbers, where the final run differs), and whatever file the verification below proves wrong (with a test that pins the fix)

**Interfaces:**
- Consumes: everything.
- Produces: the final `README.md`, the Milestone 5 sections of `docs/decisions.md`, three committed screenshots; no new product code.

- [ ] **Step 1: Collect the rulings.** Read the `Rulings` heading of the reports of Tasks 2 to 9 and write each ruling into `docs/decisions.md` under `## Milestone 5, Task <n> (<today's date>)`, one line each, in task order.

- [ ] **Step 2: Run the whole milestone and write the numbers down.** `pnpm lint && pnpm typecheck && pnpm test`, `pnpm exec prettier --check .`, `pnpm test:e2e > "<your scratch folder>/e2e-all.log" 2>&1`, `pnpm test:launch > "<your scratch folder>/launch.log" 2>&1`, and, with no fixture server running, `pnpm build`. Expected: all pass, output free of warnings; `zz-app-log.spec.ts` ran last and passed; the app log holds no `unstable value` and no `blocking` line. Fix each finding in the file that is wrong, with a test that pins it. Then record under `## Milestone 5, verification (<today's date>)` in `docs/decisions.md`: the number of unit test files and tests (passed and skipped, and why one is skipped), of end-to-end tests, of launch checks; the four Lighthouse scores of each of the two pages, with the Lighthouse version, the form factor and throttling, and the machine (CPU count, Node version); the self-audit's table in one line. These lines are the only source of the README's numbers (L1).

- [ ] **Step 3: Screenshots for the README.** Write `test/screenshots/readme.spec.ts` (`test.use({ ...asClient(171), viewport: { width: 1280, height: 960 }, deviceScaleFactor: 1 })`; the configuration already sets reduced motion): `landing.png` is the viewport of `/`; `report.png` the viewport of `/report/sample/shopify-store`; `fix.png` the first `[data-ui="fix"]` of that sample (`locator.screenshot()`). Wait for `document.fonts.ready` before each. The files go to `docs/screenshots/` (through `repoPath`), and the spec expects each to be under 400 KB (fact K15). The pages are the fictional sample store at its fixed clock, so the pictures hold no real site and no personal data. Run `pnpm screenshots:readme`, open each file, and commit the three. `pnpm screenshots` (the owner's set, outside the repository) must still run: `BOTSIDE_SHOTS_DIR="<your scratch folder>/shots" pnpm screenshots`.

- [ ] **Step 4: Write `test/readme.test.ts` first.** The README's `##` headings are those of "The documents", in order; it has no line `Work in progress`; it shows the three screenshots, each with alternative text of ten characters or more; it holds `` `${CHECK_IDS.length} checks` `` and `` `${FIX_IDS.length} fixes` ``; under `## Tests` it holds the numbers of tests that the verification section of `docs/decisions.md` records (read both files, and compare the first number that follows `unit`, `end-to-end` and `launch` in each); its environment table names every variable `test/docs-ops.test.ts` collects; it links `SECURITY.md`, `docs/deploy.md`, `docs/calibration.md`, `docs/case-study.md`, `docs/decisions.md` and the spec. Run: FAIL.

- [ ] **Step 5: Write the README** to the outline of "The documents". It is the page a hiring developer reads: short paragraphs, the screenshots near the top, no badge that needs an outside address (L4). `Architecture` lists the folders that exist (`ls lib app components fixtures test`), one line each, checked against what each folder holds, and follows one request from the form to the report: admission, collection, checks, score, fixes, view. `Security` states the fetcher's rules in five lines and sends the reader to `SECURITY.md`. `Tests` says what each layer proves (unit and integration; end to end against a production build and fixture sites; the launch checks), gives the numbers of Step 2, the self-audit table of "The self-audit" with the one warning explained, and the Lighthouse scores with their date and machine, as measured on a local production build. `Develop` gains `pnpm test:launch` and `pnpm screenshots:readme`, and says that the launch checks need Node 22.19 and must not run beside `pnpm test:e2e`. `Deploy` keeps the variable table, adds that clients without a forwarded address share one address's ten scans and its two scans at once, and links `docs/deploy.md`. Run `pnpm test test/readme.test.ts test/docs.test.ts`: PASS. Then read every sentence against the code and list every claim with its row of "What a document may claim" in your report.

- [ ] **Step 6: Bring the other documents level.** Where Step 2's numbers differ from those in `docs/case-study.md` ("In numbers", "Botside audits itself"), correct the case study. Complete the `### Calibration list (Milestone 5)` of `docs/decisions.md`, and add the same items under `### From Milestone 5` in `docs/calibration.md`: Lighthouse against the deployed address; the live tool run on its own address, against the self-audit table; what `x-forwarded-for` holds on the host and how many server instances share the per-address cap; the firewall's rule types and limits on the chosen plan; the host's terms for a site with a hire link; private vulnerability reporting on the repository; `:focus-visible`, the print style sheet and reduced motion in Safari and Firefox; the CSV opened in real spreadsheet programs and the Markdown export in real renderers; and the open owner choices (the About line, `LICENSE`, `ai-train`, Organization data on the home page, the three questions of Milestone 4). `pnpm test test/docs-ops.test.ts` passes.

- [ ] **Step 7: Use it as a stranger would.** With the fixture sites and the app running: scan a fixture store from the landing page at 390 and at 1440 pixels, read the report top to bottom, copy the Markdown and the e-mail, print it to a PDF; open `README.md`, `SECURITY.md` and the case study as rendered Markdown (any local renderer) and follow every link. Fix what does not hold, or list it in your report.

- [ ] **Step 8: Screenshots for the owner.** `BOTSIDE_SHOTS_DIR="<your scratch folder>/shots" pnpm screenshots`; look at every file and list their full paths in your report. Only the three files of Step 3 are ever committed.

- [ ] **Step 9: Final check and commit.** `git status` is clean apart from your changes; `pnpm lint && pnpm typecheck && pnpm test` and `pnpm exec prettier --check .` pass. Commit `docs: the README, with screenshots and the numbers of the final run`, `docs: record Milestone 5 and its calibration list`.

---

## Decisions for the owner

Rulings this plan makes on the owner's behalf. Each is recorded in `docs/decisions.md` by the task that carries it out, and each is cheap to reverse before launch. The first three are the choices that were already waiting.

1. **The About paragraph** stays as it is, now as one line: `AUTHOR.bio` in `lib/config.ts` (Tasks 1 and 3). Replace the string to change it.
2. **The copyright line of `LICENSE`** (its third line) stays as it is: the display name and the account's address. It is the only place the account name appears, and a test keeps it out of every document (Task 1).
3. **Botside's own `Content-Signal`** stays `search=yes, ai-input=yes`, with AI training left unstated: `OWN_SITE.contentSignal` in `lib/config.ts` (Tasks 1 and 3). Add `, ai-train=yes` or `, ai-train=no` to state a choice.
4. **Botside publishes no Organization data, and its own report says so.** The self-audit's one finding that is not fixed: `google.organization` warns on the home page (fact K3). The check is EMERGING and unscored, and Botside is a tool by one developer, not a business; adding a block only to turn its own light green is what the tool argues against. The self-audit pins the warning, and the README explains it (Tasks 7 and 10). See open question 1.
5. **Botside takes its own `htmlLimitedBots` fix, with BotsideBot on the list** (Task 1). Without it, the first dynamic page a cold server renders has its metadata in the body, for AI crawlers too (fact K4). The price: a listed user agent gets every page rendered at request time (fact K6).
6. **One address holds at most two of an instance's four scans at once** (Task 2), answered as a client rate limit with five seconds to wait, before anything is counted.
7. **`clip` folds control characters**, so no report, tool result or log line carries one (Task 2, fact K9). Bidirectional-control characters are left for after launch: no fixture or finding shows them.
8. **The log scrub drops more than it did**: text between quoted excerpts, quoted tokens of parsed text, IP addresses, URL credentials and escape sequences (Task 2). A log line is a little less useful for debugging and holds nothing the privacy page says it does not.
9. **`TRACE` to an API route stays the framework's 500** (fact K7): no `proxy.ts` can change it. A test pins that nothing leaks, and the deploy checklist denies the method at the host (Tasks 5 and 8).
10. **The Node floor rises to 22.19**, because Lighthouse needs it (Task 1). Dropping the dependency would bring 22.12 back.
11. **Lighthouse is a local release check, not a CI gate; the self-audit runs in CI** (Task 7). A performance score depends on the machine it is measured on.
12. **Three screenshots are committed** (`docs/screenshots/`, about 300 KB together), all of the fictional sample store (Task 10).
13. **Vulnerabilities are reported through GitHub's private reporting, or the contact page of the hire address** (Task 8): `SECURITY.md` publishes no e-mail address. See open question 3.
14. **The deploy checklist suggests `botside.daveloper.space`, one firewall rate-limit rule and one rule that denies `TRACE`** (Task 8), and names what this plan could not check about the host as things to check.
15. **Calibration is a runbook** (`docs/calibration.md`, Task 8): it could not be run without a deployment and the network.
16. **The case study and the launch kit are drafts in the author's voice**, with placeholders where a number needs a launch, and with tests that keep hype and percentages out (Task 9). They are the owner's to rewrite.
17. **Left for after launch**, with the reasons in "Carry-forwards and rulings": the word boundary of `clip`, three local constant names, the `FIX_IDS` guard in the summary facts.

## Open questions for the owner

1. **Should Botside's home page carry Organization data after all?** Decision 4 leaves its own report with one warning in the Google panel. A block that names "Botside" and its address would turn it into a pass; Botside's own fix kit writes it. It is a claim that Botside is an organisation.
2. **Which plan of the host?** Fact K16 could not be checked: if the free plan excludes a site that carries a hire link, the deployment needs the paid plan or another host. The deploy checklist asks for this decision first.
3. **Is private vulnerability reporting acceptable as the only channel?** It must be turned on in the repository's settings; the fallback is the contact page of the hire address.
4. **The three one-line choices** (decisions 1 to 3): confirm or change the About line, the `LICENSE` line and the `ai-train` signal.
5. **Still open from Milestone 4:** which model writes the summary and whether it is on in production (shipped off); whether an API or MCP caller may ask for a fresh scan (no); whether "Developers" also goes in the header (footer only).

## What the planner could not verify

- **The host.** Nothing about Vercel could be read: the terms of its free plan, the rule types and limits of its firewall, the names of its settings, what it answers to `TRACE`, whether it serves a prerendered page to a user agent on the `htmlLimitedBots` list, and that it sends `Strict-Transport-Security` (fact K16). The deploy checklist and the calibration list carry each as a thing to check.
- **GitHub.** That private vulnerability reporting is offered for the repository, and that a push which changes `.github/workflows/ci.yml` is accepted for the account that pushes (earlier milestones pushed that file).
- **Lighthouse elsewhere.** The scores of fact K1 are from one machine (4 CPUs) and a local server. A slower machine, a shared CI runner and the deployed site will score differently: the retry rule, the local-only gate and a calibration item answer that.
- **Other browsers.** Focus, print, reduced motion and the contrast rule are proven in Chromium only.
- **Real consumers of the exports.** That a spreadsheet program treats a cell behind an apostrophe as text, and that a Markdown renderer shows the export as written, is tested by the format, not by opening the files in those programs.
- **Posting rules and length limits** of LinkedIn, the Shopify Community and Upwork, and the law on unasked e-mail in any country: the launch kit tells the owner to read them first.
- **The prototypes.** The launch configuration, the self-audit sweep, the Lighthouse spec, the `htmlLimitedBots` change and the import of the pattern into `next.config.ts` ran as prototypes in a scratch clone and are not in the repository: Tasks 1 and 7 write the real ones test first. The per-address cap, the `clip` change, the scrub and the hostile product list were designed from the code and the probes of facts K9, K10 and K14, not run.
- **The word counts** that Task 3's texts must reach are estimates from fact K3 plus the new sentences; Task 3 measures them.
