# Botside

**See your site from the bot side.**

Botside fetches a page the way a non-JavaScript AI crawler does, shows what the bot actually receives, rates every issue by the strength of the evidence behind it, and gives copy-paste fix code for Shopify, Webflow, WordPress, plain HTML and Next.js.

> Work in progress. The design is in [`docs/superpowers/specs/2026-12-05-botside-design.md`](docs/superpowers/specs/2026-12-05-botside-design.md).

## What works today

Milestone 3 puts the audit engine and the fix kit behind a server-rendered website. Every page works without JavaScript, apart from the copy and print buttons and the live rows of a scan in progress. Milestone 4 opens the same audit to scripts and AI agents: a JSON API, an MCP endpoint and an optional summary of a report.

| Page                                                           | What it is for                                                                                                                                                                                                                                                                                                                  |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                                                            | The landing page: the URL form, a hero built from the Shopify sample's real bot view, the sample reports, what the evidence stamps mean and a short FAQ.                                                                                                                                                                        |
| `/report?url=…`                                                | The report: what the bot received, the score, every check with its evidence stamp, the fix code for the detected or the chosen platform (`&platform=`), the Google merchant panel, a Shopify store's product data sample and the log of every fetch. Copy or download it as Markdown, copy an e-mail for a client, or print it. |
| `/report/sample/<slug>`                                        | Three static sample reports of fictional fixture sites (`shopify-store`, `webflow-site`, `wordpress-store`), with `/<platform>` for another platform's fixes.                                                                                                                                                                   |
| `/methodology`, `/checks/<id>`                                 | How Botside fetches and scores, and one page for each of the 18 checks: what it tests, how it decides, what it cannot tell, its sources and its fixes.                                                                                                                                                                          |
| `/tools`, `/tools/ai-robots-txt`, `/tools/product-json-ld`     | Two generators from the fix kit, as plain GET forms: robots.txt rules for AI crawlers and Product structured data, for five platforms.                                                                                                                                                                                          |
| `/developers`                                                  | The JSON API and the MCP endpoint: the requests to send, the three tools with their schemas, a real `audit_site` result, which fields hold text from the audited site, and the limits.                                                                                                                                          |
| `/about`, `/bot`, `/privacy`                                   | Who builds Botside, what BotsideBot fetches and how to block it, and what is cached and for how long.                                                                                                                                                                                                                           |
| `/robots.txt`, `/sitemap.xml`, `/llms.txt`, `/opengraph-image` | Botside's own agent-facing files and its one share image.                                                                                                                                                                                                                                                                       |
| `/styleguide`                                                  | Every interface part in every state, for review and for the accessibility tests. Not linked and `noindex`.                                                                                                                                                                                                                      |

**When a report page scans.** A report page fetches the scanned site only on the visitor's own navigation from Botside's form or links: `Sec-Fetch-Site: same-origin`, `Sec-Fetch-Mode: navigate`, no prefetch and a non-empty `Referer`. Any other request (a shared link, a bookmark, a crawler, a prefetch) gets the cached report or a button that asks for a fresh scan, and fetches nothing.

Five routes live under `/api/`, all `noindex` and without CORS headers:

- `POST /api/audit` with the JSON body `{ "url": "https://example.com/" }` answers `{ "ok": true, "report": … }`, or an RFC 9457 problem document (`application/problem+json`) with a `code` such as `invalid-url`, `blocked-url` or `rate-limited`. Cross-site browser requests are refused.
- `GET /api/export?url=…[&platform=…]` answers the Markdown of a cached report, and `404` when none is cached. It never fetches.
- `POST /api/catalog` samples a Shopify store's public product data for a cached report, on the visitor's own navigation, and redirects back to the report; `GET /api/catalog?url=…` answers that sample as CSV, and never fetches.
- `POST /api/mcp` is an MCP endpoint with three tools: `list_checks`, `get_fix_snippet` and `audit_site`. It is stateless: no batches, no subscription streams, at most 64 KB per request, and every other method answers 405. Text that comes from a scanned site appears only under keys named `untrusted`.
- `POST /api/explain` writes a short plain-language summary of a cached report, once per report, at most 5 per client address in each 10-minute window; it never scans. It is off by default and answers 404 until `BOTSIDE_AI_SUMMARY=1`.

