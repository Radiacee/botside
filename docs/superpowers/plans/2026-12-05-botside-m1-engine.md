# Botside M1 — Foundation + Audit Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A tested, deterministic audit engine behind `POST /api/audit`: given a URL it safely fetches the site, detects the platform, runs 18 evidence-rated checks, scores them and returns an `AuditReport`.

**Architecture:** Pure library code in `lib/` (no Next.js imports) built on frozen contracts in `lib/types.ts`. The only code that touches the network is `lib/fetch/`. Checks are pure, synchronous functions over a `Snapshot`. A thin Next.js route handler exposes the engine. Tests run against local fixture sites that are mapped to fictional `https://*.example` origins, so the engine always sees HTTPS URLs.

**Tech Stack:** Next.js 16.5 (App Router, Cache Components, Turbopack) · React 19.3 · TypeScript 5.9.3 · Tailwind CSS 4 · pnpm 10 · Node 22 · zod 4 · cheerio · guarded-fetch · ipaddr.js · @vercel/functions · Vitest 5 · Playwright 1.63.0 · robots-parser (test oracle only)

**Spec:** `docs/superpowers/specs/2026-12-05-botside-design.md` — read sections 6–12 and Appendix A before starting any task.

## Global Constraints

- Node 22.x, pnpm. `typescript` is pinned to exactly `5.9.3`. `@playwright/test` is pinned to exactly `1.63.0`. Never run `playwright install` in the build sandbox (`PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers` is preset).
- No network except `registry.npmjs.org`. Tests never contact real hosts; they use the fixture server. `pnpm build` must succeed offline (no `next/font/google`).
- `lib/` imports nothing from `next/*`. Only files under `lib/fetch/` may call `fetch`, `undici` or `dns`.
- Before writing Next.js code, read the relevant page under `node_modules/next/dist/docs/`. Next 16.5 traps: Cache Components is on; `params`, `searchParams`, `headers()` are async; segment config exports other than `maxDuration` are unsupported; `middleware.ts` is `proxy.ts`; `next lint` is gone (run `eslint .`).
- A field that could not be read is `unknown`, never "missing". Checks never throw; they return a status.
- Tests assert per-check statuses. Only `lib/audit/score.test.ts` asserts score numbers.
- Fixture brands are fictional and use `.example` hostnames. No real brand, client or person names anywhere in the repo.
- No `dangerouslySetInnerHTML`. Scanned content is never rendered as HTML.
- The only user agent Botside sends is `botUserAgent()`. Never imitate another crawler.
- Leaf tasks (3–9, 11, 12) do not edit `package.json`, `lib/ids.ts`, `lib/types.ts`, `lib/config.ts` or `lib/audit/registry.ts`. If one of them needs changing, stop and report it.
- Conventional commit messages. Implementers commit their own work and never push.
- Unit tests sit beside the code as `*.test.ts`. Run one file with `pnpm test <path>`.
- Platform facts verified against documentation are in the spec's Appendix A. Items in Appendix B are unverified: treat them as soft signals and keep them easy to change.

## Review Focus

1. **Non-UTF-8 pages** (charset `windows-1252` or `Shift_JIS` declared in the header or a `<meta charset>`): text must decode correctly, not as mojibake. → Task 3.
2. **Locale redirects** (`/` → `/en-us/`): robots rules, canonical comparison and page-type detection must use the final URL, and a final URL that robots.txt disallows must not be read. → Task 10.
3. **Several Product nodes on one page** (related products): the main product is the node whose `url` or `@id` matches the page URL, else the first. → Task 5.
4. **Non-US price formats** (`1.299,00 €`, `₱1,299.00`, `18 EUR`) count as a visible price. → Task 11.
5. **Two identical scans at once**: one audit runs and both callers get the same result. → Task 13.

## File Structure

```
app/                      layout.tsx  page.tsx  globals.css  fonts/  api/audit/route.ts
lib/ids.ts                ID unions (checks, fixes, fetches, platforms, groups, sources)
lib/types.ts              every shared contract
lib/config.ts             limits, thresholds, weights, rate limits
lib/site.ts               siteUrl(), botUserAgent()
lib/fetch/                url-policy.ts  safe-fetch.ts  read-body.ts  budget.ts
lib/parse/                robots.ts  html.ts  jsonld.ts  sitemap.ts  llms.ts  ucp.ts
lib/detect/               platform.ts  site-type.ts  widgets.ts  challenge.ts
lib/data/                 ai-bots.ts  sources.ts  platform-managed.ts
lib/audit/                collect.ts  facts.ts  registry.ts  score.ts  run-audit.ts  checks/<group>-<name>.ts
lib/report/               build-report.ts
lib/cache/                report-cache.ts
lib/http/                 rate-limit.ts  problem.ts
lib/server/               runtime.ts
fixtures/                 manifest.ts  server.ts  cli.ts  sites/<slug>/{site.ts,public/**}
test/helpers/             snapshot.ts  fixture-fetch.ts
test/e2e/                 smoke.spec.ts  api-audit.spec.ts
docs/decisions.md         rulings made during implementation
```

## Fixture sites (referenced by Tasks 2, 8, 10, 13)

Each site is served on `http://127.0.0.1:<port>` and mapped to a fictional public origin. The engine only ever sees the public origin.

| Slug | Port | Public origin | Audited URL path | Design intent |
|---|---|---|---|---|
| `tidewater` | 4101 | `https://tidewater.example` | `/` | Shopify store home. Default-style robots.txt (blocks `/policies/`, lists the sitemap). Sitemap index with `lastmod`. `/agents.md` and `/llms.txt` (same content). `/.well-known/ucp` (version `2026-08-25`). `/products.json` (12 products with deliberate gaps) and `/products/<handle>.js` for 3 of them. Product page `/products/ethiopia-guji-250g`: one `h1`, visible price and "Add to cart", 40+ word description, `ProductGroup` JSON-LD with `hasVariant` offers and `sku` but no rating, shipping or return data. Footer links to `/policies/shipping-policy` and `/policies/refund-policy`. No review widget. Home has no Organization JSON-LD. |
| `lumen` | 4102 | `https://lumen-candle.example` | `/products/amber-glow-candle` | Shopify product page with a browser-only review widget (loader script + empty container, no rating text, no rating in JSON-LD). Price exists only in JSON-LD (the visible price element is empty). Two `h1` elements. robots.txt keeps the default-style `*` group (blocks `/policies/`), lists a sitemap, and adds groups that block `GPTBot`, `ClaudeBot` and `PerplexityBot`. Sitemap present. UCP profile, `/agents.md` and `/llms.txt` present. |
| `northlight` | 4103 | `https://northlight-studio.example` | `/` | Webflow business site. 300+ words of server-rendered text. No JSON-LD. `og:image` missing. Permissive robots.txt with sitemap. No `llms.txt` (404). No link to `/cart` or `/products/`. |
| `fernhill` | 4104 | `https://fernhill-botanics.example` | `/product/monstera-deliciosa/` | WordPress + WooCommerce product. `Product` JSON-LD with a single `Offer` (price, currency, availability), `sku`, `brand`, `description`, `aggregateRating`; no shipping or return data. Server-rendered reviews ("4.8 out of 5", "23 reviews") and no review-widget loader. Yoast-style head. Permissive robots.txt listing `wp-sitemap.xml` (a sitemap index). Policy link `/shipping-returns/` (allowed). No UCP (404). |
| `loopcart` | 4105 | `https://loopcart-app.example` | `/` | Vite single-page-app shell: `<div id="root"></div>`, a noscript message, a `<title>` only. No robots.txt, no sitemap (404). |
| `guarded` | 4106 | `https://guarded-shop.example` | `/` | Every path except `/robots.txt` answers 403 with a bot-challenge page (challenge header + "Just a moment..." title). robots.txt is a normal 200. |
| `staging` | 4107 | `https://staging-brightside.example` | `/` | Healthy business home page, but `<meta name="robots" content="noindex, nofollow">` and `X-Robots-Tag: noindex`. Sitemap present. |
| `closed` | 4108 | `https://closed-door.example` | `/` | robots.txt is `User-agent: *` / `Disallow: /`. |
| `brightside` | 4109 | `https://brightside-ceramics.example` | `/products/speckled-mug` | The "perfect" store on a generic stack. Everything passes: permissive robots.txt with a `Content-Signal` line and sitemap; complete `Product` JSON-LD (single `Offer`, `gtin13`, `brand`, rating, shipping, returns); visible price, availability, description and rating text; a review-widget loader **with** server-rendered rating text; policies at `/pages/shipping` and `/pages/returns`; `llms.txt`; UCP profile; answers `Accept: text/markdown` with `text/markdown`. |
| `streamed` | 4110 | `https://streamed-meta.example` | `/` | Next.js App Router page whose `<title>`, description and Open Graph tags are inside `<body>` (streamed metadata), not `<head>`. Next.js markers present. Otherwise a healthy business home page with no store signals; permissive robots.txt; sitemap present. |
| `flaky` | 4111 | `https://flaky-robots.example` | `/` | `/robots.txt` answers 503. The page itself is healthy. |
| `catchall` | 4112 | `https://catchall-spa.example` | `/` | Every path, including `/robots.txt`, `/llms.txt`, `/sitemap.xml` and `/.well-known/ucp`, returns the same 200 HTML page with real content. |
| `hostile` | 4113 | `https://hostile.example` | `/products/x` | Title, `h1`, product name and a JSON-LD name all contain `</script><script>alert(1)</script>{{ 7*7 }}{% raw %}<?php echo 1; ?>"';--`. One JSON-LD block is broken by the raw `</script>`; a second block is valid with the string escaped. |
| `behaviors` | 4114 | `https://behaviors.example` | (various) | `/ok` 200 HTML; `/redirect-loop` → itself; `/redirect-chain-3` → 3 hops → `/ok`; `/redirect-private` → `http://169.254.169.254/latest/meta-data`; `/go` → `/blocked/page` where robots.txt has `Disallow: /blocked/`; `/slow-body` sends headers then stalls 30 s; `/big` 5 MB of text; `/gzip-bomb` 30 KB gzip expanding to 3 MB; `/png` returns `image/png`; `/latin1` windows-1252 body containing `café` with the charset in the header; `/sjis` Shift_JIS body declared by `<meta charset>`. |

## Platform signals (referenced by Tasks 7 and 8)

Signals are soft (Appendix B). Two or more distinct signals → `high` confidence; one → `medium`; none → platform `html`, `low`.

| Platform | Signals |
|---|---|
| Shopify | header `powered-by: Shopify`; header `x-shopid`; HTML contains `cdn.shopify.com` or `/cdn/shop/`; inline `window.Shopify` or `Shopify.theme`; class or id containing `shopify-section`. Theme = `schema_name` (else `name`) from the `Shopify.theme = {…}` object. |
| Webflow | `data-wf-site` on `<html>`; `data-wf-page` on `<html>`; generator meta containing `Webflow`; asset URL containing `website-files.com`. |
| WordPress | generator meta containing `WordPress`; HTML contains `/wp-content/` or `/wp-includes/`; `<link rel="https://api.w.org/">`. WooCommerce: body class `woocommerce` or generator meta containing `WooCommerce`. SEO plugin: HTML comment containing `Yoast SEO` → `yoast`; containing `Rank Math` → `rankmath`. |
| Next.js | header `x-powered-by: Next.js`; HTML contains `/_next/static/`; contains `__NEXT_DATA__` or `self.__next_f`. |

Ties on signal count resolve in this order: shopify, wordpress, webflow, nextjs.

Review-widget loaders (vendor → signal): Judge.me → `cdn.judge.me` or class prefix `jdgm-`; Yotpo → `staticw2.yotpo.com` or class `yotpo`; Loox → `loox.io`; Stamped → `stamped.io`; Okendo → `okendo.io` or class prefix `oke-`; Trustpilot → `widget.trustpilot.com` or class `trustpilot-widget`; Shopify Product Reviews → `shopify-product-reviews` or class prefix `spr-`.

Bot-challenge signals: header `cf-mitigated: challenge`; status 403 or 503 with title `Just a moment...` or `Attention Required!`; body contains `/cdn-cgi/challenge-platform/`, `captcha-delivery.com`, `px-captcha` or `_Incapsula_Resource`; status 429.

---

### Task 1: Scaffold and toolchain

