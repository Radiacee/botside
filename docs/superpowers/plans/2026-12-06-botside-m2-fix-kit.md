# Botside M2 — Fix Kit, Catalog Sample and Report Exports Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The fix kit behind every Botside report: pure generators for all 14 fixes with per-platform snippets that are parsed, executed where possible and proven inert in tests; a Shopify catalog sample with gap rules and CSV; and Markdown and client-email exports of a report.

**Architecture:** Pure library code in `lib/` on the Milestone 1 contracts. A fix is a pure `FixGenerator` in `lib/fixes/<fix-id>.ts`. Liquid and PHP snippets are static templates selected by booleans, enums and Botside's own crawler list; a scanned string reaches any other snippet only through `lib/fixes/escape.ts`. The catalog sample fetches through an injected `SafeFetch` behind the robots gate that collection uses. Exports are pure functions of an `AuditReport`. Milestone 2 adds no route, no page and no component.

**Tech Stack:** TypeScript 5.9.3 · Vitest 5 · the Milestone 1 modules (zod 4, cheerio, `robots-parser` as test oracle) · the TypeScript compiler API (already installed) · new devDependencies, test-only and pinned exactly: `@shopify/liquid-html-parser` 2.12.3, `php-parser` 3.7.0, `liquidjs` 10.31.0

**Spec:** `docs/superpowers/specs/2026-12-05-botside-design.md` — read §5.2, §7.1, §9, §9.1, §10, §14 and Appendix A before starting any task.

**Base:** branch `m2-fix-kit`, cut from `m1-engine` after Milestone 1's Task 14 and final fix wave are merged. Line numbers and private helper names quoted below are those of `m1-engine` at `04ccbb5`; if the fix wave moved one, follow the code and say so in your report.

## Global Constraints

Carried over from Milestone 1:

- Node 22.x, pnpm. `typescript` is pinned to exactly `5.9.3`. `@playwright/test` is pinned to exactly `1.63.0`. Never run `playwright install` in the build sandbox (`PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers` is preset).
- No network except `registry.npmjs.org`. Tests never contact real hosts; they use the fixture server. `pnpm build` must succeed offline (no `next/font/google`).
- `lib/` imports nothing from `next/*`. Only files under `lib/fetch/` may call `fetch`, `undici` or `dns`.
- Before writing a Next.js snippet, read the relevant page under `node_modules/next/dist/docs/`. Next 16.5 traps: Cache Components is on; `params`, `searchParams`, `headers()` are async; segment config exports other than `maxDuration` are unsupported; `middleware.ts` is `proxy.ts`; `next lint` is gone (run `eslint .`).
- A field that could not be read is `unknown`, never "missing". Checks never throw; they return a status. The same holds for Milestone 2: generators, the catalog sample and the exports never throw and never reject.
- Tests assert per-check statuses. Only `lib/audit/score.test.ts` asserts score numbers. (An export test may compare against `report.score.score`, never against a literal.)
- Fixture brands are fictional and use `.example` hostnames. No real brand, client or person names anywhere in the repo. Exception: names of real platforms, themes, plugins, vendors and crawlers that Botside detects or documents (Shopify and its Horizon theme, Webflow, WordPress, WooCommerce, Yoast, Rank Math, review-widget vendors, Cloudflare, Imperva, crawler operators) are allowed where they describe real behaviour. The hire link `https://daveloper.space` (spec §5.1) is the only personal URL, and it lives in `lib/config.ts` only.
- No `dangerouslySetInnerHTML`. Scanned content is never rendered as HTML. (The word appears inside the generated Next.js JSON-LD snippets, which copy the pattern of `node_modules/next/dist/docs/app/guides/json-ld.md`. That is snippet text, not Botside rendering HTML.)
- The only user agent Botside sends is `botUserAgent()`. Never imitate another crawler.
- Leaf tasks (3–8) do not edit `package.json`, the lockfile, `lib/ids.ts`, `lib/types.ts`, `lib/config.ts`, `lib/audit/registry.ts`, `lib/fixes/registry.ts`, `lib/fixes/escape.ts`, `lib/fixes/vocabulary.ts` or anything under `test/helpers/`. If one of them needs changing, stop and report it.
- Conventional commit messages. Implementers commit their own work and never push.
- Unit tests sit beside the code as `*.test.ts`. Run one file with `pnpm test <path>`.
- Platform facts verified against documentation are in the spec's Appendix A. Items in Appendix B are unverified: treat them as soft signals and keep them easy to change.

New in Milestone 2 (the snippet safety rules of spec §9.1, made concrete):

- **S1 — no context strings in Liquid or PHP.** A Liquid or PHP snippet depends on the `FixContext` only through its booleans and enums and through which of Botside's own crawler tokens (`AI_BOTS`) its arrays name. Its text is byte-identical when every string in the context is replaced by any other string that is not such a token. Snippets read values from platform variables (`product.title`, `get_bloginfo( 'name' )`).
- **S2 — one door for scanned strings.** `origin`, `host`, `siteName`, `theme`, `sitemapUrl` and every member of the context's string arrays are scanned or untrusted. They reach a snippet, a filename, a caveat, an instruction or an export only through a function of `lib/fixes/escape.ts` (or, for arrays, `lib/fixes/vocabulary.ts`, which keeps known members and drops the rest). `theme` is not used at all. No scanned string is ever placed in a comment.
- **S3 — JSON-LD.** JSON-LD that Botside writes is produced by `safeJson` (JSON serialisation with `<`, `>`, `&`, `{`, `}`, U+2028 and U+2029 written as `\uXXXX`). JSON-LD that a snippet writes on the merchant's site escapes `<` itself: Liquid with one `replace` over the whole block, PHP with `JSON_HEX_TAG`, TSX with `.replace(/</g, '\\u003c')`.
- **S4 — robots.txt.** Every line is built from Botside constants. The only scanned value is a sitemap URL, through `safeUrl`. No CR or LF from input can reach the output.
- **S5 — no invented facts.** A value the merchant must supply is a `REPLACE_WITH_…` token, never a plausible sample (no sample price, rating, return window or shipping cost). In Liquid and PHP, merchant-supplied terms are variables that start empty, and the block that prints them is skipped while they are empty.
- **S6 — only listed platform APIs.** A snippet uses only the Liquid objects, filters and tags, PHP functions and hooks, and Next.js APIs listed under "Platform API allowlist". Adding one needs a source and a row in `test/helpers/platform-apis.ts`.
- **S7 — every snippet is parsed in tests** by the parser for its language, and Liquid and TypeScript snippets whose output matters are also executed (rendered with `liquidjs`, or evaluated in `node:vm`) and their output parsed.
- **S8 — honest copy.** Titles, `why` texts, caveats, instructions, the summary sentence and the email claim nothing beyond the evidence scope of the check they serve (spec §6). They never promise citations, rankings, traffic or sales. The words `boost`, `skyrocket`, `supercharge`, `dominate`, `unlock`, `guarantee`, `rank higher`, `more traffic`, `more sales`, `10x` and `game-changing` do not appear.
- **Purity.** A generator is synchronous and pure: no clock, no randomness, no I/O, no mutation of its argument; the same context gives a deep-equal `Fix`.
- **Text hygiene.** Snippet `code` uses LF only, ends with exactly one newline, has no tab and no trailing space, and is at most 8,000 characters. Indentation is two spaces (four in PHP). A snippet has at most 5 caveats of at most 300 characters each; each is one or two full sentences.

## Review Focus

1. **Host names and site names that are template code.** `new URL('https://{{7*7}}.example')` is a valid URL in Node, and `og:site_name` is free text. Either one inside Liquid, PHP, a comment or an unescaped literal runs on the merchant's site, or in the Jekyll, Nunjucks or Go template a "plain HTML" snippet gets pasted into. → S1 and S2; Task 2 (`safeOrigin` refuses a host outside `[a-z0-9._-]`; the contract test "ignores every string in the context in Liquid and PHP"); Task 9 (the hostile fixture's report in all 14 fixes × 5 platforms).
2. **A robots.txt group that names a crawler replaces `*` for that crawler** (RFC 9309 §2.2.1); it does not add to it. "Allowing" an AI crawler with its own `User-agent` / `Allow: /` group opens `/checkout`, `/cart` and `/admin` to it on Shopify and WordPress. → the robots fix never emits a named allow group. Task 3 evaluates every generated robots.txt, rendered Liquid template and `app/robots.ts` result with Botside's parser and `robots-parser`: each AI search and user crawler gets exactly the verdict of `*` on every tested path.
3. **`htmlLimitedBots` replaces Next.js's built-in list** (`node_modules/next/dist/server/lib/streaming-metadata.js`). A snippet that lists only AI crawlers moves Slackbot, Twitterbot and facebookexternalhit to streamed metadata and breaks link previews. → Task 5: the snippet's pattern contains the installed default (read from `node_modules/next/dist/shared/lib/router/utils/html-bots.js` as text) and matches every `AI_BOTS` crawler, `Slackbot` and `facebookexternalhit`.
4. **Placeholder facts published as real ones.** A sample price or a default "30-day returns" pasted unedited into structured data states something false about the merchant, and Google asks that structured data match the visible page. → S5; Task 4: every fill-in value matches `/^REPLACE_WITH_[A-Z0-9_]+$/`; an unedited Liquid snippet renders no return policy and no shipping details; the PHP snippet's term variables are empty strings.
5. **Catalog fields that were never read reported as gaps.** `/products.json` carries no barcode. Calling the 40 products whose `/products/<handle>.js` was not fetched, or the ones where that fetch answered 404, was disallowed by robots.txt or ran out of budget, "missing a barcode" is a false finding. → Task 7: a rule is judged only on a field that was read; the tidewater integration test pins which rows are `missing` and which are `unknown`, and the summary sentence counts them apart.

## File Structure

```
lib/ids.ts                 + CATALOG_GAP_IDS
lib/types.ts               + catalog contracts, report sections, ReportFix (Fix, Snippet and FixContext are unchanged)
lib/config.ts              + CATALOG, EXPORT, AUTHOR
lib/audit/gate.ts          robots gate and fetch guards shared by collection and the catalog sample (moved out of collect.ts)
lib/report/sections.ts     the report's sections (spec §5.2) and the fix-list order
lib/fixes/                 meta.ts  registry.ts  escape.ts  vocabulary.ts  <fix-id>.ts (14)  robots-txt.ts  shopify-robots.ts
                           *.test.ts beside each  kit.test.ts  __snapshots__/<fix-id>/*.txt
lib/catalog/               shopify.ts (sample, gap rules, summary)  csv.ts
lib/report/                to-markdown.ts  client-email.ts  exports.test.ts
test/helpers/              report.ts  fix-context.ts  snippet-parsers.ts  liquid-render.ts  platform-apis.ts  fix-contract.ts
docs/decisions.md          Milestone 2 rulings and the calibration list
```