Scans from the API, the MCP endpoint and the website share one budget: the same limits, counted together.

A scan fetches the page as BotsideBot, a crawler that runs no JavaScript, together with the site's robots.txt, sitemap and agent-facing files: at most 10 fetches, each following at most 5 redirects, and nothing that robots.txt disallows. Only public `http` and `https` URLs on default ports are fetched, and every redirect hop is checked again. Reports are cached for 24 hours, except one that could not be scored, which is kept for 10 minutes. Scans are limited, best effort, to 10 per client address and 6 per site in each 10-minute window, and 4 at once per server instance; a cached report counts against no limit.

The fix kit (`lib/fixes`, Milestone 2) turns a report into 14 fixes with code or step-by-step instructions for Shopify, plain HTML, WordPress, Webflow and Next.js. In the tests every snippet is parsed by a parser for its language, Liquid snippets are rendered and PHP snippets run where PHP is installed.

## Develop

Node 22.12 or a later 22.x (`process.getBuiltinModule` needs 22.3, and the end-to-end accessibility tests need 22.12) and pnpm 10.

```sh
pnpm install
pnpm dev          # the app on http://localhost:3000
pnpm fixtures     # the fixture sites on 127.0.0.1:4100–4114, their control server on :4199
pnpm test         # unit and integration tests (Vitest)
pnpm test:e2e     # Playwright against a fresh production build of the app on :3100
pnpm screenshots  # full-page screenshots and a print PDF, into BOTSIDE_SHOTS_DIR
```

`pnpm test:e2e` starts the fixture sites and the app itself: Playwright's web server command runs `pnpm build` and then `pnpm start`, so the build and the server see one environment. The app is always a fresh one on port 3100, which must be free, so no run sees the cached reports or scan counts of an earlier one; outside CI, fixture sites that are already running are reused. `pnpm build` itself needs neither the network nor the fixture server: the sample reports are built from the fixture files. Unit tests reach loopback addresses only, and the end-to-end app runs with the summary on and no model (`BOTSIDE_AI_SUMMARY=1`, `BOTSIDE_AI_MODEL=none`), so no test calls a real site or a model.

`pnpm screenshots` starts the same servers and saves PNGs of the landing page, a sample report, a live fixture report and the developers page at 390, 820 and 1440 pixels wide, and the sample report as a PDF. It runs only with `BOTSIDE_SHOTS_DIR` set to a folder outside the repository: `BOTSIDE_SHOTS_DIR=/tmp/botside-shots pnpm screenshots`. `BOTSIDE_PORT_OFFSET` (200, 400, 600 or 800) shifts port 3100, the fixture ports and the control port by that much, so that two checkouts can run their end-to-end tests at once: `BOTSIDE_PORT_OFFSET=200 pnpm test:e2e` uses 3300, 4300–4314 and 4399.

The fixture sites are fictional `https://*.example` sites served on 127.0.0.1. To audit one from `pnpm dev`, run `pnpm fixtures` in another terminal and map the site's public origin to its port (every pair is in `fixtures/manifest.ts`):

```sh
BOTSIDE_FIXTURE_ORIGINS=https://tidewater.example=http://127.0.0.1:4101 pnpm dev
curl -s http://localhost:3000/api/audit -H 'content-type: application/json' \
  -d '{"url":"https://tidewater.example/"}'
```

## Deploy

Botside is built for Vercel. Its environment variables:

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

- The per-client limit counts the first `x-forwarded-for` entry, else `x-real-ip`. That is the real client only behind a proxy that overwrites the header. Vercel does; a bare `next start` keeps whatever value the client sent.
- With neither header, every client shares one `unknown` bucket and its 10 scans in 10 minutes.
- The per-site limit and the limit of 4 scans at once do not depend on either header.
- Off Vercel, the report cache and the scan counters live in memory, separately in each server instance, and start empty when it restarts.

## License

MIT