**Files:**
- Create: `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `next.config.ts`, `tsconfig.json`, `eslint.config.mjs`, `postcss.config.mjs`, `.prettierrc.json`, `.gitignore` (the scaffold's, plus `.superpowers/`, `test-results/`, `playwright-report/`), `AGENTS.md`, `vitest.config.mts`, `playwright.config.ts`, `app/layout.tsx`, `app/page.tsx`, `app/globals.css`, `app/fonts/*` (two woff2 files + their OFL licence texts), `test/e2e/smoke.spec.ts`, `.github/workflows/ci.yml`, `docs/decisions.md`
- Keep untouched: `README.md`, `LICENSE`, `docs/superpowers/**`

**Interfaces:**
- Produces: scripts `dev`, `build`, `start`, `lint` (`eslint .`), `typecheck` (`tsc --noEmit`), `test` (`vitest run`), `test:e2e` (`playwright test`), `fixtures` (`tsx fixtures/cli.ts`), `format` (`prettier --write .`), `check` (`pnpm lint && pnpm typecheck && pnpm test`). The Next server used by e2e listens on port `3100`. CSS variables `--font-sans` and `--font-mono`.

- [ ] **Step 1: Scaffold into a temporary directory and copy in.** The repo root is not empty, so run the scaffold elsewhere and copy every generated file except `.git` and `README.md` into the repo root:

```bash
pnpm dlx create-next-app@16.5.0 "$TMPDIR/botside-scaffold" --ts --tailwind --eslint --app --no-src-dir \
  --import-alias "@/*" --turbopack --cache-components --no-react-compiler --agents-md \
  --no-agent-feedback --use-pnpm --disable-git --yes
```

- [ ] **Step 2: Pin and extend `package.json`.** `"name": "botside"`, `"private": true`, `"engines": { "node": "22.x" }`, `"packageManager": "pnpm@10.28.0"`. Set `typescript` to exactly `5.9.3` and `@types/node` to `^22`. Add dependencies `zod`, `cheerio`, `guarded-fetch`, `ipaddr.js`, `@vercel/functions`. Add devDependencies `vitest`, `vite-tsconfig-paths`, `tsx`, `prettier`, `robots-parser`, and `@playwright/test` at exactly `1.63.0`. Add the scripts listed above. Run `pnpm install`.

- [ ] **Step 3: Local fonts.** Obtain `@fontsource-variable/bricolage-grotesque` and `@fontsource-variable/jetbrains-mono` with `npm pack` in a temporary directory, copy the latin variable `woff2` file of each plus its licence text into `app/fonts/`, and load both in `app/layout.tsx` with `next/font/local` exposing `--font-sans` and `--font-mono`. Remove every `next/font/google` import. `<html lang="en">`. `metadata.title` is `Botside`.

- [ ] **Step 4: `next.config.ts`.** Keep `cacheComponents: true` and `partialPrefetching: true`. Add `serverExternalPackages: ['guarded-fetch', 'undici']`. Add `headers()` rules: for every path `Referrer-Policy: strict-origin-when-cross-origin`, `X-Content-Type-Options: nosniff`, and (only when `NODE_ENV === 'production'`) `Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`; for `/report` and `/api/:path*` also `X-Robots-Tag: noindex`.

- [ ] **Step 5: Placeholder page.** `app/page.tsx` renders `<main><h1>Botside</h1><p>See your site from the bot side.</p></main>`.

- [ ] **Step 6: Test runners.** `vitest.config.mts`: `vite-tsconfig-paths` plugin, `environment: 'node'`, `include: ['lib/**/*.test.ts', 'fixtures/**/*.test.ts', 'test/helpers/**/*.test.ts']`, `passWithNoTests: true`. `playwright.config.ts`: `testDir: 'test/e2e'`, Chromium only, `baseURL: 'http://127.0.0.1:3100'`, `webServer: [{ command: 'pnpm start --port 3100', url: 'http://127.0.0.1:3100', reuseExistingServer: !process.env.CI, env: { BOTSIDE_SITE_URL: 'http://127.0.0.1:3100' } }]`. The `test:e2e` script is `pnpm build && playwright test`.

- [ ] **Step 7: Write the smoke test** `test/e2e/smoke.spec.ts`:

```ts
import { expect, test } from '@playwright/test';

test('home renders and sends security headers', async ({ page }) => {
  const res = await page.goto('/');
  expect(res?.status()).toBe(200);
  await expect(page.locator('h1')).toHaveText('Botside');
  const h = res!.headers();
  expect(h['x-content-type-options']).toBe('nosniff');
  expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(h['content-security-policy']).toContain("img-src 'self' data:");
});
```

- [ ] **Step 8: CI workflow** `.github/workflows/ci.yml`: on push and pull_request; Node 22; pnpm; `pnpm install --frozen-lockfile`; `pnpm lint`; `pnpm typecheck`; `pnpm test`; `pnpm exec playwright install --with-deps chromium`; `pnpm test:e2e`.

- [ ] **Step 9: Start `docs/decisions.md`** with a heading and one line per ruling made in this task (for example the exact scaffold-pinned versions).

- [ ] **Step 10: Verify.** Run `pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e`. Expected: all pass; the build makes no network request.

- [ ] **Step 11: Commit** `chore: scaffold Next.js 16.5 app with pinned toolchain`.

---

### Task 2: Contracts, IDs, config, check stubs, test helpers and fixture server

**Files:**
- Create: `lib/ids.ts`, `lib/types.ts`, `lib/config.ts`, `lib/site.ts`, `lib/parse/sniff.ts`, `lib/audit/context.ts`, `lib/audit/registry.ts`, `lib/audit/checks/*.ts` (18 files), `fixtures/manifest.ts`, `fixtures/server.ts`, `fixtures/cli.ts`, `fixtures/sites/selftest/{site.ts,public/index.html,public/robots.txt}`, `test/helpers/snapshot.ts`
- Modify: `playwright.config.ts` (add the fixture server as a second `webServer`, and pass `BOTSIDE_FIXTURE_ORIGINS` to the Next server)
- Test: `lib/audit/registry.test.ts`, `lib/audit/context.test.ts`, `lib/site.test.ts`, `lib/parse/sniff.test.ts`, `fixtures/server.test.ts`

**Interfaces:**
- Produces: everything below, verbatim. Later tasks fill in the check bodies and add their own modules; they must not change these contracts.

- [ ] **Step 1: Write `lib/ids.ts`.**

```ts
export const PLATFORMS = ['shopify', 'wordpress', 'webflow', 'nextjs', 'html'] as const;
export type Platform = (typeof PLATFORMS)[number];

export const GROUPS = ['reach', 'read', 'google', 'agents'] as const;
export type Group = (typeof GROUPS)[number];

export const CHECK_IDS = [
  'reach.fetch', 'reach.robots-ai', 'reach.indexability', 'reach.sitemap', 'reach.redirects-canonical', 'reach.content-signals',
  'read.raw-text', 'read.key-facts', 'read.reviews-visible', 'read.metadata-in-head', 'read.semantic-html',
  'google.jsonld-valid', 'google.product-listing', 'google.product-recommended', 'google.organization',
  'agents.ucp-profile', 'agents.discovery-files', 'agents.markdown-negotiation',
] as const;
export type CheckId = (typeof CHECK_IDS)[number];

export const FIX_IDS = [
  'robots-ai-rules', 'robots-unblock-policies', 'product-jsonld', 'organization-jsonld', 'meta-open-graph',
  'reviews-server-rendered', 'next-metadata-in-head', 'agents-files', 'noindex-removal', 'sitemap',
  'app-shell-ssr', 'bot-challenge', 'content-signals', 'semantic-html',
] as const;
export type FixId = (typeof FIX_IDS)[number];

export const FETCH_IDS = ['robots', 'page', 'sitemap', 'llms', 'agentsMd', 'ucp', 'markdown', 'productsJson', 'productPage'] as const;
export type FetchId = (typeof FETCH_IDS)[number];

export const SOURCE_IDS = [
  'ahrefs-schema-study', 'ahrefs-llms-study', 'seranking-llms-study', 'searchviu-jsonld-test', 'vercel-ai-crawler',
  'google-ai-features', 'google-merchant-listing', 'rfc9309', 'sitemaps-protocol', 'next-html-limited-bots',
  'shopify-agents-md', 'shopify-ucp-profiles', 'shopify-structured-data', 'shopify-robots', 'shopify-ajax-product',
  'shopify-metafields', 'shopify-readiness-scanner', 'cloudflare-content-signals', 'cloudflare-markdown-agents',
  'cloudflare-agent-readiness', 'webflow-llms-txt', 'wordpress-robots-filter', 'agencyanalytics-benchmarks',
  'openai-bots', 'anthropic-bots', 'perplexity-bots', 'google-crawlers', 'google-user-fetchers', 'bing-ai-controls',
  'apple-bots', 'meta-bots', 'amazon-bots', 'duckduckgo-bots', 'mistral-bots', 'commoncrawl-bot',
] as const;
export type SourceId = (typeof SOURCE_IDS)[number];
```

- [ ] **Step 2: Write `lib/types.ts`.**

