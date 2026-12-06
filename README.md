# Botside

**See your site from the bot side.**

Botside fetches a page the way a non-JavaScript AI crawler does, shows what the bot actually receives, rates every issue by the strength of the evidence behind it, and gives copy-paste fix code for Shopify, Webflow, WordPress, plain HTML and Next.js.

> Work in progress. The design is in [`docs/superpowers/specs/2026-12-05-botside-design.md`](docs/superpowers/specs/2026-12-05-botside-design.md).

## What works today

Milestone 1 is the audit engine behind a JSON API. Milestone 2 adds the fix code as a library (below). The report pages and the MCP server are not built yet.

`POST /api/audit` with the JSON body `{ "url": "https://example.com/" }` fetches the page as BotsideBot, a crawler that runs no JavaScript, together with the site's robots.txt, sitemap and agent-facing files (at most 10 fetches per audit). It answers `200` with `{ "ok": true, "report": … }`: the detected platform, the status and evidence rating of each of 18 checks, a Reach + Read score, the text the bot can read and a summary of every fetch.

- Reports are cached for 24 hours, except one that could not be scored (`score.assessable` is `false`), which is kept for 10 minutes so a brief outage does not stick. A cached report is answered without fetching anything and counts against no limit; the `X-Botside-Cache` header says `hit` or `miss`.
- Only public `http` and `https` URLs on default ports are fetched. Private and local addresses are refused, and every redirect hop is checked again.
- Refusals are RFC 9457 problem documents (`application/problem+json`) with a `code` such as `invalid-url`, `blocked-url` or `rate-limited`.
- Best-effort abuse limits: 10 audits per client address and 6 per site in 10 minutes (`429` with `Retry-After`), and at most 4 audits at once per server instance (`503`). Cross-site browser requests are refused, and there are no CORS headers.

### Fix kit (library)

Milestone 2 adds the code behind the fixes, as a library. `lib/fixes` turns a report's fix context into 14 fixes, each with code or step-by-step instructions for Shopify, plain HTML, WordPress, Webflow and Next.js, and lists the fixes a report offers in the order the report shows them. `lib/catalog` reads a sample of a Shopify store's public product data as BotsideBot, finds the products with gaps such as a missing SKU, vendor or product type, a thin description or fewer than two images, and writes the sample as CSV. `lib/report` groups a report's checks into sections and exports a report as Markdown or as a plain-text email to a client. In the tests every snippet is parsed by a parser for its language (Liquid, PHP, TSX type-checked against Next.js, JSON, HTML, robots.txt, Markdown), Liquid snippets are rendered and PHP snippets run where PHP is installed, and the fixes and both exports are checked against the live reports of the fixture sites. No page or endpoint uses the kit yet.

## Develop

Node 22 and pnpm 10.

```sh
pnpm install
pnpm dev        # the app on http://localhost:3000
pnpm fixtures   # the fixture sites on 127.0.0.1:4100–4114, their control server on :4199
pnpm test       # unit and integration tests (Vitest)
pnpm test:e2e   # Playwright against a fresh production build of the app on :3100
```

`pnpm test:e2e` starts the fixture sites and the app itself: Playwright's web server command runs `pnpm build` and then `pnpm start`, so the build and the server see one environment. The app is always a fresh one on port 3100, which must be free, so no run sees the cached reports or scan counts of an earlier one; outside CI, fixture sites that are already running are reused. `BOTSIDE_PORT_OFFSET` (200, 400, 600 or 800) shifts port 3100, the fixture ports and the control port by that much, so that two checkouts can run their end-to-end tests at once: `BOTSIDE_PORT_OFFSET=200 pnpm test:e2e` uses 3300, 4300–4314 and 4399.

The fixture sites are fictional `https://*.example` sites served on 127.0.0.1. To audit one from `pnpm dev`, run `pnpm fixtures` in another terminal and map the site's public origin to its port (every pair is in `fixtures/manifest.ts`):

```sh
BOTSIDE_FIXTURE_ORIGINS=https://tidewater.example=http://127.0.0.1:4101 pnpm dev
curl -s http://localhost:3000/api/audit -H 'content-type: application/json' \
  -d '{"url":"https://tidewater.example/"}'
```

## Deploy

Botside is built for Vercel. On another host, mind how the abuse limits see clients:

- The per-client limit counts the first `x-forwarded-for` entry, else `x-real-ip`. That is the real client only behind a proxy that overwrites the header. Vercel does; a bare `next start` keeps whatever value the client sent.
- With neither header, every client shares one `unknown` bucket and its 10 audits in 10 minutes.
- The per-site limit and the limit of 4 audits at once do not depend on either header.
- Off Vercel, the report cache and the scan counters live in memory, separately in each server instance, and start empty when it restarts.

## License

MIT