`lib/catalog/csv.ts` is separate from `shopify.ts` (the spec's module map names one file) so that each file keeps one responsibility; record it in `docs/decisions.md`.

## Execution order

Tasks 1 and 2 run alone, in that order: they hold every shared contract, dependency and test helper. Tasks 3 to 8 are marked **[P]**: they touch disjoint files and may run in parallel, at most three at once (for example 3, 4 and 5, then 6, 7 and 8). Task 9 runs last and alone; it is the only task that runs `pnpm test:e2e`. Snapshot files of different tasks live in different folders under `lib/fixes/__snapshots__/`.

## Verified facts (planner, 2026-12-06)

Read from the published packages and from the checkout. Re-verify each from the installed package before relying on it; if one no longer holds, stop and report.

| # | Fact | Where to verify |
|---|---|---|
| V1 | `@shopify/liquid-html-parser` 2.12.3: `ASTBuildOptions` requires both `mode` and `allowUnclosedDocumentNode` when options are passed. `toLiquidHtmlAST` **does not read `mode`**: malformed markup (`{{ product.title \| }}`, `{{ 7*7 }}`, `{% assign x = %}`, `{% if a == %}`, an unknown tag) is kept as a raw string in `node.markup` instead of throwing. Unclosed tags, unclosed `{{` and stray or unclosed HTML elements do throw `LiquidHTMLASTParsingError`. | `node_modules/@shopify/liquid-html-parser/dist/ast.d.ts`, `dist/ast.js` |
| V2 | The same package exports `walk`, `NodeTypes` and `TAGS_WITHOUT_MARKUP` (`style, schema, javascript, else, break, continue, comment, raw, doc`). A `LiquidBranch` has `name` `null` (first branch), `'else'`, `'elsif'` or `'when'`. The inline comment tag `{% # … %}` parses as an unknown tag named `#`. | same |
| V3 | `php-parser` 3.7.0: `new Engine({ parser: { suppressErrors: false }, ast: { withPositions: true, withSource: true } }).parseCode(code, 'snippet.php')` throws `SyntaxError` on a parse error. Text before `<?php` or after `?>` becomes an `inline` node. An unterminated single-quoted string at the end of the file parses **without** an error; its `string` node has a `raw` that does not end in a quote. | `node_modules/php-parser/types.d.ts` |
| V4 | TypeScript 5.9.3: `ts.transpileModule(code, { fileName, reportDiagnostics: true, compilerOptions })` returns syntax diagnostics. A `ts.createProgram` over one in-memory file under the repo root, with a compiler host that serves that file and delegates everything else, type-checks it against the installed `next` types in under a second. | `node_modules/typescript/lib/typescript.d.ts` |
| V5 | Next.js 16.5.0: a configured `htmlLimitedBots` replaces the default pattern (`const pattern = htmlLimitedBots \|\| HTML_LIMITED_BOT_UA_RE_STRING`), and the pattern is compiled with the `i` flag. The default is `HTML_LIMITED_BOT_UA_RE` in `shared/lib/router/utils/html-bots.js`. `/.*/` is the documented way to turn streaming metadata off. | `node_modules/next/dist/server/lib/streaming-metadata.js`, `…/html-bots.js`, `node_modules/next/dist/docs/app/api-reference/config/next-config-js/htmlLimitedBots.md` |
| V6 | `liquidjs` 10.31.0 processes backslash escapes inside string literals (`'\u003c'` becomes `<`); Shopify's Liquid does not. A template that must write the six characters `\u003c` in both engines builds them with `'%5Cu003c' \| url_decode`. `liquidjs` has no `image_url` filter; the render helper registers a stub. | `node_modules/liquidjs/dist/` |
| V7 | Vitest 5.1.2 has `await expect(text).toMatchFileSnapshot(path)`. | `node_modules/vitest/dist/index.d.ts` |
| V8 | `new URL('https://{{7*7}}.example/').host` is `{{7*7}}.example`; quotes, `$`, backticks, `;`, `(`, `)`, `=`, `&`, `*`, `!` and `,` are also accepted in a host, while `<`, `>`, `%`, spaces and line breaks are not. | `node -e` |
| V9 | The build sandbox has `/usr/bin/php` (8.3). CI may not. | `php --version` |
| V10 | `@shopify/theme-check-docs-updater` 4.1.0 bundles Shopify's Liquid reference as `data/objects.json`, `data/filters.json` and `data/tags.json`. That revision has no `agents` object. It is **not** a dependency: fetch it with `npm pack` into your scratch folder when you need to check a Liquid name. | `npm pack @shopify/theme-check-docs-updater@4.1.0` |

Read on shopify.dev through Shopify's documentation search (not in Appendix A, cannot be re-read from the sandbox, listed for calibration in Task 1):

| # | Fact | Page |
|---|---|---|
| D1 | The documented `robots.txt.liquid` loop and its three customisations (add a rule inside the `*` group with `group.user_agent.value == '*'`; skip a rule with `unless rule.directive == 'Disallow' and rule.value == '/policies/'`; plain-text groups after the loop). "Rendered template output doesn't always match Shopify's generated file exactly." The search result flattens white space, so the line layout below is the planner's reading of the page's code block. | `/docs/storefronts/themes/seo/robots-txt` |
| D2 | `agents.md.liquid` renders with only `request` and `agents`; `shop` and the other global objects render blank there. The page's example uses `agents.store_name`, `store_url`, `ucp_discovery_url`, `mcp_endpoint_url`, `ucp_versions` (with `forloop.first`), `sitemap_url` and `currency`, and warns against printing contact details. | `/docs/storefronts/themes/architecture/templates/agents-md-liquid` |
| D3 | `structured_data` takes no parameters: "To output a different structure, write your own JSON-LD in your theme." The Horizon theme calls it in `sections/product-information.liquid`. Its example output for a product without variants carries `"@id": "/products/<handle>#product"`. | `/docs/api/liquid/filters/structured_data` |
| D4 | The documented head: `<title>{{ page_title }}…</title>` and `<meta name="description" content="{{ page_description \| escape }}">`. Shopify adds `og:image` tags itself when a theme has none. | `/docs/storefronts/themes/seo/metadata`, `/docs/api/liquid/objects/page_image` |
| D5 | `reviews.rating` (type `rating`) and `reviews.rating_count` are standard metafields that review apps are asked to write; they are not visible in the Shopify admin. | `/docs/apps/build/metafields/list-of-standard-definitions` |

D1's default template, as this plan uses it (Tasks 2, 3 and 6 copy it from here):

```liquid
{% for group in robots.default_groups %}
  {{- group.user_agent }}

  {%- for rule in group.rules -%}
    {{ rule }}
  {%- endfor -%}

  {%- if group.sitemap != blank -%}
    {{ group.sitemap }}
  {%- endif -%}
{% endfor %}
```

## Fix matrix (referenced by Tasks 1–6 and 9)

Every generator returns a `snippets` entry for each platform marked below, whatever `ctx.platform` is; `ctx.platform` only tunes caveats. `lang: 'tsx'` also covers `.ts` files. `instr.` means `kind: 'instructions'`, `lang: 'md'`, no `filename`.

| Fix ID | shopify | html | wordpress | webflow | nextjs |
|---|---|---|---|---|---|
| `robots-ai-rules` | code · liquid · `templates/robots.txt.liquid` | code · txt · `robots.txt` | code · php · `botside-robots.php` | instr. | code · tsx · `app/robots.ts` |
| `robots-unblock-policies` | code · liquid · `templates/robots.txt.liquid` | instr. | instr. | instr. | instr. |
| `product-jsonld` | code · liquid · `snippets/botside-product-jsonld.liquid` | code · html | code · php · `botside-product-schema.php` | code · html | code · tsx · `components/product-json-ld.tsx` |
| `organization-jsonld` | code · liquid · `snippets/botside-organization-jsonld.liquid` | code · html | code · php · `botside-organization-schema.php` | code · html | code · tsx · `components/organization-json-ld.tsx` |
| `meta-open-graph` | code · liquid · `snippets/botside-meta-tags.liquid` | code · html | code · php · `botside-meta-tags.php` | instr. | code · tsx · `app/layout.tsx` |
| `reviews-server-rendered` | code · liquid · `snippets/botside-product-rating.liquid` | instr. | instr. | instr. | instr. |
| `next-metadata-in-head` | — | — | — | — | code · tsx · `next.config.ts` |
| `agents-files` | code · liquid · `templates/agents.md.liquid` | code · md · `llms.txt` | instr. | instr. | code · tsx · `app/llms.txt/route.ts` |
| `noindex-removal`, `sitemap`, `app-shell-ssr`, `bot-challenge`, `content-signals`, `semantic-html` | instr. | instr. | instr. | instr. | instr. |

The spec's "code/instructions" cells for Webflow are `kind: 'code'`, `lang: 'html'`: the JSON-LD script with a leading HTML comment that says where to paste it.

**Where a snippet goes.** `Snippet` has no field for placement, and the contract stays as the spec has it. So: a `filename` says where a file-based snippet lives; a code snippet starts with a short comment in its own language that says what it does; and the first caveat of a code snippet that is not a whole file says where to paste or how to render it.

**Instructions** are Markdown: an ordered list of 2 to 7 steps, each one sentence or two, optionally followed by fenced code blocks whose info string is one of the `Snippet` languages (`txt`, `liquid`, `html`, `php`, `tsx`, `json`). The contract kit parses each fenced block by its language. Instructions name places in an admin UI only where Appendix A or the tables above confirm them; otherwise they say "in your platform's …".

## Fix metadata (Task 1 writes it; no generator changes it)

`title`, `effort`, `role` and `why` are constants: they never vary with the context.

| id | title | effort | role | why |
|---|---|---|---|---|
| `robots-ai-rules` | Let AI search crawlers through robots.txt | minutes | developer | Crawlers that follow the robots standard do not read pages that robots.txt disallows for them. Removing those rules lets AI search crawlers and assistants fetch your pages; whether they then use them is not something robots.txt decides. Opting out of AI training stays your call. |
| `robots-unblock-policies` | Let crawlers read your shipping and returns policies | minutes | developer | Your product page links to policy pages that robots.txt blocks for every crawler, so crawlers that follow robots.txt cannot read your shipping and returns terms there. |
| `product-jsonld` | Complete the product structured data | hour | developer | Google requires a name, an image and a single offer with a price and currency for merchant listings, and recommends identifiers, ratings, shipping and return details. This is a Google eligibility rule: a controlled study found no measurable effect of schema markup on AI citations. |
| `organization-jsonld` | Describe the business in structured data | minutes | developer | Organization data gives search engines the name and web address of the business. It is cheap to add, and no effect on AI citations has been measured. |
| `meta-open-graph` | Add the title, description and Open Graph tags | minutes | developer | Crawlers and link previews take the title, description and preview image of a page from the head of its HTML. |
| `reviews-server-rendered` | Put the rating in the HTML | hour | developer | A review widget that loads in the browser is invisible to crawlers that do not run JavaScript. A rating that the server prints is text they can read. |
| `next-metadata-in-head` | Serve metadata in the head to AI crawlers | minutes | developer | Next.js streams metadata into the body for user agents that are not on its HTML-limited bots list, and crawlers that do not run JavaScript look for metadata in the head. |
| `agents-files` | Publish llms.txt or agents.md (optional) | minutes | developer | Optional. These files describe a site to AI agents, but studies found that most llms.txt files are never fetched by AI crawlers and found no link to AI citations. |
| `noindex-removal` | Remove the noindex rule | minutes | developer | A page marked noindex is left out of search indexes, and Google's AI features use only indexed pages that may be quoted. Keep the rule on pages you mean to hide. |
| `sitemap` | Publish a sitemap | hour | developer | A sitemap lists the pages you want crawled and when they changed, which helps crawlers find and refresh them. |
| `app-shell-ssr` | Render the content on the server | half-day | developer | The HTML of this page is an empty shell that JavaScript fills in. AI crawlers fetch the HTML and do not run JavaScript, so they receive almost none of the content. |
| `bot-challenge` | Check how your bot protection treats AI crawlers | hour | owner | Botside's request got a bot challenge instead of the page. Botside is an unverified client, and bot protection can treat verified crawlers differently, so look at its settings before you change anything. |
| `content-signals` | State your Content-Signal preferences (optional) | minutes | owner | Optional. Content Signals let robots.txt say whether your content may be used for search, AI answers or AI training. The policy is new, and how crawlers honour it cannot be measured yet. |
| `semantic-html` | Tidy the page structure | hour | developer | Agents that browse a page use its headings, landmarks and labels to find their way. This is an emerging practice with a low weight in the score. |

## Scanned strings (referenced by Tasks 2–6, 8 and 9)

| `FixContext` field | Where it comes from | How a generator may use it |
|---|---|---|
| `platform`, `siteType`, `pageType`, `seoPlugin`, `woocommerce`, `appShell`, `robots.hasFile`, `robots.policiesBlocked`, `indexability.*` | Botside's own enums and booleans | freely |
| `origin`, `host` | the URL policy; the host may hold `{{`, quotes, `$` (V8) | only as `safeOrigin(ctx)`, which is the origin when its host is plain and `https://your-site.example` otherwise |
| `sitemapUrl` | a `Sitemap:` line of the site's robots.txt | only as `safeUrl(ctx.sitemapUrl)` (null when it is not a plain absolute http(s) URL) |
| `siteName` | `og:site_name`, cut at 100 characters | only as data: `safeJson`, `htmlAttr`, `htmlText`, `mdText`. Never in Liquid, PHP, a comment, a filename, a caveat or an instruction |
| `theme` | the page's `Shopify.theme` object | never |
| `robots.blockedSearch`, `blockedUser`, `blockedTraining` | token arrays from `reach.robots-ai` | only through `knownBots`, which returns `AI_BOTS` entries |
| `product.missingRequired`, `product.missingRecommended`, `metadata.missing`, `metadata.inBodyOnly` | names from the checks | only by `includes('<known name>')` |
| `reviews.vendors` | vendor names from the widget table | only through `knownVendors` |
| `challengeVendor` | vendor name from the challenge table | only through `knownChallengeVendor` |

## Platform API allowlist (Task 2 writes it into `test/helpers/platform-apis.ts`)

Source codes: **A** spec Appendix A · **P** Shopify's Liquid reference data (V10) · **D1–D5** the shopify.dev rows above · **N** the Next.js docs or types in `node_modules/next` · **C** not confirmed by any of these: stable, long-documented API named from the planner's knowledge; it goes on the calibration list.

**Shopify Liquid.** Objects and properties: `robots.default_groups` (A, P) · `group.user_agent`, `group.user_agent.value`, `group.rules`, `group.sitemap`, `rule.directive`, `rule.value` (P, D1) · `product.id`, `.title`, `.url`, `.description`, `.vendor`, `.featured_image`, `.variants`, `.has_only_default_variant` (P) · `product.metafields.reviews.rating.value` with `.rating` and `.scale_max`, `product.metafields.reviews.rating_count.value` (A, P) · `variant.id`, `.title`, `.sku`, `.barcode`, `.price`, `.available` (P) · `shop.name`, `shop.url`, `shop.brand.logo` (P) · `cart.currency.iso_code` (P) · `request.page_type` with the values `index` and `product` (P) · `page_title`, `page_description`, `page_image`, `canonical_url` (P, D4) · `agents.store_name`, `.store_url`, `.ucp_discovery_url`, `.mcp_endpoint_url`, `.ucp_versions`, `.currency`, `.sitemap_url` (A, D2) · `forloop.first` (P). Filters: `json`, `append`, `prepend`, `replace`, `url_decode`, `strip_html`, `strip`, `truncate`, `divided_by`, `plus`, `round`, `escape`, `image_url` (all P). Tags: `assign`, `capture`, `comment`, `for`, `if`, `unless`, `liquid` and their `else` / `end…` forms (P). Local variables a snippet assigns itself are allowed.

**WordPress and WooCommerce PHP.** Hooks: `robots_txt` with `( $output, $public )` (A) · `woocommerce_structured_data_product` with `( $markup, $product )` (A; the signature is an Appendix B item) · `wp_head` (C). Functions: `add_filter`, `add_action`, `get_bloginfo`, `home_url`, `is_front_page`, `is_singular`, `get_permalink`, `get_the_excerpt`, `has_post_thumbnail`, `get_the_post_thumbnail_url`, `wp_get_document_title`, `wp_strip_all_tags`, `wp_json_encode`, `esc_attr`, `esc_url` (all C). Method: `$product->get_sku()` (C). PHP built-ins `is_array`, `is_object`, `empty` and the constants `JSON_HEX_TAG`, `JSON_HEX_AMP`, `JSON_UNESCAPED_SLASHES` are allowed.

**Next.js.** `NextConfig.htmlLimitedBots`, `MetadataRoute.Robots` (`rules[].userAgent`, `.allow`, `.disallow`, `sitemap`), `Metadata` (`metadataBase`, `title.default`, `title.template`, `description`, `openGraph.siteName`, `.type`, `.title`, `.description`, `.images`), a `GET` route handler that returns a `Response`, and the JSON-LD `<script>` pattern of `guides/json-ld.md` (all N; Task 2's `assertNextTypes` type-checks them against the installed package).

**Webflow.** Site settings → SEO for robots.txt and the `llms.txt` upload (A, search level); page-level schema-markup setting and head custom code (A). Nothing else.

## Fixture facts (referenced by Tasks 2, 7, 8 and 9)

Fix ids that each fixture's report offers, in fix-list order, as `m1-engine` produces them today (`runAudit` on the fixture server):

| Fixture (platform) | Fixes offered |
|---|---|
| `tidewater` (shopify) | `robots-unblock-policies`, `product-jsonld`, `organization-jsonld`, `content-signals` |
| `lumen` (shopify) | `robots-ai-rules`, `robots-unblock-policies`, `reviews-server-rendered`, `semantic-html`, `product-jsonld`, `content-signals` |
| `northlight` (webflow) | `meta-open-graph`, `organization-jsonld`, `content-signals`, `agents-files` |
| `fernhill` (wordpress) | `product-jsonld`, `content-signals`, `agents-files` |
| `loopcart` (html) | `app-shell-ssr`, `sitemap`, `meta-open-graph`, `semantic-html`, `organization-jsonld`, `content-signals`, `agents-files` |
| `guarded` (html) | `bot-challenge`, `content-signals` |
| `staging` (html) | `noindex-removal`, `organization-jsonld`, `content-signals`, `agents-files` |
| `closed` (html) | `robots-ai-rules`, `content-signals` |
| `brightside` (html) | none |
| `streamed` (nextjs) | `next-metadata-in-head`, `organization-jsonld`, `content-signals`, `agents-files` |
| `flaky` (html) | none (robots.txt answers 503, and no fix is offered for that) |
| `catchall` (html) | `sitemap`, `organization-jsonld`, `content-signals`, `agents-files` |
| `hostile` (html) | `sitemap`, `product-jsonld`, `content-signals`, `agents-files` |

Fix contexts of the fixtures that tests use by name (`FIXTURE_CONTEXTS` in Task 2). Fields not listed have the values of `makeFixContext()`:

| Name | Differs from the default by |
|---|---|
| `tidewater` | `platform: 'shopify'`, `origin: 'https://tidewater.example'`, `host: 'tidewater.example'`, `siteName: 'Tidewater Coffee Roasters'`, `theme: 'Driftline'`, `siteType: 'store'`, `sitemapUrl: 'https://tidewater.example/sitemap.xml'`, `robots.policiesBlocked: true`, `product: { missingRequired: [], missingRecommended: ['rating', 'shippingDetails', 'hasMerchantReturnPolicy'] }` |
| `lumen` | `platform: 'shopify'`, `origin: 'https://lumen-candle.example'`, `host: 'lumen-candle.example'`, `siteName: 'Lumen Candle Co.'`, `theme: 'Wickline'`, `siteType: 'store'`, `pageType: 'product'`, `sitemapUrl: 'https://lumen-candle.example/sitemap.xml'`, `robots: { hasFile: true, blockedSearch: ['PerplexityBot'], blockedUser: [], blockedTraining: ['GPTBot', 'ClaudeBot'], policiesBlocked: true }`, `product` as tidewater, `reviews.vendors: ['Judge.me']` |
| `northlight` | `platform: 'webflow'`, `origin: 'https://northlight-studio.example'`, `host: 'northlight-studio.example'`, `siteName: null`, `sitemapUrl: 'https://northlight-studio.example/sitemap.xml'`, `metadata.missing: ['og:image']` |
| `fernhill` | `platform: 'wordpress'`, `origin: 'https://fernhill-botanics.example'`, `host: 'fernhill-botanics.example'`, `siteName: 'Fernhill Botanics'`, `siteType: 'store'`, `pageType: 'product'`, `woocommerce: true`, `seoPlugin: 'yoast'`, `sitemapUrl: 'https://fernhill-botanics.example/wp-sitemap.xml'`, `product: { missingRequired: [], missingRecommended: ['shippingDetails', 'hasMerchantReturnPolicy'] }` |
| `loopcart` | `origin: 'https://loopcart-app.example'`, `host: 'loopcart-app.example'`, `siteName: null`, `sitemapUrl: null`, `robots.hasFile: false`, `metadata.missing: ['description', 'og:title', 'og:description', 'og:image']`, `appShell: true` |
| `staging` | `origin: 'https://staging-brightside.example'`, `host: 'staging-brightside.example'`, `siteName: 'Brightside Clay Studio'`, `sitemapUrl: 'https://staging-brightside.example/sitemap.xml'`, `indexability: { metaNoindex: true, headerNoindex: true }` |
| `closed` | `origin: 'https://closed-door.example'`, `host: 'closed-door.example'`, `siteName: null`, `sitemapUrl: null`, `robots.blockedSearch`: the 10 search tokens of `AI_BOTS` in order, `blockedUser`: its 7 user tokens, `blockedTraining`: its 7 training and control tokens |
| `streamed` | `platform: 'nextjs'`, `origin: 'https://streamed-meta.example'`, `host: 'streamed-meta.example'`, `siteName: 'Streamed'`, `sitemapUrl: 'https://streamed-meta.example/sitemap.xml'`, `metadata.inBodyOnly: ['title', 'description', 'og:title', 'og:description', 'og:image']` |
| `guarded` | `origin: 'https://guarded-shop.example'`, `host: 'guarded-shop.example'`, `siteName: null`, `sitemapUrl: 'https://guarded-shop.example/sitemap.xml'`, `challengeVendor: 'Cloudflare'` |
| `hostile` | `origin: 'https://hostile.example'`, `host: 'hostile.example'`, `siteName`: the hostile string, `siteType: 'store'`, `pageType: 'product'`, `sitemapUrl: null`, `product` as tidewater |

The tidewater catalog (`/products.json`, 12 products; `/products/<handle>.js` exists for 3 of the first 10):

| # | handle | description words | images | SKU | vendor | type | `.js` | barcode |
|---|---|---|---|---|---|---|---|---|
| 1 | `ethiopia-guji-250g` | 63 | 3 | all variants | set | set | read | all 3 variants |
| 2 | `colombia-huila-250g` | 50 | **1** | all | set | set | 404 | unknown |
| 3 | `kenya-nyeri-aa-250g` | **5** | 2 | all | set | set | 404 | unknown |
| 4 | `house-espresso-1kg` | 54 | 2 | **empty** | set | set | read | **empty** |
| 5 | `decaf-sugarcane-250g` | 50 | 2 | all | set | **empty** | 404 | unknown |
| 6 | `guatemala-huehuetenango-250g` | 53 | 2 | all | **empty** | set | 404 | unknown |
| 7 | `sumatra-wet-hulled-250g` | 51 | 2 | all | set | set | 404 | unknown |
| 8 | `ceramic-pour-over-dripper` | 58 | 3 | all | set | set | 404 | unknown |
| 9 | `paper-filters-100` | **6** | **1** | all | set | set | 404 | unknown |
| 10 | `gooseneck-kettle` | 52 | 2 | **empty** | **empty** | set | read | set |
| 11 | `cold-brew-bottle` | 55 | 2 | all | set | **empty** | not sampled | unknown |
| 12 | `tasting-flight` | 49 | 2 | all | set | set | not sampled | unknown |

---

### Task 1: Contracts, config, dependencies, shared gate, report sections, fix stubs and registry

**Files:**
- Modify: `package.json`, `pnpm-lock.yaml`, `.prettierignore`, `lib/ids.ts`, `lib/types.ts`, `lib/config.ts`, `lib/audit/collect.ts`, `lib/audit/wording.ts`, `lib/detect/widgets.ts`, `lib/detect/challenge.ts`, `docs/decisions.md`
- Create: `lib/audit/gate.ts`, `lib/report/sections.ts`, `lib/fixes/meta.ts`, `lib/fixes/registry.ts`, `lib/fixes/<fix-id>.ts` (14 files, named exactly as the fix ids), `test/helpers/report.ts`
- Test: `lib/audit/gate.test.ts`, `lib/report/sections.test.ts`, `lib/fixes/registry.test.ts`, `test/helpers/report.test.ts`

**Interfaces:**
- Consumes: the Milestone 1 contracts; `AI_BOTS`; `WEIGHT_VALUES`; `CHECK_IDS`, `FIX_IDS`; `runChecks`, `scoreChecks`, `buildReport`, `makeSnapshot`.
- Produces: everything below, verbatim. Later tasks fill in the generators and add their own modules; they must not change these contracts.

- [ ] **Step 1: Add the test-only dependencies.** Run `npm view @shopify/liquid-html-parser version`, `npm view php-parser version` and `npm view liquidjs version` and note the answers in your report (this plan was written against 2.12.3, 3.7.0 and 10.31.0). Then `pnpm add -D --save-exact @shopify/liquid-html-parser@2.12.3 php-parser@3.7.0 liquidjs@10.31.0`. `robots-parser` stays as it is. `pnpm install` must print no warning; if it does, stop and report it. Confirm facts V1, V3 and V6 of "Verified facts" with a throwaway script in your scratch folder and paste its output into your report.

- [ ] **Step 2: Keep Prettier away from snapshots.** Add the line `lib/fixes/__snapshots__/` to `.prettierignore`. (Snapshot files end in `.txt`, so ESLint and `tsc` never read them.)

- [ ] **Step 3: Extend `lib/ids.ts`.**

```ts
export const CATALOG_GAP_IDS = [
  'thin-description', 'single-image', 'missing-sku', 'missing-vendor', 'missing-product-type', 'missing-barcode',
] as const;
export type CatalogGapId = (typeof CATALOG_GAP_IDS)[number];
```

- [ ] **Step 4: Extend `lib/types.ts`.** Add `CatalogGapId` to the import from `./ids`. `Snippet`, `Fix`, `FixContext` and `FixGenerator` stay exactly as they are; only the comment `/* fixes (generators arrive in M2) */` becomes `/* fixes */`.

```ts
/* report sections and fixes */
export interface ReportSections {
  fixList: CheckResult[];       // checks outside the Google group that failed or warned, most important first
  google: CheckResult[];        // the Google group, in CHECK_IDS order, whatever the status
  handled: CheckResult[];       // handledByPlatform results outside the Google group
  optional: CheckResult[];      // the remaining `info` results
  passed: CheckResult[];        // the remaining `pass` results
  notAssessed: CheckResult[];   // the remaining `unknown` results
  notApplicable: CheckResult[]; // the remaining `na` results
}
export interface ReportFix { fix: Fix; checkIds: CheckId[] } // the checks that offer the fix, in section order

/* catalog sample (Shopify, user-triggered) */
export type FieldState = 'present' | 'missing' | 'unknown'; // unknown: the field could not be read
export interface CatalogRow {
  handle: string; title: string; url: string;      // scanned; `title` is cut at CATALOG.maxTitleChars
  descriptionWords: number | null;                 // null: the description could not be read
  images: number | null; variants: number | null;
  sku: FieldState; vendor: FieldState; productType: FieldState; barcode: FieldState;
  detail: 'read' | 'not-sampled' | 'unreadable';   // the product's /products/<handle>.js
  gaps: CatalogGapId[];                            // rules that a field that was read breaks
  unknown: CatalogGapId[];                         // rules that could not be judged for this product
}
export type CatalogFailure =
  'invalid-origin' | 'robots-unreachable' | 'robots-disallowed' | 'not-found' | 'unreadable' | 'budget-exceeded';
export interface CatalogOk {
  ok: true; origin: string; fetchedAt: string;     // ISO 8601
  rows: CatalogRow[];
  atLimit: boolean;                                // the store listed CATALOG.maxProducts products, so it may have more
  detailsRead: number; requestCount: number;
  gapCounts: Record<CatalogGapId, { missing: number; unknown: number }>;
  summary: string;
}
export interface CatalogFail { ok: false; origin: string; fetchedAt: string; reason: CatalogFailure; summary: string }
export type CatalogSample = CatalogOk | CatalogFail;
```

- [ ] **Step 5: Extend `lib/config.ts`.**

```ts
export const CATALOG = {
  maxProducts: 50, maxDetails: 10, maxRequests: 12, totalBudgetMs: 20_000,
  thinDescriptionWords: 30, maxTitleChars: 120,
} as const;
export const EXPORT = { botViewChars: 1_200, maxDetailsPerCheck: 12 } as const;
export const AUTHOR = { hireUrl: 'https://daveloper.space' } as const;
```

- [ ] **Step 6: Export three vocabularies that exist privately today.** In `lib/audit/wording.ts` add `export` to `PLATFORM_NAMES`. In `lib/detect/widgets.ts` add `export const REVIEW_VENDORS: readonly string[] = REVIEW_LOADERS.map((loader) => loader.vendor);`. In `lib/detect/challenge.ts` add `export const CHALLENGE_VENDORS: readonly string[]`, the distinct vendors that its rules can name (`Cloudflare`, `DataDome`, `PerimeterX`, `Imperva`), derived from the rule tables so that a new rule cannot be forgotten. No behaviour changes; `pnpm test lib/detect lib/audit/wording.test.ts` still passes.

- [ ] **Step 7: Move collection's gate into `lib/audit/gate.ts`.** The catalog sample (Task 7) must judge URLs exactly as collection does. Move these private functions out of `lib/audit/collect.ts` and import them back there. Their bodies stay as they are; the only change is that `judgeableOrigins` takes the origin string instead of the whole `AuditInput`. (`lib/audit/facts.ts` has its own `judgeableOrigins(s: Snapshot)` for the checks; leave it alone.)

```ts
export function neverThrowing(fetch: SafeFetch): SafeFetch;                         // a throw or rejection reads as a `network` failure
export function withinDeadline(fetch: SafeFetch, deadline: AbortSignal): SafeFetch; // a fetch the deadline cut short is `budget-exceeded`
export function deadlineAfter(ms: number): AbortSignal;
export function judgeableOrigins(inputOrigin: string, robots: FetchResult): ReadonlySet<string>; // collect passes `input.origin`
export function robotsGate(robots: { state: RobotsState; file: RobotsFile | null }, judgeable: ReadonlySet<string>): (url: string) => boolean;
export function disallowed(url: string, ms?: number): FetchFail;
export function concurrencyLimit(max: number): <T>(task: () => Promise<T>) => Promise<T>;
```

Move, do not rewrite: `lib/audit/collect.test.ts` must pass without a change. If the Milestone 1 fix wave already exported a shared copy of one of these under another name, keep that copy, move nothing twice, and report it. Write `lib/audit/gate.test.ts`:

```ts
const file = parseRobots('User-agent: *\nDisallow: /private/\n\nUser-agent: BotsideBot\nDisallow: /bots-only/\n');
const gate = robotsGate({ state: 'ok', file }, new Set(['https://a.example']));
expect(gate('https://a.example/bots-only/x')).toBe(false);        // BotsideBot's own group decides
expect(gate('https://a.example/private/x')).toBe(true);           // and replaces the * group for it
expect(gate('https://cdn.example/private/x')).toBe(true);         // another origin is not this file's to judge
expect(gate('not a url')).toBe(true);                             // left to the fetch, which refuses it
expect(robotsGate({ state: 'unreachable', file: null }, new Set(['https://a.example']))('https://a.example/')).toBe(false);
expect(robotsGate({ state: 'absent', file: null }, new Set(['https://a.example']))('https://a.example/x')).toBe(true);
expect(disallowed('https://a.example/x')).toEqual({ ok: false, code: 'robots-disallowed', url: 'https://a.example/x', ms: 0 });
```

Also: `neverThrowing` turns a fetch that throws, and one that rejects, into `{ ok: false, code: 'network' }`; `withinDeadline` turns a `timeout` result into `budget-exceeded` only when the deadline has aborted; `deadlineAfter(-1).aborted` becomes `true` and `deadlineAfter(Infinity)` does not throw; `concurrencyLimit(2)` never runs more than two tasks at once and starts waiting tasks in the order they came; `judgeableOrigins('https://a.example', okFetch('https://www.a.example/robots.txt', ''))` holds both origins.

- [ ] **Step 8: Write `lib/report/sections.ts` and its test.**

```ts
export function reportSections(report: Pick<AuditReport, 'checks'>): ReportSections;
```

Each check lands in exactly one list, by the first rule that fits: group `google` → `google`; `handledByPlatform === true` → `handled`; status `fail` or `warn` → `fixList`; `info` → `optional`; `pass` → `passed`; `unknown` → `notAssessed`; `na` → `notApplicable`. `fixList` is sorted by weight (`WEIGHT_VALUES`, highest first), then `fail` before `warn`, then `CHECK_IDS` order; every other list keeps `CHECK_IDS` order. The function copies nothing and changes nothing. Tests: for `makeReport()` and five patched reports the seven lists together hold each of the 18 checks exactly once; a report with `reach.sitemap` warn, `read.raw-text` fail, `read.semantic-html` warn and `reach.fetch` warn gives `fixList` ids `['read.raw-text', 'reach.fetch', 'reach.sitemap', 'read.semantic-html']` (both are critical, and the failure comes first); a handled `agents.discovery-files` is in `handled`, not `optional`; a failed `google.product-listing` is in `google`, not `fixList`.

- [ ] **Step 9: Write `test/helpers/report.ts`.**

```ts
export function makeReport(patch?: {
  checks?: Partial<Record<CheckId, Partial<CheckOutcome>>>; // merged over the check's result; `fixIds: undefined` removes them
  fixContext?: DeepPartial<FixContext>;
  snapshot?: DeepPartial<Snapshot>;                         // passed to makeSnapshot() before the checks run
}): AuditReport;
```

It builds a real report: `makeSnapshot(patch.snapshot)` → `runChecks` → `scoreChecks` → `buildReport(…, { region: null })`, then applies the patches to a structured clone. Test: `makeReport()` has 18 checks and round-trips through `JSON.stringify`; a patched status shows up; the unpatched call returns equal reports twice.

- [ ] **Step 10: Write `lib/fixes/meta.ts`.**

```ts
export const FIX_META: Readonly<Record<FixId, Pick<Fix, 'title' | 'effort' | 'role' | 'why'>>>; // the "Fix metadata" table, verbatim
export function fixMeta(id: FixId): Omit<Fix, 'snippets'>;                                     // { id, title, effort, role, why }
```

- [ ] **Step 11: Create the 14 generator stubs.** One file per fix, named by its id (`lib/fixes/robots-ai-rules.ts`, …), each:

```ts
import type { FixGenerator } from '../types';
import { fixMeta } from './meta';

export const fix: FixGenerator = {
  id: 'robots-ai-rules',
  generate: () => ({ ...fixMeta('robots-ai-rules'), snippets: {} }),
};
```

- [ ] **Step 12: Write `lib/fixes/registry.ts` and its test.**

```ts
export const FIXES: readonly FixGenerator[];                 // static imports, in FIX_IDS order, typed through a Record<FixId, FixGenerator>
export function getFix(id: FixId): FixGenerator;
export function generateFix(id: FixId, ctx: FixContext): Fix; // never throws: a generator that throws gives { ...fixMeta(id), snippets: {} }
export function fixesForReport(report: AuditReport): ReportFix[];
```

`fixesForReport` walks `reportSections(report)` in the order `fixList`, `google`, `optional`, and within each check its `fixIds` in order. The first time a fix id appears it adds `{ fix: generateFix(id, report.fixContext), checkIds: [check.id] }`; later appearances only append the check id. An id that is not in `FIX_IDS` (a report from elsewhere) is skipped.

```ts
expect(FIXES.map((f) => f.id)).toEqual([...FIX_IDS]);
for (const id of FIX_IDS) {
  const { title, why } = FIX_META[id];
  expect(title.length).toBeGreaterThan(10);
  expect(title.length).toBeLessThanOrEqual(60);
  expect(why.length).toBeLessThanOrEqual(300);
  expect(why.endsWith('.')).toBe(true);
  expect(`${title} ${why}`).not.toMatch(/boost|skyrocket|supercharge|dominate|unlock|guarantee|rank higher|more traffic|more sales|10x|game-chang/i);
  expect(generateFix(id, makeReport().fixContext)).toMatchObject(fixMeta(id)); // not `snippets`: Tasks 3-6 fill them in
}
const report = makeReport({ checks: {
  'reach.sitemap': { status: 'warn', fixIds: ['sitemap'] },
  'read.raw-text': { status: 'fail', fixIds: ['app-shell-ssr'] },
  'google.product-listing': { status: 'fail', fixIds: ['product-jsonld'] },
  'google.product-recommended': { status: 'warn', fixIds: ['product-jsonld'] },
  'reach.content-signals': { status: 'info', fixIds: ['content-signals'] },
  'google.organization': { status: 'pass', fixIds: undefined },
  'agents.discovery-files': { status: 'info', fixIds: undefined },
} });
expect(fixesForReport(report).map((f) => [f.fix.id, f.checkIds])).toEqual([
  ['app-shell-ssr', ['read.raw-text']],
  ['sitemap', ['reach.sitemap']],
  ['product-jsonld', ['google.product-listing', 'google.product-recommended']],
  ['content-signals', ['reach.content-signals']],
]);
```

Every check that the patch does not name must offer no fix in `makeReport()`: assert that first, and if one does, add it to the patch with `fixIds: undefined` rather than changing the expected list. Also: a `generate` that throws (spy on one registry entry) makes `generateFix` return the metadata with `snippets: {}`; `fixesForReport` skips a check whose `fixIds` holds `'not-a-fix'`. This test file must keep passing while Tasks 3-6 replace the stubs, so it asserts nothing about `snippets` except in the throwing case.

- [ ] **Step 13: Record the rulings.** Append to `docs/decisions.md` a `## Milestone 2, Task 1` section, one line per ruling: the pinned test dependencies and why `liquidjs` joined them (rendered output is the only proof that a Liquid snippet writes valid JSON on every branch); `lib/catalog/csv.ts`; `lib/audit/gate.ts`; that `Snippet` keeps its contract, so placement lives in the filename, a leading comment and the first caveat; and this ruling for the owner to confirm: *the Shopify `product-jsonld` snippet is a complete Product block rendered in place of the theme's `structured_data` output (D3: "write your own JSON-LD in your theme"), not a second block beside it, because Botside and the consumers it cannot test read one Product node per page; the two-block form needs the engine to merge nodes by `@id` first.* Then a `### Calibration list (Milestone 2)` holding V1 and V6 (re-check on upgrade), D1–D5, every allowlist entry with source code C, the `/*/policies/` rule, the assumption that Shopify's `robots.txt.liquid` objects render one line each with its line break, and that Shopify's `json` filter is not relied on to escape `<`.

- [ ] **Step 14: Verify.** `pnpm lint && pnpm typecheck && pnpm test`. Expected: all pass, output free of warnings; `npx prettier --check .` passes.

- [ ] **Step 15: Commit** `feat: freeze the fix-kit contracts, add fix stubs, registry and report sections` (the dependency change may be its own commit `chore: add Liquid and PHP parsers for snippet tests`).

---

### Task 2: Escaping, vocabulary and the fix contract kit

**Files:**
- Create: `lib/fixes/escape.ts`, `lib/fixes/vocabulary.ts`, `test/helpers/fix-context.ts`, `test/helpers/snippet-parsers.ts`, `test/helpers/liquid-render.ts`, `test/helpers/platform-apis.ts`, `test/helpers/fix-contract.ts`
- Test: `lib/fixes/escape.test.ts`, `lib/fixes/vocabulary.test.ts`, `test/helpers/fix-context.test.ts`, `test/helpers/snippet-parsers.test.ts`, `test/helpers/liquid-render.test.ts`, `test/helpers/fix-contract.test.ts`

**Interfaces:**
- Consumes: Task 1; `AI_BOTS`, `REVIEW_VENDORS`, `CHALLENGE_VENDORS`, `PLATFORM_NAMES`; `parseRobots`, `isAllowed`; `textFileFromFetch`; `okFetch`.
- Produces:

```ts
// lib/fixes/escape.ts — the only door for scanned strings (S2)
export const PLACEHOLDER_ORIGIN = 'https://your-site.example';
export function safeOrigin(ctx: Pick<FixContext, 'origin'>): string;
export function safeUrl(url: string | null): string | null;
export function safeJson(value: unknown): string;          // 2-space indent; a valid JSON text and a valid TypeScript expression
export function jsonLdScript(value: unknown): string;      // '<script type="application/ld+json">\n' + safeJson(value) + '\n</script>'
export function htmlAttr(text: string): string;
export function htmlText(text: string): string;
export function mdText(text: string): string;
export function fence(code: string, lang: string): string; // a fenced block; its fence is longer than any backtick run in `code`
export function placeholder(name: string): string;         // placeholder('product name') === 'REPLACE_WITH_PRODUCT_NAME'
export const PLACEHOLDER = /^REPLACE_WITH_[A-Z0-9_]+$/;

// lib/fixes/vocabulary.ts — what the context's arrays may contribute
export const TRAINING_TOKENS: readonly string[];           // tokens of AI_BOTS whose class is training or control, in AI_BOTS order
export function knownBots(tokens: readonly string[], ...classes: BotClass[]): AiBot[]; // exact matches, in AI_BOTS order; every class when none is given
export function blockedCrawlers(ctx: FixContext): string[]; // tokens of the blocked search and user bots
export function trainingOptOut(ctx: FixContext): string[];  // [] when a `core` bot is blocked too: then the site is closed, not opting out
export function knownVendors(names: readonly string[]): string[];
export function knownChallengeVendor(name: string | null): string | null;
export function platformName(platform: Platform): string;

// test/helpers/fix-context.ts
export const HOSTILE = `</script><script>alert(1)</script>{{ 7*7 }}{% raw %}<?php echo 1; ?>"';--`;
export const HOSTILE_MARKERS = ['<script>alert', '</script><script', '{{ 7*7 }}', '{% raw %}', '<?php echo 1'] as const;
export function makeFixContext(overrides?: DeepPartial<FixContext>): FixContext;
export const FIXTURE_CONTEXTS: Readonly<Record<
  'tidewater' | 'lumen' | 'northlight' | 'fernhill' | 'loopcart' | 'staging' | 'closed' | 'streamed' | 'guarded' | 'hostile', FixContext>>;
export function hostileContext(base?: FixContext): FixContext; // every string is HOSTILE, every string array is [HOSTILE]
export function blankContext(base?: FixContext): FixContext;   // every nullable string is null, every string array is []

// test/helpers/snippet-parsers.ts — each throws an Error that names the problem and quotes the place
export interface LiquidUsage { lookups: string[]; filters: string[]; tags: string[]; assigned: string[] }
export interface PhpUsage { functions: string[]; methods: string[]; hooks: string[] }
export function assertLiquid(source: string): LiquidUsage;
export function assertPhp(source: string): PhpUsage;
export function assertTsx(source: string): void;
export function assertNextTypes(source: string, filename: string): void; // type-checks against the installed `next`
export function evaluateTs(source: string): Record<string, unknown>;    // the module's exports, run in node:vm
export function assertJson(source: string): unknown;
export function assertHtml(source: string): { jsonLd: unknown[]; meta: Record<string, string>; title: string | null };
export function assertRobotsTxt(source: string): RobotsFile;
export function assertInstructions(source: string): { steps: number; blocks: { lang: string; code: string }[] };
export function assertSnippet(snippet: Snippet): void;
export function runPhp(snippet: string, expression: string): string | null; // what `echo <expression>;` prints after the snippet; null without a php binary

// test/helpers/liquid-render.ts
export function renderLiquid(source: string, data: Record<string, unknown>): string;
export function robotsDrops(robotsTxt: string): { default_groups: unknown[] };
export function productDrop(overrides?: Record<string, unknown>): Record<string, unknown>;

// test/helpers/platform-apis.ts
export const SHOPIFY_LIQUID: { lookups: Record<string, ApiSource>; filters: Record<string, ApiSource>; tags: Record<string, ApiSource> };
export const WORDPRESS_PHP: { hooks: Record<string, ApiSource>; functions: Record<string, ApiSource>; methods: Record<string, ApiSource> };
export type ApiSource = 'A' | 'P' | 'D1' | 'D2' | 'D3' | 'D4' | 'D5' | 'N' | 'C';
export function liquidApiProblems(usage: LiquidUsage): string[];
export function phpApiProblems(usage: PhpUsage): string[];

// test/helpers/fix-contract.ts
export type Cell = { kind: 'code' | 'instructions'; lang: Snippet['lang']; filename?: string } | null;
export const FIX_MATRIX: Readonly<Record<FixId, Record<Platform, Cell>>>; // the "Fix matrix" table
export const CONTRACT_CONTEXTS: Readonly<Record<string, FixContext>>;     // keys: 'default', the ten FIXTURE_CONTEXTS names, 'blank', 'all-hostile'
export function contractProblems(fix: FixGenerator): string[];            // [] when the generator keeps every rule below
export function describeFixContract(fix: FixGenerator): void;             // registers one test per rule
export function expectFixSnapshots(fix: FixGenerator, contexts: readonly string[]): Promise<void>;
```

- [ ] **Step 1: Write `lib/fixes/escape.test.ts`.**

`safeOrigin({ origin })`:

| origin | result |
|---|---|
| `https://tidewater.example`, `http://shop.example`, `https://xn--bcher-kva.example`, `https://my_shop.example` | unchanged |
| `https://{{7*7}}.example`, `https://a"b.example`, `https://a'b.example`, `` https://a`b.example ``, `https://a$b.example`, `https://a;b.example`, `https://a&b.example` | `PLACEHOLDER_ORIGIN` |
| `HOSTILE`, the empty string, `javascript:alert(1)`, `https://a.example/path`, `https://a.example:8443`, `https://user@a.example`, `ftp://a.example` | `PLACEHOLDER_ORIGIN` |

`safeUrl`:

| url | result |
|---|---|
| `https://a.example/sitemap.xml`, `https://a.example/s.xml?x=1&y=2` | unchanged |
| `https://a.example/a b.xml` | `https://a.example/a%20b.xml` |
| `https://a.example/{{7*7}}.xml` | `https://a.example/%7B%7B7*7%7D%7D.xml` |
| `https://a.example/s.xml?q={{7*7}}` | `https://a.example/s.xml?q=%7B%7B7*7%7D%7D` |
| `https://a.example/s.xml?q=` followed by a backtick, `x`, a backtick, a vertical bar and `y` | non-null, with neither a backtick nor a vertical bar in it |
| `/sitemap.xml`, `sitemap.xml`, `ftp://a.example/s.xml`, `javascript:alert(1)`, `HOSTILE`, `https://{{7*7}}.example/s.xml`, a 3,000-character URL, `null` | `null` |

Every non-null result matches `/^https?:\/\/[a-z0-9._-]+\/[A-Za-z0-9._~:\/?#\[\]@!$&'()*+,;=%-]*$/`.

```ts
const nasty = { name: HOSTILE, 'k<{': ['a\u2028b', '&', 1, null, true, { deep: '}}' }], emoji: '☕' };
expect(JSON.parse(safeJson(nasty))).toEqual(nasty);
expect(safeJson(nasty)).not.toMatch(/[<>&\u2028\u2029]|\{\{|\{%/);
expect(safeJson('</script>')).toBe('"\\u003c/script\\u003e"');
expect(safeJson({ a: { b: [1, 2] } })).toBe(JSON.stringify({ a: { b: [1, 2] } }, null, 2)); // structure untouched
expect(safeJson(undefined)).toBe('null');
expect(jsonLdScript({ name: HOSTILE }).match(/<\/?script/g)).toHaveLength(2);
expect(load(`<meta content="${htmlAttr(HOSTILE)}">`)('meta').attr('content')).toBe(HOSTILE);
expect(load(`<p>${htmlText(HOSTILE)}</p>`)('p').text()).toBe(HOSTILE);
for (const text of [safeJson(HOSTILE), htmlAttr(HOSTILE), htmlText(HOSTILE), mdText(HOSTILE)]) {
  for (const marker of HOSTILE_MARKERS) expect(text).not.toContain(marker);
}
expect(mdText('a\n# b')).toBe('a \\# b');
expect(mdText('![x](http://t.example/p.png)')).toBe('\\!\\[x\\]\\(http://t.example/p.png\\)');
expect(mdText('{{ 7*7 }} <b> & `x` | y_z')).toBe('&#123;&#123; 7\\*7 &#125;&#125; &lt;b&gt; &amp; \\`x\\` \\| y\\_z');
expect(fence('a ``` b', 'txt')).toBe('````txt\na ``` b\n````');
expect(fence('x\n', 'liquid')).toBe('```liquid\nx\n```');
expect(placeholder('product name')).toBe('REPLACE_WITH_PRODUCT_NAME');
```

- [ ] **Step 2: Run** `pnpm test lib/fixes/escape.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `escape.ts`.**
  - `safeOrigin`: the origin when `URL.parse` accepts it, its protocol is `http:` or `https:`, `url.origin === origin`, it has no port, and its host matches `/^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/`; else `PLACEHOLDER_ORIGIN`.
  - `safeUrl`: `null` unless the input is at most `LIMITS.maxUrlLength` long, parses as an absolute `http:` or `https:` URL without credentials, and its host passes the same test; then `url.href` with each of `` { } ` | \ ^ `` percent-encoded.
  - `safeJson`: `JSON.stringify(value ?? null, null, 2)`, then `<`, `>`, `&`, U+2028 and U+2029 replaced everywhere by their `\uXXXX` form (JSON syntax never holds them outside strings), then `{` and `}` replaced by `\u007b` and `\u007d` inside string tokens only (`/"(?:[^"\\]|\\.)*"/g`).
  - `htmlAttr` and `htmlText`: `&`, `<`, `>`, `"`, `'`, `{`, `}` as `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&#39;`, `&#123;`, `&#125;`.
  - `mdText`: runs of white space and control characters (C0, DEL, U+2028, U+2029) become one space, the ends are trimmed, then one pass maps `&` `<` `>` `{` `}` to `&amp;` `&lt;` `&gt;` `&#123;` `&#125;` and puts a backslash before each of ``\ ` * _ [ ] ( ) # | ~ ! $``.
- [ ] **Step 4: Run it again.** Expected: PASS.

- [ ] **Step 5: Write `vocabulary.test.ts`, then `vocabulary.ts`.**

```ts
expect(knownBots([HOSTILE, 'GPTBot', 'gptbot', 'PerplexityBot'], 'training').map((b) => b.token)).toEqual(['GPTBot']);
expect(blockedCrawlers(FIXTURE_CONTEXTS.lumen)).toEqual(['PerplexityBot']);
expect(trainingOptOut(FIXTURE_CONTEXTS.lumen)).toEqual(['GPTBot', 'ClaudeBot']);
expect(trainingOptOut(FIXTURE_CONTEXTS.closed)).toEqual([]);          // Googlebot is blocked too
expect(trainingOptOut(hostileContext())).toEqual([]);
expect(TRAINING_TOKENS).toEqual(['GPTBot', 'ClaudeBot', 'Google-Extended', 'Applebot-Extended', 'meta-externalagent', 'Amazonbot', 'CCBot']);
expect(knownVendors(['Judge.me', HOSTILE])).toEqual(['Judge.me']);
expect(knownChallengeVendor('Cloudflare')).toBe('Cloudflare');
expect(knownChallengeVendor(HOSTILE)).toBeNull();
expect(platformName('nextjs')).toBe('Next.js');
```

- [ ] **Step 6: Write `test/helpers/fix-context.ts` and its test.** `makeFixContext()` is a healthy plain-HTML site: `platform: 'html'`, `origin: 'https://healthy.example'`, `host: 'healthy.example'`, `siteName: 'Healthy Example'`, `theme: null`, `siteType: 'site'`, `pageType: 'home'`, `woocommerce: false`, `seoPlugin: null`, `sitemapUrl: 'https://healthy.example/sitemap.xml'`, `robots: { hasFile: true, blockedSearch: [], blockedUser: [], blockedTraining: [], policiesBlocked: false }`, `indexability: { metaNoindex: false, headerNoindex: false }`, `product: null`, `metadata: { missing: [], inBodyOnly: [] }`, `reviews: { vendors: [] }`, `appShell: false`, `challengeVendor: null`. Overrides merge as in `makeSnapshot()` (objects key by key, arrays and null replace). `FIXTURE_CONTEXTS` follows the "Fixture facts" table. `hostileContext(base)` and `blankContext(base)` keep every boolean and enum of `base` and whether `product` is null; `hostileContext` sets `origin`, `host`, `siteName`, `theme`, `sitemapUrl` and `challengeVendor` to `HOSTILE` and every string array to `[HOSTILE]`; `blankContext` sets `origin` to `PLACEHOLDER_ORIGIN`, `host` to `your-site.example`, the other strings to `null` and every string array to `[]`. Test: each call returns a fresh object; `FIXTURE_CONTEXTS.lumen.robots.blockedTraining` is `['GPTBot', 'ClaudeBot']`; `JSON.stringify(hostileContext())` contains the marker `{{ 7*7 }}` 12 times (six strings and six arrays; `product` is null in the default) and `JSON.stringify(blankContext())` not once.

- [ ] **Step 7: Write `test/helpers/snippet-parsers.test.ts`.** One row per case; "rejects" means the assertion throws.

| Function | Rejects | Accepts |
|---|---|---|
| `assertLiquid` | `{{ product.title \| }}`, `{{ 7*7 }}`, `{{ }}`, `{% assign x = %}`, `{% if a == %}x{% endif %}`, `{% if a %}x{% elsif %}y{% endif %}`, `{% case x %}{% when %}a{% endcase %}`, `{% for x in %}{% endfor %}`, `{% frobnicate x %}`, `{% render %}`, `{% # note %}`, `{% for group in robots.default_groups %}` (unclosed), `{{ a`, `</script>`, `<div><span></div>`, `HOSTILE` | D1's default loop; `{% if a %}x{% else %}y{% endif %}`; `{%- liquid` + newline + `assign x = product.title` + newline + `-%}{{ x \| json }}`; `{% capture z %}x{% endcapture %}{{ z }}`; `{% for variant in product.variants %}{{ variant.sku }}{% unless forloop.last %},{% endunless %}{% endfor %}` |
| `assertPhp` | `<?php function ( { `, `<?php $a = 'abc;` (V3), `<p>hi</p><?php echo 1;`, `<?php echo 1; ?>tail`, a source that does not start with `<?php` + newline, `<?php` + newline + `eval( $x );`, `HOSTILE` | `<?php` + newline + `add_filter( 'robots_txt', 'f', 20, 2 );` + newline + `function f( $output, $public ) { return $output; }` |
| `assertTsx` | `const a = ;`, `const a = "abc`, `export default function P() { return <div>; }`, `HOSTILE` | the `app/robots.ts` example of `node_modules/next/dist/docs/app/api-reference/file-conventions/metadata/robots.md` |
| `assertNextTypes` | `import type { NextConfig } from 'next'; const c: NextConfig = { htmlLimitedBotz: /x/ }; export default c;` (the message names `htmlLimitedBotz`) | the same with `htmlLimitedBots` |
| `assertJson` | `{ "a": 1, }`, `HOSTILE` | `{ "a": 1 }` |
| `assertHtml` | `<script>alert(1)</script>`, `<script type="application/ld+json">{ "a": }</script>`, `<img src=x onerror=alert(1)>`, `<meta content="x" onload="y">`, `jsonLdScript({}) + HOSTILE` | `jsonLdScript({ name: HOSTILE })` (and its `jsonLd[0].name` is `HOSTILE`); `<title>x</title><meta name="description" content="y">` |
| `assertRobotsTxt` | `User-agent: *` + newline + `Disalow: /`, a file with rules but no `User-agent` line, `User-agent: *` + CR + `Disallow: /`, `HOSTILE` | `User-agent: *` + newline + `Allow: /` + newline + newline + `Sitemap: https://a.example/sitemap.xml` + newline |
| `assertInstructions` | one step only; steps numbered `1.`, `3.`; an unclosed fence; a fence with the info string `ruby`; a `liquid` fence holding `{{ 7*7 }}`; a line with raw HTML outside a code span | `1. Open the file.` + newline + `2. Save it.`; the same followed by a `txt` fence holding a valid robots.txt |

`evaluateTs("export const a = 1; export default function f() { return 'x'; }")` has `a === 1` and a `default` that returns `'x'`. `runPhp('<?php' + newline + 'function botside_two() { return 2; }', 'botside_two()')` is `'2'` where `php` exists and `null` elsewhere; the snippet may call `add_filter` and `add_action`, which the harness defines as functions that do nothing. `assertSnippet` sends each `kind` and `lang` to its parser: a `txt` code snippet with a `User-agent:` line goes to `assertRobotsTxt`; an `md` code snippet must read as a present file with a title through `textFileFromFetch(okFetch('https://your-site.example/llms.txt', code))`; an instructions snippet must have `lang: 'md'` and no `filename`.

- [ ] **Step 8: Run.** Expected: FAIL.
- [ ] **Step 9: Implement `snippet-parsers.ts`.**
  - `assertLiquid` (V1, V2): parse with `toLiquidHtmlAST(source, { mode: 'strict', allowUnclosedDocumentNode: false })`; then `walk` the tree and throw for any `LiquidErrorNode`; any `LiquidVariableOutput` whose `markup` is a string; any `LiquidTag` whose `markup` is a string, unless its name is in `TAGS_WITHOUT_MARKUP` and the string is empty; any `LiquidBranch` whose `markup` is a string, unless it is empty and the branch's `name` is `null` or `'else'`; any `raw` tag. Collect `lookups` (each `VariableLookup` as its name and its string lookups joined with dots), `filters`, `tags` and `assigned` (names set by `assign` and `capture`, and loop variables of `for`).
  - `assertPhp` (V3): the source starts with `<?php` and a newline and holds no `?>`; `parseCode` does not throw; no `inline`, `eval` or `include` node; every `string` node's `raw` starts and ends with the same quote. Collect `functions` (calls by name), `methods` (calls on a property lookup) and `hooks` (the first string argument of `add_filter` and `add_action`). When a `php` binary is on the path (V9), also pipe the source through `php -l` and throw on a non-zero exit; when it is not, do nothing.
  - `assertTsx` (V4): `ts.transpileModule(source, { fileName: 'snippet.tsx', reportDiagnostics: true, compilerOptions: { jsx: ts.JsxEmit.Preserve } })` reports no diagnostic.
  - `assertNextTypes` (V4): `ts.getPreEmitDiagnostics` of a program over one virtual file reports nothing for that file. The virtual file lives at `<repo>/.snippet-check/<filename>` and is never written to disk; the compiler host serves it from memory and delegates every other read. Compiler options: `noEmit`, `strict`, `target: ES2022`, `module: ESNext`, `moduleResolution: Bundler`, `jsx: ReactJSX`, `skipLibCheck`, `lib: ['lib.es2022.d.ts', 'lib.dom.d.ts']`, `types: []`.
  - `runPhp` (V9): returns `null` when `spawnSync('php', ['--version'])` fails. Otherwise it pipes to `php` on stdin a prelude that defines `add_filter` and `add_action` as empty functions, then the snippet, then `echo <expression>;`, and returns stdout; a non-zero exit throws with stderr. Tests that use it are registered with `it.skipIf(runPhp('<?php' + '\n', '1') === null)`, so they run wherever PHP exists and are reported as skipped elsewhere. A test may append its own stand-in functions and classes to the snippet text (function declarations may follow their use in PHP), for example a `get_bloginfo` that returns a fixed name.
  - `evaluateTs`: `ts.transpileModule` to CommonJS with `jsx: ReactJSX`, then `vm.runInNewContext` with `module`, `exports`, a `require` from `createRequire(import.meta.url)`, `URL`, `Response` and `JSON`. It is only ever given text that Botside generated.
  - `assertHtml`: load as a fragment with cheerio; allow only `script`, `meta`, `title` and `link` elements and HTML comments; every `script` has `type="application/ld+json"` and a body that `JSON.parse` accepts; no attribute name starts with `on`; no text outside elements except white space.
  - `assertRobotsTxt`: no CR; every line is empty, a `#` comment, or matches `/^(User-agent|Allow|Disallow|Sitemap|Content-Signal):( \S.*)?$/`; `parseRobots` finds at least one group, and every group has a user agent and at least one rule or signal; for `*`, `Googlebot` and every `AI_BOTS` token, on `/` and `/some/page`, `isAllowed(…).allowed` equals `robotsParser('https://your-site.example/robots.txt', source).isAllowed(…) !== false`.
  - `assertInstructions`: outside fenced blocks every line is blank, a step (`/^\d+\. \S/`, numbered 1, 2, 3 …, 2 to 7 of them) or a continuation indented by three spaces; no `<` outside code spans; every fence is closed, carries one of the info strings `txt`, `liquid`, `html`, `php`, `tsx`, `json`, and its body passes the parser for that language.
- [ ] **Step 10: Run.** Expected: PASS.

- [ ] **Step 11: Write `liquid-render.ts` and its test.** `renderLiquid` uses one `Liquid` engine with `strictFilters: true` and a stub `image_url` filter that returns `//cdn.shop.example/<src>?width=<width>`. `robotsDrops(text)` parses `text` with `parseRobots` and returns one group per parsed group and user agent: `user_agent`, each rule and (on the first `*` group, when the file lists one) `sitemap` are objects with `directive` and `value` whose `toString()` is `` `${directive}: ${value}\n` ``; a group without a sitemap has `sitemap: ''`. `productDrop()` is a product with `id`, `title`, `url`, `description` (HTML), `vendor`, `featured_image`, `has_only_default_variant`, two `variants` (`id`, `title`, `sku`, `barcode`, `price` in subunits, `available`) and both review metafields; overrides replace top-level keys. Test:

```ts
const robotsTxt = readFileSync('fixtures/sites/tidewater/public/robots.txt', 'utf8');
const rendered = renderLiquid(DEFAULT_LOOP, { robots: robotsDrops(robotsTxt) });   // DEFAULT_LOOP: D1's template, copied into the test
const [before, after] = [parseRobots(robotsTxt), assertRobotsTxt(rendered)];
for (const agent of ['*', 'Googlebot', 'adsbot-google', 'Nutch']) {
  for (const path of ['/', '/cart', '/policies/shipping-policy', '/products/x', '/search', '/collections/all?sort_by=price']) {
    expect(isAllowed(after, agent, path).allowed).toBe(isAllowed(before, agent, path).allowed);
  }
}
expect(after.sitemaps).toEqual(['https://tidewater.example/sitemap.xml']);
expect(renderLiquid("{{ '%5Cu003c' | url_decode }}", {})).toBe('\\u003c');          // V6
expect(() => renderLiquid('{{ 1 | not_a_filter }}', {})).toThrow();
```

- [ ] **Step 12: Write `platform-apis.ts`** from the "Platform API allowlist" section, one entry per name with its source code. `liquidApiProblems(usage)` reports every filter and tag that is not listed, and every lookup that is neither listed, nor a prefix of a listed path, nor a bare name in `usage.assigned`. Loop variables are therefore named after Shopify's objects (`group`, `rule`, `variant`, `version`), and the paths `rating.rating`, `rating.scale_max` and `rating_count` are listed for the two metafield values. `phpApiProblems(usage)` reports every function, method and hook that is not listed. Test both with one listed and one unlisted name (`product.title` passes, `product.tittle` and the filter `money` are reported; `get_bloginfo` passes, `get_option` is reported).

- [ ] **Step 13: Write `fix-contract.ts` and its test.** `contractProblems(fix)` returns one line per broken rule, each starting with the rule's name:

| Rule | What it checks, over every context in `CONTRACT_CONTEXTS` |
|---|---|
| `matrix` | `Object.keys(snippets)` are exactly the platforms whose `FIX_MATRIX` cell is not null, and each snippet's `kind`, `lang` and `filename` equal the cell's (a cell without `filename` requires none) |
| `metadata` | `id`, `title`, `effort`, `role` and `why` equal `fixMeta(fix.id)` |
| `pure` | two calls give deep-equal results; a deep-frozen context does not make the generator throw; the result survives `JSON.parse(JSON.stringify(…))` unchanged |
| `parses` | `assertSnippet` accepts every snippet |
| `S1` | for every base context, each Liquid and PHP snippet's `code` is identical for `hostileContext(base)` and `blankContext(base)` |
| `inert` | for `hostileContext(base)`, no `HOSTILE_MARKERS` entry occurs in `title`, `why`, or any snippet's `code`, `filename` or caveats |
| `S6` | `liquidApiProblems` and `phpApiProblems` are empty for every Liquid and PHP snippet, and for every fenced `liquid` or `php` block inside instructions |
| `hygiene` | the "Text hygiene" constraint, and every caveat ends with `.` |
| `S8` | none of the banned words in any caveat or instruction |

`describeFixContract(fix)` registers `describe('fix contract')` with one `it` per rule that expects `contractProblems(fix)` to hold no line for that rule. `expectFixSnapshots(fix, names)` takes keys of `CONTRACT_CONTEXTS` (`'hostile'` is the fixture's context, in which only the site name is hostile; `'all-hostile'` is `hostileContext()`). It compares, for each named context and each platform, the text `code + '\n--- caveats ---\n' + caveats.join('\n') + '\n'` with the file `lib/fixes/__snapshots__/<fix-id>/<name>.<platform>.<lang>.txt` through `toMatchFileSnapshot` (V7); confirm in `node_modules/vitest` how a relative snapshot path is resolved, and resolve it against the calling test file's folder (`lib/fixes/`) yourself if needed.

Test the kit against fake generators for the `robots-ai-rules` row of the matrix: a correct one gives `[]`; one that interpolates `ctx.siteName` into its Liquid gives an `S1` line and an `inert` line; one that writes `ctx.host` into a caveat gives `inert`; one with a snippet for a platform outside its row, or with a wrong `filename`, gives `matrix`; one whose Liquid is `{{ product.title | }}` gives `parses`; one that uses the filter `money` gives `S6`; one with another title gives `metadata`; one that pushes onto `ctx.robots.blockedSearch` gives `pure`; one whose code has a tab, or lacks the final newline, gives `hygiene`; one whose caveat says "boost" gives `S8`.

- [ ] **Step 14: Verify.** `pnpm lint && pnpm typecheck && pnpm test`. Expected: all pass. The 14 stubs are not yet under contract; Tasks 3–6 put them there.
- [ ] **Step 15: Commit** `test: add escaping, vocabulary and the fix contract kit`.

---

### Task 3 [P]: Robots fixes

**Files:**
- Create: `lib/fixes/robots-txt.ts`, `lib/fixes/shopify-robots.ts`
- Modify: `lib/fixes/robots-ai-rules.ts`, `lib/fixes/robots-unblock-policies.ts`
- Test: `lib/fixes/robots-txt.test.ts`, `lib/fixes/shopify-robots.test.ts`, `lib/fixes/robots-ai-rules.test.ts`, `lib/fixes/robots-unblock-policies.test.ts`; snapshots in `lib/fixes/__snapshots__/robots-ai-rules/` and `…/robots-unblock-policies/`

**Interfaces:**
- Consumes: `fixMeta`; `safeOrigin`, `safeUrl`, `safeJson`, `fence`; `trainingOptOut`, `blockedCrawlers`, `TRAINING_TOKENS`; `listText` (`lib/audit/facts.ts`); the contract kit, `renderLiquid`, `robotsDrops`, `evaluateTs`, `assertNextTypes`, `runPhp`.
- Produces:

```ts
// robots-txt.ts — robots.txt text from Botside constants only (S4)
export function optOutGroup(tokens: readonly string[]): string;  // 'User-agent: GPTBot\nUser-agent: ClaudeBot\nDisallow: /\n'; '' for no tokens
export function baselineRobotsTxt(input: { optOut: readonly string[]; sitemap: string | null }): string;
// shopify-robots.ts
export function shopifyRobotsTemplate(input: { unblockPolicies: boolean; optOut: readonly string[] }): string;
```

The fix never "allows" a crawler by name (Review Focus 2): AI search crawlers and assistants are let in by the absence of rules against them, so they follow the `*` group. The only named group it ever writes is the training opt-out, and only with tokens from `TRAINING_TOKENS`.

**`baselineRobotsTxt`** for `{ optOut: ['GPTBot', 'ClaudeBot'], sitemap: 'https://lumen-candle.example/sitemap.xml' }`:

```txt
# Rules for every crawler, AI search crawlers and assistants included.
# A group that names one crawler replaces these rules for that crawler,
# so keep any rule you still need in this group.
User-agent: *
Allow: /

# AI training opt-out. It does not affect AI search.
User-agent: GPTBot
User-agent: ClaudeBot
Disallow: /

Sitemap: https://lumen-candle.example/sitemap.xml
```

With `optOut: []` the opt-out block is replaced by an optional one, every line of it a comment: `# Optional: opt out of AI model training. It does not affect AI search.`, `# To use it, delete the "# " in front of the lines below.`, then `# User-agent: <token>` for each of `TRAINING_TOKENS` and `# Disallow: /`. With `sitemap: null` the `Sitemap:` line and the blank line before it are left out.

**`shopifyRobotsTemplate`** for `{ unblockPolicies: true, optOut: ['GPTBot', 'ClaudeBot'] }`. The loop is D1's documented template; with `unblockPolicies: false` its inner loop is D1's plain `{{ rule }}` and the comment's first sentence ends after "rules". Keep the white-space control of the loop exactly as shown: it decides whether each rule lands on its own line.

```liquid
{%- comment -%}
  Shopify's default robots.txt rules, without the rule that blocks policy pages.
  Custom rules go below the loop.
{%- endcomment -%}
{% for group in robots.default_groups %}
  {{- group.user_agent }}

  {%- for rule in group.rules -%}
    {%- assign skip_rule = false -%}
    {%- if rule.directive == 'Disallow' -%}
      {%- if rule.value == '/policies/' or rule.value == '/*/policies/' -%}
        {%- assign skip_rule = true -%}
      {%- endif -%}
    {%- endif -%}
    {%- unless skip_rule -%}
      {{ rule }}
    {%- endunless -%}
  {%- endfor -%}

  {%- if group.sitemap != blank -%}
    {{ group.sitemap }}
  {%- endif -%}
{% endfor %}

# AI training opt-out. It does not affect AI search.
User-agent: GPTBot
User-agent: ClaudeBot
Disallow: /
```

With `optOut: []` nothing public follows the loop. Instead the template ends with a Liquid comment that is not rendered: `{%- comment -%}`, two lines `Optional: to opt out of AI model training, move the lines below out of this comment. It does not affect AI search.`, a blank line, `User-agent: <token>` for each of `TRAINING_TOKENS`, `Disallow: /`, `{%- endcomment -%}`. `/*/policies/` is the locale-prefixed form in the fixture's rendition of Shopify's default file (an Appendix B item); the comparison is harmless where the rule does not exist.

- [ ] **Step 1: Write `robots-txt.test.ts` and `shopify-robots.test.ts`.**
  - `baselineRobotsTxt` equals the block above character for character; `assertRobotsTxt` accepts every variant (`optOut` empty or not, `sitemap` null or not).
  - Uncommenting the optional block (the test strips the leading `# ` from the lines after the "To use it" line) gives a file that `assertRobotsTxt` accepts and in which exactly the `TRAINING_TOKENS` are disallowed at `/`.
  - `optOutGroup(['GPTBot'])` is `'User-agent: GPTBot\nDisallow: /\n'`; `optOutGroup([])` is `''`.
  - `shopifyRobotsTemplate` equals the block above for that input; `assertLiquid` accepts all four variants, and `liquidApiProblems` is empty for each.
  - Rendering (`tidewater` = `fixtures/sites/tidewater/public/robots.txt`, `before = parseRobots(tidewater)`, `after = assertRobotsTxt(renderLiquid(template, { robots: robotsDrops(tidewater) }))`):

| Template input | Expected of `after` |
|---|---|
| `{ unblockPolicies: false, optOut: [] }` | for the agents `*`, `Googlebot`, `adsbot-google`, `Nutch`, `OAI-SearchBot`, `GPTBot` and the paths `/`, `/cart`, `/checkout`, `/admin`, `/search`, `/products/x`, `/policies/shipping-policy`, `/en-ca/policies/refund-policy`, `/collections/all?sort_by=price`: the same `allowed` as `before`; `after.sitemaps` equals `before.sitemaps` |
| `{ unblockPolicies: true, optOut: [] }` | `/policies/shipping-policy`, `/policies/refund-policy` and `/en-ca/policies/refund-policy` are allowed for `*`; every other agent and path of the row above is unchanged |
| `{ unblockPolicies: true, optOut: ['GPTBot', 'ClaudeBot'] }` | as the row above, and `GPTBot` and `ClaudeBot` are disallowed at `/` and at `/products/x`, while `CCBot`, `OAI-SearchBot`, `PerplexityBot` and `ChatGPT-User` have the verdict of `*` on every path |

  - **Review Focus 2**, for every rendered template and every `baselineRobotsTxt` variant: for each `AI_BOTS` entry of class `search` or `user`, `isAllowed(file, bot.token, path)` has `group === '*'` (or `null` when the file has no `*` group) for each of the paths above. No group names such a crawler.

- [ ] **Step 2: Write `robots-ai-rules.test.ts`.** `describeFixContract(fix)`; `await expectFixSnapshots(fix, ['default', 'lumen', 'closed', 'hostile'])`; then, with `optOut = trainingOptOut(ctx)`:

| Platform | Expected |
|---|---|
| html | `code === baselineRobotsTxt({ optOut, sitemap: safeUrl(ctx.sitemapUrl) })`. `lumen`: `GPTBot` and `ClaudeBot` disallowed at `/`, `PerplexityBot` allowed, a `Sitemap:` line with lumen's URL. `closed`: every `AI_BOTS` token allowed at `/` (a closed site is not an opt-out) and no `Sitemap:` line. |
| html, S4 | for `sitemapUrl` values that contain CR LF, a lone LF, U+2028 or U+0085 followed by `Disallow: /`, the code has exactly as many lines as for a plain URL, and `*` is still allowed at `/` |
| shopify | `code === shopifyRobotsTemplate({ unblockPolicies: ctx.robots.policiesBlocked, optOut })`. The first caveat contains `Save a copy of your current /robots.txt` and `compare`. |
| wordpress | `assertPhp` gives `hooks: ['robots_txt']`. The array literal assigned to `$training_bots` holds exactly `optOut` (read it from the `php-parser` tree). One caveat contains `robots.txt file in the site's root folder`. With `runPhp`: for `lumen`, `botside_robots_txt( "User-agent: *\nDisallow: /wp-admin/\n", true )` parses as a robots.txt in which `GPTBot` and `ClaudeBot` are disallowed at `/` and `*` keeps its rules; with `false` as the second argument, and for the default context with either argument, the input comes back unchanged. |
| webflow | instructions that name `PerplexityBot` for `lumen` and no crawler for the default context; the fenced `txt` block equals `optOutGroup(optOut.length > 0 ? optOut : TRAINING_TOKENS)` |
| nextjs | `assertNextTypes(code, 'app/robots.ts')`. `evaluateTs(code).default()` has `rules[0]` equal to `{ userAgent: '*', allow: '/' }`; for `lumen` a second rule `{ userAgent: ['GPTBot', 'ClaudeBot'], disallow: '/' }` and `sitemap: 'https://lumen-candle.example/sitemap.xml'`; for `closed` one rule and no `sitemap` key. Written out as robots.txt by the documented mapping (one `User-agent:` line per agent, then `Allow:` and `Disallow:` lines, then `Sitemap:`), it passes the Review Focus 2 test of Step 1. |
| every platform | for `lumen`, a caveat or instruction names `PerplexityBot`; for the hostile context no caveat names any crawler |

- [ ] **Step 3: Write `robots-unblock-policies.test.ts`.** `describeFixContract(fix)`; snapshots for `['default', 'tidewater', 'lumen', 'hostile']`. The Shopify code equals `shopifyRobotsTemplate({ unblockPolicies: true, optOut: trainingOptOut(ctx) })`; for `tidewater` and `lumen` it is identical to the Shopify code of `robots-ai-rules` for the same context (one file serves both fixes), and a caveat of each fix names the other fix's title. Rendered against the tidewater robots.txt, the policy URLs that the tidewater product page links to (`/policies/shipping-policy`, `/policies/refund-policy`) are allowed for `*`, which is the condition `read.key-facts` tests. The other four platforms get instructions that contain `Disallow: /policies/` as an example in a code span.

- [ ] **Step 4: Run** `pnpm test lib/fixes/robots`. Expected: FAIL.
- [ ] **Step 5: Implement.**
  - `robots-ai-rules`, Shopify caveats, in this order: (1) `Save a copy of your current /robots.txt first, and compare it with the new file after you publish. Shopify says a custom template's output does not always match the file it generates itself.` (2) `This file replaces any templates/robots.txt.liquid your theme already has. Rules that the old template added are not carried over: put the ones you still want below the loop.` (3) only when `blockedCrawlers(ctx)` is not empty: `Your current robots.txt blocks <list>. This template has no such rule; if an app adds one, turn that off in the app.` (4) only when `ctx.robots.policiesBlocked`: a sentence that this file also leaves out the default `/policies/` rule and so covers the fix "Let crawlers read your shipping and returns policies" too. `<list>` is `listText(tokens, 6)`.
  - HTML caveats: `This is a complete file for the root of your site. If your current robots.txt has rules you still need, such as Disallow lines for private areas, copy them into the User-agent: * group.` and, when crawlers are blocked, `Your current file blocks <list>. Deleting those groups is what lets them in; this file has none.`
  - WordPress: a plugin file. Header comment (`Plugin Name: Botside robots.txt rules`, a description, and two lines saying that WordPress runs the filter only when no robots.txt file exists in the site's root folder and that rules from a file or an SEO plugin are not changed); `add_filter( 'robots_txt', 'botside_robots_txt', 20, 2 );`; a function `botside_robots_txt( $output, $public )` that returns `$output` unchanged when `! $public` (the "Discourage search engines" setting) or when `$training_bots` is empty, and otherwise appends a blank line, one `User-agent: ` line per token and `Disallow: /`. `$training_bots` is `array( 'GPTBot', 'ClaudeBot' )` for an opt-out and `array()` otherwise, followed in that case by a comment line that shows the full `TRAINING_TOKENS` list as an example. The tokens come from `TRAINING_TOKENS`, never from the context (S1). Caveats: how to add it (`Add it as a small plugin, or paste everything below the first comment into your theme's functions.php.`); the spec's caveat (`WordPress applies this filter only to the robots.txt it generates. A robots.txt file in the site's root folder bypasses it: edit that file instead.`); and `This code does not remove rules that block AI search crawlers. They come from a robots.txt file, an SEO plugin's robots.txt editor or the "Discourage search engines" setting: remove them there.` with `<list>` appended when crawlers are blocked.
  - Webflow instructions: open Site settings, then SEO, and find the robots.txt field (Appendix A, search level); delete the groups that block AI search crawlers (named when known) and add no "allow" group for them, because a group that names a crawler replaces the `*` rules for it; optionally add the training opt-out below; publish and open `<safeOrigin>/robots.txt` to check. Then the fenced `txt` block.
  - Next.js: `import type { MetadataRoute } from 'next';`, a three-line comment with the same two sentences as the HTML file's first comment, and `export default function robots(): MetadataRoute.Robots` returning `rules` (the `*` rule, then the opt-out rule with a one-line comment above it, or a commented-out example of it) and `sitemap: <safeJson(url)>` when there is one. Caveat: `This replaces app/robots.txt or an existing app/robots.ts. Copy any disallow paths you still need into the first rule.`
  - `robots-unblock-policies`: Shopify caveats (1) and (2) as above, then `Shopify blocks /policies/ by default. This template prints every default rule except that one.` and the cross-reference when `blockedCrawlers(ctx)` or `trainingOptOut(ctx)` is not empty. Instructions elsewhere: where the file lives (the site root for HTML; a robots.txt file or the SEO plugin's editor for WordPress; Site settings, then SEO, for Webflow; `app/robots.ts` or `app/robots.txt` for Next.js), delete or narrow the rule that covers the policy pages, publish, re-scan.
- [ ] **Step 6: Run.** Expected: PASS. Read the new snapshot files before committing: they are the fix code users will paste.
- [ ] **Step 7: Verify.** `pnpm lint && pnpm typecheck && pnpm test`. Expected: all pass, and a second `pnpm test` writes no snapshot file (`git status` stays clean).
- [ ] **Step 8: Commit** `feat: robots.txt fixes for AI crawlers and policy pages`.

---

### Task 4 [P]: Structured-data fixes

**Files:**
- Modify: `lib/fixes/product-jsonld.ts`, `lib/fixes/organization-jsonld.ts`
- Test: `lib/fixes/product-jsonld.test.ts`, `lib/fixes/organization-jsonld.test.ts`; snapshots in `lib/fixes/__snapshots__/product-jsonld/` and `…/organization-jsonld/`

**Interfaces:**
- Consumes: `fixMeta`; `safeOrigin`, `safeJson`, `jsonLdScript`, `placeholder`, `PLACEHOLDER`; `platformName`; the contract kit, `renderLiquid`, `productDrop`, `evaluateTs`, `assertNextTypes`, `assertHtml`, `runPhp`; `extractStructuredData`, `extractProduct` (`lib/parse/jsonld.ts`); `getCheck`; `makeSnapshot`, `makePage`.
- Produces: the two generators. No new exports.

Every code snippet of `product-jsonld` describes the product with a name, URL, image, description, brand, identifier (SKU and GTIN), rating, and one `Offer` per sellable item with price, currency, availability, `shippingDetails` and `hasMerchantReturnPolicy`, in the shapes of `fixtures/sites/brightside/public/products/speckled-mug/index.html` (the nested types `MerchantReturnPolicy`, `OfferShippingDetails`, `MonetaryAmount`, `DefinedRegion` are not in Appendix A: calibration list). What it can read from the platform it reads; what only the merchant knows follows S5.

**Shopify, `snippets/botside-product-jsonld.liquid`** (reference implementation; it passes `assertLiquid` and renders valid JSON on all 384 combinations of the branch matrix in Step 1):

```liquid
{%- comment -%}
  Complete Product structured data for Google merchant listings: what the
  structured_data filter outputs, plus identifiers, the rating from Shopify's
  standard review metafields, and your return and shipping terms.
{%- endcomment -%}
{%- comment -%}
  Your terms. While a value is empty, that part is left out. Fill them in only
  with what your policy pages say: structured data must match the page.
{%- endcomment -%}
{%- liquid
  assign return_country = ''
  assign return_days = ''
  assign shipping_country = ''
  assign shipping_cost = ''

  assign rating = product.metafields.reviews.rating.value
  assign rating_count = product.metafields.reviews.rating_count.value
  assign currency = cart.currency.iso_code
  assign product_url = shop.url | append: product.url
  assign escaped_lt = '%5Cu003c' | url_decode
-%}
{%- capture offer_terms -%}
  {%- if return_country != blank and return_days != blank -%}
    ,"hasMerchantReturnPolicy": {
      "@type": "MerchantReturnPolicy",
      "applicableCountry": {{ return_country | json }},
      "returnPolicyCategory": "https://schema.org/MerchantReturnFiniteReturnWindow",
      "merchantReturnDays": {{ return_days | plus: 0 | json }}
    }
  {%- endif -%}
  {%- if shipping_country != blank and shipping_cost != blank -%}
    ,"shippingDetails": {
      "@type": "OfferShippingDetails",
      "shippingRate": {
        "@type": "MonetaryAmount",
        "value": {{ shipping_cost | json }},
        "currency": {{ currency | json }}
      },
      "shippingDestination": {
        "@type": "DefinedRegion",
        "addressCountry": {{ shipping_country | json }}
      }
    }
  {%- endif -%}
{%- endcapture -%}
{%- assign single_fields = '' -%}
{%- capture variants_json -%}
  {%- for variant in product.variants -%}
    {%- capture variant_fields -%}
      {%- if variant.sku != blank -%}
        ,"sku": {{ variant.sku | json }}
      {%- endif -%}
      {%- if variant.barcode != blank -%}
        ,"gtin": {{ variant.barcode | json }}
      {%- endif -%}
      ,"offers": {
        "@type": "Offer",
        "url": {{ product_url | append: '?variant=' | append: variant.id | json }},
        "price": {{ variant.price | divided_by: 100.0 | json }},
        "priceCurrency": {{ currency | json }},
        "availability": {% if variant.available %}"https://schema.org/InStock"{% else %}"https://schema.org/OutOfStock"{% endif %}
        {{- offer_terms -}}
      }
    {%- endcapture -%}
    {%- if forloop.first -%}
      {%- assign single_fields = variant_fields -%}
    {%- else -%}
      ,
    {%- endif -%}
    {
      "@type": "Product",
      "name": {{ product.title | append: ' - ' | append: variant.title | json }}
      {{- variant_fields -}}
    }
  {%- endfor -%}
{%- endcapture -%}
{%- capture json_ld -%}
{
  "@context": "https://schema.org",
  "@type": {% if product.has_only_default_variant %}"Product"{% else %}"ProductGroup"{% endif %},
  "name": {{ product.title | json }},
  "url": {{ product_url | json }},
  "description": {{ product.description | strip_html | strip | truncate: 5000 | json }}
  {%- if product.featured_image -%}
    ,"image": {{ product.featured_image | image_url: width: 1200 | prepend: 'https:' | json }}
  {%- endif -%}
  {%- if product.vendor != blank -%}
    ,"brand": { "@type": "Brand", "name": {{ product.vendor | json }} }
  {%- endif -%}
  {%- if rating != blank and rating_count != blank -%}
    ,"aggregateRating": {
      "@type": "AggregateRating",
      "ratingValue": {{ rating.rating | json }},
      "bestRating": {{ rating.scale_max | json }},
      "ratingCount": {{ rating_count | json }}
    }
  {%- endif -%}
  {%- if product.has_only_default_variant -%}
    {{ single_fields }}
  {%- else -%}
    ,"productGroupID": {{ product.id | json }}
    ,"hasVariant": [{{ variants_json }}]
  {%- endif %}
}
{%- endcapture -%}
<script type="application/ld+json">
{{ json_ld | replace: '<', escaped_lt }}
</script>
```

Three rules make this template safe to edit: every value goes through `json`; every optional property starts with its comma, after at least one property that is always there, so no branch can leave a trailing comma; and the whole block passes once through `replace: '<', escaped_lt` (S3, V6), so a product title cannot close the script element whatever the `json` filter does with `<`. The snippet is identical for every context (S1). It assumes that `image_url` returns a URL starting with `//` and that prices are in hundredths: both go on the calibration list.

**WordPress, `botside-product-schema.php`** (reference; it passes `assertPhp` and `php -l`):

```php
<?php
/**
 * Plugin Name: Botside product structured data
 * Description: Adds the SKU and your return and shipping terms to WooCommerce's Product structured data.
 */

add_filter( 'woocommerce_structured_data_product', 'botside_product_structured_data', 20, 2 );

function botside_product_structured_data( $markup, $product ) {
    if ( ! is_array( $markup ) || ! is_object( $product ) ) {
        return $markup;
    }

    // Your terms. While a value is empty, that part is left out. Fill them in
    // only with what your policy pages say: structured data must match the page.
    $return_country   = '';
    $return_days      = '';
    $shipping_country = '';
    $shipping_cost    = '';
    $currency         = '';

    if ( empty( $markup['sku'] ) && '' !== (string) $product->get_sku() ) {
        $markup['sku'] = (string) $product->get_sku();
    }

    if ( empty( $markup['offers'] ) || ! is_array( $markup['offers'] ) ) {
        return $markup;
    }

    // WooCommerce may pass one offer or a list of offers.
    $single = isset( $markup['offers']['@type'] );
    $offers = $single ? array( $markup['offers'] ) : $markup['offers'];

    foreach ( $offers as $index => $offer ) {
        if ( ! is_array( $offer ) ) {
            continue;
        }
        if ( '' !== $return_country && '' !== $return_days ) {
            $offer['hasMerchantReturnPolicy'] = array(
                '@type'                => 'MerchantReturnPolicy',
                'applicableCountry'    => $return_country,
                'returnPolicyCategory' => 'https://schema.org/MerchantReturnFiniteReturnWindow',
                'merchantReturnDays'   => (int) $return_days,
            );
        }
        if ( '' !== $shipping_country && '' !== $shipping_cost && '' !== $currency ) {
            $offer['shippingDetails'] = array(
                '@type'               => 'OfferShippingDetails',
                'shippingRate'        => array(
                    '@type'    => 'MonetaryAmount',
                    'value'    => $shipping_cost,
                    'currency' => $currency,
                ),
                'shippingDestination' => array(
                    '@type'          => 'DefinedRegion',
                    'addressCountry' => $shipping_country,
                ),
            );
        }
        $offers[ $index ] = $offer;
    }

    $markup['offers'] = $single ? $offers[0] : $offers;

    return $markup;
}
```

It changes what WooCommerce already prints and adds nothing it cannot read; the shape of `$markup` is an Appendix B item, so it accepts one offer or a list and returns the input untouched when it sees neither.

**HTML and Webflow**: `jsonLdScript(template)` under one leading HTML comment, where `template` is this object with every merchant value a `placeholder(…)`:

```ts
{
  '@context': 'https://schema.org', '@type': 'Product',
  name: 'REPLACE_WITH_PRODUCT_NAME', url: 'REPLACE_WITH_PRODUCT_PAGE_URL', image: ['REPLACE_WITH_IMAGE_URL'],
  description: 'REPLACE_WITH_DESCRIPTION', sku: 'REPLACE_WITH_SKU', gtin: 'REPLACE_WITH_BARCODE_NUMBER',
  brand: { '@type': 'Brand', name: 'REPLACE_WITH_BRAND_NAME' },
  aggregateRating: { '@type': 'AggregateRating', ratingValue: 'REPLACE_WITH_AVERAGE_RATING', bestRating: 'REPLACE_WITH_HIGHEST_POSSIBLE_RATING', ratingCount: 'REPLACE_WITH_NUMBER_OF_RATINGS' },
  offers: {
    '@type': 'Offer', url: 'REPLACE_WITH_PRODUCT_PAGE_URL', price: 'REPLACE_WITH_PRICE_AS_A_NUMBER',
    priceCurrency: 'REPLACE_WITH_CURRENCY_CODE', availability: 'REPLACE_WITH_AVAILABILITY_URL',
    shippingDetails: {
      '@type': 'OfferShippingDetails',
      shippingRate: { '@type': 'MonetaryAmount', value: 'REPLACE_WITH_SHIPPING_COST', currency: 'REPLACE_WITH_CURRENCY_CODE' },
      shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'REPLACE_WITH_COUNTRY_CODE' },
    },
    hasMerchantReturnPolicy: {
      '@type': 'MerchantReturnPolicy', applicableCountry: 'REPLACE_WITH_COUNTRY_CODE',
      returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow', merchantReturnDays: 'REPLACE_WITH_NUMBER_OF_DAYS',
    },
  },
}
```

The HTML comment says, in plain words and without any scanned string: replace every `REPLACE_WITH_` value with what the page shows; availability is `https://schema.org/InStock` or `https://schema.org/OutOfStock`; delete a block you cannot fill in (rating, shipping, returns) rather than guessing. An unedited paste is invalid for Google instead of false.

**Next.js, `components/product-json-ld.tsx`**: a component `ProductJsonLd({ product })` whose `product` prop type has `name`, `description`, `url`, `images: string[]`, `price: string`, `currency`, `inStock: boolean` and the optional `brand`, `sku`, `gtin`, `rating: { value: number; count: number }`, `returnPolicy: { country: string; days: number }`, `shipping: { country: string; cost: string }`. It builds the JSON-LD object with a conditional spread per optional property (`...(product.sku && { sku: product.sku })`) and returns the `<script type="application/ld+json">` element exactly as `node_modules/next/dist/docs/app/guides/json-ld.md` shows, with `JSON.stringify(jsonLd).replace(/</g, '\\u003c')`. It holds no value from the context.

`organization-jsonld` writes an `@graph` with an `Organization` and a `WebSite` node, each with `name` and `url`.

**Shopify, `snippets/botside-organization-jsonld.liquid`** (reference):

```liquid
{%- comment -%}
  Organization and WebSite structured data for the home page, read from your
  store settings.
{%- endcomment -%}
{%- if request.page_type == 'index' -%}
  {%- assign escaped_lt = '%5Cu003c' | url_decode -%}
  {%- capture json_ld -%}
  {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "name": {{ shop.name | json }},
        "url": {{ shop.url | json }}
        {%- if shop.brand.logo -%}
          ,"logo": {{ shop.brand.logo | image_url: width: 600 | prepend: 'https:' | json }}
        {%- endif -%}
      },
      {
        "@type": "WebSite",
        "name": {{ shop.name | json }},
        "url": {{ shop.url | json }}
      }
    ]
  }
  {%- endcapture -%}
  <script type="application/ld+json">
  {{ json_ld | replace: '<', escaped_lt }}
  </script>
{%- endif -%}
```

**WordPress, `botside-organization-schema.php`**: a plugin header, `add_action( 'wp_head', 'botside_organization_structured_data' );`, and a function that returns at once unless `is_front_page()`, builds the same graph from `get_bloginfo( 'name' )` and `home_url( '/' )`, and echoes `'<script type="application/ld+json">' . wp_json_encode( $data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_SLASHES ) . '</script>' . "\n"`, with a comment that `JSON_HEX_TAG` writes `<` and `>` as `<` and `>`.

**HTML and Webflow**: `jsonLdScript` of the graph with `name: ctx.siteName ?? placeholder('business name')` and `url: safeOrigin(ctx) + '/'` under a static HTML comment. This is the one place where a scanned string becomes snippet data: it goes through `safeJson` and nowhere else.

**Next.js, `components/organization-json-ld.tsx`**: `const organization = <safeJson(graph)>;` and a component `OrganizationJsonLd()` that renders it with the same `<script>` pattern. `safeJson` output is a valid TypeScript expression, so the site name is a data literal there too.

- [ ] **Step 1: Write `product-jsonld.test.ts`.** `describeFixContract(fix)`; snapshots for `['default', 'tidewater', 'fernhill', 'hostile']`. Then:
  - **Shopify, every branch writes valid JSON.** For each combination of 1, 2 or 3 variants × SKU set or blank × barcode set or `null` × vendor set or blank × `featured_image` set or `null` × review metafields set or absent × terms (none, returns, shipping, both; set by replacing the four `assign … = ''` lines in the test), `renderLiquid(code, { product: productDrop(…), shop: { url: 'https://store.example' }, cart: { currency: { iso_code: 'USD' } } })` yields one script element whose body `JSON.parse` accepts and which holds no `<`. That is 384 renders; they take well under a second.
  - With a product title of `HOSTILE` the body still parses, holds no `<`, and its `name` is `HOSTILE`.
  - One variant gives `@type` `Product` with `sku`, `gtin` and `offers` at the top level; two give `ProductGroup` with `productGroupID` and two `hasVariant` entries, each with its own `offers.url` ending in `?variant=<id>`.
  - **Review Focus 4.** The unedited snippet renders no `hasMerchantReturnPolicy` and no `shippingDetails`; with all four values set, every offer has both, `merchantReturnDays` is the number `30` and `shippingRate.currency` is `USD`. Without the metafields there is no `aggregateRating`.
  - **The fix satisfies the checks it is offered for.** Put the rendered script (all terms set, metafields set) into `<html><head></head><body><h1>x</h1>…</body></html>`, build `makeSnapshot({ siteType: 'store', pageType: 'product', page: { html, structured, product } })` from `extractStructuredData` and `extractProduct`, and assert `getCheck('google.product-listing').run(s).status` and `getCheck('google.product-recommended').run(s).status` are both `'pass'`, for one variant and for three.
  - **HTML and Webflow.** In `assertHtml(code).jsonLd[0]`, every string value at any depth whose key is not `@type` or `@context` either matches `PLACEHOLDER` or is the one `returnPolicyCategory` URL, and there are 19 placeholders. After the test replaces each placeholder with a sample value (its own map: a price of `18.00`, a rating of `4.8`, …), the same two checks pass.
  - **WordPress.** `assertPhp(code).hooks` is `['woocommerce_structured_data_product']`; the five term variables are assigned empty string literals (read from the tree). The code is identical for every context. With `runPhp` and a stand-in product class in the expression: the unedited snippet adds `sku` and nothing else, for one offer and for a list of offers; with `$return_country` and `$return_days` set, each offer gains `hasMerchantReturnPolicy`; a `$markup` that is not an array comes back unchanged. Caveats: for `fernhill` one names `Yoast SEO` and says the filter may have no effect; for `makeFixContext({ platform: 'wordpress' })` one says that Botside did not detect WooCommerce; for the default (HTML) context neither appears.
  - **Next.js.** `assertNextTypes(code, 'components/product-json-ld.tsx')`. `evaluateTs(code).ProductJsonLd({ product })` returns an element whose `props.type` is `application/ld+json`; its `props.dangerouslySetInnerHTML.__html` holds no `<`, parses, and passes both checks for a full sample product; for a product with only the required props it has no `aggregateRating`, `hasMerchantReturnPolicy` or `shippingDetails`; for a name of `HOSTILE` it parses back to `HOSTILE`.
  - A caveat on every platform names what the scan found missing, built from `ctx.product.missingRecommended` and `missingRequired` through a fixed map of the known names (`rating` → "ratings", `shippingDetails` → "shipping details", `hasMerchantReturnPolicy` → "a return policy", `identifier` → "a product identifier", and so on); for `tidewater` it mentions ratings, shipping details and a return policy; unknown names are dropped, so the hostile context has no such caveat.

- [ ] **Step 2: Write `organization-jsonld.test.ts`.** `describeFixContract(fix)`; snapshots for `['default', 'tidewater', 'northlight', 'streamed', 'hostile']`. Then:
  - Shopify: rendered with `request.page_type` `'index'`, a shop name of `HOSTILE` and a brand logo, the script body parses, holds no `<`, and both nodes carry the name; without a logo there is no `logo` key; with `page_type` `'product'` nothing but white space is rendered.
  - HTML and Webflow: for `tidewater`'s context, `assertHtml(code).jsonLd[0]['@graph'][0]` is `{ '@type': 'Organization', name: 'Tidewater Coffee Roasters', url: 'https://tidewater.example/' }`; for `northlight` (no site name) the name matches `PLACEHOLDER`; for the hostile context the name is `HOSTILE` and the URL is `https://your-site.example/`. A home page that contains the `tidewater` snippet passes `getCheck('google.organization')`.
  - WordPress: `assertPhp(code).hooks` is `['wp_head']`; with `runPhp` and stand-ins for `is_front_page`, `get_bloginfo`, `home_url` and `wp_json_encode` (which calls `json_encode`), a blog name containing `</script>` yields output with exactly one `</script>`, at the very end, and a body that parses back to that name.
  - Next.js: `assertNextTypes(code, 'components/organization-json-ld.tsx')`; the element's `__html` holds no `<` and parses to the graph; for the hostile context the name parses back to `HOSTILE`.

- [ ] **Step 3: Run** both files. Expected: FAIL.
- [ ] **Step 4: Implement** the two generators from the reference code above. Caveats, in order:
  - `product-jsonld`, Shopify: (1) `Save it as snippets/botside-product-jsonld.liquid and render it where your theme prints its product structured data: {% render 'botside-product-jsonld', product: product %}.` (2) `Take the theme's own block out: search the theme for structured_data (the Horizon theme has it in sections/product-information.liquid). Leaving both in describes the product twice.` (3) `Return and shipping terms stay out until you fill in the four values at the top. Enter only what your policy pages say.` (4) `The rating appears only when your review app writes Shopify's standard reviews.rating and reviews.rating_count metafields.` (5) the "scan found missing" sentence, when there is one.
  - HTML: where to put it (inside the page's `<head>` or `<body>`, once per product page), the missing-items sentence. Webflow: `Paste it into the head custom code of your product page, or into the page's Schema markup setting if you use that. On a CMS template page, bind each value to the matching collection field in Webflow's editor instead of typing it.` (the binding control is an Appendix B item; do not name it).
  - WordPress: `Add it as a small plugin, or paste everything below the first comment into your theme's functions.php.`; the SEO-plugin caveat when `ctx.seoPlugin` is set (`Botside saw <Yoast SEO | Rank Math> on this site. SEO plugins can replace WooCommerce's product data, and then this filter changes nothing: view the page source after adding it, and use the plugin's schema settings if the data is unchanged.`); the WooCommerce caveat when `ctx.platform === 'wordpress' && !ctx.woocommerce`; the terms caveat.
  - Next.js: `Render <ProductJsonLd product={…} /> in your product page and pass it the same record the page displays.`
  - `organization-jsonld`: Shopify `Save it as snippets/botside-organization-jsonld.liquid and render it in layout/theme.liquid before </head>: {% render 'botside-organization-jsonld' %}. It prints on the home page only.`; HTML `Put it in the <head> of your home page.`; Webflow `Paste it into the home page's head custom code, or into its Schema markup setting.`; WordPress as above plus `Leave it out if an SEO plugin already prints Organization data.`; Next.js `Render <OrganizationJsonLd /> on the home page.`; and on every platform `If customers visit you at an address, the type LocalBusiness with that address describes you better than Organization.`
- [ ] **Step 5: Run.** Expected: PASS. Read the snapshot files before committing.
- [ ] **Step 6: Verify.** `pnpm lint && pnpm typecheck && pnpm test`. Expected: all pass, and a second `pnpm test` writes no snapshot file.
- [ ] **Step 7: Commit** `feat: product and organization structured-data fixes`.

---

### Task 5 [P]: Metadata, reviews and agent-file fixes

**Files:**
- Modify: `lib/fixes/meta-open-graph.ts`, `lib/fixes/next-metadata-in-head.ts`, `lib/fixes/reviews-server-rendered.ts`, `lib/fixes/agents-files.ts`
- Test: one `*.test.ts` beside each; snapshots in `lib/fixes/__snapshots__/<fix-id>/`

**Interfaces:**
- Consumes: `fixMeta`; `safeOrigin`, `safeUrl`, `safeJson`, `htmlAttr`, `mdText`, `placeholder`; `knownVendors`; `AI_BOTS`; the contract kit, `renderLiquid`, `productDrop`, `evaluateTs`, `assertNextTypes`, `assertHtml`; `parsePage`; `textFileFromFetch`; `getCheck`; `makeSnapshot`.
- Produces: the four generators, and from `next-metadata-in-head.ts`:

```ts
export const NEXT_DEFAULT_HTML_LIMITED_BOTS: string; // the source of Next.js 16.5's built-in pattern, copied from html-bots.js
```

**`meta-open-graph`.** The five items of `read.metadata-in-head` are `title`, `description`, `og:title`, `og:description`, `og:image`.

Shopify, `snippets/botside-meta-tags.liquid` (reference; D4 for `page_title` unescaped inside `<title>` and `page_description | escape` in an attribute):

```liquid
{%- comment -%}
  Title, meta description and Open Graph tags, read from the page's search
  engine listing fields.
{%- endcomment -%}
<title>{{ page_title }}</title>
{%- if page_description != blank %}
<meta name="description" content="{{ page_description | escape }}">
<meta property="og:description" content="{{ page_description | escape }}">
{%- endif %}
<meta property="og:site_name" content="{{ shop.name | escape }}">
<meta property="og:url" content="{{ canonical_url }}">
<meta property="og:title" content="{{ page_title | escape }}">
<meta property="og:type" content="{% if request.page_type == 'product' %}product{% else %}website{% endif %}">
{%- if page_image %}
<meta property="og:image" content="https:{{ page_image | image_url: width: 1200 }}">
{%- endif %}
```

HTML: one leading comment (`Put these inside <head>. Replace every REPLACE_WITH_ value with this page's own text.`), then one line per wanted item: `<title>REPLACE_WITH_PAGE_TITLE</title>`, `<meta name="description" content="REPLACE_WITH_ONE_OR_TWO_SENTENCES">`, `<meta property="og:title" content="REPLACE_WITH_PAGE_TITLE">`, `<meta property="og:description" content="REPLACE_WITH_ONE_OR_TWO_SENTENCES">`, `<meta property="og:image" content="REPLACE_WITH_IMAGE_URL">`. An item is wanted when `ctx.metadata.missing` or `ctx.metadata.inBodyOnly` includes it. When neither array names any of the five (the generic case), all five are written, followed by `<meta property="og:type" content="website">`, `<meta property="og:url" content="REPLACE_WITH_PAGE_URL">` and, when `ctx.siteName` is not null, `<meta property="og:site_name" content="<htmlAttr(siteName)>">`.

WordPress, `botside-meta-tags.php`: a plugin header whose description ends with `Do not use it together with an SEO plugin that already prints these tags.`; `add_action( 'wp_head', 'botside_meta_tags', 1 );`; a function that reads `$title = wp_get_document_title();`, `$description = is_singular() ? get_the_excerpt() : get_bloginfo( 'description' );`, `$url = is_singular() ? get_permalink() : home_url( '/' );` and echoes, each on its own line: the description and `og:description` metas when `'' !== $description` (through `esc_attr( wp_strip_all_tags( $description ) )`), `og:site_name` (`esc_attr( get_bloginfo( 'name' ) )`), `og:title` (`esc_attr( $title )`), `og:url` (`esc_url( $url )`), `og:type` `website`, and `og:image` (`esc_url( get_the_post_thumbnail_url( null, 'large' ) )`) when `is_singular() && has_post_thumbnail()`. WordPress prints `<title>` itself, so the snippet does not.

Webflow: instructions. In the page's settings fill in the title and meta description, then the Open Graph title, description and image, and publish. The steps name the items the scan found missing, from the five known names. (The names of Webflow's fields are not in Appendix A: say "the page's settings", and put it on the calibration list.)

Next.js, `app/layout.tsx`:

```tsx
import type { Metadata } from 'next';

// Merge these fields into the metadata export of your root layout.
export const metadata: Metadata = {
  metadataBase: new URL("https://streamed-meta.example"),
  title: { default: "Streamed", template: "%s | Streamed" },
  description: "REPLACE_WITH_ONE_OR_TWO_SENTENCES",
  openGraph: {
    siteName: "Streamed",
    type: 'website',
    images: ["REPLACE_WITH_IMAGE_PATH"],
  },
};
```

Every double-quoted literal above is `safeJson(…)` of a value: `safeOrigin(ctx)`, the site name (or `placeholder('site name')`), the string `'%s | ' + name`, and placeholders.

**`next-metadata-in-head`** (Next.js only), `next.config.ts`:

```ts
import type { NextConfig } from 'next';

// Next.js streams metadata into <body> for user agents that are not on this
// list. Setting htmlLimitedBots replaces the built-in list, so the built-in
// entries (as of Next.js 16.5) follow the AI crawlers.
const nextConfig: NextConfig = {
  htmlLimitedBots:
    /GPTBot|OAI-SearchBot|…|CCBot|[\w-]-Google|Google-[\w-]|…|googleweblight/,
};

export default nextConfig;
```

The pattern is the tokens of every `AI_BOTS` entry that is not a control token, is not `Googlebot` (Next.js treats it as a crawler that runs JavaScript and reads streamed metadata) and is not already matched by the built-in pattern (`bingbot`, `Applebot` and `Google-Agent` are), joined with `|`, then `|`, then `NEXT_DEFAULT_HTML_LIMITED_BOTS`. The snippet does not depend on the context.

**`reviews-server-rendered`**, Shopify, `snippets/botside-product-rating.liquid` (reference):

```liquid
{%- comment -%}
  Prints the product's rating as text, from Shopify's standard review
  metafields, so it is in the HTML without JavaScript.
{%- endcomment -%}
{%- liquid
  assign rating = product.metafields.reviews.rating.value
  assign rating_count = product.metafields.reviews.rating_count.value
-%}
{%- if rating != blank and rating_count != blank -%}
  <p class="botside-product-rating">
    Rated {{ rating.rating | round: 1 }} out of {{ rating.scale_max | round }}
    ({{ rating_count }} {% if rating_count == 1 %}review{% else %}reviews{% endif %})
  </p>
{%- endif -%}
```

The other four platforms get instructions: find out whether the review app can print the average rating and the number of reviews in the page's HTML on the server, and turn that on; if it cannot, print them yourself from your own data next to the product title, as plain text in the form "X out of 5 (N reviews)"; keep the widget; re-scan.

**`agents-files`.** Shopify, `templates/agents.md.liquid` (reference, after D2's documented example; only `agents` and `request` exist in this template):

```liquid
# Agent instructions for {{ agents.store_name }}

This document describes how AI agents can interact with the online store at {{ agents.store_url }}.

## Commerce protocol (UCP)

- Discovery: `GET {{ agents.ucp_discovery_url }}`
- MCP endpoint: `POST {{ agents.mcp_endpoint_url }}`

### Supported UCP versions

{% for version in agents.ucp_versions %}
- {{ version }}{% if forloop.first %} (latest){% endif %}
{% endfor %}

## Read-only browsing

- Sitemap: {{ agents.sitemap_url }}

Prices and availability are given in {{ agents.currency }}.
```

HTML, `llms.txt` (`kind: 'code'`, `lang: 'md'`): a title line `# <mdText(siteName)>` (or `# REPLACE_WITH_SITE_NAME`), a blank line, `> REPLACE_WITH_ONE_SENTENCE_ABOUT_THE_SITE`, a blank line, `## Pages`, a blank line, `- [Home](<safeOrigin>/)`, `- [REPLACE_WITH_PAGE_NAME](REPLACE_WITH_PAGE_URL)` and, when `safeUrl(ctx.sitemapUrl)` is not null, `- [Sitemap](<that URL>)`.

Next.js, `app/llms.txt/route.ts`: a one-line comment, `const body = <safeJson(the same text as the HTML file)>;` and `export function GET() { return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } }); }`.

WordPress: instructions. Yoast SEO and Rank Math can generate `llms.txt` (Appendix A): turn the feature on in the SEO plugin and open `<safeOrigin>/llms.txt` to check; without such a plugin, upload a plain `llms.txt` to the site's root folder. Webflow: instructions. Write the file (a title line starting with `# `, a one-sentence summary, a list of links), upload it as `llms.txt` under Site settings, then SEO; it must be under 100 KB and is not served on the staging domain (Appendix A, search level).

- [ ] **Step 1: Write `meta-open-graph.test.ts`.** `describeFixContract(fix)`; snapshots for `['default', 'northlight', 'loopcart', 'hostile']`. Then:
  - Shopify: rendered with a page title `Tea & "Cups"`, a description `Bright & "sweet" <b>`, a shop name of `HOSTILE`, a canonical URL, `request.page_type` `'product'` and a page image, placed in the `<head>` of a page with an `h1`, `parsePage` reads the title, the meta description and all three Open Graph items with `metaInBody` empty, and `getCheck('read.metadata-in-head').run(makeSnapshot({ page: { html, facts } })).status` is `'pass'`. Without a description the two description lines are absent; without a page image there is no `og:image` line.
  - HTML: for `loopcart` the snippet holds exactly the four missing items and no `<title>`; for the default context all five plus `og:type`, `og:url` and `og:site_name` with `Healthy Example`. For `loopcart`, a page that already has a `<title>` and gets the snippet in its head, with the test's sample values in place of the placeholders, passes the check. For the hostile context `assertHtml(code).meta['og:site_name']` is `HOSTILE`.
  - WordPress: `assertPhp(code).hooks` is `['wp_head']`; every `echo` of a dynamic value passes through `esc_attr` or `esc_url` (walk the tree: no `echo` argument concatenates a variable or call directly); the code is identical for every context; for `fernhill` a caveat names `Yoast SEO` and says to set the description and social image in that plugin instead.
  - Webflow: for `northlight` the instructions mention the Open Graph image and not the title.
  - Next.js: `assertNextTypes(code, 'app/layout.tsx')`; `evaluateTs(code).metadata` has `metadataBase.href === 'https://streamed-meta.example/'` and `title.default === 'Streamed'` for `streamed`; for the hostile context `title.default === HOSTILE`, `title.template === '%s | ' + HOSTILE` and `metadataBase.href === 'https://your-site.example/'`. When `ctx.metadata.inBodyOnly` is not empty and the platform is `nextjs`, a caveat points to the fix "Serve metadata in the head to AI crawlers".

- [ ] **Step 2: Write `next-metadata-in-head.test.ts`.** `describeFixContract(fix)`; snapshots for `['default', 'streamed']`. **Review Focus 3:**

```ts
const nextRoot = dirname(createRequire(import.meta.url).resolve('next/package.json'));
const installed = readFileSync(join(nextRoot, 'dist/shared/lib/router/utils/html-bots.js'), 'utf8'); // read as text: nothing is imported from next
const builtIn = /HTML_LIMITED_BOT_UA_RE = \/(.+)\/i;/.exec(installed)![1];
expect(NEXT_DEFAULT_HTML_LIMITED_BOTS).toBe(builtIn);            // fails when a Next.js upgrade changes the list

const { code } = fix.generate(FIXTURE_CONTEXTS.streamed).snippets.nextjs!;
assertNextTypes(code, 'next.config.ts');
const pattern = (evaluateTs(code).default as { htmlLimitedBots: RegExp }).htmlLimitedBots;
expect(pattern.source.endsWith(`|${builtIn}`)).toBe(true);
const served = new RegExp(pattern.source, 'i');                  // Next.js compiles the source with the i flag (V5)
for (const bot of AI_BOTS.filter((b) => b.class !== 'control' && b.token !== 'Googlebot')) {
  expect(served.test(`Mozilla/5.0 (compatible; ${bot.token}/1.0)`), bot.token).toBe(true);
}
for (const agent of ['Slackbot-LinkExpanding 1.0', 'Twitterbot/1.0', 'facebookexternalhit/1.1', 'LinkedInBot/1.0']) {
  expect(served.test(agent), agent).toBe(true);
}
expect(served.test('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36')).toBe(false);
expect(served.test('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)')).toBe(false);
```

Also: the snippets object has the single key `nextjs` for every context; no token appears twice in the pattern; the caveats say that the built-in list changes between Next.js versions and where to compare it (`node_modules/next/dist/shared/lib/router/utils/html-bots.js`), that `htmlLimitedBots: /.*/` turns streaming metadata off for every visitor and that Next.js documents longer response times for that, and that an existing `next.config.ts` only needs the one property added.

- [ ] **Step 3: Write `reviews-server-rendered.test.ts`.** `describeFixContract(fix)`; snapshots for `['default', 'lumen', 'hostile']`. Rendered with `productDrop()` (rating 4.8 of 5, 23 ratings) the Shopify snippet's text is `Rated 4.8 out of 5 (23 reviews)` after white space is collapsed; with a count of 1 it says `1 review`; without either metafield it renders only white space. A product page whose HTML has a Judge.me loader script and the rendered paragraph passes `getCheck('read.reviews-visible')` (build the snapshot with `siteType: 'store'`, `pageType: 'product'`, `page: { html, facts: parsePage(html, url) }`), and the same page without the paragraph warns. For `lumen` a Shopify caveat names `Judge.me` in a neutral sentence (`Botside saw a review widget from Judge.me on this page. Many review apps can also print the rating on the server: check the app's settings before adding code.`); for the hostile context no caveat names a vendor. Another caveat says the snippet prints a rating only when the review app writes the standard `reviews.rating` and `reviews.rating_count` metafields.

- [ ] **Step 4: Write `agents-files.test.ts`.** `describeFixContract(fix)`; snapshots for `['default', 'northlight', 'streamed', 'hostile']`. Then:
  - Shopify: `assertLiquid(code).lookups` holds only `agents.…` paths, `version` and `forloop.first` (no `shop`, no `product`: D2). Rendered with a sample `agents` object, the text passes `textFileFromFetch` as a present file with a title, and every `agents` property of Appendix A appears in it. The code is identical for every context. Caveats: Shopify already serves `/agents.md` and mirrors it at `/llms.txt`, so a template is needed only for custom text; only `agents` and `request` exist in the template; contact details do not belong in it.
  - HTML: `textFileFromFetch(okFetch('https://healthy.example/llms.txt', code))` is `{ state: 'present', hasTitle: true, … }` with `linkCount >= 1`; for `northlight` the title line is `# REPLACE_WITH_SITE_NAME`; for the hostile context the title line holds none of `HOSTILE_MARKERS`, and the home link is `https://your-site.example/`.
  - Next.js: `assertNextTypes(code, 'app/llms.txt/route.ts')`; `await (evaluateTs(code).GET as () => Response)().text()` equals the HTML platform's `code` for the same context, and the response's content type is `text/plain; charset=utf-8`.
  - WordPress: for `fernhill` the instructions name `Yoast SEO`; without an SEO plugin they describe uploading the file. Webflow: the instructions hold `100 KB` and `staging`.

- [ ] **Step 5: Run** the four files. Expected: FAIL.
- [ ] **Step 6: Implement** the four generators. First caveats of the code snippets that are not whole files: Shopify meta tags `Save it as snippets/botside-meta-tags.liquid and render it inside <head> in layout/theme.liquid: {% render 'botside-meta-tags' %}.` then `Take the theme's own <title>, meta description and og: tags out first, so that each appears once.`; HTML `Your page already has some of these tags in its body: move them into the head instead of adding a second copy.` when `inBodyOnly` names an item; Shopify rating `Save it as snippets/botside-product-rating.liquid and render it near the product title: {% render 'botside-product-rating', product: product %}.` then `Keep the widget: this adds text beside it and replaces nothing.`
- [ ] **Step 7: Run.** Expected: PASS. Read the snapshot files before committing.
- [ ] **Step 8: Verify.** `pnpm lint && pnpm typecheck && pnpm test`. Expected: all pass, and a second `pnpm test` writes no snapshot file.
- [ ] **Step 9: Commit** `feat: metadata, rating and agent-file fixes`.

---

### Task 6 [P]: Guidance fixes

**Files:**
- Modify: `lib/fixes/noindex-removal.ts`, `lib/fixes/sitemap.ts`, `lib/fixes/app-shell-ssr.ts`, `lib/fixes/bot-challenge.ts`, `lib/fixes/content-signals.ts`, `lib/fixes/semantic-html.ts`
- Test: one `*.test.ts` beside each; snapshots in `lib/fixes/__snapshots__/<fix-id>/`

**Interfaces:**
- Consumes: `fixMeta`; `safeOrigin`, `safeUrl`, `fence`; `trainingOptOut`, `knownChallengeVendor`, `platformName`; the contract kit; `parseRobots`, `contentSignalsFor`.
- Produces: six generators. Each returns instructions (`kind: 'instructions'`, `lang: 'md'`, no `filename`) for all five platforms.

Guidance is honest about what Botside cannot see. A step names a place in a platform's admin only when the "Source" column gives one; otherwise it says where such a setting usually lives ("in your site's SEO settings"). Steps never contain a scanned string; a URL appears only as `safeOrigin(ctx)` plus a fixed path, inside a code span.

| Fix | Steps every platform gets | Platform-specific steps and their source |
|---|---|---|
| `noindex-removal` | When `ctx.indexability.metaNoindex`: find the robots meta tag in the page's head (shown as a code span) and remove `noindex` from it, or the whole tag. When `headerNoindex`: the server sends `X-Robots-Tag: noindex`; remove it in the server, CDN or hosting configuration. When neither flag is set (generic use): both, as alternatives. Then: keep the rule on pages you mean to hide; re-scan. | Shopify: search the theme's `layout/theme.liquid` for `noindex` (D4 names the file). WordPress: untick "Discourage search engines from indexing this site" under Settings, Reading (C), and check the SEO plugin's setting for this page when `ctx.seoPlugin` is set. Webflow: look at the indexing options in the site's and the page's SEO settings (unnamed: C). Next.js: look for `robots` in a `metadata` export (N) and for an `X-Robots-Tag` header in `next.config.ts`. HTML: the page's source and the server configuration. |
| `sitemap` | Publish a sitemap that lists the pages you want crawled, with a last-modified date for each; name it in robots.txt with a `Sitemap:` line (`Sitemap: <safeOrigin>/sitemap.xml` in a fenced `txt` block is not possible without a group, so show the line in a code span); re-scan. | Shopify: Shopify generates `/sitemap.xml` (the `PLATFORM_MANAGED` note), and the default groups loop of `robots.txt.liquid` prints its `Sitemap:` line, so check that a custom template still has the loop (D1). WordPress: WordPress serves `/wp-sitemap.xml` itself, and an SEO plugin may replace it (C; the `fernhill` fixture shows the file). Webflow: turn on the generated sitemap in Site settings, SEO (C). Next.js: add `app/sitemap.ts` (N: `node_modules/next/dist/docs/app/api-reference/file-conventions/metadata/sitemap.md`; read it first). HTML: write `sitemap.xml` by hand or with your site generator. |
| `app-shell-ssr` | Confirm it: view the page's source, or fetch it without JavaScript, and look for your headline and main text. Render the main content on the server (server rendering, static generation or prerendering), so the first HTML response holds the title, the headings and the text. Keep JavaScript for interaction. Re-scan and compare the word count. | Next.js: render the page's content in Server Components and fetch its data on the server (N). Shopify and WordPress: content that the theme prints is already in the HTML, so move text that an app or script injects into the theme or the page content. Webflow: the same for custom-code embeds. HTML: use your framework's server rendering or a prerender step in the build. |
| `bot-challenge` | Botside is an unverified client, so it is challenged like any unknown script; that alone does not show that AI crawlers are blocked. In your bot protection's settings (named when `knownChallengeVendor(ctx.challengeVendor)` is not null: `In Cloudflare's dashboard, …`), look at how verified bots and AI crawlers are treated. Decide which you want: AI search crawlers and assistants, AI training crawlers, or neither. Allow the ones you want as verified bots; do not switch the protection off. A re-scan by Botside will still show the challenge. | None. No vendor setting is named (Appendix B). |
| `content-signals` | Content Signals are a line in a robots.txt group. Choose `yes` or `no` for each of `search`, `ai-input` and `ai-train`. Add the line to the `*` group. It states a preference and blocks nothing. Then a fenced `txt` block: `User-agent: *`, `Content-Signal: search=yes, ai-input=yes, ai-train=no`, `Allow: /` (Appendix A, Cloudflare). When `trainingOptOut(ctx)` is not empty, a step says that `ai-train=no` matches the training opt-out the site already has. | Shopify: the line goes inside the default groups loop of `templates/robots.txt.liquid`, shown in a fenced `liquid` block after D1's "add a rule to an existing group" pattern: `{%- if group.user_agent.value == '*' -%}`, `{{ 'Content-Signal: search=yes, ai-input=yes, ai-train=no' }}`, `{%- endif -%}`, placed after the rules loop; plus the save-and-compare sentence of Task 3. WordPress, Webflow, Next.js, HTML: where the robots.txt is edited, as in Task 3's instructions for `robots-unblock-policies`. |
| `semantic-html` | Give the page exactly one `h1` that names it. Wrap the main content in a `main` element. Set the `lang` attribute on the `html` element. Give every image an `alt` attribute (empty for decoration). Give every form field a label. Re-scan. | None beyond one opening step that says where templates live (the theme for Shopify and WordPress, the Designer for Webflow, layouts and pages for Next.js). |

- [ ] **Step 1: Write the six test files.** Each: `describeFixContract(fix)` and snapshots for `'default'`, `'hostile'` and the fixture contexts that offer the fix (`staging` for `noindex-removal`; `loopcart` for `sitemap`, `app-shell-ssr` and `semantic-html`; `guarded` for `bot-challenge`; `lumen` and `tidewater` for `content-signals`). Then:
  - every platform's snippet is instructions with 2 to 7 steps (`assertInstructions`), and the five platforms' texts are not all identical;
  - `noindex-removal`: with only `metaNoindex` the text mentions the meta tag and not `X-Robots-Tag`; with only `headerNoindex` the reverse; for `staging` both; for the default context both, as alternatives;
  - `sitemap`: the code span holds `Sitemap: https://loopcart-app.example/sitemap.xml` for `loopcart` and `Sitemap: https://your-site.example/sitemap.xml` for the hostile context; the Shopify text says that Shopify generates the sitemap;
  - `bot-challenge`: for `guarded` the text names `Cloudflare`; for the default and the hostile context it names no vendor; every platform's text says that Botside is an unverified client and that verified crawlers may be treated differently;
  - `content-signals`: the `txt` block parses, and `contentSignalsFor(parseRobots(block), '*')` equals `{ search: 'yes', 'ai-input': 'yes', 'ai-train': 'no' }`; the Shopify `liquid` block passes `assertLiquid` and `liquidApiProblems`; for `lumen` a step mentions the existing training opt-out, for `tidewater` none does; every platform's text says the line blocks nothing;
  - `semantic-html`: the text mentions `h1`, `main`, `lang`, `alt` and labels.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Write each step as one or two plain sentences that a store owner can follow and a developer will not find vague. No step promises an outcome.
- [ ] **Step 4: Run.** Expected: PASS. Read the snapshot files before committing.
- [ ] **Step 5: Verify.** `pnpm lint && pnpm typecheck && pnpm test`. Expected: all pass, and a second `pnpm test` writes no snapshot file.
- [ ] **Step 6: Commit** `feat: guidance fixes with per-platform instructions`.

---

### Task 7 [P]: Shopify catalog sample and CSV

**Files:**
- Create: `lib/catalog/shopify.ts`, `lib/catalog/csv.ts`
- Test: `lib/catalog/shopify.test.ts`, `lib/catalog/csv.test.ts`, `lib/catalog/tidewater.test.ts`

**Interfaces:**
- Consumes: `CatalogSample` and its parts, `CATALOG`, `CATALOG_GAP_IDS`, `LIMITS`; `lib/audit/gate.ts`; `withBudget`; `robotsFromFetch`; `auxFileResponse`; `checkUrl`; `parsePage` (word count of a description); `clip`; `listText`, `countText`; zod; `startFixtureServer`, `createFixtureFetch`.
- Produces:

```ts
// shopify.ts
export interface CatalogDeps {
  fetch: SafeFetch;
  now?: () => Date;                                         // the clock for `fetchedAt`
  limits?: { maxRequests: number; totalBudgetMs: number };  // default CATALOG
}
export function sampleCatalog(origin: string, deps: CatalogDeps): Promise<CatalogSample>; // never rejects
export function catalogSummary(sample: Pick<CatalogOk, 'rows' | 'atLimit' | 'detailsRead' | 'gapCounts'>): string;
// csv.ts
export function csvCell(value: string | number | null): string;
export function catalogCsv(sample: CatalogOk): string;
```

This is the library behind the report's "Product data sample" (spec §5.2 item 8 and §7.1). Its HTTP route, the rate limits around it and its table belong to Milestone 3; nothing in `app/` changes here.

**What is fetched, in order** (every request goes through `deps.fetch`, wrapped as collection wraps it: `withBudget(withinDeadline(neverThrowing(fetch), deadlineAfter(totalBudgetMs)), limits)`):

1. `<origin>/robots.txt` with `maxBytes: LIMITS.maxAuxBytes`. `robotsFromFetch` and `robotsGate` (for `BotsideBot`, else `*`) then judge every other URL before it is requested, and each fetch passes the gate as `allowUrl` for its redirect hops.
2. `<origin>/products.json?limit=50` (`CATALOG.maxProducts`) with `maxBytes: LIMITS.maxHtmlBytes`.
3. `<origin>/products/<encodeURIComponent(handle)>.js` for the first `CATALOG.maxDetails` products, with `maxBytes: LIMITS.maxAuxBytes`, at most `LIMITS.fetchConcurrency` at a time (`concurrencyLimit`).

**Failures** (`ok: false`, each with its own one-sentence `summary` that says what could not be read and never calls anything missing):

| Condition | `reason` |
|---|---|
| `origin` is not exactly an origin that `checkUrl` accepts (`https://shop.example`; no path, query or trailing slash) | `invalid-origin`, and nothing is fetched |
| robots.txt state is `unreachable` | `robots-unreachable`, and nothing else is fetched |
| the gate refuses `/products.json?limit=50`, or the fetch ends as `robots-disallowed` | `robots-disallowed` |
| the product list answers 404 or 410 | `not-found` |
| the product list fetch is `budget-exceeded` | `budget-exceeded` |
| any other failed fetch or status; a body that was cut off (`truncated`); a body that is not JSON; JSON without a `products` array | `unreadable` |

**Reading a product** (leniently, with zod; the shapes of `/products.json` and of the Ajax product are Appendix B items, so every field is optional and of unknown type until checked). An entry of `products` counts when it is an object with a non-empty, well-formed string `handle` (`isWellFormed()`); other entries are skipped. At most `CATALOG.maxProducts` rows are kept, and `atLimit` is true when the list held at least that many.

| Row field | From the list entry | When it cannot be read |
|---|---|---|
| `title` | `title` when it is a string, through `clip(title, CATALOG.maxTitleChars)` | `''` |
| `url` | `<origin>/products/<encodeURIComponent(handle)>` | — |
| `descriptionWords` | `body_html`: a string → `parsePage(body_html, url).wordCount`; `null` → `0` (Shopify's empty description) | key absent or another type → `null` |
| `images` | `images.length` when `images` is an array | `null` |
| `variants` | `variants.length` when `variants` is a non-empty array | `null` |
| `vendor`, `productType` | `vendor`, `product_type`: a string that is blank after trimming → `missing`; any other string → `present` | key absent or not a string → `unknown` |
| `sku` | over the entry's variants: any variant whose `sku` is `null` or a blank string → `missing`; every variant with a non-blank string → `present` | no variants array, or a variant without a `sku` key → `unknown` |
| `barcode` | **only** from the product's `.js` (`/products.json` has no barcode): the same rule over the detail's `variants[].barcode` | detail not `read`, no variants array there, or a variant without a `barcode` key → `unknown` |
| `detail` | `read` when the `.js` was fetched with a 2xx status, parsed as JSON and its `handle` equals the product's | `not-sampled` beyond the first `CATALOG.maxDetails`; `unreadable` for everything else (404, refused by robots.txt, timeout, budget, bad JSON, another product's data) |

**Gap rules.** A rule is judged only when its field was read; otherwise its id goes into `row.unknown`, never into `row.gaps` (Review Focus 5).

| Gap | In `gaps` when | In `unknown` when |
|---|---|---|
| `thin-description` | `descriptionWords < CATALOG.thinDescriptionWords` | `descriptionWords === null` |
| `single-image` | `images < 2` | `images === null` |
| `missing-sku` | `sku === 'missing'` | `sku === 'unknown'` |
| `missing-vendor` | `vendor === 'missing'` | `vendor === 'unknown'` |
| `missing-product-type` | `productType === 'missing'` | `productType === 'unknown'` |
| `missing-barcode` | `barcode === 'missing'` | `barcode === 'unknown'` |

Both arrays keep `CATALOG_GAP_IDS` order. `gapCounts[id]` counts the rows with the id in `gaps` (`missing`) and in `unknown`.

**`catalogSummary`** builds at most three sentences from counts only (no scanned string):
1. `Botside read 12 products from this store's public product data.` With `atLimit`: `Botside read the first 50 products of this store's public product data.` With no rows: `This store's public product data lists no products.` and nothing else.
2. The gaps other than the barcode whose `missing` count is above zero, in `CATALOG_GAP_IDS` order, joined with `listText`: `2 have a thin description`, `2 have fewer than two images`, `2 have a variant without a SKU`, `2 have no vendor`, `2 have no product type` (singular `1 has …`). When there is none: `None has a thin description, fewer than two images, or a missing SKU, vendor or product type.` When any of these five has an `unknown` count above zero, the sentence ends with `; <N> could not be checked for every rule`, where N is the number of rows with one of the five in `unknown`.
3. `Barcodes could be read for 3 of them, and 1 of those has a variant without one.` (`and none of those lacks one.` for zero). When `detailsRead` is 0: `Barcodes could not be read for any product.`

For the tidewater fixture the summary is exactly: `Botside read 12 products from this store's public product data. 2 have a thin description, 2 have fewer than two images, 2 have a variant without a SKU, 2 have no vendor and 2 have no product type. Barcodes could be read for 3 of them, and 1 of those has a variant without one.`

**CSV** (spec §9.1 rule 4). `catalogCsv` writes a header and one line per row, lines ending in CR LF, columns `handle,title,url,description_words,images,variants,sku,vendor,product_type,barcode,gaps,could_not_check`. A `null` number is written `unknown`; `gaps` and `could_not_check` are the ids joined with `; `. `csvCell` turns a number into its digits and `null` into `unknown`, and for a string: first, when the text starts with a tab or a carriage return, or when its first character after any leading white space and control characters is `=`, `+`, `-` or `@`, it puts an apostrophe in front; then, when the result holds a double quote, a comma, CR, LF, or leading or trailing white space, it wraps it in double quotes and doubles the quotes inside.

- [ ] **Step 1: Write `csv.test.ts`.**

| `csvCell(input)` | Output |
|---|---|
| `'Ethiopia Guji'` | `Ethiopia Guji` |
| `'=1+1'`, `'+SUM(A1)'`, `'-2+3'`, `'@cmd'` | `'=1+1`, `'+SUM(A1)`, `'-2+3`, `'@cmd` |
| `'  =1+1'` (two leading spaces) | `'  =1+1` (the apostrophe goes in front of the spaces) |
| a tab followed by `=1`; a carriage return followed by `x` | an apostrophe first; the second is also quoted |
| `'a=b'`, `'5-pack'`, `'user@shop.example'` | unchanged |
| `'Mug, "Speckled"'` | `"Mug, ""Speckled"""` |
| `'line one'` + LF + `'line two'` | quoted, the line break kept |
| `HOSTILE` | starts with `"`, ends with `"`, and a small RFC 4180 reader written in the test reads it back as `HOSTILE` |
| `38`, `0`, `null` | `38`, `0`, `unknown` |

`catalogCsv` of a two-row sample: the first line is the header; each line has 12 fields under the test's RFC 4180 reader; a row whose title is `=HYPERLINK("http://x.example","click")` reads back with the title `'=HYPERLINK("http://x.example","click")`; the text ends with CR LF; no bare LF outside quoted fields.

- [ ] **Step 2: Write `shopify.test.ts`** with a stub `SafeFetch` built from a map of URL → `FetchResult` (`okFetch`, `failFetch`) that records every call and its options.
  - Happy path, two products with details: the calls are `/robots.txt`, `/products.json?limit=50`, then the two `.js` URLs; every call after the first has an `allowUrl`; `rows`, `gapCounts`, `detailsRead: 2`, `requestCount: 4`, `fetchedAt` from `deps.now`.
  - One test per row of the failure table: `https://shop.example/` and `https://shop.example/x` as origin (no call is made); robots.txt 503 (one call); a robots.txt with `User-agent: BotsideBot` / `Disallow: /products.json` (one call, `robots-disallowed`); list 404; list `failFetch('budget-exceeded')`; list 200 with an HTML body, with `{"items":[]}`, with invalid JSON, with `truncated: true`; list `failFetch('timeout')`.
  - `{"products":[]}` → `ok: true`, no rows, the "lists no products" summary.
  - **Review Focus 5, field by field.** A list entry without a `vendor` key → `vendor: 'unknown'`, `missing-vendor` in `unknown` and not in `gaps`; `vendor: ''` and `vendor: '   '` → `missing` and in `gaps`; `vendor: 7` → `unknown`. The same three cases for `product_type`. `body_html` absent → `descriptionWords: null` and `thin-description` in `unknown`; `body_html: null` → `0` and in `gaps`; a 40-word `<p>` → `40` and in neither. `images` absent → `null`, `single-image` unknown; `[]` and one image → in `gaps`; two images → not. Variants `[{ sku: 'A' }, { sku: '' }]` → `sku: 'missing'`; `[{ sku: 'A' }, {}]` → `unknown`; no `variants` key → `unknown` and `variants: null`.
  - **Review Focus 5, the barcode.** With 12 products and details for the first 10: a detail that answers 404, one that is `failFetch('timeout')`, one whose JSON has another `handle`, one whose variants have no `barcode` key, and one that robots.txt disallows (`Disallow: /products/blocked-one.js`; assert that it was never requested) all give `barcode: 'unknown'`, `detail: 'unreadable'` (the missing-key case is `detail: 'read'`) and `missing-barcode` in `unknown`; a detail with `barcode: ''` or `null` on one variant gives `missing`; all variants with barcodes gives `present`; products 11 and 12 are `not-sampled` and `unknown`. No row has `missing-barcode` in `gaps` unless its `detail` is `read`.
  - Limits: a list of 60 products keeps 50 rows with `atLimit: true` and requests 10 details; with `limits: { maxRequests: 5, totalBudgetMs: 20_000 }` three details are read, the other seven are `unreadable`, and the sample is still `ok`; `requestCount` never exceeds `limits.maxRequests`.
  - Hostile data: a product whose `title` is `HOSTILE` and whose handle is `a b/../c` is requested at `/products/a%20b%2F..%2Fc.js`, and its row `url` uses the same encoding; an entry with `handle: ''`, a lone surrogate handle, a `null` entry and a string entry are skipped; a title of 5,000 characters is cut to `CATALOG.maxTitleChars`.
  - A `fetch` that throws on every call → `{ ok: false, reason: 'robots-unreachable' }`, no rejection.
  - `catalogSummary`: the tidewater sentence from hand-built counts; singular forms (`1 has a thin description`); the "None has …" sentence; the `could not be checked` ending; the `atLimit` opening; `detailsRead: 0`.
- [ ] **Step 3: Write `tidewater.test.ts`** (integration, against `startFixtureServer({ sites: ['tidewater'] })` and `createFixtureFetch(server)`):

```ts
const sample = await sampleCatalog('https://tidewater.example', { fetch: createFixtureFetch(server), now: () => new Date('2026-12-06T10:00:00Z') });
if (!sample.ok) throw new Error(sample.summary);
expect(sample.rows.map((r) => r.handle)).toEqual(HANDLES);                 // the 12 handles of the "Fixture facts" table, in order
expect(sample).toMatchObject({ atLimit: false, detailsRead: 3, requestCount: 12, fetchedAt: '2026-12-06T10:00:00.000Z' });
expect(Object.fromEntries(sample.rows.filter((r) => r.gaps.length > 0).map((r) => [r.handle, r.gaps]))).toEqual({
  'colombia-huila-250g': ['single-image'],
  'kenya-nyeri-aa-250g': ['thin-description'],
  'house-espresso-1kg': ['missing-sku', 'missing-barcode'],
  'decaf-sugarcane-250g': ['missing-product-type'],
  'guatemala-huehuetenango-250g': ['missing-vendor'],
  'paper-filters-100': ['thin-description', 'single-image'],
  'gooseneck-kettle': ['missing-sku', 'missing-vendor'],
  'cold-brew-bottle': ['missing-product-type'],
});
expect(sample.rows.map((r) => r.detail)).toEqual(
  ['read', 'unreadable', 'unreadable', 'read', 'unreadable', 'unreadable', 'unreadable', 'unreadable', 'unreadable', 'read', 'not-sampled', 'not-sampled']);
for (const row of sample.rows) expect(row.unknown).toEqual(row.detail === 'read' ? [] : ['missing-barcode']);
expect(sample.gapCounts['missing-barcode']).toEqual({ missing: 1, unknown: 9 });
expect(sample.summary).toBe(TIDEWATER_SUMMARY);                             // the sentence quoted above
```

Also: the server log's first request is `/robots.txt` and its second `/products.json` with the query `limit=50`; every request carries the `BotsideBot` user agent; `sample.rows[0]` has `descriptionWords: 63`, `images: 3`, `variants: 3`; `catalogCsv(sample)` has 13 lines and its `house-espresso-1kg` line ends with `missing-sku; missing-barcode,`. If a cell disagrees with the implementation, the "Fixture facts" table decides: fix the code, never the expectation, and record any ruling in `docs/decisions.md`.

- [ ] **Step 4: Run** the three files. Expected: FAIL.
- [ ] **Step 5: Implement.** Keep `shopify.ts` in three parts: fetching (the order above), reading (two lenient zod schemas with `.passthrough()`, one for a list entry and one for a detail; a value of the wrong type reads as absent), and judging (the two tables). `sampleCatalog` wraps its whole body so that an unexpected throw becomes `{ ok: false, reason: 'unreadable' }`.
- [ ] **Step 6: Run.** Expected: PASS.
- [ ] **Step 7: Verify.** `pnpm lint && pnpm typecheck && pnpm test`. Expected: all pass, `lib/audit/collect.test.ts` included.
- [ ] **Step 8: Commit** `feat: Shopify catalog sample with gap rules and safe CSV`.

---

### Task 8 [P]: Markdown export and client email

**Files:**
- Create: `lib/report/to-markdown.ts`, `lib/report/client-email.ts`
- Test: `lib/report/to-markdown.test.ts`, `lib/report/client-email.test.ts`

**Interfaces:**
- Consumes: `reportSections`, `fixesForReport`, `getCheck`; `SOURCES`; `mdText`, `fence`, `safeOrigin`; `platformName`; `EXPORT`, `AUTHOR`; `siteUrl`; `makeReport`, `hostileContext`, `HOSTILE`, `HOSTILE_MARKERS`. The fix generators may still be stubs while this task runs: its tests inject what they need through `makeReport` and do not depend on any snippet's text.
- Produces:

```ts
// to-markdown.ts
export interface MarkdownOptions { platform?: Platform; siteUrl?: string } // defaults: the detected platform; siteUrl()
export function toMarkdown(report: AuditReport, options?: MarkdownOptions): string;
// client-email.ts
export interface ClientEmailOptions { platform?: Platform; siteUrl?: string; senderName?: string; recipientName?: string }
export interface ClientEmail { subject: string; body: string }             // plain text
export function clientEmail(report: AuditReport, options?: ClientEmailOptions): ClientEmail;
```

Both are pure functions of their arguments: no clock (dates come from `report.fetchedAt`), no fetch. They are the "copy Markdown" and "copy client email" actions of spec §5.2; the buttons belong to Milestone 3.

**The escaping rule of the Markdown export (spec §9.1 rule 4).** The document has three kinds of text. *Structure* (headings, list markers, bold labels, the links to Botside's sources) is written by `to-markdown.ts`. *Generated code* (a code snippet) goes into `fence(code, lang)`, and *instructions* are emitted as they are: both come from Botside's generators. *Everything else* goes through `mdText`: the host and URL, every check's title, scope, summary and details, the bot-view excerpt, the region, and also fix titles, `why` texts and caveats (they hold characters such as `<head>` that Markdown would swallow). Scanned text is never put inside a code fence or a code span: a fence stops Markdown, but not the Liquid or Jekyll engine of the site a client pastes the report into. No scanned text becomes a link or an image; the only link targets are `SOURCES[…].url`, `options.siteUrl` and `AUTHOR.hireUrl`.

**The document, top to bottom** (spec §5.2). A section without entries is left out, except the score.

1. `# AI-readiness report: <host>`, then a list: **Page** (the URL), **Platform** (`Shopify (high confidence)`; when `options.platform` differs from the detected one, `; fixes shown for <name>`), **Scanned** (`2026-12-06 10:00 UTC`, from `fetchedAt`; `, from <region>` when there is one; then the sentence `Prices and availability can differ by market.`), **Checks assessed** (`14 of 18`).
2. `## Score`: `**83 / 100** for reach and readability (reach 92, read 74).` with the numbers of `report.score`, plus `A failed critical check caps the score at 49.` when `capped`; or `**Not assessable.**` followed by the score's `reason`.
3. `## Fix list`: one `###` block per check of `sections.fixList`, numbered from 1: the title; a line `**FAIL** · STRONG: <scope>` (status words `PASS`, `WARNING`, `FAIL`, `INFO`, `NOT APPLICABLE`, `UNKNOWN`; evidence labels as in spec §6); the summary; up to `EXPORT.maxDetailsPerCheck` details as `- <label>: <value>`; then each fix the check offers.
4. A fix is printed in full under the first check that offers it, in `fixesForReport` order: `**Fix: <title>** (<effort>, <role>)`, the `why`, then the chosen platform's snippet (for code: the filename in a line of its own when there is one, written as plain escaped text, then the fence; for instructions: the Markdown itself), then the caveats as a list. When the fix has no snippet for the platform: `There is no <platform name> version of this fix.` Under a later check: `Fix: see "<title>" above.`
5. A `Sources:` line per check with `[<title>](<url>)` for each of its `sourceIds` that `SOURCES` knows.
6. `## Google merchant-listing eligibility`: the checks of `sections.google` in the same block form (not counted in the score, which the section's first line says).
7. `## Handled for you`: `- <title>: <summary>` per check of `sections.handled`.
8. `## Optional and unproven`: the checks of `sections.optional` in block form, with their fixes.
9. `## Passed`: `- <title>` per check. `## Could not be assessed`: `- <title>: <summary>` per check of `sections.notAssessed`.
10. `## What the bot received`: `<wordCount> words in <htmlBytes> bytes of HTML.`, the fact chips as `Product name: found; Price: only in structured data; …`, and the excerpt, cut at `EXPORT.botViewChars` with `…`, as one block quote.
11. A rule, then `Report by [Botside](<siteUrl>): fixes, not scores; evidence, not hype.` and `Need a hand with these fixes? <AUTHOR.hireUrl>`.

The text uses LF, has no trailing spaces, never has two blank lines in a row, and ends with one newline.

**The email.** It uses none of the report's free text: only the host through `safeOrigin` (when that falls back to the placeholder, the words `your site`), numbers, the URL-encoded page address inside the report link, and the titles of checks taken from the registry (`getCheck(id).title`), not from the report.

```text
Subject: What AI crawlers receive from tidewater.example

Hi there,

I ran tidewater.example through Botside, a free tool that fetches a page the way an AI crawler does, without running JavaScript, and checks what it receives.

It scored 95 out of 100 for reach and readability; 14 of 18 checks could be assessed.

What stood out:
- Product facts are readable: needs attention

Its product data also has gaps against Google's rules for merchant listings.

The full report shows the evidence behind each point and has copy-paste fixes for Shopify:
https://botside.example/report?url=https%3A%2F%2Ftidewater.example%2F

These checks cover what can be verified from outside: whether crawlers are let in, and whether the content is in the HTML they receive. They do not promise that an AI assistant will mention the site.

[Your name]
```

The list holds the first three checks of `sections.fixList`, each as its registry title followed by `: failed` or `: needs attention` (a warning), then `- and <n> more` when there are more. Without any: `Nothing in the checks that count toward the score needs fixing.` instead of the list. The Google sentence appears when a check of `sections.google` failed or warned. A report that is not assessable replaces the score sentence with `It could not be scored, because too little of the page could be read from outside.` `recipientName` and `senderName` are typed by the sender: white space and control characters collapse to one space and each is cut at 80 characters. `platform` (default: the detected one) names the platform and, when it differs from the detected one, adds `&platform=<id>` to the link. (The numbers in the example are read from the report; a test never asserts a literal score.)

- [ ] **Step 1: Write `to-markdown.test.ts`.**
  - Structure, for `makeReport()` patched with one failed and one warned Reach or Read check, a failed Google check, a handled check and an `info` check with a fix: the headings appear in the order above; the fix-list blocks are numbered in `reportSections` order; every heading line of the document is one the exporter wrote (count `^#{1,3} ` lines against the expected number).
  - A fix offered by two checks is printed in full once, and the second check says `Fix: see "…" above.`
  - Snippets (inject fixes by spying on `generateFix`, or by patching the registry entry in the test, so the test does not depend on Tasks 3–6): a code snippet with a filename appears as the filename line and a fence whose info string is its `lang`; a code snippet that contains three backticks is fenced with four; an instructions snippet appears verbatim; with `options.platform: 'webflow'` the Webflow snippet is printed and the Platform line ends with `; fixes shown for Webflow`; a fix without a snippet for the platform prints the "no version" sentence.
  - The score lines for an assessable report (compare with `report.score.score` and both group scores), a capped one and a not-assessable one.
  - **Hostile text.** `makeReport({ fixContext: hostileContext(), checks: { 'reach.fetch': { status: 'fail', summary: HOSTILE, details: [{ label: HOSTILE, value: HOSTILE }] }, 'read.raw-text': { status: 'warn', summary: '![x](https://t.example/p.png) [y](javascript:alert(1)) `z`' + '\n# not a heading' } } })`, with the bot-view excerpt and the report's `host` and `url` also set to `HOSTILE` on a clone: the Markdown holds none of `HOSTILE_MARKERS`; outside fenced blocks it has no `![`, no `](` other than those followed by a `SOURCES` URL or the site URL, no backtick that the exporter did not write, and no line starting with `#` beyond the expected headings; the number of fenced blocks equals the number of code snippets printed.
  - Determinism and hygiene: two calls give the same string; LF only; no trailing spaces; no double blank line; one final newline.
- [ ] **Step 2: Write `client-email.test.ts`.**
  - The subject is one line of at most 100 characters and holds the host; for a report whose `origin` is `https://{{7*7}}.example` (set on a clone) the subject and body say `your site` and hold no `{{`.
  - The body for a report with five fix-list checks lists three registry titles, each ending in `: failed` or `: needs attention` as its status says, and `- and 2 more`; with none it has the "Nothing … needs fixing" sentence; the Google sentence appears only when a Google check failed or warned; a not-assessable report has the "could not be scored" sentence and no number followed by `out of 100`.
  - The score sentence holds `String(report.score.score)`.
  - **It uses no free text.** Take a report and a clone in which every check's `title`, `summary` and `details`, `fixContext.siteName`, `botView.excerpt` and `region` are replaced by `HOSTILE`: `clientEmail` returns the same subject and body for both.
  - Names: `recipientName: 'Ana\r\nBcc: x@y.example'` appears as `Ana Bcc: x@y.example` on the greeting line, and the body has no CR; the defaults are `Hi there,` and `[Your name]`.
  - The link is `<siteUrl>/report?url=<encodeURIComponent(report.url)>`, with `&platform=webflow` only when that option differs from the detected platform.
  - The body matches none of the banned words of S8 and contains `do not promise`.
- [ ] **Step 3: Run** both. Expected: FAIL.
- [ ] **Step 4: Implement.** `to-markdown.ts` builds an array of blocks and joins them with one blank line; a single helper writes a check block, so the fix list, the Google section and the optional section cannot drift apart.
- [ ] **Step 5: Run.** Expected: PASS.
- [ ] **Step 6: Verify.** `pnpm lint && pnpm typecheck && pnpm test`. Expected: all pass.
- [ ] **Step 7: Commit** `feat: Markdown export and client email for a report`.

---

### Task 9: Kit-wide verification, fixture goldens and docs

**Files:**
- Create: `lib/fixes/kit.test.ts`, `lib/report/exports.test.ts`
- Modify: `README.md`, `docs/decisions.md`

**Interfaces:**
- Consumes: Tasks 1–8, the fixture server, `createFixtureFetch`, `runAudit`.
- Produces: no new code. This task proves the pieces together and fixes what the proof finds (in the file that is wrong, with a test that pins it).

- [ ] **Step 1: Write `lib/fixes/kit.test.ts`.**
  - Every generator is under contract: `for (const fix of FIXES) expect(contractProblems(fix), fix.id).toEqual([])`.
  - The matrix as a whole, for `makeFixContext()`: 66 snippets, 24 of them code and 42 instructions; Shopify has code for seven fixes and plain HTML for five; `next-metadata-in-head` has exactly one snippet.
  - Every `tsx` snippet with a filename passes `assertNextTypes(code, filename)`; every Liquid snippet renders with `renderLiquid` and sample data without throwing; every PHP snippet passes `runPhp(code, "'ok'")` where PHP exists.
  - **Fixture goldens.** Start the fixture server once and run `runAudit(publicOrigin + entryPath, { fetch: createFixtureFetch(server), selfOrigins: ['https://botside.example'] })` for the 13 sites of the "Fixture facts" table. For each: `fixesForReport(report).map((f) => f.fix.id)` equals the table's row; each returned fix has a snippet for the detected platform unless the matrix has none; and for the ten sites that `FIXTURE_CONTEXTS` names, `report.fixContext` equals that entry (so the unit tests of Tasks 3–6 ran on real contexts). If a row disagrees, the engine and the fixtures of Milestone 1 decide: correct the table and `FIXTURE_CONTEXTS`, re-run the snapshot tests, and record the change in `docs/decisions.md`.
  - **Review Focus 1, end to end.** For the `hostile` site's live report, generate all 14 fixes from `report.fixContext`: no `HOSTILE_MARKERS` entry occurs in any title, `why`, code, filename or caveat; `assertSnippet` accepts every snippet; the HTML `organization-jsonld` snippet's name parses back to the hostile string. `JSON.stringify` of the 14 fixes is under 100 KB.
- [ ] **Step 2: Write `lib/report/exports.test.ts`.** With the same live reports:
  - for every site and each of the five platforms, `toMarkdown(report, { platform, siteUrl: 'https://botside.example' })` is under 100 KB, contains `**Fix: ` followed by `mdText(title)` exactly once for each fix of `fixesForReport(report)`, and ends with the hire link;
  - for the `hostile` site, neither the Markdown for any platform nor `clientEmail(report)` holds a `HOSTILE_MARKERS` entry, and the Markdown's fenced blocks all pass the parser for their info string (`assertSnippet` on a snippet rebuilt from the block);
  - for `brightside` (no fixes) the Markdown has no `## Fix list` and the email has the "Nothing … needs fixing" sentence; for `closed` and `flaky` both exports say that the page could not be scored;
  - `tidewater`'s Markdown for `shopify` holds one `liquid` fence for `templates/robots.txt.liquid`, one for `snippets/botside-product-jsonld.liquid` and one for `snippets/botside-organization-jsonld.liquid`.
- [ ] **Step 3: Run** `pnpm test`. Expected: the new files may fail; fix each finding where it belongs.
- [ ] **Step 4: Update `README.md`.** Under "What works today" add a short "Fix kit (library)" paragraph: what `lib/fixes`, `lib/catalog` and `lib/report` provide, that every snippet is parsed and rendered in tests, and that no page or endpoint uses them yet.
- [ ] **Step 5: Complete `docs/decisions.md`.** One line per ruling made in Tasks 3–9, and the final calibration list: check every entry of `test/helpers/platform-apis.ts` with source code C against the list, and add: the layout of D1's template; the `/*/policies/` rule; the one-line-per-object assumption of the render harness; `image_url` returning a `//` URL; prices in hundredths; the nested shapes of `MerchantReturnPolicy` and `OfferShippingDetails`; the two offer shapes of the WooCommerce filter; whether an SEO plugin replaces WooCommerce's schema; Webflow's field names; and the owner's confirmation of the Shopify `product-jsonld` ruling of Task 1.
- [ ] **Step 6: Verify the whole milestone.** `pnpm lint && pnpm typecheck && pnpm test`, then `npx prettier --check .`, then `pnpm build` and `pnpm test:e2e` (nothing under `app/` changed, so both must pass as before). Output free of warnings. `git status` shows no stray snapshot file: every file under `lib/fixes/__snapshots__/` is committed and none is written by a second run.
- [ ] **Step 7: Commit** `test: prove the fix kit, the exports and the fixture goldens together`, and `docs: describe the fix kit and its calibration list`.