```ts
import type { CheckId, FetchId, FixId, Group, Platform, SourceId } from './ids';

/* shared */
export type Status = 'pass' | 'warn' | 'fail' | 'info' | 'na' | 'unknown';
export type Weight = 'critical' | 'high' | 'medium' | 'low' | 'none';
export type EvidenceLevel = 'required' | 'strong' | 'emerging' | 'unproven';
export interface EvidenceRating { level: EvidenceLevel; scope: string; sourceIds: SourceId[] }

/* fetch */
export type FetchErrorCode =
  | 'invalid-url' | 'blocked-url' | 'self-scan' | 'dns' | 'blocked-address' | 'timeout' | 'too-many-redirects'
  | 'tls' | 'network' | 'bad-content-type' | 'budget-exceeded' | 'robots-disallowed';
export interface FetchOk {
  ok: true; finalUrl: string; status: number; headers: Record<string, string>; // header names lower-cased
  body: string; bytes: number; truncated: boolean; redirects: string[]; ms: number;
}
export interface FetchFail { ok: false; code: FetchErrorCode; status?: number; ms: number }
export type FetchResult = FetchOk | FetchFail; // FetchOk covers every HTTP status; FetchFail is transport or policy
export interface SafeFetchOptions { accept?: string; maxBytes?: number; timeoutMs?: number; signal?: AbortSignal }
export type SafeFetch = (url: string, options?: SafeFetchOptions) => Promise<FetchResult>; // never throws
export interface FetchRecord { id: FetchId; url: string; result: FetchResult }

/* robots */
export interface RobotsRule { type: 'allow' | 'disallow'; path: string }
export interface RobotsGroup { userAgents: string[]; rules: RobotsRule[]; contentSignals: Record<string, string> }
export interface RobotsFile { groups: RobotsGroup[]; sitemaps: string[] }
export type RobotsState = 'ok' | 'absent' | 'unreachable';
export interface RobotsVerdict { allowed: boolean; group: string | null; rule: string | null }

/* page */
export interface PageFacts {
  title: string | null;
  metaDescription: string | null;
  og: Record<string, string>;            // 'og:title' → value, first occurrence
  metaInBody: string[];                  // 'title' | 'description' | 'og:…' found in <body> but not in <head>
  canonical: string | null;              // absolute
  lang: string | null;
  robotsDirectives: string[];            // lower-cased, from <meta name="robots|googlebot|bingbot">
  generator: string | null;
  htmlAttrs: Record<string, string>;
  bodyClasses: string[];
  h1: string[];
  headingCount: number;
  landmarks: { main: number; nav: number; header: number; footer: number };
  images: { total: number; withAlt: number };
  formControls: { total: number; labelled: number };
  links: { href: string; text: string }[]; // absolute, at most 500
  scripts: string[];                       // absolute src URLs, at most 200
  visibleText: string;
  wordCount: number;
  noscriptText: string;
  appShell: { detected: boolean; root: string | null };
}
export interface JsonLdBlock { index: number; ok: boolean; error: string | null; types: string[] }
export interface JsonLdNode { types: string[]; data: Record<string, unknown> }
export interface StructuredData { blocks: JsonLdBlock[]; nodes: JsonLdNode[]; microdataTypes: string[] }
export interface OfferFacts {
  type: 'Offer' | 'AggregateOffer'; price: number | null; priceCurrency: string | null;
  availability: string | null; hasShippingDetails: boolean; hasReturnPolicy: boolean;
}
export interface ProductFacts {
  nodeType: 'Product' | 'ProductGroup';
  name: string | null; images: string[]; description: string | null; brand: string | null;
  sku: string | null; gtin: string | null; mpn: string | null;
  offers: OfferFacts[];
  rating: { value: number | null; count: number | null } | null;
  reviewCount: number;
}
export interface SitemapFacts { kind: 'urlset' | 'index' | 'invalid'; urlCount: number; childCount: number; hasLastmod: boolean }
export interface TextFileFacts { state: 'present' | 'absent' | 'unknown'; hasTitle: boolean; linkCount: number; bytes: number }
export interface UcpFacts { state: 'present' | 'absent' | 'unknown'; valid: boolean; version: string | null; capabilities: string[]; transports: string[] }
export interface MarkdownProbe { state: 'supported' | 'unsupported' | 'unknown'; contentType: string | null }

/* detection */
export interface PlatformDetection {
  platform: Platform; confidence: 'high' | 'medium' | 'low'; signals: string[];
  theme: string | null; ecommerce: boolean; woocommerce: boolean; seoPlugin: 'yoast' | 'rankmath' | null;
}
export type SiteType = 'store' | 'site';
export type PageType = 'product' | 'home' | 'other';
export interface WidgetDetection { reviewLoaders: { vendor: string; signal: string }[] }
export interface ChallengeDetection { challenged: boolean; vendor: string | null; signal: string | null }

/* snapshot */
export interface PageSnapshot {
  url: string; result: FetchResult;
  html: string | null;                  // in memory only, never cached
  facts: PageFacts | null; structured: StructuredData | null; product: ProductFacts | null;
  challenge: ChallengeDetection;
}
export interface AuditInput { raw: string; url: string; origin: string; host: string; pathAndQuery: string }
export interface Snapshot {
  input: AuditInput;
  fetchedAt: string;                    // ISO 8601
  records: Partial<Record<FetchId, FetchRecord>>;
  robots: { state: RobotsState; file: RobotsFile | null };
  page: PageSnapshot;
  productPage: PageSnapshot | null;     // sampled product page when the input is not one
  sitemap: SitemapFacts | null;         // null = could not be determined
  llms: TextFileFacts; agentsMd: TextFileFacts | null; // agentsMd is null off Shopify
  ucp: UcpFacts; markdown: MarkdownProbe;
  detection: PlatformDetection; siteType: SiteType; pageType: PageType;
  widgets: WidgetDetection;
  requestCount: number; budgetExhausted: boolean;
}
export interface CollectionPlan { tasks: Record<FetchId, Promise<FetchRecord | null>>; snapshot: Promise<Snapshot> }

/* checks */
export interface Detail { label: string; value: string; status?: Status }
export interface CheckOutcome {
  status: Status; summary: string; details?: Detail[];
  page?: 'input' | 'sample-product' | 'site';
  handledByPlatform?: boolean;
  fixIds?: FixId[];                     // the applicable subset of the definition's fixIds
  data?: Record<string, unknown>;       // JSON-serialisable extras for the report and fix context
}
export interface CheckDefinition {
  id: CheckId; group: Group; title: string; evidence: EvidenceRating; weight: Weight; fixIds: FixId[];
  run(s: Snapshot): CheckOutcome;       // pure and synchronous; never throws
}
export interface CheckResult extends CheckOutcome { id: CheckId; group: Group; title: string; evidence: EvidenceRating; weight: Weight }

/* score */
export interface ScoreResult {
  version: 1; assessable: boolean; score: number | null; capped: boolean; reason: string | null;
  groups: { reach: number | null; read: number | null };
  assessed: number; total: number;
}

/* fixes (generators arrive in M2) */
export interface Snippet {
  kind: 'code' | 'instructions'; lang: 'liquid' | 'php' | 'json' | 'html' | 'tsx' | 'txt' | 'md';
  filename?: string; code: string; caveats: string[];
}
export interface Fix { id: FixId; title: string; effort: 'minutes' | 'hour' | 'half-day'; role: 'owner' | 'developer' | 'content'; why: string; snippets: Partial<Record<Platform, Snippet>> }
export interface FixContext {
  platform: Platform; origin: string; host: string; siteName: string | null; theme: string | null;
  siteType: SiteType; pageType: PageType; woocommerce: boolean; seoPlugin: 'yoast' | 'rankmath' | null;
  sitemapUrl: string | null;
  robots: { hasFile: boolean; blockedSearch: string[]; blockedUser: string[]; blockedTraining: string[]; policiesBlocked: boolean };
  indexability: { metaNoindex: boolean; headerNoindex: boolean };
  product: { missingRequired: string[]; missingRecommended: string[] } | null;
  metadata: { missing: string[]; inBodyOnly: string[] };
  reviews: { vendors: string[] };
  appShell: boolean; challengeVendor: string | null;
}
export interface FixGenerator { id: FixId; generate(ctx: FixContext): Fix }

/* report */
export type FactState = 'found' | 'jsonld-only' | 'missing' | 'unknown';
export interface BotView { excerpt: string; truncated: boolean; wordCount: number; htmlBytes: number; facts: { label: string; state: FactState }[] }
export interface FetchSummary { id: FetchId; url: string; status: number | null; code: FetchErrorCode | null; ms: number; bytes: number | null }
export interface AuditReport {
  reportVersion: 1;
  url: string; origin: string; host: string; fetchedAt: string; region: string | null;
  detection: PlatformDetection; siteType: SiteType; pageType: PageType; samplePage: string | null;
  score: ScoreResult; checks: CheckResult[]; botView: BotView; fetches: FetchSummary[]; fixContext: FixContext;
}
export type AuditErrorCode = 'invalid-url' | 'blocked-url' | 'self-scan' | 'internal';
export type AuditResult = { ok: true; report: AuditReport } | { ok: false; error: { code: AuditErrorCode; message: string } };
```

- [ ] **Step 3: Write `lib/config.ts`.**

```ts
export const LIMITS = {
  maxRequests: 10, requestTimeoutMs: 8_000, totalBudgetMs: 25_000, maxRedirects: 5, fetchConcurrency: 4,
  maxHtmlBytes: 2 * 1024 * 1024, maxAuxBytes: 512 * 1024, maxUrlLength: 2_048, botViewMaxChars: 8_000,
} as const;
export const THRESHOLDS = {
  shellMaxWords: 25, thinTextWords: 150, maxRedirectsOk: 2, altCoverageMin: 0.8, labelCoverageMin: 0.8,
  coverageFloor: 0.6, criticalCap: 49,
} as const;
export const WEIGHT_VALUES = { critical: 8, high: 5, medium: 3, low: 1, none: 0 } as const;
export const STATUS_VALUES = { pass: 1, warn: 0.5, fail: 0 } as const;
export const RATE = { perIpScans: 10, perHostScans: 6, windowMs: 600_000, concurrency: 4, rescanCooldownMs: 60_000 } as const;
export const CACHE = { reportTtlSeconds: 86_400, keyPrefix: 'report:v1:', maxMemoryEntries: 200 } as const;
export const TRACKING_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid', 'msclkid'] as const;
```

- [ ] **Step 4: Write `lib/site.ts` and its test.** `siteUrl(env = process.env): string` returns `BOTSIDE_SITE_URL` without a trailing slash, else `https://` + `VERCEL_PROJECT_PRODUCTION_URL`, else `http://localhost:3000`. `botUserAgent(site = siteUrl()): string` returns exactly `` `Mozilla/5.0 (compatible; BotsideBot/1.0; +${site}/bot)` ``. `BOT_TOKEN = 'BotsideBot'`.

```ts
expect(botUserAgent('https://botside.example')).toBe('Mozilla/5.0 (compatible; BotsideBot/1.0; +https://botside.example/bot)');
expect(siteUrl({ BOTSIDE_SITE_URL: 'https://b.example/' })).toBe('https://b.example');
expect(siteUrl({ VERCEL_PROJECT_PRODUCTION_URL: 'b.vercel.app' })).toBe('https://b.vercel.app');
expect(siteUrl({})).toBe('http://localhost:3000');
```

- [ ] **Step 5: Create the 18 check stubs.** One file per check in `lib/audit/checks/`, named by replacing the dot with a dash (`reach-fetch.ts`, …), each `export const check: CheckDefinition` with the metadata below and `run: () => ({ status: 'unknown', summary: 'Not implemented yet.' })`.

| id | title | level | scope | sourceIds | weight | fixIds |
|---|---|---|---|---|---|---|
| `reach.fetch` | Bots can load the page | strong | What an unverified cloud client receives | `vercel-ai-crawler` | critical | `bot-challenge` |
| `reach.robots-ai` | robots.txt lets AI search bots in | required | Robots Exclusion Protocol (RFC 9309), for crawlers that honour it | `rfc9309`, `openai-bots`, `anthropic-bots`, `perplexity-bots`, `google-crawlers`, `bing-ai-controls` | critical | `robots-ai-rules` |
| `reach.indexability` | The page can be indexed and quoted | required | Google: AI features need an indexed, snippet-eligible page | `google-ai-features` | critical | `noindex-removal` |
| `reach.sitemap` | Sitemap is discoverable | strong | Helps crawlers find and refresh pages | `sitemaps-protocol` | medium | `sitemap` |
| `reach.redirects-canonical` | HTTPS, short redirects, sane canonical | strong | Crawlers follow redirects and canonicals to choose which URL to keep | (none) | medium | (none) |
| `reach.content-signals` | Content-Signal preferences | emerging | Cloudflare's Content Signals policy; early adoption | `cloudflare-content-signals` | none | `content-signals` |
| `read.raw-text` | Content is in the raw HTML | strong | AI crawlers fetch HTML and do not run JavaScript | `vercel-ai-crawler` | critical | `app-shell-ssr` |
| `read.key-facts` | Product facts are readable | strong | Facts must be in the HTML a crawler receives; visible text beats markup-only | `vercel-ai-crawler`, `searchviu-jsonld-test`, `shopify-robots` | high | `robots-unblock-policies` |
| `read.reviews-visible` | Reviews are in the HTML | strong | Browser-rendered widgets are invisible to crawlers that do not run JavaScript | `vercel-ai-crawler`, `shopify-metafields` | medium | `reviews-server-rendered` |
| `read.metadata-in-head` | Metadata is in the head | strong | Crawlers and link previews read the title and description from the head | `next-html-limited-bots` | medium | `meta-open-graph`, `next-metadata-in-head` |
| `read.semantic-html` | Semantic structure | emerging | Agents that browse use headings, landmarks and labels to navigate | (none) | low | `semantic-html` |
| `google.jsonld-valid` | Structured data parses | strong | Invalid JSON-LD is ignored by every consumer | `google-merchant-listing` | none | `product-jsonld` |
| `google.product-listing` | Eligible for Google merchant listings | required | Required by Google for merchant listings | `google-merchant-listing`, `ahrefs-schema-study` | none | `product-jsonld` |
| `google.product-recommended` | Recommended product properties | required | Recommended by Google for merchant listings | `google-merchant-listing` | none | `product-jsonld` |
| `google.organization` | Organization details | emerging | Entity data for the business; no measured effect on AI citations | `ahrefs-schema-study` | none | `organization-jsonld` |
| `agents.ucp-profile` | Agentic checkout profile (UCP) | emerging | Universal Commerce Protocol; platform-managed on Shopify | `shopify-ucp-profiles` | none | (none) |
| `agents.discovery-files` | llms.txt and agents.md | unproven | Studies found most llms.txt files are never fetched and no link to AI citations | `ahrefs-llms-study`, `seranking-llms-study`, `shopify-agents-md` | none | `agents-files` |
| `agents.markdown-negotiation` | Markdown for agents | emerging | Cloudflare's Markdown for Agents; used by some coding agents | `cloudflare-markdown-agents` | none | (none) |

- [ ] **Step 6: `lib/audit/registry.ts`** exports `CHECKS: readonly CheckDefinition[]` (static imports, in `CHECK_IDS` order) and `getCheck(id: CheckId): CheckDefinition`. Test:

```ts
expect(CHECKS.map((c) => c.id)).toEqual([...CHECK_IDS]);
for (const c of CHECKS) {
  expect(c.id.startsWith(c.group + '.')).toBe(true);
  expect(c.evidence.scope.length).toBeGreaterThan(10);
  for (const f of c.fixIds) expect(FIX_IDS).toContain(f);
  for (const s of c.evidence.sourceIds) expect(SOURCE_IDS).toContain(s);
  if (c.group === 'google' || c.group === 'agents' || c.evidence.level === 'unproven') expect(c.weight).toBe('none');
}
```

