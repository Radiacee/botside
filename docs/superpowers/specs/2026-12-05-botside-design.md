# Botside — design

> "See your site from the bot side."
> Status: approved 2026-12-05. This document is the binding spec; implementation plans under `docs/superpowers/plans/` argue from it.

## 1. Summary

Botside is a free web tool. You paste a URL (a Shopify store, a Webflow or WordPress site, or anything else). Botside fetches the page the way a non-JavaScript AI crawler does, shows what the bot actually receives, rates every issue by the strength of the evidence behind it, and gives copy-paste fix code for the site's platform plus a client-ready report.

It is built by a freelance web developer who ships Shopify, Webflow and WordPress sites, and it doubles as a portfolio piece: every report ends with a "hire the author" link.

## 2. Why this, why now

- "Make our site visible to AI search and AI shoppers" is the most-requested new agency service of 2026, and Shopify's agentic commerce push (Universal Commerce Protocol, agentic storefronts) puts it at the centre of e-commerce work.
- Free "AI-readiness scanners" are already commoditized: Shopify's own 31-check scanner, Cloudflare's, Vercel's, and several Shopify apps. They all stop at a score. They diagnose; they do not fix.
- Much of what scanners check is weakly evidenced. A controlled Ahrefs study found no meaningful lift from schema markup on AI citations. An Ahrefs log study found 97% of valid `llms.txt` files received zero AI-crawler requests in a month. Google states that its AI features need only an indexed, snippet-eligible page — no special schema or AI files.
- What demonstrably matters: crawlers being allowed in, content being present in the raw HTML (AI crawlers do not run JavaScript), facts appearing in visible text (one test found live-fetch assistants ignored prices that existed only in JSON-LD), and complete product data.
- Platforms differ. Shopify serves `/agents.md`, `/llms.txt` and `/.well-known/ucp` natively; on Webflow and WordPress the same things are manual work. A tool that knows the difference can say "handled for you" instead of crying wolf.

Botside's position: **fixes, not scores; evidence, not hype.**

## 3. Goals, non-goals, anti-goals

**Goals**
1. A deployed, polished tool that a store owner, an agency or a developer can use in under a minute.
2. Every failed check comes with a fix the reader can act on: real code for the site's platform, or precise steps.
3. Every check carries an honest evidence rating with a stated scope and cited sources.
4. A public repository that reads as production-grade: clear architecture, a defensible security model, real tests.
5. A report that can be handed to a client as-is (shareable link, Markdown export, print stylesheet).

**Non-goals (v1)**
- Accounts, database, saved history, permanent report links.
- Headless-browser rendering of scanned pages.
- Tracking brand mentions inside AI assistants.
- WooCommerce catalog scan; PageSpeed / Core Web Vitals data.
- A standalone "bot view" endpoint (it would be an open text proxy).
- Languages other than English; a theme toggle; analytics; anything paid.

**Anti-goals** — things that would make Botside a failure even if it works
- Hype or fear-selling: presenting weakly evidenced items as must-fix.
- Looking like a clone of an existing scanner.
- Invented statistics, testimonials or client names anywhere in the product or repo.
- Generic template visuals.
- Fix code that fails a syntax check, or that could inject scanned content into the user's site.
- Pretending to be another company's crawler.

## 4. Users and flows

| User | What they want | Flow |
|---|---|---|
| Store owner / marketer | "Can AI shoppers read my store, and what do I do?" | Landing → paste URL → report in plain language → forward to their developer or hire the author |
| Developer / agency | The fix code and a client-ready document | Report → pick platform → copy snippets → copy Markdown / print |
| The author (outreach) | Send a prospect their own report | Run scan → copy client email / share link |
| AI coding agent | Audit a URL and fetch a fix | `POST /api/audit` or the MCP endpoint |

## 5. Product surface

