# Botside

**See your site from the bot side.**

Botside fetches a page the way a non-JavaScript AI crawler does, shows what the bot actually receives, rates every issue by the strength of the evidence behind it, and gives copy-paste fix code for Shopify, Webflow, WordPress, plain HTML and Next.js. It is a free web tool with a JSON API and an MCP endpoint, it has no accounts and no database, and it is open source under the MIT license. Daev designed it and built it with AI coding agents under his direction; the design is in [the spec](docs/superpowers/specs/2026-12-05-botside-design.md).

![The Botside landing page: the address form above a bot view of a fictional Shopify store](docs/screenshots/landing.png)

![The top of the sample report of a fictional Shopify store: the page, the detected platform, the platform tabs and the score](docs/screenshots/report.png)

![One fix from the sample report: what it changes, the Shopify template to paste, and what to know before using it](docs/screenshots/fix.png)

The screenshots show the sample report of a fictional fixture store, not a real site.

## What it does

You paste the address of a page. Botside reads the site's robots.txt, fetches the page as BotsideBot, a crawler that runs no JavaScript, reads the sitemap and a few agent-facing files, and writes a report:

- **What the bot received:** the text a crawler reads in the raw HTML, its word count and, for a product page, whether the product's name, price, availability and description are in that text, only in structured data, or missing.
- **18 checks in four groups:** Reach (can a crawler get in), Read (is the content in the HTML it receives), Google (the structured data Google's merchant listings need) and Agents (files and formats made for AI agents). Each has an evidence stamp, a scope that says what the stamp covers, and its sources.
- **14 fixes**, written for five platforms (Shopify, WordPress, Webflow, Next.js and plain HTML) as code to paste or as exact steps, for the platform Botside detected or the one you choose. What a platform already does for you, such as the agent files a Shopify store serves on its own, is listed under "Handled for you" instead of as a problem.
- **The log of every fetch:** what was requested, how it went, how long it took and how big it was.

A report can be shared by its link, copied or downloaded as Markdown, printed, or turned into a short e-mail for a client. For a Shopify store, the report can sample the store's public product data and offer it as a table and as CSV.

| Page or route                                                  | What it is for                                                                                                                                                                         |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                                                            | The landing page: the address form, a hero built from the Shopify sample's real bot view, the sample reports, what the evidence stamps mean and a short FAQ.                           |
| `/report?url=…`                                                | The report, with `&platform=` for another platform's fixes.                                                                                                                            |
| `/report/sample/<slug>`                                        | Three static sample reports of fictional fixture sites (`shopify-store`, `webflow-site`, `wordpress-store`), with `/<platform>` for another platform's fixes.                          |
| `/methodology`, `/checks/<id>`                                 | How Botside fetches and scores, and one page for each check: what it tests, how it decides, what it cannot tell, its sources and its fixes.                                            |
| `/tools`, `/tools/ai-robots-txt`, `/tools/product-json-ld`     | Two generators from the fix kit, as plain GET forms: robots.txt rules for AI crawlers and Product structured data.                                                                     |
| `/developers`                                                  | The JSON API and the MCP endpoint: the requests to send, the three tools with their schemas, a real `audit_site` result, which fields hold text from the audited site, and the limits. |
| `/about`, `/bot`, `/privacy`                                   | Who builds Botside, what BotsideBot fetches and how to block it, and what is kept and for how long.                                                                                    |
| `/robots.txt`, `/sitemap.xml`, `/llms.txt`, `/opengraph-image` | Botside's own agent-facing files and its one share image.                                                                                                                              |
| `POST /api/audit`                                              | A scan as JSON: `{ "url": "https://your-store.example/" }` answers `{ "ok": true, "report": … }`, or an RFC 9457 problem document with a `code` such as `blocked-url`.                 |
| `GET /api/export`, `GET /api/catalog`                          | The Markdown of a cached report, and a store's product data sample as CSV. Neither ever fetches.                                                                                       |
| `POST /api/catalog`                                            | Samples a Shopify store's public product data for its cached report: at most 12 requests, through the same fetcher, admission and limits as a scan.                                    |
| `POST /api/mcp`                                                | An MCP endpoint with three tools, `list_checks`, `get_fix_snippet` and `audit_site`. Stateless, at most 64 KB per request.                                                             |
| `POST /api/explain`                                            | A short plain-language summary of a cached report. Off by default; it answers 404 until `BOTSIDE_AI_SUMMARY=1`.                                                                        |

Scans from the website, the API and the MCP endpoint share one budget. Every page works without JavaScript, apart from the copy and print buttons and the rows of a scan in progress.

## Evidence, not hype

Much of what gets checked for AI visibility is weakly supported, so every check states how strong the evidence behind it is, on one of four levels:

- **REQUIRED:** a documented rule of the system that consumes it, such as Google merchant listings or the robots standard. Scored.
- **STRONG:** the mechanism is directly observable: a blocked bot cannot read, and a crawler that runs no JavaScript cannot see content that JavaScript renders. Scored.
- **EMERGING:** a real specification with early adoption and low cost, whose payoff cannot be measured yet. Scored at low weight, or informational.
- **UNPROVEN:** widely recommended, but studies show no measurable effect. Never scored.

Only Reach and Read checks count toward the score, each weighted by how much it matters. A check with no weight, such as every Google, Agents or UNPROVEN check, is reported without touching the number. A failed critical check caps the score. When too little could be read to score fairly, the report shows no score and says why, rather than a number that would mislead. `/methodology` says what Botside cannot tell: it runs no JavaScript, scans at one moment from one region, and cannot measure whether an assistant cites a site.

## How a scan works

A scan starts from Botside's form, its API or its MCP endpoint. It makes at most 10 fetches, each following at most 5 redirects, with one user agent (BotsideBot) and no cookies:

1. robots.txt first; nothing it disallows for BotsideBot is requested.
2. The page, as a plain GET, then the same page a second time as Markdown.
3. The sitemap, llms.txt and the other small agent-facing files.

The checks then run over what the fetches returned, the score follows, and the report is kept in a cache for 24 hours (one that could not be scored for 10 minutes). Opening a report address never starts a scan by itself: a report page fetches the scanned site only on the visitor's own navigation from Botside's form or links. A shared link, a bookmark, a crawler or a link preview gets the cached report or a button that asks for a fresh scan, and fetches nothing.

Scans are limited, best effort, to 10 per client address and 6 per site in each 10-minute window, 4 at once on one server instance and 2 at once for one address. A cached report counts against no limit.

## Architecture

A Next.js app, rendered on the server. Client script lives in three files only: the copy button, the print button and the error page.

| Folder                  | What it holds                                                                                                                                             |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/`                  | The pages and the routes under `app/api/`; `app/_data` and `app/_lib` hold what the pages read and their metadata.                                        |
| `components/`           | The React components, by area: `report`, `ui`, `docs`, `marketing`, `tools` and `og` (the share image).                                                   |
| `lib/fetch/`            | The safe fetcher: the URL policy, the DNS check, the body cap and the time budgets. The only code that fetches.                                           |
| `lib/server/`           | Admission (who asks, may this URL be scanned, is there a place), the runtime that runs and shares audits, and the views.                                  |
| `lib/audit/`            | Collection, the 18 checks under `lib/audit/checks/`, the check registry, the score and the audit as a whole.                                              |
| `lib/parse/`            | Parsers for HTML, JSON-LD, robots.txt, sitemaps, llms.txt and UCP profiles, with a budget that cuts hostile pages short.                                  |
| `lib/detect/`           | Detection of the platform, the site type, review widgets and bot challenges.                                                                              |
| `lib/fixes/`            | The fix kit: one generator per fix, each with code or steps per platform.                                                                                 |
| `lib/report/`           | The report as data, its view for the pages, and the Markdown, CSV and client e-mail exports.                                                              |
| `lib/catalog/`          | The sample of a Shopify store's public product data, and its CSV.                                                                                         |
| `lib/cache/`            | The report, product data and summary caches.                                                                                                              |
| `lib/http/`             | Problem documents and the rate limiter.                                                                                                                   |
| `lib/agents/`           | The MCP tools, their texts and the report digest they return.                                                                                             |
| `lib/explain/`          | The optional summary: the facts it may see, the prompt, the model call and the fallback text.                                                             |
| `lib/data/`             | The sources, the text of each check's page, the numbers copy may show (`POLICY`) and the words copy may not use.                                          |
| `lib/samples/`          | The sample reports, built from the fixture files at build time.                                                                                           |
| `lib/design/`           | The design tokens.                                                                                                                                        |
| `lib/tools/`            | The parameters of the two generator pages.                                                                                                                |
| `lib/` (files)          | `config.ts` (every limit and threshold), `ids.ts`, `types.ts`, `log.ts`, `pages.ts`, `site.ts`, `highlight.ts` (the code highlighter) and the site files. |
| `fixtures/`             | Fifteen fictional `.example` sites, some of them hostile or broken, and the server that serves them on `127.0.0.1`.                                       |
| `test/e2e/`             | The end-to-end specs.                                                                                                                                     |
| `test/launch/`          | The launch checks: the self-audit and Lighthouse.                                                                                                         |
| `test/screenshots/`     | The screenshots for the owner and for this README.                                                                                                        |
| `test/helpers/`, `test` | Test helpers, and the tests of the documents and the configuration.                                                                                       |

One request, from the form to the report:

1. **Admission.** The form sends `GET /report?url=…`. `app/report/page.tsx` reads the caller (`callerFrom` in `lib/server/admission.ts`), refuses a URL that the URL policy or the self-scan rule rejects, and answers from the cache when it can (`decideScan` in `lib/server/scan.ts`). Only the visitor's own navigation may start a scan, and only when `takeSlot` finds a place within the limits.
2. **Collection.** `lib/server/runtime.ts` starts the audit (`lib/audit/run-audit.ts`). `lib/audit/collect.ts` reads robots.txt, the page and the other files through `lib/fetch/`, and the parsers turn them into one snapshot.
3. **Checks.** Each check of `lib/audit/checks/` reads the snapshot and gives a status, a summary and its data. A check that throws becomes `unknown`.
4. **Score.** `lib/audit/score.ts` weighs the Reach and Read results, or says why there is no score; `lib/report/build-report.ts` builds the report, and the cache keeps it.
5. **Fixes.** `lib/report/view.ts` asks the fix kit (`lib/fixes/registry.ts`) for the fixes the report needs, for the detected or the chosen platform.
6. **View.** `components/report/` renders the view while the scan streams, and the same report again from the cache.

## Security

Botside fetches addresses that strangers give it, so the fetcher is where its security lives:

- It refuses IP-address hosts, local names, other ports and credentials in the URL before any lookup.
- It checks every DNS answer and the address it connects to, and refuses a private one.
- It checks every redirect hop again, and refuses its own report pages and API.
- It caps the decoded body and bounds the time of each fetch and of the whole scan.
- It sends one user agent and requests nothing robots.txt disallows.

Text from a scanned site is shown only as text, a tool result keeps it under keys named `untrusted`, and the summary's model receives no page text and no address. [SECURITY.md](SECURITY.md) says how to report a vulnerability, and where each rule lives and which test shows it.

## Tests

Three layers, each with its own job:

- **Unit and integration** (Vitest, `pnpm test`): 4,139 tests pass and 1 is skipped, in 163 files. They test every check, parser and fix against fixture pages and hostile inputs, parse every snippet with a parser of its language, render the Liquid snippets and run the PHP ones where PHP is installed (the one skipped test runs only where PHP is not installed). They reach loopback addresses only, and no test calls a model.
- **End-to-end** (Playwright, `pnpm test:e2e`): 120 tests against a production build of the app and the fifteen fixture sites. They sweep every page for accessibility and response headers, send abusive requests (refused addresses, a redirect to a private address, a gzip bomb, a body that never ends) and check that a hostile site's content stays inert on every surface; the last spec reads the server's log of the whole run and finds no client address and no page text in it.
- **Launch checks** (`pnpm test:launch`): 5 tests against a build served under a public address: Botside's engine audits all 30 indexable pages of its own build, and Lighthouse scores two pages.

The self-audit pins the status of every check on every page:

| Check                                                                                                                  | Every indexable page (30) |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| `reach.fetch`, `reach.robots-ai`, `reach.indexability`, `reach.sitemap`, `reach.redirects-canonical`                   | pass                      |
| `read.raw-text`, `read.metadata-in-head`, `read.semantic-html`                                                         | pass                      |
| `reach.content-signals`, `google.jsonld-valid`, `agents.discovery-files`, `agents.markdown-negotiation`                | info                      |
| `read.key-facts`, `read.reviews-visible`, `google.product-listing`, `google.product-recommended`, `agents.ucp-profile` | na                        |
| `google.organization`                                                                                                  | na; warn on `/`           |

Every page scores 100, from 13 of 13 checks on `/` and 12 of 12 elsewhere. The one warning is kept on purpose: Botside publishes no Organization data on its home page, because it is a tool made by one developer, not a business, and the check is unscored. Adding a block only to turn its own report green is what the tool argues against.

Lighthouse 13.7.0 scored a local production build on 2026-12-07, with its defaults (mobile form factor, simulated throttling), on a shared Linux machine with 4 CPUs and Node 22.23.5: `/` performance 99, accessibility 100, best practices 100, SEO 100; `/report/sample/shopify-store` performance 100, accessibility 100, best practices 100, SEO 100. Lighthouse is a local release check, not a CI gate: a performance score depends on the machine, and the deployed site will score differently. The self-audit runs in CI.

## Develop

Node 22.19 or a later 22.x (Lighthouse, which the launch checks run, needs 22.19) and pnpm 10.

```sh
pnpm install
pnpm dev                 # the app on http://localhost:3000
pnpm fixtures            # the fixture sites on 127.0.0.1:4100–4114, their control server on :4199
pnpm test                # unit and integration tests (Vitest)
pnpm test:e2e            # Playwright against a fresh production build of the app on :3100
pnpm test:launch         # the self-audit and Lighthouse, against a build under a public address
pnpm screenshots         # full-page screenshots and a print PDF, into BOTSIDE_SHOTS_DIR
pnpm screenshots:readme  # the three screenshots of this README, into docs/screenshots/
pnpm lint && pnpm typecheck
```

`pnpm test:e2e` starts the fixture sites and the app itself: Playwright's web server command runs `pnpm build` and then `pnpm start`, so the build and the server see one environment. The app is always a fresh one on port 3100, which must be free, so no run sees the cached reports or scan counts of an earlier one; outside CI, fixture sites that are already running are reused. `pnpm build` itself needs neither the network nor the fixture server: the sample reports are built from the fixture files. The end-to-end app runs with the summary on and no model (`BOTSIDE_AI_SUMMARY=1`, `BOTSIDE_AI_MODEL=none`), so no test calls a real site or a model.

`pnpm test:launch` builds the app under `https://botside.example` and maps that address to its own port, so that Botside can audit itself. It needs Node 22.19, and it uses the ports and the `.next` folder of `pnpm test:e2e`: never run the two at once in one checkout.

`pnpm screenshots` starts the same servers and saves PNGs of the landing page, a sample report, a live fixture report and the developers page at 390, 820 and 1440 pixels wide, and the sample report as a PDF. It runs only with `BOTSIDE_SHOTS_DIR` set to a folder outside the repository: `BOTSIDE_SHOTS_DIR=/tmp/botside-shots pnpm screenshots`. `BOTSIDE_PORT_OFFSET` (200, 400, 600 or 800) shifts port 3100, the fixture ports and the control port by that much, so that two checkouts can run their end-to-end tests at once: `BOTSIDE_PORT_OFFSET=200 pnpm test:e2e` uses 3300, 4300–4314 and 4399.

The fixture sites are fictional `https://*.example` sites served on 127.0.0.1. To audit one from `pnpm dev`, run `pnpm fixtures` in another terminal and map the site's public origin to its port (every pair is in `fixtures/manifest.ts`):

```sh
BOTSIDE_FIXTURE_ORIGINS=https://tidewater.example=http://127.0.0.1:4101 pnpm dev
curl -s http://localhost:3000/api/audit -H 'content-type: application/json' \
  -d '{"url":"https://tidewater.example/"}'
```

## Deploy

Botside is built for Vercel. [The deploy checklist](docs/deploy.md) walks through a deployment step by step: the choices to make first, the variables, the domain, the firewall rules and the requests to check it with. Its environment variables:

| Variable                  | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BOTSIDE_SITE_URL`        | Botside's public address, such as `https://botside.example`. Set it when the site is built, because the static pages, robots.txt, the sitemap and llms.txt bake it in, and when it runs, because link-preview bots get the static pages rendered again at request time. On Vercel, `VERCEL_PROJECT_PRODUCTION_URL` stands in when it is unset; anywhere else the fallback is `http://localhost:3000`, which would end up in the sitemap. |
| `BOTSIDE_REPO_URL`        | An `https:` address of the source repository. The footer and the About page link to it only when it is set. Set it when the site is built, because both are prerendered and bake it in.                                                                                                                                                                                                                                                  |
| `BOTSIDE_AI_SUMMARY`      | `1` turns the summary on; anything else leaves it off. Read when a request arrives, so it needs no rebuild.                                                                                                                                                                                                                                                                                                                              |
| `BOTSIDE_AI_MODEL`        | A `creator/model` name for the Vercel AI Gateway; `anthropic/claude-opus-5.5` when unset. `none` writes the summary without a model, and a value in neither form counts as `none`.                                                                                                                                                                                                                                                       |
| `AI_GATEWAY_API_KEY`      | Needed off Vercel when a model is named. On Vercel the deployment's OIDC token authenticates by itself, which is why the summary has its own flag. Without either, the summary is written without a model and one line is logged.                                                                                                                                                                                                        |
| `BOTSIDE_FIXTURE_ORIGINS` | Tests and local development only: maps fixture origins to local ports. Ignored when `VERCEL` is set. Leave it unset in production.                                                                                                                                                                                                                                                                                                       |
| `BOTSIDE_PORT_OFFSET`     | Tests only: shifts the end-to-end ports by 200, 400, 600 or 800. Any other value throws, in a production build too. Leave it unset.                                                                                                                                                                                                                                                                                                      |

On another host, mind how the abuse limits see clients:

- The per-client limits count the first `x-forwarded-for` entry, else `x-real-ip`. That is the real client only behind a proxy that overwrites the header. Vercel does; a bare `next start` keeps whatever value the client sent.
- With neither header, every client shares one `unknown` address: its 10 scans in 10 minutes and its 2 scans at once.
- The per-site limit and the limit of 4 scans at once do not depend on either header.
- Off Vercel, the report cache and the scan counters live in memory, separately in each server instance, and start empty when it restarts.

## Documents

- [SECURITY.md](SECURITY.md): how to report a vulnerability, and how the fetcher defends itself.
- [docs/deploy.md](docs/deploy.md): the deploy checklist.
- [docs/calibration.md](docs/calibration.md): the runbook for checking Botside's verdicts against real sites after launch.
- [docs/case-study.md](docs/case-study.md): why Botside exists and what building it taught its author.
- [docs/decisions.md](docs/decisions.md): every decision of the build, task by task, with the measurements of the final run.
- [The design spec](docs/superpowers/specs/2026-12-05-botside-design.md), and the plans of each milestone under `docs/superpowers/plans/`.

## License

MIT, see [LICENSE](LICENSE).