- [ ] **Step 7: `lib/parse/sniff.ts`** exports `looksLikeHtml(body: string, contentType?: string | null): boolean` — `true` when the content type starts with `text/html` or `application/xhtml+xml`, or the body (after optional BOM and whitespace) starts with `<!doctype html`, `<html`, `<head` or `<body` (case-insensitive). Test: `looksLikeHtml('<!DOCTYPE html><html>')` is `true`; `looksLikeHtml('User-agent: *')` is `false`; `looksLikeHtml('x', 'text/html; charset=utf-8')` is `true`; `looksLikeHtml('{"ucp":{}}', 'application/json')` is `false`.

- [ ] **Step 8: Fixture manifest and server.**

```ts
// fixtures/manifest.ts
export interface FixtureSite { slug: string; port: number; publicOrigin: string; entryPath: string }
export const FIXTURE_SITES: readonly FixtureSite[]; // the 14 rows of the "Fixture sites" table, plus { slug: 'selftest', port: 4100, publicOrigin: 'https://selftest.example', entryPath: '/' }
export const CONTROL_PORT = 4199;
export function hostMap(sites?: readonly FixtureSite[]): Record<string, string>;  // publicOrigin → http://127.0.0.1:<port>
export function fixtureOriginsEnv(sites?: readonly FixtureSite[]): string;         // 'https://a.example=http://127.0.0.1:4101,…'

// fixtures/sites/<slug>/site.ts
export interface RouteResponse { status?: number; headers?: Record<string, string>; body?: string | Buffer; file?: string; delayMs?: number; stallAfterHeaders?: boolean }
export type RouteHandler = (req: { path: string; query: URLSearchParams; headers: Record<string, string> }) => RouteResponse | null;
export interface SiteDefinition { defaultHeaders?: Record<string, string>; routes?: Record<string, RouteResponse | RouteHandler>; fallback?: RouteHandler }

// fixtures/server.ts
export interface FixtureRequestLog { site: string; method: string; path: string; headers: Record<string, string> }
export interface FixtureServer { hostMap: Record<string, string>; requests: FixtureRequestLog[]; resetRequests(): void; close(): Promise<void> }
export function startFixtureServer(opts?: { sites?: string[]; fixedPorts?: boolean; control?: boolean }): Promise<FixtureServer>;
```

By default every site listens on an **ephemeral** port, so test files can run in parallel; `hostMap` always reflects the real ports. With `fixedPorts: true` the manifest ports are used. Resolution order per request: exact `routes[path]`, then a static file under `sites/<slug>/public/` (`index.html` for directories, content type by extension, `.md` and `.txt` as `text/plain; charset=utf-8`, a file named `ucp` as `application/json`), then `fallback`, else `404 text/plain`. A site folder without `site.ts` is static-only; a manifest site whose folder does not exist yet answers 404 for every path. When `control` is true a control server on `CONTROL_PORT` serves `GET /__health` (200), `GET /__log` (JSON array of `FixtureRequestLog`) and `POST /__reset`. `fixtures/cli.ts` starts every site with `fixedPorts: true, control: true` and stays alive.

Test (`fixtures/server.test.ts`, with `startFixtureServer({ sites: ['selftest'] })`): a GET of `/` returns the file; `/robots.txt` is `text/plain`; an unknown path is 404; a route with `status: 302` and a `location` header is returned verbatim; `requests` records method, path and the `user-agent` header; `resetRequests()` empties it; `close()` frees the ports; two servers started at once do not collide.

- [ ] **Step 9: Test helpers.**

```ts
// test/helpers/snapshot.ts
export function okFetch(url: string, body: string, init?: Partial<FetchOk>): FetchOk;   // status 200, text/html, ms 12
export function failFetch(code: FetchErrorCode, status?: number): FetchFail;
export function makePage(overrides?: DeepPartial<PageSnapshot>): PageSnapshot;
export function makeSnapshot(overrides?: DeepPartial<Snapshot>): Snapshot;
```

`lib/audit/context.ts` (write after the helpers, test with them) exports `pageReadable(p: PageSnapshot | null): boolean` — `true` only when `p` is not null, `p.result.ok`, the status is 2xx, `p.facts` is not null and `p.challenge.challenged` is false — and `productContext(s: Snapshot): PageSnapshot | null` — `s.page` when `s.pageType` is `'product'`, otherwise `s.productPage`. Test both against `makePage()` / `makeSnapshot()` variants (a 404 page, a challenged page, a page with `facts: null`, a product input page, a home page with and without a sampled product page).

`makeSnapshot()` with no arguments describes a healthy content page: `https://healthy.example/`, platform `html` with `low` confidence, `siteType: 'site'`, `pageType: 'home'`, robots `absent`, page `200` with a title, description and full Open Graph set in the head, one `h1`, one `main`, `lang: 'en'`, 400 words, all images with alt, no JSON-LD, sitemap a valid `urlset` with `lastmod`, `llms` and `ucp` `absent`, `markdown` `unsupported`, no widgets, no challenge. Overrides are deep-merged; arrays are replaced.

- [ ] **Step 10: Wire Playwright.** Add `{ command: 'pnpm fixtures', url: 'http://127.0.0.1:4199/__health', reuseExistingServer: !process.env.CI }` as the first `webServer`, and add `BOTSIDE_FIXTURE_ORIGINS: fixtureOriginsEnv()` to the Next server's `env`.

- [ ] **Step 11: Verify.** `pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e`. Expected: all pass (the smoke test still passes with the fixture server wired in).

- [ ] **Step 12: Commit** `feat: freeze contracts, add check stubs, test helpers and fixture server`.

---

### Task 3 [P]: URL policy and safe fetch

**Files:**
- Create: `lib/fetch/url-policy.ts`, `lib/fetch/safe-fetch.ts`, `lib/fetch/read-body.ts`, `lib/fetch/budget.ts`
- Modify: `docs/decisions.md`
- Test: `lib/fetch/url-policy.test.ts`, `lib/fetch/safe-fetch.test.ts`, `lib/fetch/read-body.test.ts`, `lib/fetch/budget.test.ts`

**Interfaces:**
- Consumes: `LIMITS`, `TRACKING_PARAMS`, `FetchResult`, `SafeFetch`.
- Produces:

```ts
// url-policy.ts
export type UrlVerdict = { ok: true; url: URL; normalized: string } | { ok: false; code: 'invalid-url' | 'blocked-url'; reason: string };
export function normalizeInput(raw: string): UrlVerdict;        // user input: adds https:// when no scheme; then checkUrl
export function checkUrl(input: string | URL): UrlVerdict;       // every URL about to be requested, including redirect hops
export function isSelfScan(url: URL, selfOrigins: readonly string[]): boolean;
// safe-fetch.ts
export interface SafeFetchDeps {
  userAgent: string; selfOrigins: readonly string[];
  hostMap?: Record<string, string>;                              // public origin → http://127.0.0.1:<port>; tests and e2e only
  lookup?: (host: string) => Promise<string[]>;                  // default dns.promises.lookup(host, { all: true })
  now?: () => number;
}
export function createSafeFetch(deps: SafeFetchDeps): SafeFetch;
export function parseFixtureOrigins(env: Record<string, string | undefined>): Record<string, string>;
// read-body.ts
export function readBodyCapped(res: Response, maxBytes: number, signal?: AbortSignal): Promise<{ text: string; bytes: number; truncated: boolean }>;
// budget.ts
export interface Budget { fetch: SafeFetch; count(): number; exhausted(): boolean }
export function withBudget(fetch: SafeFetch, limits: { maxRequests: number; totalBudgetMs: number }, now?: () => number): Budget;
```

- [ ] **Step 1: Write the URL policy tests.**

| Input | Expected |
|---|---|
| `example.com` | ok, normalized `https://example.com/` |
| `HTTPS://Example.COM/a?utm_source=x&b=1#frag` | ok, `https://example.com/a?b=1` |
| `https://example.com./x` | ok, `https://example.com/x` |
| `https://bücher.example/` | ok, host is the punycode form |
| ``, `not a url`, `ftp://example.com`, `javascript:alert(1)`, a 2,100-character URL | `invalid-url` |
| `https://user:pass@example.com/` | `blocked-url` |
| `http://example.com:8080/`, `https://example.com:444/` | `blocked-url` |
| `http://127.0.0.1/`, `http://[::1]/`, `http://2130706433/`, `http://0x7f000001/`, `http://017700000001/` | `blocked-url` |
| `http://localhost/`, `http://intranet/`, `http://printer.local/`, `http://db.internal/`, `http://x.localhost/` | `blocked-url` |

`isSelfScan(new URL('https://botside.example/report?url=x'), ['https://botside.example'])` is `true`; `/api/audit` is `true`; `/` is `false`; another host is `false`.

- [ ] **Step 2: Run** `pnpm test lib/fetch/url-policy.test.ts`. Expected: FAIL (not implemented).
- [ ] **Step 3: Implement `url-policy.ts`.** Use the WHATWG `URL` parser for canonical hosts, and `ipaddr.js` to recognise IP literals in any notation.
- [ ] **Step 4: Run it again.** Expected: PASS.

- [ ] **Step 5: Write the safe-fetch tests.** Each test starts its own `node:http` server on port 0 and passes `hostMap: { 'https://t.example': 'http://127.0.0.1:<port>' }`.

| Case | Expected |
|---|---|
| 200 HTML | `ok`, `finalUrl` is `https://t.example/…` (public space), headers lower-cased, `redirects` empty |
| request headers | `user-agent` equals `deps.userAgent`; `accept` equals the option; no `cookie` or `authorization` |
| relative redirect, 2 hops | `ok`, `redirects` lists both public URLs |
| 6 hops | `too-many-redirects` |
| redirect to `http://169.254.169.254/latest/meta-data` | `blocked-url` |
| redirect to unmapped `https://other.example/` with `lookup` → `['10.0.0.1']` | `blocked-address` |
| unmapped host, `lookup` → `['93.184.216.34', '10.0.0.1']` | `blocked-address` (any private answer blocks) |
| unmapped host, `lookup` → `['::ffff:127.0.0.1']` or `['100.64.0.1']` or `['169.254.169.254']` | `blocked-address` |
| unmapped host, `lookup` rejects | `dns` |
| 3 MB body, `maxBytes` 2 MB | `ok`, `truncated: true`, `bytes` = 2 MB |
| gzip of 3 MB of zeros, `maxBytes` 2 MB | `ok`, `truncated: true` |
| headers then a stalled body, `timeoutMs: 300` | `timeout` in under 2 s |
| `content-type: image/png` | `bad-content-type` |
| self-scan target | `self-scan`, and the server saw no request |
| server destroys the socket | `network` (no throw) |
| status 404 or 503 with a text body | `ok` with that `status` |

`parseFixtureOrigins({ BOTSIDE_FIXTURE_ORIGINS: 'https://a.example=http://127.0.0.1:4101' })` returns the map; with `VERCEL: '1'` it returns `{}`; a local side that is not `http://127.0.0.1:<port>` is ignored.

- [ ] **Step 6: Run.** Expected: FAIL.
- [ ] **Step 7: Implement `safe-fetch.ts`.** Order per hop: `checkUrl` → self-scan test → host-map rewrite (mapped origins skip DNS) → otherwise `lookup` and reject if any answer is not publicly routable (`ipaddr.js` range must be `unicast`, and IPv4-mapped IPv6 is unwrapped first) → request with `redirect: 'manual'` through `createGuardedFetch({ trustedOrigins: Object.values(hostMap), blockedEncodings: ['br'] })` → on 3xx resolve `Location` against the public URL and loop (max `LIMITS.maxRedirects`). Allowed content types: `text/*`, `application/json`, `application/ld+json`, `application/xml`, `application/xhtml+xml`, `application/rss+xml`, `application/atom+xml`. Defaults: `maxBytes = LIMITS.maxHtmlBytes`, `timeoutMs = LIMITS.requestTimeoutMs`. Map thrown errors to codes; never throw. **Ruling rule:** if `guarded-fetch` cannot satisfy these tests, implement the same behaviour with an `undici` `Agent` whose `connect.lookup` validates and pins the address, keep the `SafeFetch` interface, and record the ruling in `docs/decisions.md`.
- [ ] **Step 8: Implement `read-body.ts`** — stream the decoded body, stop at `maxBytes`, pick the charset from the `content-type` header, else a BOM, else a `<meta charset>` or `http-equiv` in the first 1,024 bytes, else UTF-8, and decode with `TextDecoder`. Tests: a windows-1252 body with the charset in the header decodes to `café`; a Shift_JIS body declared by `<meta charset="shift_jis">` decodes to `日本語`; a UTF-8 BOM is stripped.
- [ ] **Step 9: Implement `budget.ts`** — once `maxRequests` calls were made or `totalBudgetMs` elapsed since the first call, further calls resolve `{ ok: false, code: 'budget-exceeded', ms: 0 }` without calling the inner fetch. Test with a fake clock and a counting inner fetch.
- [ ] **Step 10: Run all fetch tests.** Expected: PASS.
- [ ] **Step 11: Prove it inside Next.** Temporarily add `app/api/spike-fetch/route.ts` that builds a `SafeFetch` with `parseFixtureOrigins(process.env)` and returns the `FetchResult` for `https://selftest.example/` as JSON. Run `pnpm fixtures` in the background, then `pnpm build && BOTSIDE_FIXTURE_ORIGINS="https://selftest.example=http://127.0.0.1:4100" pnpm start --port 3100`, and `curl -s http://127.0.0.1:3100/api/spike-fetch`. Expected: `"ok":true,"status":200`. Record the outcome in `docs/decisions.md`, then delete the route.
- [ ] **Step 12: Commit** `feat: SSRF-safe fetch with URL policy, body cap and budget`.