### 5.1 Pages
| Route | Purpose |
|---|---|
| `/` | Landing: split "what customers see / what the bot sees" hero, URL form, sample-report links, differentiators, evidence policy, FAQ, author CTA |
| `/report?url=…[&platform=…]` | The report (see 5.2). `noindex`. |
| `/report/sample/[slug]` | Static sample reports generated at build time from bundled fixtures (one Shopify store, one Webflow site, one WordPress store). Indexable. |
| `/tools`, `/tools/ai-robots-txt`, `/tools/product-json-ld` | Standalone generators reusing the fix kit |
| `/methodology` | Evidence levels, scoring formula, limits of the method |
| `/checks/[id]` | One page per check: what it tests, evidence scope, sources, fixes |
| `/about` | The author, the stack, hire CTA (https://daveloper.space) |
| `/bot` | BotsideBot identity, what it fetches, how to block it |
| `/privacy` | What is fetched, what is cached and for how long |
| `/developers` | JSON API and MCP usage |
| `/llms.txt`, `/robots.txt`, `/sitemap.xml` | Botside's own agent-facing files |

### 5.2 Report anatomy (top to bottom)
1. **Header** — host, detected platform with its signals and confidence, platform override control, fetched-at time and region note ("prices and availability can differ by market"), "N of M checks assessed", actions (re-scan, copy Markdown, copy client email, print).
2. **Headline score** — one number for *Reach + Read* only, with the two sub-scores. Or "Not assessable" with the reason.
3. **Bot view** — dark monospace panel: a bounded excerpt (max 8 KB) of the visible text extracted from the raw HTML, word count, and chips for key facts found / missing / JSON-LD-only.
4. **Fix list** — failed and warned checks ranked by weight. Each: title, status, evidence stamp with scope, one-sentence site-specific summary, "why it matters" with sources, and the fix with platform tabs (links driven by `?platform=`), copy button, caveats.
5. **Google merchant-listing eligibility** — separate panel: eligible / not eligible, missing required and recommended properties. Not part of the headline score.
6. **Handled for you** — things the platform manages natively (for example Shopify's `/agents.md` and UCP profile).
7. **Optional / unproven** — `llms.txt` and other informational items, with the honest note.
8. **Product data sample** (Shopify only, user-triggered) — table of up to 50 products with gaps, CSV export.
9. **Footer CTA** — hire the author.

### 5.3 Scan trigger rule
A `GET /report?url=…` never starts a scan on its own. It reads the report cache. On a miss it runs the scan inline **only** when the request carries `Sec-Fetch-Site: same-origin` (it came from Botside's own form). Otherwise it renders a "Run a fresh scan" button (a same-origin form). This stops link unfurlers, crawlers and chat previews from triggering outbound fetches. The scan streams: each fetch row appears as its request resolves (nested Suspense over a promise map).

### 5.4 API and MCP
- `POST /api/audit` with JSON `{ "url": string, "platform"?: Platform }` → `200` with `AuditResult`. Errors use RFC 9457 `application/problem+json`. `429` carries `Retry-After`. No CORS headers; cross-site browser requests are refused.
- `GET|POST /api/mcp` — stateless MCP server with tools `list_checks`, `get_fix_snippet({ fixId, platform })`, `audit_site({ url })`. Same limits as the API.
- `POST /api/explain` — optional plain-language summary (section 12).

## 6. Evidence model

Every check has an `EvidenceRating { level, scope, sourceIds }`.

| Level | Label | Meaning | Score effect |
|---|---|---|---|
| `required` | REQUIRED | A documented rule of the system that consumes it (Google merchant listings, the robots standard) | Scored |
| `strong` | STRONG | The mechanism is directly observable (a blocked bot cannot read; a non-JS crawler cannot see JS-rendered content) | Scored |
| `emerging` | EMERGING | A real spec with early adoption and low cost; payoff not yet measurable | Scored only at `low` weight, or informational |
| `unproven` | UNPROVEN | Widely recommended, but studies show no measurable effect | Never scored |

`scope` is mandatory and specific, for example "Required by Google for merchant listings" or "What an unverified cloud client receives". UI copy may only make claims that cite an entry in `lib/data/sources.ts`.

## 7. Checks (v1)

Statuses: `pass`, `warn`, `fail`, `info`, `na` (not applicable), `unknown` (could not be determined). **A field that could not be read is `unknown`, never "missing".**

| ID | Group | Evidence — scope | Weight | Logic |
|---|---|---|---|---|
| `reach.fetch` | Reach | strong — what an unverified cloud client receives | critical | 200 + HTML → pass. Bot challenge (challenge headers/markers, 403/429/503 with challenge body) → **warn** with careful wording (verified AI crawlers may be treated differently). DNS/TLS/timeout/other 4xx/5xx → fail. |
| `reach.robots-ai` | Reach | required — robots standard, for bots that honour it | critical | Evaluate the page path for each bot in `ai-bots.ts`. Googlebot or bingbot blocked, or every AI search-index bot blocked → fail. Some AI search-index bots blocked → warn. User-triggered fetchers blocked → noted (warn only for ones documented to honour robots.txt). Training bots and control tokens → neutral "your call", never scored. robots.txt 5xx → treated as disallow-all (fail); 4xx → allow-all. HTML served at `/robots.txt` → treated as absent. |
| `reach.indexability` | Reach | required — Google AI features need an indexed, snippet-eligible page | critical | `noindex` in meta robots or `X-Robots-Tag` → fail. `nosnippet` or `max-snippet:0` → warn. |
| `reach.sitemap` | Reach | strong | medium | Declared in robots.txt or at `/sitemap.xml`, parses, contains URLs → pass (note if no `lastmod`). Absent or invalid → warn. |
| `reach.redirects-canonical` | Reach | strong | medium | Final URL not HTTPS → fail. More than 2 redirects, or canonical pointing at a different URL → warn. |
| `reach.content-signals` | Reach | emerging — info | none | Reports Content-Signal preferences found in robots.txt. |
| `read.raw-text` | Read | strong — AI crawlers do not run JavaScript | critical | Visible text extracted from raw HTML. Empty app shell (root container with no content, or below the shell threshold) → fail. Thin text → warn. |
| `read.key-facts` | Read | strong | high | Product pages only (else `na`). Name, price, availability, description each: in visible text → found; only in JSON-LD → warn; absent → fail. Shipping/returns policy links present and not blocked by robots.txt (Shopify's default blocks `/policies/`). |
| `read.reviews-visible` | Read | strong | medium | Only when a review-widget loader is detected (else `na`). Loader present **and** no rating text/markup in the HTML → warn. Neutral wording; never accuses a vendor. |
| `read.metadata-in-head` | Read | strong | medium | `<title>`, meta description, Open Graph title/description/image present in `<head>`. Metadata found only in `<body>` (Next.js streamed metadata) → warn with the `htmlLimitedBots` fix. |
| `read.semantic-html` | Read | emerging | low | Exactly one `h1`, landmark elements, `lang` attribute, image alt coverage, labelled form controls. |
| `google.jsonld-valid` | Google | strong | — | Every JSON-LD block parses; types listed. Handles `@graph`, arrays, `ProductGroup`; detects microdata. |
| `google.product-listing` | Google | required — Google merchant listings | — | Product pages. `name`, `image`, and a single `Offer` (not `AggregateOffer`) with `price` > 0 and `priceCurrency`; `ProductGroup` + `hasVariant` supported. |
| `google.product-recommended` | Google | required — same scope (recommended properties) | — | `availability`, `brand`, `gtin*`/`mpn`/`sku`, `description`, `aggregateRating`/`review`, `shippingDetails`, `hasMerchantReturnPolicy`. Lists what is absent. |
| `google.organization` | Google | emerging | — | Organization / LocalBusiness / WebSite entity data on the home page. |
| `agents.ucp-profile` | Agents | emerging — info | none | `/.well-known/ucp` present and shaped like a UCP profile; capabilities listed in plain language. On Shopify: "managed by Shopify". |
| `agents.discovery-files` | Agents | unproven — info | none | `/llms.txt`, `/agents.md` presence and basic format. On Shopify: platform-managed, customisable. |
| `agents.markdown-negotiation` | Agents | emerging — info | none | Response to `Accept: text/markdown`. |

The **Google** group is reported in its own panel and never enters the headline score. The **Agents** group is informational.

### 7.1 Catalog sample (Shopify, user-triggered)
Up to 50 products from the store's public product data, plus per-product detail for up to 10 of them. Gap rules: thin description, single image, missing SKU, missing vendor (brand), missing product type, missing barcode (only where the field was readable). Output: summary sentence, sortable table, CSV. Absent fields are `unknown`.

## 8. Scoring

- Weights: critical 8, high 5, medium 3, low 1, none 0. Values: pass 1, warn 0.5, fail 0. `info`, `na` and `unknown` are excluded.
- **Headline score** = `round(100 × Σ(w·v) / Σ(w))` over assessed Reach and Read checks. Sub-scores use the same formula per group.
- **Cap:** if any critical-weight check is `fail`, the score is capped at 49.
- **Coverage floor:** if the assessed weight is below 60% of the applicable weight, or `read.raw-text` is not assessed, the result is `{ score: null, assessable: false, reason }` — "Not assessable".
- The report always shows "N of M checks assessed". The report carries `scoreVersion: 1`.
- Tests assert per-check statuses on fixtures, not the number.

## 9. Fix kit

A fix is produced by a pure generator `(FixContext) → Fix`. Snippets have `kind: 'code' | 'instructions'`.

| Fix ID | What | Shopify | HTML | WordPress | Webflow | Next.js |
|---|---|---|---|---|---|---|
| `robots-ai-rules` | Allow AI search and user-fetch bots; optional training opt-out | code: `templates/robots.txt.liquid` keeping `robots.default_groups`, caveat "save and diff your current /robots.txt first" | code | code: `robots_txt` filter managing the optional training opt-out (note: a physical robots.txt bypasses it); unblocking AI search crawlers is a caveat, because a named group would replace the `*` rules for that crawler | instructions: Site settings → SEO | code: `app/robots.ts` |
| `robots-unblock-policies` | Let crawlers read shipping/returns policies | code: skip the default `/policies/` rule | instructions | instructions | instructions | instructions |
| `product-jsonld` | Complete Product JSON-LD incl. identifiers, rating, shipping, returns | code: complete Liquid Product block rendered in place of the theme's `{{ product \| structured_data }}` output (Botside reads one Product node per page) | code | code: `woocommerce_structured_data_product` filter; SEO-plugin cases (Yoast, Rank Math) in its caveats | code/instructions: page schema-markup setting with CMS fields | code |
| `organization-jsonld` | Organization / LocalBusiness / WebSite | code | code | code | code/instructions | code |
| `meta-open-graph` | Title, description, Open Graph | code | code | code | instructions | code: `metadata` export |
| `reviews-server-rendered` | Ratings in the HTML | code: `reviews.rating` / `reviews.rating_count` metafields | instructions | instructions | instructions | instructions |
| `next-metadata-in-head` | Serve metadata in `<head>` to AI crawlers | — | — | — | — | code: `htmlLimitedBots` |
| `agents-files` (optional) | `agents.md` / `llms.txt` | code: `templates/agents.md.liquid` using the `agents` object | code: static file | instructions (SEO-plugin feature) | instructions (native upload) | code: route handler |
| `noindex-removal`, `sitemap`, `app-shell-ssr`, `bot-challenge`, `content-signals`, `semantic-html` | Guidance | instructions | instructions | instructions | instructions | instructions |

### 9.1 Snippet safety rules (binding)
1. Scanned strings are **never** interpolated into Liquid or PHP source. Snippets reference platform variables (`product.title`, `get_the_title()`), not scanned values.
2. In JSON-LD output, `<` is escaped as `<` and values are produced with JSON serialisation.
3. robots.txt output contains no CR/LF from input.
4. Markdown export escapes scanned text; CSV export neutralises leading `=`, `+`, `-`, `@`.
5. Every generated snippet is parsed in tests: Liquid (strict parser), PHP, JSON, TSX, robots.txt (against an independent parser).
6. A hostile-strings fixture must render inert in the report, the Markdown export and every snippet.

## 10. Architecture

### 10.1 Stack
Next.js 16.5 (App Router, Cache Components, Turbopack) · React 19.3 · TypeScript 5.9.3 · Tailwind CSS 4 · pnpm · Node 22.x (`engines.node`) · zod 4 · cheerio · `guarded-fetch` behind our own `SafeFetch` interface · `@vercel/functions` runtime cache with in-memory fallback · Shiki · `mcp-handler` + `@modelcontextprotocol/server` · Vitest 5 · Playwright 1.63.0 (exact) · `@axe-core/playwright` · optional AI SDK 7.1. No database. No required environment variables.

### 10.2 Module map
| Path | Responsibility |
|---|---|
| `lib/types.ts`, `lib/ids.ts`, `lib/config.ts` | Frozen contracts, ID unions, tunable constants |
| `lib/fetch/` | `safe-fetch.ts`, `url-policy.ts`, `read-body.ts` — the only code that touches the network |
| `lib/parse/` | `robots.ts`, `html.ts`, `jsonld.ts`, `sitemap.ts`, `llms.ts`, `ucp.ts` |
| `lib/detect/` | `platform.ts`, `site-type.ts`, `widgets.ts` |
| `lib/audit/` | `collect.ts`, `checks/<id>.ts`, `registry.ts`, `score.ts`, `run-audit.ts` |
| `lib/fixes/` | `<fix-id>.ts`, `registry.ts` |
| `lib/catalog/shopify.ts` | Product sample, gap rules, CSV |
| `lib/report/` | `build-report.ts`, `to-markdown.ts`, `client-email.ts` |
| `lib/cache/report-cache.ts` | Peekable report cache |
| `lib/http/` | `rate-limit.ts`, `problem.ts` |
| `lib/data/` | `ai-bots.ts`, `sources.ts`, `platform-managed.ts` |
| `app/` | Pages and route handlers |
| `components/` | `ui/*` primitives, `report/*`, `marketing/*`, `tools/*` |
| `fixtures/` | `sites/**`, `server.ts`, `manifest.ts` |
| `test/` | `helpers/*`, `e2e/*`; unit tests sit beside the code as `*.test.ts` |

`lib/` must not import Next.js-only APIs, so the engine runs under Vitest and could be reused elsewhere.

### 10.3 Core contracts
```ts
export type Platform = 'shopify' | 'wordpress' | 'webflow' | 'nextjs' | 'html';
export type Status = 'pass' | 'warn' | 'fail' | 'info' | 'na' | 'unknown';
export type Weight = 'critical' | 'high' | 'medium' | 'low' | 'none';
export type Group = 'reach' | 'read' | 'google' | 'agents';
export interface EvidenceRating { level: 'required' | 'strong' | 'emerging' | 'unproven'; scope: string; sourceIds: SourceId[] }

export type FetchResult =
  | { ok: true; finalUrl: string; status: number; headers: Record<string, string>; body: string; bytes: number; truncated: boolean; redirects: string[]; ms: number }
  | { ok: false; code: FetchErrorCode; status?: number; ms: number };
export type SafeFetch = (url: string, o?: { accept?: string; maxBytes?: number; timeoutMs?: number; signal?: AbortSignal }) => Promise<FetchResult>; // never throws

export interface CollectionPlan { tasks: Record<FetchId, Promise<FetchRecord | null>>; snapshot: Promise<Snapshot> }
export interface CheckDefinition { id: CheckId; group: Group; title: string; evidence: EvidenceRating; weight: Weight; fixIds: FixId[]; run(s: Snapshot): CheckOutcome } // pure, sync
export interface Snippet { kind: 'code' | 'instructions'; lang: 'liquid' | 'php' | 'json' | 'html' | 'tsx' | 'txt' | 'md'; filename?: string; code: string; caveats: string[] }
export interface FixGenerator { id: FixId; generate(ctx: FixContext): Fix } // pure
export type AuditResult = { ok: true; report: AuditReport } | { ok: false; error: { code: string; message: string } };
```
Exact shapes of `Snapshot`, `CheckOutcome`, `Fix`, `FixContext` and `AuditReport` are fixed in the M1 plan.

### 10.4 Collection
`robots.txt` is fetched first; every other URL is checked against it for `BotsideBot` (own group, else `*`) and skipped when disallowed (a disallowed target page is itself the first finding). Then, in parallel with a concurrency limit: target page, sitemap, `/llms.txt`, `/agents.md` (Shopify), `/.well-known/ucp` (stores), an `Accept: text/markdown` probe, and for stores whose input is not a product page, one sample product page. Limits: at most 10 fetches per audit (each fetch follows at most 5 redirects, re-validated per hop), 8 s per fetch including its redirects, 25 s total, 2 MB per HTML body, 512 KB per auxiliary file. Redirect hops are not counted against the 10 so that redirect-heavy sites still get their auxiliary files checked; the time budget and the per-host rate limit bound the load on any one site. User agent: `Mozilla/5.0 (compatible; BotsideBot/1.0; +<site-url>/bot)`.

## 11. Security model

**URL policy (before DNS).** `http:` and `https:` only; default ports only; no userinfo; no IP-literal hosts (including decimal/hex forms); no single-label or `.local` / `.internal` / `.localhost` hosts; max length 2,048. Fragment stripped; known tracking parameters stripped; host lower-cased.

**Network.** DNS answers validated (every A/AAAA must be public: no private, loopback, link-local, CGNAT, multicast, reserved, IPv4-mapped, NAT64 or cloud-metadata ranges) and re-validated at connect time. Redirects followed manually (max 5), each hop re-validated. Body size capped on the decoded stream; Brotli refused. Per-request and total time budgets. Content-type allowlist (HTML, text, JSON, XML). Botside refuses to scan its own `/report` and `/api/*`, and refuses requests carrying its own bot user agent.

**Test bypass.** Fixture origins `http://127.0.0.1:<port>` are honoured only through an explicit allowlist env var and only when `VERCEL` is unset.

**Content handling.** Fetched content is only ever rendered as escaped text. No `dangerouslySetInnerHTML` outside the code-block component (enforced by lint), which only renders Botside-generated code. No images or assets are loaded from scanned sites. Cached reports never contain raw HTML.

**Abuse limits (no datastore).** Best-effort counters in the cache per client IP (10 scans / 10 min) and per target host (6 scans / 10 min); per-instance concurrency cap (4); re-scan cooldown per URL (60 s); `maxDuration = 60`. A host-level firewall rate-limit rule is a documented post-deploy step; the app must be safe without it.

**Response headers.** `Referrer-Policy`, a static Content-Security-Policy, `X-Content-Type-Options`, `X-Robots-Tag: noindex` on `/report` and `/api/*`. No CORS.

**AI summary.** Disabled unless `BOTSIDE_AI_SUMMARY=1`. The prompt contains structured check results only — never text from the scanned page.

## 12. Caching

An explicit, peekable report cache: `get(url)`, `set(url, report)`, TTL 24 h. Key = `report:v1:` + SHA-256 of the normalised URL; the stored URL is verified on read (a mismatch is a miss). Backed by the host's runtime cache when available, otherwise an in-process LRU; it never throws. Entries stay well under 500 KB. The platform override affects rendering only and is not part of the key.

## 13. Design direction

**Concept: two sides of the glass.** The human side is warm paper (`#F6F4EE`) with ink text. The bot side is a near-black panel in monospace. The landing hero is literally split: "what your customers see" beside "what the bot sees".
- Type: Bricolage Grotesque (display and UI) and JetBrains Mono (bot side, code), self-hosted from npm packages. No font downloads at build time.
- Evidence stamps look like lab-report stamps. One accent (signal green). Amber and red are reserved for warn and fail. No decorative gradients, no stock illustration.
- Motion only on the bot panel (scanline sweep, typewriter reveal), disabled under `prefers-reduced-motion`.
- Server-rendered by default: platform tabs are links, disclosure uses native elements. Client JavaScript only for copy buttons, CSV export and the optional summary.
- One light theme with dark bot panels. A print stylesheet turns a report into a clean client document showing the selected platform's snippets.
- Accessibility: no automated axe violations on any page; visible focus; AA contrast.

## 14. Testing and verification

- **Unit (Vitest):** URL policy and SSRF table; robots parser against RFC 9309 vectors and differentially against an independent parser; JSON-LD and HTML extraction; detection per fixture; each check over synthetic snapshots for every reachable status; scoring caps and coverage floor; each fix generator (parse + hostile strings + snapshot stability); cache and rate limiter with a fake clock.
- **Integration:** `runAudit` against the local fixture server with golden per-check statuses per fixture site; route handlers; MCP round-trip.
- **End-to-end (Playwright against a production build + fixture server):** cached report renders with JavaScript disabled; a cold direct hit makes zero outbound requests; a same-origin submit streams rows then the report; `?platform=` switches snippets; axe checks; hostile fixture renders inert; print snapshot; self-audit asserts specific check outcomes for Botside's own pages.
- **Fixture sites** (hand-authored, fictional brands on `.example` names): Shopify product page (platform-managed discovery files, default robots, product data sample); Shopify with browser-only reviews; Webflow business site; WordPress + WooCommerce product; empty app shell; bot-challenge page; noindex page; robots-disallow-all; a "perfect" site; hostile strings; and behaviours — redirect loop, redirect to a private address, slow body, gzip bomb, catch-all 200 for `/robots.txt`, robots.txt 5xx.
- **Calibration (after first deployment):** run the live tool against 15–20 real sites, fix mismatches, and re-verify every fact listed in Appendix B.

## 15. Approaches considered

| Approach | Trade-off | Outcome |
|---|---|---|
| AI-readiness **fix kit** | Timely; spans Shopify, Webflow and WordPress; fixes are the sellable work. Must not look like a scanner clone. | Chosen |
| Launch-QA toolkit for agency builds | Evergreen and agency-focused, less timely | Later, as a check pack on the same engine |
| Rescue checker for AI-generated apps | Timely, but security-heavy positioning | Rejected |
| Classic toolkit of small utilities | Easiest; crowded; reaches developers rather than clients | Rejected; the fix kit's generators ship as standalone tools instead |

Within the chosen approach: React Server Components with Suspense streaming and an explicit cache were chosen over a streamed progress API (less code, works without JavaScript) and over the framework's default function cache (in-memory on serverless, no way to peek without running the scan).

## 16. Decisions

Decided by the owner: the concept (fix kit, not scanner); the name; a public MIT-licensed repository; one pull request per milestone; the hire link.

Decided by the designer (open to correction): everything in sections 5–14, including the scoring formula, the scan trigger rule, the check list and weights, the snippet safety rules, the choice of `guarded-fetch` behind an interface, and the design direction.

## 17. Left to the implementation plans

Exact type shapes; word-count and shell thresholds; detection signal tables; the bot and source data; copy; component breakdown; test vectors. Thresholds and limits live in `lib/config.ts` and are tuned during calibration.

---

## Appendix A — Verified technical facts (2026-12-05)

Confidence: **[pkg]** read from the published npm package; **[doc]** primary documentation; **[search]** search summary of the cited page (re-verify in calibration).

**Next.js 16.5 [pkg — bundled docs under `node_modules/next/dist/docs/`; read them before writing framework code]**
- Scaffold: `pnpm dlx create-next-app@16.5.0 <dir> --ts --tailwind --eslint --app --no-src-dir --import-alias "@/*" --turbopack --cache-components --no-react-compiler --agents-md --no-agent-feedback --use-pnpm --disable-git --yes`. It pins `typescript ^5` (5.9.3), `@types/node ^20` (bump to `^22` for Vitest 5), `eslint ^10`, `eslint-config-next 16.5.0`, `tailwindcss 4.3.x`. It writes `cacheComponents: true, partialPrefetching: true`.
- The template's `app/layout.tsx` imports Geist from `next/font/google`; replace it with local fonts before the first build.
- ESLint tooling does not support TypeScript 7 (`typescript-eslint` peers `<6.1.0`). Stay on 5.9.3.
- `'use cache'` is an in-memory LRU by default and does not persist across serverless requests. Do not rely on it for the report cache.
- With Cache Components: segment exports `dynamic`, `revalidate`, `fetchCache`, `runtime` are unsupported (`maxDuration` works); `params`, `searchParams`, `cookies()`, `headers()` are async; uncached I/O outside `<Suspense>` is a build error; `Date.now()` / `Math.random()` need `await connection()` first; `generateMetadata` must not read `searchParams` (use static `metadata` on `/report`).
- Dynamic metadata is streamed into `<body>` for user agents not on the HTML-limited bots list, whose default omits GPTBot, OAI-SearchBot, ClaudeBot and PerplexityBot. Fix: `htmlLimitedBots`.
- `middleware.ts` is now `proxy.ts`. `next lint` is removed; `next build` does not lint. Turbopack is the default bundler. `import { ImageResponse } from 'next/og'`; OG fonts must be ttf/otf/woff.
- Add `serverExternalPackages: ['guarded-fetch', 'undici']`.

**MCP [pkg]** `mcp-handler@2.5.0` with `@modelcontextprotocol/server@^2`: `createMcpHandler((server) => { server.registerTool(name, { title, description, inputSchema: z.object({...}) }, async (args) => ({ content: [{ type: 'text', text }] })) }, { serverInfo })`, exported as `GET` and `POST`. The handler is a plain `(Request) => Promise<Response>`.

**AI SDK 7.1 [pkg — docs under `node_modules/ai/docs/`]** `streamText({ model, instructions, prompt, maxOutputTokens, abortSignal, onEnd })`; respond with `createTextStreamResponse({ stream: toTextStream({ stream: result.stream }) })`. A `'provider/model'` string routes through AI Gateway; auth is `AI_GATEWAY_API_KEY` or the host's OIDC token, so gate on an explicit flag. Tests: `MockLanguageModelV4` from `ai/test`. Client: `useCompletion` from `@ai-sdk/react`.

**SSRF guard [pkg]** `guarded-fetch@0.3.x`: public-only DNS validation, connect-time re-validation, per-hop redirect checks, decoded-body cap in `guardedFetchText`, own undici instance. Our wrapper adds the port policy, content-type allowlist, total budget, userinfo rejection and self-origin block. Fixtures need `createGuardedFetch({ trustedOrigins })`. Set `blockedEncodings: ['br']`. Spike it inside a Next route first; fall back to an in-house guard behind `SafeFetch` if it misbehaves.

**Tooling [pkg]** Shiki 4.6 (`codeToHtml` async, Liquid/PHP/JSON/TSX/HTML grammars, JavaScript regex engine); `@shopify/liquid-html-parser` (`toLiquidHtmlAST(src, { mode: 'strict' })`); `php-parser` 3.7; `robots-parser` 3.1 as a test oracle; Playwright must be pinned to 1.63.0 in the build sandbox (pre-installed Chromium rev 1243, `PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers`); `@base-ui/react` is the current unstyled-primitives package; `@fontsource-variable/*` ships woff2 only (use static `@fontsource/*` woff files for OG images).

**AI crawler tokens**
| Token | Operator | Class | Honours robots.txt | Source |
|---|---|---|---|---|
| GPTBot | OpenAI | training | yes | https://developers.openai.com/api/docs/bots [search] |
| OAI-SearchBot | OpenAI | search index | yes | same [search] |
| ChatGPT-User | OpenAI | user-triggered | "rules may not apply" | same [search] |
| ClaudeBot | Anthropic | training | yes | https://support.claude.com/en/articles/8896518 [doc] |
| Claude-SearchBot | Anthropic | search index | yes | same [doc] |
| Claude-User | Anthropic | user-triggered | yes | same [doc] |
| PerplexityBot | Perplexity | search index | yes | https://docs.perplexity.ai/guides/bots [search] |
| Perplexity-User | Perplexity | user-triggered | generally ignores | same [search] |
| Googlebot | Google | search index (feeds AI features) | yes | https://developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers [search] |
| Google-Extended | Google | control token (not a crawler) | n/a | same [search] |
| Google-Agent | Google | user-triggered | generally ignores | https://developers.google.com/crawling/docs/crawlers-fetchers/google-user-triggered-fetchers [search] |
| bingbot | Microsoft | search index (grounds Copilot) | yes | https://blogs.bing.com/webmaster/september-2023/Announcing-new-options-for-webmasters-to-control-usage-of-their-content-in-Bing-Chat [search] |
| Applebot | Apple | search | yes | https://support.apple.com/en-us/119829 [search] |
| Applebot-Extended | Apple | control token | n/a | same [search] |
| meta-externalagent | Meta | training and indexing | yes | https://developers.facebook.com/docs/sharing/webmasters/web-crawlers [search] |
| meta-webindexer | Meta | search index | yes | same [search] |
| meta-externalfetcher | Meta | user-triggered | may bypass | same [search] |
| Amazonbot | Amazon | may train | yes | https://developer.amazon.com/amazonbot [search] |
| Amzn-SearchBot | Amazon | search index | yes | same [search] |
| Amzn-User | Amazon | user-triggered | may not follow all | same [search] |
| DuckAssistBot | DuckDuckGo | live fetch for AI answers | yes | https://duckduckgo.com/duckduckgo-help-pages/results/duckassistbot [search] |
| MistralAI-User | Mistral | user-triggered | yes | https://docs.mistral.ai/robots [search] |
| MistralAI-Index | Mistral | search index | not stated | same [search] |
| CCBot | Common Crawl | open corpus (training use) | yes | https://commoncrawl.org/ccbot [search] |

Not included (no operator documentation found): Cohere, ByteDance, xAI tokens.

**Google [search]** Merchant listings require `name`, `image`, and a single `Offer` with `price` > 0 and `priceCurrency`; recommended: `availability`, `aggregateRating`, `review`, `brand`, `description`, `gtin*`/`mpn`/`sku`, `shippingDetails`, `hasMerchantReturnPolicy`; variants use `ProductGroup` + `hasVariant` (https://developers.google.com/search/docs/appearance/structured-data/merchant-listing). AI features: pages must be indexed and snippet-eligible; no special schema or AI files; structured data should match visible text (https://developers.google.com/search/docs/appearance/ai-features).

**Shopify [doc — shopify.dev]**
- `/agents.md` is the canonical agent-discovery file; `/llms.txt` and `/llms-full.txt` mirror it by default; override with `templates/agents.md.liquid` (restricted Liquid context: only `request` and `agents`). `agents` properties: `store_name`, `store_url`, `ucp_discovery_url`, `mcp_endpoint_url`, `ucp_versions`, `currency`, `sitemap_url`.
- UCP business profile at `/.well-known/ucp`: a `ucp` object with `version` (storefronts advertise `2026-08-25`), `services`, `capabilities`, `payment_handlers`. Keep the schema lenient.
- `{{ product | structured_data }}` emits `Product` (no variants) or `ProductGroup`; the documented output has brand, category, description, image, name, url and offers (availability, price, priceCurrency, url) — no rating, shipping or returns.
- Review metafields: `product.metafields.reviews.rating.value.rating`, `.value.scale_max`, `product.metafields.reviews.rating_count.value`.
- `/products/{handle}.js` is the documented, unauthenticated Ajax API; variants include `barcode` and `sku`; prices are integer subunits.
- `templates/robots.txt.liquid` replaces the generated file; iterate `robots.default_groups`; Shopify warns the rendered output may not match the generated default exactly. The default disallows `/policies/` (it is the documented example of removing a default rule).
- `window.Shopify` (`shop`, `locale`, `currency`, `routes.root`) is set by `content_for_header`.

**Webflow** Native page-level schema-markup (JSON-LD) setting and head/footer custom code [doc]; native `llms.txt` upload under Site settings → SEO (static, under 100 KB, not on the staging domain) [search]; robots.txt under Site settings → SEO [search].

**WordPress / WooCommerce [search]** `apply_filters('robots_txt', $output, $public)`; a physical robots.txt bypasses it. `woocommerce_structured_data_product` receives `($markup, $product)`; SEO plugins may replace WooCommerce's schema. Yoast and Rank Math can generate `llms.txt`.

**Cloudflare [search]** Content Signals: `Content-Signal: search=yes, ai-input=yes, ai-train=no` inside a `User-agent` group. Markdown for Agents: opt-in, triggered by `Accept: text/markdown`, responses carry `x-markdown-tokens`.

**GitHub [search]** A GitHub App cannot push files under `.github/workflows/` without the `workflows` permission. Fallback: keep the workflow under `docs/ci/` with a move instruction.

## Appendix B — Unverified items (resolve in calibration)

Field shapes of Shopify's `/products.json` and `/products/{handle}.json`, and whether they can be disabled · whether `structured_data` emits `sku`/`gtin` when populated · `Shopify.theme` fields and Shopify response headers (treat as soft detection signals) · the current default Shopify robots.txt text · the exact UCP profile JSON · Webflow CMS field binding in custom code and Webflow detection markers · WordPress and WooCommerce detection markers · the `woocommerce_structured_data_product` signature · Cloudflare managed-robots marker text · bot-challenge markers · v2 MCP client class names · `@axe-core/playwright` API details · `guarded-fetch` behaviour inside the Next bundle and on the host's DNS · every row tagged [search] above · whether the chosen host's free plan permits a tool with a hire link.

## Appendix C — Sources

- Ahrefs, schema markup and AI citations: https://ahrefs.com/blog/schema-ai-citations/
- Ahrefs, llms.txt log study: https://ahrefs.com/blog/llmstxt-study/
- searchVIU, test of whether AI assistants read prices that exist only in JSON-LD (cited by the Ahrefs schema study; search-level): https://www.searchviu.com/en/?p=8563
- SE Ranking, llms.txt study: https://seranking.com/blog/llms-txt/
- Google Search Central, AI features and your website: https://developers.google.com/search/docs/appearance/ai-features
- Google Search Central, merchant listing structured data: https://developers.google.com/search/docs/appearance/structured-data/merchant-listing
- Vercel, the rise of the AI crawler: https://vercel.com/blog/the-rise-of-the-ai-crawler
- Shopify, agents.md.liquid: https://shopify.dev/docs/storefronts/themes/architecture/templates/agents-md-liquid
- Shopify, agent profiles and UCP: https://shopify.dev/docs/agents/profiles
- Shopify, structured_data filter: https://shopify.dev/docs/api/liquid/filters/structured_data
- Shopify, customize robots.txt: https://shopify.dev/docs/storefronts/themes/seo/robots-txt
- Shopify, Ajax product API: https://shopify.dev/docs/api/ajax/reference/product
- Shopify, standard metafield definitions: https://shopify.dev/docs/apps/build/metafields/list-of-standard-definitions
- Shopify, agentic commerce readiness scanner: https://commerce-readiness.shopify.io/
- Cloudflare, agent readiness: https://blog.cloudflare.com/agent-readiness/
- Cloudflare, Content Signals: https://blog.cloudflare.com/content-signals-policy/
- Cloudflare, Markdown for Agents: https://developers.cloudflare.com/fundamentals/reference/markdown-for-agents/
- Webflow, introducing llms.txt (search-level): https://webflow.com/updates/introducing-llmstxt
- WordPress Developer Resources, robots_txt hook (search-level): https://developer.wordpress.org/reference/hooks/robots_txt/
- Anthropic crawlers: https://support.claude.com/en/articles/8896518
- OpenAI crawlers: https://developers.openai.com/api/docs/bots
- RFC 9309, Robots Exclusion Protocol: https://www.rfc-editor.org/rfc/rfc9309
- AgencyAnalytics 2026 agency benchmarks: https://agencyanalytics.com/blog/agency-benchmarks-2026-ai-search