---

### Task 4 [P]: robots.txt parser

**Files:**
- Create: `lib/parse/robots.ts`
- Test: `lib/parse/robots.test.ts`

**Interfaces:**
- Consumes: `looksLikeHtml` from `lib/parse/sniff.ts`.
- Produces:

```ts
export function parseRobots(text: string): RobotsFile;
export function isAllowed(file: RobotsFile | null, userAgentToken: string, pathAndQuery: string): RobotsVerdict; // null file → allowed
export function robotsFromFetch(result: FetchResult | null): { state: RobotsState; file: RobotsFile | null };
export function contentSignalsFor(file: RobotsFile | null, userAgentToken: string): Record<string, string>;
```

- [ ] **Step 1: Write the tests.**
  - Grouping: consecutive `User-agent` lines share one group; groups naming the same agent are merged; agent matching is case-insensitive; an exact token match beats `*`; no matching group and no `*` → allowed.
  - Matching: longest matching path wins; on equal length `allow` wins; `*` matches any run of characters; a trailing `$` anchors the end; an empty `Disallow:` allows everything; paths are case-sensitive; percent-encoded and literal forms of the same character match each other.
  - Format: UTF-8 BOM, CRLF line endings, `#` comments, unknown directives and blank lines are tolerated; only the first 512 KB is parsed.
  - `Sitemap:` lines are collected in order, from anywhere in the file.
  - `Content-Signal: search=yes, ai-input=yes, ai-train=no` inside a group is parsed into that group's `contentSignals`; `contentSignalsFor(file, 'GPTBot')` falls back to the `*` group.
  - `robotsFromFetch`: 200 text → `ok`; 404 or 410 → `absent`; 200 with an HTML body → `absent`; 500 or 503 → `unreachable`; a `FetchFail` → `unreachable`; `null` → `unreachable`.
  - Differential: for at least 40 `(robots text, agent, path)` triples drawn from the cases above, `isAllowed(...).allowed` equals `robotsParser(url, text).isAllowed(url + path, agent) !== false`.

```ts
const file = parseRobots('User-agent: *\nDisallow: /policies/\nAllow: /policies/shipping$\n\nUser-agent: GPTBot\nDisallow: /\n');
expect(isAllowed(file, 'Googlebot', '/policies/refund-policy').allowed).toBe(false);
expect(isAllowed(file, 'Googlebot', '/policies/shipping').allowed).toBe(true);
expect(isAllowed(file, 'gptbot', '/').allowed).toBe(false);
expect(isAllowed(file, 'BotsideBot', '/products/x')).toEqual({ allowed: true, group: '*', rule: null });
expect(isAllowed(null, 'Googlebot', '/').allowed).toBe(true);
```

- [ ] **Step 2: Run** `pnpm test lib/parse/robots.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** per RFC 9309 §2.2. `RobotsVerdict.group` is the matched agent token as written in the file (`'*'` for the wildcard group); `rule` is the matched path pattern or `null`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: RFC 9309 robots.txt parser with Content-Signal support`.

---

### Task 5 [P]: HTML and JSON-LD parsers

**Files:**
- Create: `lib/parse/html.ts`, `lib/parse/jsonld.ts`
- Test: `lib/parse/html.test.ts`, `lib/parse/jsonld.test.ts`

**Interfaces:**
- Produces:

```ts
// html.ts
export function parsePage(html: string, baseUrl: string): PageFacts;
export function parseRobotsDirectives(value: string): string[]; // 'googlebot: noindex, nofollow' → ['noindex','nofollow']; other agents' scoped directives are dropped
// jsonld.ts
export function extractStructuredData(html: string): StructuredData;
export function findNodes(sd: StructuredData, type: string): JsonLdNode[];
export function extractProduct(sd: StructuredData, pageUrl: string): ProductFacts | null;
```

- [ ] **Step 1: Write `html.test.ts`.**
  - `visibleText` excludes `script`, `style`, `template`, `noscript`, `svg`, `[hidden]`, `[aria-hidden="true"]` and elements with inline `display:none`; whitespace collapses to single spaces; `wordCount` counts whitespace-separated tokens; `noscriptText` holds the noscript text.
  - `appShell`: `<body><div id="root"></div><noscript>Enable JavaScript</noscript></body>` → `{ detected: true, root: '#root' }`; a populated `<div id="__next">` with 300 words → `detected: false`. Roots considered: `#root`, `#app`, `#__next`, `#__nuxt`, `#svelte`. Detected when a root exists and the page has fewer than `THRESHOLDS.shellMaxWords` visible words.
  - Metadata: title and description in `<head>` → `metaInBody` empty; the same tags placed only inside `<body>` → values still read, and `metaInBody` contains `'title'`, `'description'` and each `og:` key found there.
  - `canonical` is resolved against `baseUrl`; `lang` comes from `<html lang>`; `robotsDirectives` merges `robots`, `googlebot` and `bingbot` meta tags, lower-cased and de-duplicated.
  - `h1` lists trimmed texts; `landmarks` counts `main` (or `role="main"`), `nav`, `header`, `footer`.
  - `images.withAlt` counts images that have an `alt` attribute, including an empty one.
  - `formControls` counts `input` (except `hidden`, `submit`, `button`, `image`, `reset`), `select`, `textarea`; labelled means `label[for]`, a wrapping `label`, `aria-label` or `aria-labelledby`.
  - `links` are absolute, skip `javascript:`, `mailto:` and `tel:`, and stop at 500. `scripts` are absolute `src` values, at most 200.
  - `parseRobotsDirectives('noindex, nofollow')` → `['noindex', 'nofollow']`; `'googlebot: noindex'` → `['noindex']`; `'otherbot: noindex'` → `[]`; `'max-snippet:0'` → `['max-snippet:0']`.

- [ ] **Step 2: Write `jsonld.test.ts`.**
  - Two blocks, one invalid → `blocks[1]` is `{ ok: false, error: <parser message> }` and the valid block's nodes are still extracted.
  - `@graph`, top-level arrays and nested `mainEntity` are flattened into `nodes`; `@type` may be a string or an array; `https://schema.org/Product` and `Product` are both type `Product`.
  - `extractProduct` on `Product`: `offers` as an object, an array or an `AggregateOffer`; `price` `"18.00"` → `18`; `brand` as a string or `{ name }`; `gtin8|gtin12|gtin13|gtin14|gtin` → `gtin`; `image` as a string, an array or an `ImageObject`; `aggregateRating` → `rating`; `shippingDetails` and `hasMerchantReturnPolicy` on the offer set the two booleans.
  - `ProductGroup` with `hasVariant`: offers and identifiers are collected from the variants; `nodeType` is `ProductGroup`.
  - **Review Focus 3:** with three `Product` nodes, the one whose `url` or `@id` (ignoring fragment and query) equals `pageUrl` is returned; if none matches, the first.
  - An element with `itemtype="https://schema.org/Product"` adds `Product` to `microdataTypes`.
  - No structured data → `{ blocks: [], nodes: [], microdataTypes: [] }` and `extractProduct` returns `null`.

- [ ] **Step 3: Run both.** Expected: FAIL.
- [ ] **Step 4: Implement** with cheerio. Never evaluate scripts.
- [ ] **Step 5: Run.** Expected: PASS.
- [ ] **Step 6: Commit** `feat: page facts and structured data extraction`.

---

### Task 6 [P]: sitemap, llms.txt and UCP parsers

**Files:**
- Create: `lib/parse/sitemap.ts`, `lib/parse/llms.ts`, `lib/parse/ucp.ts`
- Test: `lib/parse/sitemap.test.ts`, `lib/parse/llms.test.ts`, `lib/parse/ucp.test.ts`

**Interfaces:**
- Consumes: `looksLikeHtml` from `lib/parse/sniff.ts`.
- Produces:

```ts
export function sitemapFromFetch(result: FetchResult | null): SitemapFacts | null; // sitemap.ts
export function textFileFromFetch(result: FetchResult | null): TextFileFacts;   // llms.ts
export function ucpFromFetch(result: FetchResult | null): UcpFacts;             // ucp.ts
export function markdownFromFetch(result: FetchResult | null): MarkdownProbe;    // llms.ts
```

- [ ] **Step 1: Write the tests.** Shared status rule for all four: `null` or a `FetchFail` → undeterminable (`null` / `state: 'unknown'`); status 404 or 410 → `absent` (sitemap: `{ kind: 'invalid', urlCount: 0, childCount: 0, hasLastmod: false }`); any other non-2xx → undeterminable.
  - Sitemap: a `<urlset>` with 3 URLs and `lastmod` → `{ kind: 'urlset', urlCount: 3, childCount: 0, hasLastmod: true }`; a `<sitemapindex>` with 2 children → `kind: 'index', childCount: 2`; an HTML body or malformed XML → `kind: 'invalid'`.
  - Text file: `# Title\n\n> summary\n\n- [Docs](https://x.example/docs)` → `{ state: 'present', hasTitle: true, linkCount: 1 }`; a 200 HTML body → `absent`; an empty 200 → `absent`.
  - UCP: `{"ucp":{"version":"2026-08-25","services":{"dev.ucp.shopping":[{"version":"2026-08-25","transport":"mcp","endpoint":"https://s.example/api/ucp/mcp"}]},"capabilities":{"dev.ucp.shopping.checkout":[{"version":"2026-08-25"}],"dev.ucp.shopping.catalog.search":[{"version":"2026-08-25"}]}}}` → `{ state: 'present', valid: true, version: '2026-08-25', capabilities: ['dev.ucp.shopping.checkout', 'dev.ucp.shopping.catalog.search'], transports: ['mcp'] }`; JSON without a `ucp` object → `present` but `valid: false`; a 200 HTML body → `absent`.
  - Markdown: a 2xx with `content-type: text/markdown` → `supported`; a 2xx with `text/html` → `unsupported`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Parse XML with cheerio in XML mode. Validate UCP with a lenient zod schema (unknown keys allowed).
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: sitemap, llms.txt, UCP and markdown probes`.

---

### Task 7 [P]: Data and detection

**Files:**
- Create: `lib/data/ai-bots.ts`, `lib/data/sources.ts`, `lib/data/platform-managed.ts`, `lib/detect/platform.ts`, `lib/detect/site-type.ts`, `lib/detect/widgets.ts`, `lib/detect/challenge.ts`
- Test: `lib/data/data.test.ts`, `lib/detect/detect.test.ts`

**Interfaces:**
- Produces:

```ts
// data
export type BotClass = 'search' | 'user' | 'training' | 'control';
export interface AiBot { token: string; operator: string; class: BotClass; honoursRobots: 'yes' | 'partial' | 'no' | 'unknown'; core: boolean; sourceId: SourceId; verified: 'doc' | 'search' }
export const AI_BOTS: readonly AiBot[];
export interface Source { title: string; publisher: string; url: string; confidence: 'doc' | 'search' }
export const SOURCES: Record<SourceId, Source>;
export interface ManagedNote { checkId: CheckId; note: string }
export const PLATFORM_MANAGED: Record<Platform, ManagedNote[]>;
// detect
export function detectPlatform(input: { html: string; headers: Record<string, string>; facts: PageFacts }): PlatformDetection;
export function detectSiteType(input: { detection: PlatformDetection; facts: PageFacts; structured: StructuredData; url: string }): { siteType: SiteType; pageType: PageType };
export function detectWidgets(input: { html: string; facts: PageFacts }): WidgetDetection;
export function detectChallenge(result: FetchResult): ChallengeDetection;
export const UNKNOWN_DETECTION: PlatformDetection; // { platform: 'html', confidence: 'low', signals: [], theme: null, ecommerce: false, woocommerce: false, seoPlugin: null }
export const PRODUCT_PATH_RE: RegExp;              // site-type.ts — /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?products?\/[^/]+\/?$/i
```

- [ ] **Step 1: Write `data.test.ts`.** `AI_BOTS` holds exactly the 24 tokens of the spec's Appendix A crawler table, unique, each with a `sourceId` present in `SOURCES`; `core` is true only for `Googlebot` and `bingbot`; classes follow the table ("search index", "search" and "live fetch for AI answers" → `search`; "user-triggered" → `user`; "training", "training and indexing", "may train" and "open corpus" → `training`; "control token" → `control`); `honoursRobots` follows the table (`yes`; "rules may not apply"/"may not follow all"/"may bypass" → `partial`; "generally ignores" → `no`; "not stated" → `unknown`; control tokens → `yes`). `SOURCES` has an entry for every `SOURCE_IDS` member with an `https://` URL, unique URLs, and `confidence` matching the appendix tag. `PLATFORM_MANAGED.shopify` names `agents.discovery-files`, `agents.ucp-profile` and `reach.sitemap`; other platforms have empty arrays.

- [ ] **Step 2: Write `detect.test.ts`** (build `PageFacts` with `makePage()` from `test/helpers/snapshot.ts`; do not depend on the HTML parser) from the "Platform signals" table: one positive case per signal, the confidence rule, the tie order, theme extraction from `Shopify.theme = {"name":"Horizon","schema_name":"Horizon"}`, WooCommerce and SEO-plugin flags, and a plain page → `UNKNOWN_DETECTION`.
  - Site type: `store` when `detection.ecommerce`, or a `Product`/`ProductGroup` node exists, or `og:type` is `product`, or a link path starts with `/cart` or `/products/`; else `site`.
  - Page type: `product` when a `Product`/`ProductGroup` node exists, or `og:type` is `product`, or the path matches `PRODUCT_PATH_RE`; `home` when the path is `/` or a bare locale segment such as `/en-us/`; else `other`.
  - Widgets: one positive case per vendor row; a page with none → `reviewLoaders: []`.
  - Challenge: one positive case per signal; a normal 200 → `{ challenged: false, vendor: null, signal: null }`; a `FetchFail` → not challenged.

- [ ] **Step 3: Run both.** Expected: FAIL.
- [ ] **Step 4: Implement.** Fill the data from the spec's Appendices A and C. `next-html-limited-bots` and `sitemaps-protocol`: use the canonical documentation URLs (`https://nextjs.org/docs/app/api-reference/config/next-config-js/htmlLimitedBots`, `https://www.sitemaps.org/protocol.html`), confidence `search`.
- [ ] **Step 5: Run.** Expected: PASS.
- [ ] **Step 6: Commit** `feat: sourced AI crawler data and platform detection`.

---

### Task 8 [P]: Fixture sites

**Files:**
- Create: `fixtures/sites/<slug>/**` for the 14 slugs in the "Fixture sites" table
- Test: `fixtures/sites.test.ts`

**Interfaces:**
- Consumes: `SiteDefinition`, `startFixtureServer`, the "Fixture sites" and "Platform signals" tables.
- Produces: content that satisfies every design intent. Absolute URLs inside fixture content use the public origin.

- [ ] **Step 1: Write `fixtures/sites.test.ts`.** For every manifest site: the entry path returns the status its intent implies (403 for `guarded`, 200 otherwise) and `/robots.txt` matches the intent (404 for `loopcart`, 503 for `flaky`, HTML for `catchall`). Then one assertion per distinctive intent, for example: `tidewater` `/products.json` parses with 12 products and `/.well-known/ucp` parses as JSON; `lumen` product HTML contains a review-loader script and no text matching `/\d(\.\d)?\s*out of\s*5/`; `brightside` answers `Accept: text/markdown` with `content-type: text/markdown`; `streamed` has no `<title>` before `</head>` and one after `<body`; `hostile` contains the raw hostile string; every `behaviors` route behaves as described (use raw `fetch` against `server.hostMap[publicOrigin]` with `redirect: 'manual'`).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Author the sites.** Each healthy page has 300+ words of natural copy, one `h1`, a `main`, `lang="en"`, alt text and a canonical. Put the platform signals from the table into the platform fixtures (at least three distinct signals each). For `streamed`, read `node_modules/next/dist/docs/` (search for `htmlLimitedBots`) and mirror how streamed metadata appears in the body.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `test: add fictional fixture sites for every platform and failure mode`.

---

### Task 9 [P]: Scoring, report cache, rate limiting and problem responses

**Files:**
- Create: `lib/audit/score.ts`, `lib/cache/report-cache.ts`, `lib/http/rate-limit.ts`, `lib/http/problem.ts`
- Test: `lib/audit/score.test.ts`, `lib/cache/report-cache.test.ts`, `lib/http/rate-limit.test.ts`, `lib/http/problem.test.ts`

**Interfaces:**
- Produces:

```ts
// score.ts
export function scoreChecks(results: readonly CheckResult[]): ScoreResult;
// report-cache.ts
export interface KeyValueStore { get(key: string): Promise<unknown>; set(key: string, value: unknown, ttlSeconds: number): Promise<void>; delete(key: string): Promise<void> }
export function memoryStore(opts?: { maxEntries?: number; now?: () => number }): KeyValueStore;
export function runtimeStore(): KeyValueStore;                  // @vercel/functions getCache(); any error falls back to one shared memoryStore
export function cacheKey(url: string): string;                  // CACHE.keyPrefix + sha256 hex of the URL
export interface ReportCache { get(url: string): Promise<AuditReport | null>; set(url: string, report: AuditReport): Promise<void>; delete(url: string): Promise<void> }
export function createReportCache(store: KeyValueStore): ReportCache;
// rate-limit.ts
export interface RateLimiter { hit(key: string, limit: number, windowMs: number): Promise<{ allowed: boolean; retryAfterSeconds: number }> }
export function createRateLimiter(store: KeyValueStore, now?: () => number): RateLimiter;
export interface ConcurrencyGate { tryEnter(): (() => void) | null }
export function createConcurrencyGate(max: number): ConcurrencyGate;
// problem.ts
export function problem(status: number, code: string, title: string, extra?: { detail?: string; headers?: Record<string, string> }): Response;
```

- [ ] **Step 1: Write `score.test.ts`** (build results with a local `r(id, status)` helper that copies metadata from `getCheck`).

| Reach + Read statuses | Expected |
|---|---|
| all `pass` | `score: 100`, `capped: false`, `assessable: true`, `groups: { reach: 100, read: 100 }` |
| `reach.fetch` warn, rest pass | `score: 92` (`round(100 × 46 / 50)`), not capped |
| `read.raw-text` fail, rest pass | computed 84 → `score: 49`, `capped: true` |
| `reach.sitemap` fail, rest pass | `score: 94`, not capped |
| `read.raw-text` unknown | `assessable: false`, `score: null`, `reason` mentions the page content |
| `read.raw-text` pass but assessed weight below 60% of applicable weight | `assessable: false` |
| `read.key-facts` and `read.reviews-visible` `na` | excluded from both sums |
| any Google or Agents status | no effect on `score` |

Applicable weight for the first rows: reach 8+8+8+3+3, read 8+5+3+3+1 = 50. `total` counts results whose status is not `na`; `assessed` counts `pass`, `warn`, `fail` and `info`. `groups.reach` is `null` when no reach check is assessed.

- [ ] **Step 2: Write the cache tests.** `cacheKey('https://a.example/')` matches `/^report:v1:[0-9a-f]{64}$/`. `set` then `get` returns the report; after 86,400 s on a fake clock it returns `null`. A stored entry whose `url` differs from the requested URL is a miss. A store whose `get` rejects → `get` resolves `null`; whose `set` rejects → `set` resolves. `memoryStore({ maxEntries: 2 })` evicts the least recently used entry. `runtimeStore()` never throws when `@vercel/functions` is unavailable or errors.
- [ ] **Step 3: Write the limiter tests** with a fake clock: the 11th `hit('ip:1', 10, 600_000)` within the window → `{ allowed: false, retryAfterSeconds > 0 }`; after the window it is allowed again; keys are independent; a failing store → `allowed: true`. `createConcurrencyGate(2)`: two entries succeed, the third returns `null`, releasing one admits another; calling a release twice has no extra effect.
- [ ] **Step 4: Write the problem test.** `problem(429, 'rate-limited', 'Too many scans', { headers: { 'Retry-After': '30' } })` has status 429, `content-type: application/problem+json`, the `Retry-After` header, `cache-control: no-store`, and a JSON body `{ type: 'about:blank', status: 429, code: 'rate-limited', title: 'Too many scans' }`.
- [ ] **Step 5: Run all four.** Expected: FAIL.
- [ ] **Step 6: Implement.** Score: `Σ(weight × value) / Σ(weight)` over Reach and Read results with status `pass`, `warn` or `fail`; cap at `THRESHOLDS.criticalCap` when any critical-weight result is `fail`; apply the coverage floor from the spec, section 8. Rate limiter: fixed window, one counter per `key` and window start, stored with a TTL of the window.
- [ ] **Step 7: Run.** Expected: PASS.
- [ ] **Step 8: Commit** `feat: scoring with cap and coverage floor, report cache, rate limiter`.

---

### Task 10: Collection

**Files:**
- Create: `lib/audit/collect.ts`, `test/helpers/fixture-fetch.ts`
- Test: `lib/audit/collect.test.ts`

**Interfaces:**
- Consumes: everything from Tasks 3–8.
- Produces:

```ts
export interface CollectDeps { fetch: SafeFetch; now?: () => Date; limits?: { maxRequests: number; totalBudgetMs: number } }
export function collect(input: AuditInput, deps: CollectDeps): CollectionPlan; // no promise in the plan ever rejects
export function emptyPage(url: string, result: FetchResult): PageSnapshot;      // html, facts, structured, product all null
// test/helpers/fixture-fetch.ts
export function createFixtureFetch(server: FixtureServer): SafeFetch;
// = createSafeFetch({ userAgent: botUserAgent('https://botside.example'), selfOrigins: ['https://botside.example'], hostMap: server.hostMap })
```

- [ ] **Step 1: Write the tests** against `startFixtureServer()` and `createFixtureFetch(server)`.
  - `tidewater` `/`: `records` holds all nine fetch ids with public-origin URLs; the server log shows `/robots.txt` first; `detection.platform` is `shopify`; `pageType` is `home`; `siteType` is `store`; `productPage.url` is `https://tidewater.example/products/ethiopia-guji-250g` and has a `ProductGroup`; `agentsMd` is not `null`; `requestCount` is 9.
  - `fernhill` product URL: no `productsJson`, `productPage` or `agentsMd` request; `pageType` is `product`.
  - `closed`: the page record is `{ ok: false, code: 'robots-disallowed' }`, the server log contains only `/robots.txt`, and `page.facts` is `null`.
  - `flaky`: `robots.state` is `unreachable` and only `/robots.txt` was requested.
  - `catchall`: `robots.state` is `absent`; `llms.state` is `absent`; `sitemap.kind` is `invalid`.
  - `guarded`: `page.challenge.challenged` is `true`; `page.facts` is `null`; `detection` equals `UNKNOWN_DETECTION`.
  - **Review Focus 2:** `behaviors` `/go` → the final URL `/blocked/page` is disallowed, so the page record becomes `robots-disallowed` and `page.html` is `null`. `/redirect-chain-3` → `page.result.redirects` has 3 entries and `input.pathAndQuery` is unchanged while page-type detection used the final URL.
  - Budget: with `limits: { maxRequests: 3, totalBudgetMs: 25_000 }` the later tasks resolve with `budget-exceeded`, `budgetExhausted` is `true`, and `snapshot` still resolves.
  - A `SafeFetch` stub that always returns `{ ok: false, code: 'network', ms: 1 }` → `snapshot` resolves, `robots.state` is `unreachable`, nothing else is requested.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Wrap `deps.fetch` in `withBudget`. Fetch `/robots.txt` first. Every auxiliary file (robots, sitemap, llms, agents.md, UCP, products.json) uses `maxBytes: LIMITS.maxAuxBytes`; pages use `LIMITS.maxHtmlBytes`. Gate every other URL with `isAllowed(file, BOT_TOKEN, path)`; when robots is `unreachable` nothing else is fetched and every other record is `robots-disallowed`. Fetch the page; if its final URL differs, re-check the final path against robots. Build `PageSnapshot` only for a 2xx, non-challenged HTML response; otherwise `emptyPage`. After detection, start the remaining fetches with at most `LIMITS.fetchConcurrency` in flight: sitemap (first `Sitemap:` line, else `/sitemap.xml`), `/llms.txt`, `/agents.md` (Shopify only), `/.well-known/ucp` (`siteType` `store` only), the page again with `accept: 'text/markdown'`, and — for a store whose input is not a product page — a sample product page. Shopify finds it via `/products.json?limit=5` (first product's `handle`); other platforms use the first same-origin link whose path matches `PRODUCT_PATH_RE` (exported by `lib/detect/site-type.ts`). A fetch that does not apply resolves `null` in `tasks` and is left out of `records`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: robots-first collection with budget and product sampling`.

---

### Task 11 [P]: Reach and Read checks

**Files:**
- Create: `lib/audit/facts.ts`
- Modify: `lib/audit/checks/reach-*.ts` (6), `lib/audit/checks/read-*.ts` (5)
- Test: `lib/audit/facts.test.ts`, one `*.test.ts` beside each check

**Interfaces:**
- Consumes: `makeSnapshot`, `makePage`, `pageReadable` and `productContext` (`lib/audit/context.ts`), `parsePage`, `extractStructuredData`, `extractProduct`, `isAllowed`, `contentSignalsFor`, `parseRobotsDirectives`, `detectWidgets`, `AI_BOTS`, `THRESHOLDS`.
- Produces:

```ts
// facts.ts
export function hasVisiblePrice(text: string): boolean;
export function productFactStates(p: PageSnapshot): Record<'name' | 'price' | 'availability' | 'description', 'found' | 'jsonld-only' | 'missing'>;
```

Every check starts by returning `unknown` when the data it needs could not be read. Each check sets `fixIds` only when its status is `warn` or `fail` (or `info` for an optional fix).

- [ ] **Step 1: Write `facts.test.ts`.** **Review Focus 4:** `hasVisiblePrice` is `true` for `$18.00`, `1.299,00 €`, `₱1,299.00`, `18 EUR`, `USD 18`, `£5`, and `false` for `18 items`, `2026`, `5 stars`. `productFactStates`: name `found` when the page has an `h1`, `jsonld-only` when only the product node has a name, else `missing`; price `found` when `hasVisiblePrice(visibleText)`, `jsonld-only` when only an offer has a price; availability `found` when visible text matches `/in stock|out of stock|sold out|add to cart|add to bag|add to basket|pre-?order|unavailable/i`, `jsonld-only` when only an offer has `availability`; description `found` when the first 60 normalised characters of the product description occur in the visible text, or (no product description) the page has at least `THRESHOLDS.thinTextWords` words, `jsonld-only` when the product has a description that is not in the text, else `missing`.

- [ ] **Step 2: Write one test file per check** covering every row of its table.

**`reach.fetch`**
| Condition | Status |
|---|---|
| page `robots-disallowed` | `unknown` |
| challenged | `warn`, fix `bot-challenge`, summary names the vendor and says verified AI crawlers may be treated differently |
| `FetchOk` 2xx with facts | `pass` |
| `FetchOk` with status ≥ 400 | `fail` |
| any other `FetchFail` | `fail`, summary specific to the code |

**`reach.robots-ai`** — evaluate `isAllowed(file, bot.token, input.pathAndQuery)` for every `AI_BOTS` entry.
| Condition | Status |
|---|---|
| robots `unreachable` | `fail` (RFC 9309: assume everything is disallowed) |
| a `core` bot is blocked, or every non-core `search` bot is blocked | `fail`, fix `robots-ai-rules` |
| some non-core `search` bots blocked | `warn`, fix `robots-ai-rules` |
| a `user` bot with `honoursRobots: 'yes'` blocked | `warn`, fix `robots-ai-rules` |
| otherwise (including robots `absent`) | `pass` |

`details` has one row per bot (`status: 'info'` for `training` and `control`). `data` is `{ blockedSearch, blockedUser, blockedTraining }` (token arrays; `control` tokens count as training).

**`reach.indexability`** — directives = `facts.robotsDirectives` ∪ `parseRobotsDirectives(headers['x-robots-tag'])`.
| Condition | Status |
|---|---|
| page not readable | `unknown` |
| `noindex` or `none` | `fail`, fix `noindex-removal`, `data: { metaNoindex, headerNoindex }` |
| `nosnippet` or `max-snippet:0` | `warn` |
| otherwise | `pass` |

**`reach.sitemap`**: `s.sitemap === null` → `unknown`; `kind` `urlset` with `urlCount > 0` or `index` with `childCount > 0` → `pass` (summary notes a missing `lastmod`); otherwise → `warn`, fix `sitemap`.

**`reach.redirects-canonical`**: page not readable → `unknown`; final URL not `https:` → `fail`; more than `THRESHOLDS.maxRedirectsOk` redirects → `warn`; canonical present and differing from the final URL (compare origin + path, ignoring a trailing slash and the query) → `warn`; otherwise `pass`.

**`reach.content-signals`**: robots `unreachable` → `unknown`; otherwise `info` — with signals for `*`, the summary lists them; without, it says none are declared and offers fix `content-signals`.

**`read.raw-text`**: page not readable → `unknown`; `appShell.detected` → `fail`, fix `app-shell-ssr`; `wordCount < THRESHOLDS.thinTextWords` → `warn`; otherwise `pass` with the word count.

**`read.key-facts`** — context = `productContext(s)`.
| Condition | Status |
|---|---|
| input page not readable | `unknown` |
| `siteType` is `site` | `na` |
| store, but no readable product context | `unknown` (summary asks for a product URL) |
| any fact `missing` | `fail` |
| any fact `jsonld-only`, or a policy link is blocked by robots.txt for `*`, or no policy link exists | `warn` |
| otherwise | `pass` |

Policy links: links on the context page whose path contains `/policies/`, `shipping`, `return` or `refund` (first 4). `data` is `{ facts, policyLinks, policiesBlocked }`. Fix `robots-unblock-policies` only when `policiesBlocked`. `page` is `'sample-product'` when the context is not the input page.

**`read.reviews-visible`**: context not readable → `unknown`; no review loader on the context page (use `detectWidgets` on its HTML) → `na`; the product has a `rating`, or the visible text matches `/\b\d(\.\d)?\s*(out of|\/)\s*5\b|\b\d+\s+reviews?\b/i` → `pass`; otherwise `warn`, fix `reviews-server-rendered`, summary names the vendor without blaming it. `data` is `{ vendors }` (vendor names of the loaders found) whenever a loader is present.

**`read.metadata-in-head`** — required: `title`, `description`, `og:title`, `og:description`, `og:image`.
| Condition | Status |
|---|---|
| page not readable | `unknown` |
| no title anywhere | `fail`, fix `meta-open-graph` |
| any required item only in the body | `warn`, fix `next-metadata-in-head` when the platform is `nextjs`, else `meta-open-graph` |
| any required item absent | `warn`, fix `meta-open-graph` |
| otherwise | `pass` |

`data` is `{ missing, inBodyOnly }`.

**`read.semantic-html`**: page not readable → `unknown`. Issues: `h1` count is not 1; no `main` landmark; no `lang`; 3 or more images with alt coverage below `THRESHOLDS.altCoverageMin`; 1 or more form controls with label coverage below `THRESHOLDS.labelCoverageMin`. No issues → `pass`; otherwise `warn`, fix `semantic-html`, one detail per issue. Never `fail`.

- [ ] **Step 3: Run** `pnpm test lib/audit`. Expected: the new tests FAIL.
- [ ] **Step 4: Implement** `facts.ts` and the eleven `run` functions. Summaries are one sentence, specific to the site, in plain language.
- [ ] **Step 5: Run.** Expected: PASS.
- [ ] **Step 6: Commit** `feat: reach and read checks`.

---

### Task 12 [P]: Google and Agents checks

**Files:**
- Modify: `lib/audit/checks/google-*.ts` (4), `lib/audit/checks/agents-*.ts` (3)
- Test: one `*.test.ts` beside each check

**Interfaces:**
- Consumes: `makeSnapshot`, `makePage`, `pageReadable` and `productContext` (`lib/audit/context.ts`), `extractStructuredData`, `extractProduct`, `findNodes`, `PLATFORM_MANAGED`. Do not import `lib/audit/facts.ts` (it belongs to the Reach/Read task, which may be built at the same time).

- [ ] **Step 1: Write one test file per check** covering every row.

**`google.jsonld-valid`** — looks at the input page and, when present, the sample product page.
| Condition | Status |
|---|---|
| input page not readable | `unknown` |
| any block with `ok: false` | `fail`, detail gives the block index and parser message |
| at least one block, all valid | `pass`, summary lists the types |
| no blocks | `info` (notes microdata types if any) |

**`google.product-listing`**
| Condition | Status |
|---|---|
| input page not readable | `unknown` |
| `siteType` is `site` | `na` |
| store, no readable product context | `unknown` |
| no product node | `fail`, fix `product-jsonld`, `data.missingRequired: ['Product']` |
| missing any of: `name`; at least one image; an `Offer` (not `AggregateOffer`) with `price > 0` and `priceCurrency` | `fail`, `data.missingRequired` lists them (`'name'`, `'image'`, `'offers.price'`, `'offers.priceCurrency'`, `'single Offer'`) |
| otherwise | `pass`, `data.missingRequired: []` |

**`google.product-recommended`**: no product node (or the same early exits as above) → `na`/`unknown` accordingly; missing any of `availability`, `brand`, identifier (`gtin`, `mpn` or `sku`), `description`, rating (`rating` or `reviewCount > 0`), `shippingDetails`, `hasMerchantReturnPolicy` → `warn`, fix `product-jsonld`, `data.missingRecommended` lists them by those names; none missing → `pass`.

**`google.organization`**: input page not readable → `unknown`; `pageType` is not `home` → `na`; an `Organization`, `LocalBusiness`, `Store`, `OnlineStore` or `Corporation` node with `name` and `url` → `pass`; otherwise `warn`, fix `organization-jsonld`. Never `fail`.

**`agents.ucp-profile`**: input page not readable → `unknown`; `siteType` is `site` → `na`; `ucp.state` `unknown` → `unknown`; `present` and `valid` → `info`, capabilities listed in plain language, `handledByPlatform: true` on Shopify; `absent` or invalid → `info` (on Shopify the summary says it is normally served by the platform and may be off for password-protected or headless stores).

**`agents.discovery-files`**: `llms.state` is `unknown` and (`agentsMd` is `null` or its state is `unknown`) → `unknown`; otherwise `info` — present: names the files found, `handledByPlatform: true` on Shopify; absent: says it is optional and that most `llms.txt` files are never fetched, fix `agents-files`.

**`agents.markdown-negotiation`**: `markdown.state` `unknown` → `unknown`; `supported` → `info`; `unsupported` → `info` (says this is normal).

- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** the seven `run` functions.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: google eligibility and agent protocol checks`.

---

### Task 13: `runAudit`, report builder and runtime

**Files:**
- Create: `lib/audit/run-audit.ts`, `lib/report/build-report.ts`, `lib/server/runtime.ts`
- Test: `lib/audit/golden.test.ts`, `lib/report/build-report.test.ts`, `lib/server/runtime.test.ts`

**Interfaces:**
- Consumes: Tasks 3–12.
- Produces:

```ts
// run-audit.ts
export interface AuditDeps { fetch: SafeFetch; selfOrigins: readonly string[]; region?: string | null; now?: () => Date }
export type StartedAudit = { ok: true; input: AuditInput; plan: CollectionPlan; report: Promise<AuditReport> } | { ok: false; error: { code: AuditErrorCode; message: string } };
export function startAudit(rawUrl: string, deps: AuditDeps): StartedAudit; // synchronous validation; report never rejects
export function runAudit(rawUrl: string, deps: AuditDeps): Promise<AuditResult>;
export function runChecks(s: Snapshot): CheckResult[];                      // a check that throws becomes { status: 'unknown', summary: 'This check could not run.' }
// build-report.ts
export function buildBotView(s: Snapshot): BotView;
export function buildFixContext(s: Snapshot, results: readonly CheckResult[]): FixContext;
export function buildReport(s: Snapshot, results: readonly CheckResult[], score: ScoreResult, meta: { region: string | null }): AuditReport;
// runtime.ts
export interface Runtime {
  fetch: SafeFetch; cache: ReportCache; limiter: RateLimiter; gate: ConcurrencyGate; region: string | null;
  peek(rawUrl: string): Promise<AuditReport | null>;                              // cache only; never fetches; null for an invalid URL
  audit(rawUrl: string): Promise<{ result: AuditResult; cache: 'hit' | 'miss' }>; // cached, and de-duplicated while in flight
}
export function createRuntime(env: Record<string, string | undefined>, overrides?: Partial<Pick<Runtime, 'fetch' | 'cache'>>): Runtime;
export function getRuntime(): Runtime;                                      // lazy singleton over process.env
```

- [ ] **Step 1: Write `golden.test.ts`.** Start the fixture server once; for each column run `runAudit(publicOrigin + path, { fetch: createFixtureFetch(server), selfOrigins: ['https://botside.example'] })` and assert the status of all 18 checks. P pass · W warn · F fail · I info · N na · U unknown.

| Check | tidewater `/` | lumen product | northlight `/` | fernhill product | loopcart `/` | guarded `/` | staging `/` | closed `/` | brightside product | streamed `/` | flaky `/` | catchall `/` |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| reach.fetch | P | P | P | P | P | W | P | U | P | P | U | P |
| reach.robots-ai | P | W | P | P | P | P | P | F | P | P | F | P |
| reach.indexability | P | P | P | P | P | U | F | U | P | P | U | P |
| reach.sitemap | P | P | P | P | W | U | P | U | P | P | U | W |
| reach.redirects-canonical | P | P | P | P | P | U | P | U | P | P | U | P |
| reach.content-signals | I | I | I | I | I | I | I | I | I | I | U | I |
| read.raw-text | P | P | P | P | F | U | P | U | P | P | U | P |
| read.key-facts | W | W | N | P | N | U | N | U | P | N | U | N |
| read.reviews-visible | N | W | N | N | N | U | N | U | P | N | U | N |
| read.metadata-in-head | P | P | W | P | W | U | P | U | P | W | U | P |
| read.semantic-html | P | W | P | P | W | U | P | U | P | P | U | P |
| google.jsonld-valid | P | P | I | P | I | U | I | U | P | I | U | I |
| google.product-listing | P | P | N | P | N | U | N | U | P | N | U | N |
| google.product-recommended | W | W | N | W | N | U | N | U | P | N | U | N |
| google.organization | W | N | W | N | W | U | W | U | N | W | U | W |
| agents.ucp-profile | I | I | N | I | N | U | N | U | I | N | U | N |
| agents.discovery-files | I | I | I | I | I | U | I | U | I | I | U | I |
| agents.markdown-negotiation | I | I | I | I | I | U | I | U | I | I | U | I |

Also assert: `score.assessable` is `false` for guarded, closed and flaky; `score.capped` is `true` for loopcart and staging; `detection.platform` is `shopify`, `shopify`, `webflow`, `wordpress`, `html`, `html`, `html`, `html`, `html`, `nextjs`, `html`, `html`; tidewater's `samplePage` is its product URL; lumen's `fixContext.robots.blockedSearch` equals `['PerplexityBot']` and `blockedTraining` contains `GPTBot` and `ClaudeBot`; tidewater's `fixContext.robots.policiesBlocked` is `true`. For `hostile`: the audit resolves `ok`, `google.jsonld-valid` is `fail`, and `JSON.stringify(report)` round-trips. If a cell disagrees with the implementation, the design intent in the "Fixture sites" table decides: fix the fixture or the check, never the expectation, and record any ruling in `docs/decisions.md`.

- [ ] **Step 2: Write `build-report.test.ts`.** `buildBotView`: the excerpt is the product context's visible text when there is one, else the input page's, cut at `LIMITS.botViewMaxChars` with `truncated: true`; for an unreadable page the excerpt is empty and every fact is `unknown`; store pages list the four product facts with labels `Product name`, `Price`, `Availability`, `Description`. `buildFixContext` copies `data` from the check results into the matching fields, takes `siteName` from `og:site_name` (else `null`) and `sitemapUrl` from the first robots `Sitemap:` line. `buildReport` output contains no property named `html`, `facts` or `structured`, and is under 500 KB for every golden fixture.

- [ ] **Step 3: Write `runtime.test.ts`.** **Review Focus 5:** two concurrent `audit()` calls for the same URL invoke the injected fetch for one audit only and resolve to the same report. A second call after completion returns `cache: 'hit'` with zero further fetches, and `peek()` returns the report without fetching (and `null` before any audit). `https://Tidewater.example/#x` and `https://tidewater.example/` share one cache entry. An invalid URL returns `{ ok: false }` and is not cached. `createRuntime({ VERCEL: '1', BOTSIDE_FIXTURE_ORIGINS: '…' })` ignores the fixture origins. `region` is `VERCEL_REGION` or `null`.

- [ ] **Step 4: Run.** Expected: FAIL.
- [ ] **Step 5: Implement.** `startAudit` normalises the input (`invalid-url`, `blocked-url`), rejects self-scans (`self-scan`), builds `AuditInput`, calls `collect`, and chains `runChecks` → `scoreChecks` → `buildReport`. The runtime builds its `SafeFetch` with `botUserAgent()`, `selfOrigins: [siteUrl()]` and `hostMap: parseFixtureOrigins(env)`; its cache is `createReportCache(runtimeStore())`.
- [ ] **Step 6: Run** `pnpm test`. Expected: PASS (whole suite).
- [ ] **Step 7: Commit** `feat: runAudit pipeline, report builder and cached runtime`.

---

### Task 14: `POST /api/audit`

**Files:**
- Create: `app/api/audit/route.ts`, `test/e2e/api-audit.spec.ts`
- Modify: `README.md` (replace the stub with a short "What works today" section and the dev commands)

**Interfaces:**
- Consumes: `getRuntime` (`peek` for the cache-hit row, then limits, then `audit`), `problem`, `normalizeInput`, `isSelfScan`, `RATE`.
- Produces: `POST /api/audit` — body `{ "url": string }`; `200` `{ ok: true, report }` with headers `Cache-Control: no-store`, `X-Robots-Tag: noindex`, `X-Botside-Cache: hit|miss`. `export const maxDuration = 60`.

| Condition | Response |
|---|---|
| `Sec-Fetch-Site` present and not `same-origin` or `none` | `403` `cross-site` |
| body is not JSON, or `url` is missing or not a string | `400` `invalid-request` |
| URL policy failure | `400` with code `invalid-url` or `blocked-url` |
| target is this deployment's own `/report` or `/api/*` (request origin or `siteUrl()`), or the request's user agent contains `BotsideBot` | `400` `self-scan` |
| cache hit | `200`, no limits consumed |
| per-IP limit (`RATE.perIpScans` per `RATE.windowMs`; IP = first `x-forwarded-for` entry, else `x-real-ip`, else `unknown`) | `429` `rate-limited` + `Retry-After` |
| per-target-host limit (`RATE.perHostScans`) | `429` `rate-limited` + `Retry-After` |
| concurrency gate full | `503` `busy` + `Retry-After: 5` |
| unexpected error | `500` `internal` (no stack or message leaked) |

Any method other than POST → `405`.

- [ ] **Step 1: Write `test/e2e/api-audit.spec.ts`** using Playwright's `request` fixture. Every test sends its own `x-forwarded-for` value. Reset the fixture log through `http://127.0.0.1:4199/__reset` before counting.
  - A scan of `https://tidewater.example/` → 200, `report.detection.platform === 'shopify'`, `reach.fetch` is `pass`, `read.key-facts` is `warn`, `X-Botside-Cache: miss`; the same request again → `hit`, and `/__log` shows no new requests.
  - `{ "url": "http://127.0.0.1/" }` → 400 with `code: 'blocked-url'` and `content-type: application/problem+json`.
  - `{ "url": "http://127.0.0.1:3100/api/audit" }` → 400 (`blocked-url` or `self-scan`).
  - Header `Sec-Fetch-Site: cross-site` → 403. `GET /api/audit` → 405. A non-JSON body → 400.
  - Seven scans of `https://behaviors.example/ok?n=1..7` from one IP → the seventh is 429 with a `Retry-After` header.
  - The response has `x-robots-tag: noindex` and no `access-control-allow-origin` header.
- [ ] **Step 2: Run** `pnpm test:e2e`. Expected: the new spec FAILS.
- [ ] **Step 3: Implement the route** following the table top to bottom. Read `node_modules/next/dist/docs/` on Route Handlers first.
- [ ] **Step 4: Run** `pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e`. Expected: all pass.
- [ ] **Step 5: Update `README.md`** with what M1 delivers and how to run `pnpm dev`, `pnpm fixtures`, `pnpm test` and `pnpm test:e2e`.
- [ ] **Step 6: Commit** `feat: POST /api/audit with caching and abuse limits`.

---

### Task 15: M1 hardening (deferred review items)

Added during execution. Collects the non-blocking findings that task reviews of Tasks 1–9 deferred, so none is lost before the milestone pull request. Each item is small; each gets a test where it changes behaviour.

**Files:**
- Modify: `lib/fetch/safe-fetch.ts`, `lib/fetch/read-body.ts`, `lib/fetch/dns-lookup.ts`, `lib/fetch/dns-lookup.test.ts`, `lib/fetch/safe-fetch.test.ts`, `lib/parse/robots.test.ts`, `test/helpers/snapshot.ts`, `test/helpers/snapshot.test.ts`, `lib/audit/score.test.ts`, `lib/http/problem.ts`, `lib/http/problem.test.ts`, `lib/cache/report-cache.ts`, `vitest.config.mts`, `docs/decisions.md`

**Interfaces:** no public signature changes.

- [ ] **Step 1 — fetch layer (security):**
  - Refuse unsolicited `zstd` as well as `br` (Node 22's zstd decoder is experimental; neither encoding is advertised). Mirror whatever `guarded-fetch` already does for a blocked `br` response, and test a zstd-encoded response.
  - `SafeFetch` never throws, including on bad options: numeric options (`maxBytes`, `timeoutMs`) that are not finite and ≥ 0 fall back to their defaults (today `maxBytes: NaN` silently removes the cap), and the timer/`AbortSignal.any` setup moves inside the `try`. Tests for `maxBytes: NaN`, `timeoutMs: -1` and a non-signal `signal`.
  - Test `untilAborted`: an injected `lookup` that never settles, `timeoutMs: 100` → `timeout`.
  - Add 6to4 (`2002::/16`) and Teredo (`2001::/32`) rows to the `isPublicAddress` table.
  - c-ares settings account for the number of configured name servers, so an unanswered lookup still ends as `dns` before the request deadline with two or more servers (or, if that cannot be made reliable, correct the decisions-log line that assumes one server).
- [ ] **Step 2 — DNS test robustness:** schedule the abort in the cancellation tests only after the fake DNS server is up and `dns.setServers` has run; widen timing margins so a loaded CI runner cannot flake them; add a preventive guard (spy on `dns.promises.Resolver.prototype.resolve4`/`resolve6`) that throws unless the resolver's servers are the fake server, so no test can ever send a DNS packet to a real resolver.
- [ ] **Step 3 — robots tests:** assert that `robots-parser` returns a boolean for every differential triple; pin that a `*` group containing only a `Content-Signal` line merges with the next group (RFC-correct); pin that a truncated body without a line break becomes an empty `ok` file, and that `User-agent: *foo` names no crawler.
- [ ] **Step 4 — snapshot helper:** `makePage({ result: { ok: undefined, … } })` must merge, not replace (compare `ok` only when the override sets it); correct the JSDoc that says every call returns fresh objects; document in the `makeSnapshot` JSDoc how to override one record (`records: { ...makeSnapshot().records, llms: … }`) and that a failed fetch is passed whole via `failFetch()`.
- [ ] **Step 5 — scoring and HTTP:** add the two critical-fail-plus-coverage-floor tests (`read.raw-text` fail with the three Reach critical checks `unknown` → not assessable, coverage reason, `capped: false`; `reach.fetch` fail with `read.raw-text` `unknown` → content reason, `capped: false`); `problem()` takes reason phrases for every status from `node:http`'s `STATUS_CODES`; correct the `runtimeStore()` docstring (the library falls back internally, so its `catch` guards only unexpected throws).
- [ ] **Step 6 — docs and tooling:** reword the decisions-log lines that overstate privacy (a SHA-256 of an IPv4 address is pseudonymous, not anonymous) and that say runtime-cache errors reject; fix the CI decisions line that says "since v5"; silence Vitest 5's end-of-run `isolate` hint through its documented config option (verify the option name in `node_modules/vitest`), keeping per-file isolation.
- [ ] **Step 7 — verify and commit:** `pnpm check` with pristine output (no isolate hint), `npx prettier --check .`, then one commit per step.
