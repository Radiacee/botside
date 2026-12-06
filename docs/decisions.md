# Decisions

Rulings made while building Botside, one line each, oldest first.

## Task 1: scaffold and toolchain (2026-12-05)

- Scaffolded with `create-next-app@16.5.0` using the planned flags unchanged. The CLI accepts all of them; it ignores `--turbopack` because Turbopack is already the default bundler (only `--rspack` changes it).
- Versions pinned by the scaffold: `next` 16.5.0, `react` and `react-dom` 19.3.1, `eslint-config-next` 16.5.0, `eslint` ^10 (10.16.0), `tailwindcss` and `@tailwindcss/turbopack` 4.3.3, `@types/react` ^19 (19.3.3), `@types/react-dom` ^19 (19.3.0).
- Toolchain pins: `typescript` 5.9.3 exact, `@types/node` ^22 (22.20.7), `@playwright/test` 1.63.0 exact, `packageManager` pnpm@10.28.0, `engines.node` 22.x.
- Other added packages use caret ranges at their latest release: `zod` 4.6.7, `cheerio` 1.2.0, `guarded-fetch` 0.3.0, `ipaddr.js` 2.5.0 and `@vercel/functions` 3.12.1; dev: `vitest` 5.1.2, `tsx` 4.23.15, `prettier` 3.10.2 and `robots-parser` 3.1.2.
- No `postcss.config.mjs`. The 16.5 scaffold loads Tailwind through `@tailwindcss/turbopack` in `next.config.ts` (`turbopack.rules`). The bundled CSS docs reserve the PostCSS setup for webpack and Rspack builds, and adding it would run Tailwind twice.
- Fonts: `@fontsource-variable/bricolage-grotesque` 5.3.0, file `latin-wght-normal` (weights 200–800), is `--font-sans`. `@fontsource-variable/jetbrains-mono` 5.3.0, file `latin-wght-normal` (weights 100–800), is `--font-mono`. Each OFL text sits beside its font in `app/fonts/`. They override Tailwind's default font variables, so the base font, `font-sans` and `font-mono` all use them.
- `app/layout.tsx` declares its props type instead of using the generated `LayoutProps` helper. CI runs `tsc --noEmit` before any build, when `.next/types` and the gitignored `next-env.d.ts` do not exist yet.
- Removed the template's `public/*.svg` demo images, which only the template page used. Kept `app/favicon.ico` as a placeholder icon.
- `esbuild` joins `sharp` and `unrs-resolver` in `ignoredBuiltDependencies`. Its postinstall only re-checks the platform binary that pnpm already installs, and listing it keeps installs free of warnings.
- Prettier uses single quotes and otherwise its defaults. `.prettierignore` excludes `pnpm-lock.yaml` and `docs/superpowers/`, so `pnpm format` never rewrites the lockfile, the spec or the plans.
- The Content-Security-Policy header is sent only when `NODE_ENV === 'production'`, because `next dev` needs `eval` and an HMR WebSocket.
- `allowedDevOrigins` stays unset: open the dev server at `localhost`. Next 16.5 blocks the HMR socket for other origins, such as `127.0.0.1`.
- E2E tests run against `pnpm start --port 3100`; pnpm passes the flag through to `next start` as written.
- CI uses `actions/checkout@v5` and `actions/setup-node@v5`, with read-only `contents` permission, and gets pnpm from Corepack at the `packageManager` version (`pnpm/action-setup@v4` runs on the deprecated Node.js 20 runtime). `corepack enable` runs after `setup-node`, so it uses Node 22's bundled Corepack rather than the runner image's default Node. `setup-node` sets `package-manager-cache: false`: since v5 it caches dependencies on its own when `package.json` has a `packageManager` field, which needs pnpm before `setup-node` runs. So CI does not cache the pnpm store.
- Vitest resolves the `@/` alias with Vite 8's native `resolve.tsconfigPaths: true`, not the `vite-tsconfig-paths` plugin, which Vite reports as redundant on every run.
- Next.js telemetry is off for every Next command run from this repo. `next.config.ts` sets `process.env.NEXT_TELEMETRY_DISABLED ??= '1'`: `next build` and `next dev` load the config before they create their telemetry client, and `next start` creates none. CI also sets the variable workflow-wide. `NEXT_TELEMETRY_DEBUG=1` cannot confirm the opt-out, because Next prints debug events before it checks the opt-out; with the opt-out it sends none.
- `undici` ^7.30.1 is a direct dependency because `serverExternalPackages` lists it, and pnpm lets the app import only packages that `package.json` declares. It resolves to 7.30.5, the copy `cheerio` also uses; `guarded-fetch` keeps its own exact 7.30.1.
- `pnpm-workspace.yaml` accepts `eslint` 10 as the peer of `eslint-plugin-import`, `eslint-plugin-jsx-a11y` and `eslint-plugin-react`. `eslint-config-next` 16.5.0 brings in these plugins, whose peer ranges stop at ESLint 9, and `pnpm lint` runs them under ESLint 10.16 without errors. It also accepts the deprecated `whatwg-encoding` 3.1.1 that `cheerio` 1.2.0 pulls in through `encoding-sniffer`, so `pnpm install` prints no warnings.

## Task 3: URL policy and safe fetch (2026-12-05)

- `guarded-fetch` 0.3.0 has `createGuardedFetch({ trustedOrigins, blockedEncodings })` with these exact option names, and `SafeFetch` passes every test on it, so the in-house undici fallback was not needed.
- Spike: after `pnpm build`, `BOTSIDE_FIXTURE_ORIGINS="https://selftest.example=http://127.0.0.1:4100" pnpm start --port 3100` answered `GET /api/spike-fetch` with `"ok":true,"status":200` for `https://selftest.example/`, sent with the bot user agent and `accept-encoding: gzip, deflate`. `guarded-fetch` loads as a server external. The temporary route called `await connection()` first: with Cache Components, a GET handler that reads no request data is prerendered at build time. The route was deleted afterwards.
- A trailing dot is removed from the host name (`https://example.com./x` → `https://example.com/x`), so the host map and the self-scan test see one spelling.
- "Default ports only" means no explicit port other than the scheme's default. Mapped fixture origins (`hostMap` values) are the only exception, and they are reached only through the map: a redirect to `http://127.0.0.1:<port>` is `blocked-url`.
- `normalizeInput` reads `name:digits` as a host and port, not a scheme, so `example.com:8080` gets `https://` and is then refused for its port.
- `FetchOk.redirects` lists the URL each redirect pointed to, in order, normalised and in public space; after a followed chain its last entry equals `finalUrl`.
- Redirect targets are normalised like input (no fragment, tracking parameters or trailing dot) before they are requested.
- Only 301, 302, 303, 307 and 308 with a `Location` header are followed. Any other response, including a 3xx without `Location`, is the final response; an unparseable `Location` is `invalid-url`.
- A response without a `content-type` header is read as text. Only a declared type outside the allowlist is `bad-content-type`, which carries the status.
- A Brotli response, which `guarded-fetch` aborts before decoding, is `network`. Requests send `accept-encoding: gzip, deflate`.
- `timeoutMs` covers the whole call: DNS, every hop and the body. An abort from the caller's `signal` also ends as `timeout`.
- Without an `accept` option the request sends `accept: */*`.
- Response header names are lower-cased, and repeated headers (such as `set-cookie`) are joined with ", ".
- A DNS answer must be `unicast` in `ipaddr.js` after unwrapping IPv4-mapped IPv6, and an IPv6 answer must also lie in 2000::/3: `ipaddr.js` calls the IPv4-compatible range `::/96` unicast. `isPublicAddress` is exported so the allowed cases can be tested without a real request.
- `isSelfScan` compares host names, so either scheme of a self origin counts, and it compares a decoded, lower-cased path with repeated slashes collapsed, so `/%72eport` and `//api/audit` are still refused.
- `readBodyCapped` takes the encoding from a byte order mark before the `content-type` charset, as the WHATWG encoding sniffing algorithm does (the brief listed the header first). It ignores a `<meta>` inside an HTML comment, reads a `<meta>`-declared UTF-16 as UTF-8, and drops a character that the byte cap cut in half.
- `parseFixtureOrigins` reads comma-separated `public=local` pairs. Any value of `VERCEL`, even an empty one, disables the map, and the public side must pass the URL policy.
- `withBudget` counts a call when it starts, so parallel calls cannot overrun `maxRequests`. A call already in flight when the budget runs out is left to finish.

## Task 4: robots.txt parser (2026-12-05)

- A robots.txt fetch that fails with `too-many-redirects` or `bad-content-type` means `absent` (allow all): RFC 9309 treats a redirect chain that never resolves as unavailable, and a body that cannot be read as text is no usable file. Every other fetch failure, and no fetch at all, means `unreachable` (disallow all).
- A truncated robots.txt body loses its last line before parsing, because the cut may fall mid-rule: `Disallow: /priv`, cut from `/private-area`, would block `/privacy`. The 512 KiB parse limit stays.
- HTTP 429 for robots.txt means `unreachable`, because major crawlers treat it as a server error. Every other 4xx, and a 3xx that reaches the parser, means `absent`.
- Controller ruling after the Task 3 report: the default `lookup` is `resolveAddresses` in `lib/fetch/dns-lookup.ts`, not `dns.promises.lookup`, whose getaddrinfo calls run on the libuv threadpool, which slow or hostile DNS can fill. Each lookup gets its own c-ares `Resolver` on the servers from `dns.getServers()`, which `guarded-fetch`'s connect-time resolver also queries, and asks for A and AAAA records. It returns every address found: a name with only A or only AAAA records resolves, and one query's failure does not discard the other's addresses. When neither query finds an address the result is `dns`. The request's signal, which fires at its deadline or when the caller aborts, cancels the queries.
- The c-ares settings derive from the request timeout: the first try waits 1/8 of it, and there is one retry unless that wait is under 100 ms. Measured with c-ares 1.34.9 on Node 22.23: the retry waits twice as long, and Node checks c-ares timeouts on a timer with that period (at most 1 s). So an unanswered lookup ends as `dns` after about 4 s of the default 8 s, before the request deadline.
- `dns-lookup.ts` reads the servers through the `node:dns` default export. `dns.setServers()` replaces the default resolver and rebinds `getServers` on that object only, so a named `getServers` import keeps returning the original servers.

## Task 7: data and detection (2026-12-05)

- Three sources cited by the spec without URLs (the searchVIU JSON-LD test, Webflow's llms.txt announcement, the WordPress `robots_txt` hook) take their URLs from the planning research and are marked `search` confidence until re-verified.
- A bot-challenge marker found in the page body counts only on a non-2xx response; the `cf-mitigated: challenge` header counts at any status. Cloudflare's JavaScript detections and Imperva's scripts also appear on ordinary 200 pages, which would otherwise be reported as unreadable.
- Links make a site a store only when they are same-origin and their path (after an optional locale segment) is `/cart`, starts with `/cart/`, or starts with `/products/`. A link to an external shop, or a path such as `/cartoons`, does not.

## Task 9: scoring, report cache, rate limiting and problem responses (2026-12-05)

- `scoreChecks` scores Reach and Read results only. Applicable weight is the weight of results that are not `na`, assessed weight that of `pass`, `warn` and `fail` results, and the score is `Math.round(100 × earned / assessed)`. Group sub-scores use the same formula without the cap and are `null` when nothing in the group was assessed.
- The score is not assessable (`score: null`, `capped: false`, group sub-scores still computed) when `read.raw-text` is not `pass`, `warn` or `fail`, or when the assessed weight is below `THRESHOLDS.coverageFloor` × the applicable weight. Exactly 60% is assessable. Each cause has its own one-sentence `reason`.
- `capped` is true only when the cap lowered the score: a failed critical check whose computed score is already 49 or less keeps that score, uncapped.
- `assessed` and `total` count results in every group, as the report header's "N of M checks assessed" does: `total` leaves out `na`, and `assessed` also leaves out `unknown`.
- `runtimeStore()` calls `getCache()` only when `VERCEL` is defined. Elsewhere `getCache()` does not throw: it prints a warning and falls back to its own unbounded map. Any `getCache()` error also falls back to the one shared `memoryStore`. Errors from single operations reject, and the report cache and the rate limiter absorb them.
- Controller ruling: no raw key reaches a store. `getCache()` gets `keyHashFunction: sha256Hex` instead of its 32-bit default, and the rate limiter keeps each counter under `rl:`, the SHA-256 hex of its key and the window start, so a client IP is never stored or shown as a runtime-cache entry name.
- Controller ruling: `memoryStore` stores and returns structured clones, as the serialising runtime cache does, so a caller that changes a returned report cannot corrupt the cache. It checks the TTL on read (an expired entry is a miss and is deleted) and updates LRU order on reads and writes.
- The rate limiter's window starts at `floor(now / windowMs) × windowMs`. A refused hit is not counted, and its `retryAfterSeconds` is the whole seconds left in the window, rounded up (at least 1). A store that fails allows the hit.
- Controller ruling: hits that overlap on one key can under-count, because the store has no atomic increment. This is the best effort that spec §11 asks for.
- Controller ruling: `problem()` follows RFC 9457 §4.2.1 for type `about:blank`. `title` is the status's reason phrase (400, 403, 405, 429, 500 and 503 are listed; any other status gets `Error`), the `title` argument becomes `detail`, followed by `extra.detail` after a space, and `code` is an extension member. `extra.headers` cannot replace `content-type` or `cache-control: no-store`.
- `cacheKey` hashes the URL string exactly as given; callers normalise it first.

## Task 6: sitemap, llms.txt, UCP and Markdown probes (2026-12-05)

- `lib/parse/aux-file.ts` holds the status rule that the four probes share: a 2xx response is read, a 404 or 410 means absent, and no fetch, a failed fetch or any other status cannot tell.
- `hasTitle` is true when the first non-empty line of llms.txt or agents.md starts with `# ` and has text after it; a bare `# ` is an empty heading, not a title.
- The Markdown probe reports `contentType: null` unless it got a 2xx, so an `unknown` probe carries no content type.
- llms.txt, agents.md and the UCP profile are judged by the body alone, as robots.txt is: a Markdown or JSON body served as `text/html` still counts, and a response counts as an HTML page only when its body starts like one.
- A blank 2xx UCP body is `absent`, as for text files; any other body that is not JSON fitting the schema is `present` but not valid.
- A UCP profile is valid with only a `ucp` object and a non-empty string `version`; `services` and `capabilities` of another shape, such as an earlier draft's, read as none and the profile stays valid.
- An XML sitemap must be well-formed in structure: one root of a known shape, no text outside it, every element closed by its own end tag (no stray or mismatched end tags) and quoted attribute values; a truncated body must be well-formed up to the cut. Entities, an unescaped `&` and namespaces are not checked.
- A `<url>` or `<sitemap>` whose `<loc>` holds no text of its own is not an entry: it is not counted, and its `<lastmod>` does not set `hasLastmod`.
- A well-formed `<urlset>` without entries is `{ kind: 'urlset', urlCount: 0 }`, not `invalid`, so the check can say that it lists no URLs.
- Controller ruling: sitemaps are read in one linear pass over their tags, not as a cheerio DOM, because htmlparser2 needs seconds for deeply nested hostile bodies (about 8 s for 512 KiB of unclosed tags). Every tested 512 KiB shape now reads in under 25 ms on the build sandbox.
- Controller ruling: text sitemaps (every non-empty line an absolute http(s) URL) and RSS 2.0 or Atom feeds read as `kind: 'urlset'`, counting the lines or every `<item>` or `<entry>`. A feed's `hasLastmod` comes from an item's `<pubDate>` or an entry's `<updated>`, and a truncated text sitemap drops its last, possibly cut, line.

## Task 5: HTML and JSON-LD parsers (2026-12-05)

- Pages are parsed with cheerio's htmlparser2 backend (`cheerio/slim`), not its default parse5, behind a linear guard: parse5 is quadratic in nesting depth (200 KB of nested `<div>` took 11.5 s), and htmlparser2 is too through its open-element stack (2 MB took 13.6 s), so `lib/parse/parse-budget.ts` replays htmlparser2's tokenizer and stack in one pass (its tests compare it with the real parser on 3,000 random documents) and cuts a page before the tag at which that stack work would pass 50 million element operations. Measured with Node 22: 2 MB hostile pages (nesting left open or closed, `<p>`/`<li>`/`<table>` soup, stray end tags under deep nesting) take at most 75 ms per call, a 1.8 MB ordinary page about 100 ms uncut, 2 MB of distinct links about 0.2 s (every link is resolved to keep the last 250), and a page with a 1 MB JSON-LD block under 10 ms.
- `wordCount` counts each Chinese or Japanese ideograph or kana (Unicode scripts Han, Hiragana and Katakana) as a word, as it does each run of other letters or digits beside them, and counts all other text by whitespace-separated tokens as before, so English counts are unchanged. `Intl.Segmenter` was measured first and rejected: on 2 MB it took 455 to 649 ms for Chinese or Japanese and 171 ms for English, against at most 75 ms for a whole hostile parse, and it counts English differently (`e-mail and well-known` as 5 words, `Home | Shop — Sale` as 3). The per-character count takes 18 ms on 2 MB of Chinese or Japanese prose and at most 54 ms on adversarial text; a whole `parsePage` of 2 MB of Japanese takes 36 ms.

## Task 10: collection (2026-12-06)

- The sitemap is the first `Sitemap:` line that the URL policy accepts (normalised), else `/sitemap.xml`: crawlers ignore a line that is not a full URL, and the fetch would refuse an over-long or blocked one.
- The off-Shopify product sample is the first same-origin link matching `PRODUCT_PATH_RE` that the URL policy accepts, normalised as the fetch requests it (no fragment or tracking parameters). A `products.json` handle that is not well-formed text (a lone surrogate) samples no product.
- The Markdown probe asks for the page at its final URL, so a redirect is not followed twice and a final URL that robots.txt disallows is not requested.
- A page that robots.txt disallows at its final URL was sent and counted: its record is `robots-disallowed` with the elapsed `ms`. A fetch skipped for robots.txt has `ms: 0` and is not counted.
- `budgetExhausted` means at least one fetch was refused with `budget-exceeded`; fetches that exactly fill the budget do not set it.
- An unread page is classified at its final URL when a response named one (else the requested URL) as a `site` with no platform, so agents.md, UCP, products.json and the product sample do not apply: they are left out of `records` and their tasks resolve null. With robots.txt unreachable, the records that remain are `robots-disallowed`.

## Task 15: M1 hardening (2026-12-05)

- `SafeFetch` refuses an unrequested `zstd` response as it does Brotli: `guarded-fetch` aborts it before decoding (`blockedEncodings: ['br', 'zstd']`), so it ends as `network`. Requests still send `accept-encoding: gzip, deflate`, and Node 22's zstd decoder is experimental.
- A `maxBytes` that is not a finite number of 0 or more, or a `timeoutMs` that is not one from 0 to 2^31 − 1 (the longest delay a Node timer takes), falls back to its default, so a bad option can neither lift the body cap (`maxBytes: NaN` did) nor end the fetch at once. The deadline and signal are set up inside the call's `try`: a `signal` that is not an `AbortSignal` makes the fetch fail as `network`, before any request, instead of throwing.
- DNS answers in 6to4 (2002::/16) and Teredo (2001::/32) space are refused. They lie in 2000::/3, but `ipaddr.js` gives them their own ranges rather than `unicast`, and each wraps an IPv4 address, which may be private, for a relay.
- The c-ares settings now count the name servers, superseding the Task 4 line. Each try waits 1/8 of the request time divided by the number of servers, every try waits exactly that (`maxTimeout` equals `timeout`), and each server is tried twice unless the wait is under 100 ms. A try lasts at most twice its wait, because Node notices timeouts on a timer with that period (at most 1 s), so an unanswered lookup ends as `dns` within half the request time with any number of servers. An 8 s request waits 1 s per try with one server (about 2 s in all, measured) and 500 ms with two (4 s at most).
- Dividing the wait alone was not enough: without `maxTimeout`, c-ares 1.34.9 waits at least 250 ms per try and doubles the wait each round, so two silent servers still took the whole of a 1.6 s request (about 1.8 s with the Task 4 settings).
- Node 22.23 aborts the whole process when a `Resolver` gets a `maxTimeout` above 2^31 − 1, although its argument check allows up to 2^32 − 1. `maxTimeout` always equals `timeout`, which Node range-checks first, and `SafeFetch` caps `timeoutMs` at 2^31 − 1.

## Task 10 fix round 1 (2026-12-06)

- Contract amendment (controller ruling): `SafeFetchOptions.allowUrl?: (url) => boolean`. SafeFetch asks it about each redirect hop by its public URL, never about the first URL (the caller checks that), after its own URL policy and self-scan test and before any DNS lookup or request. A hop it does not answer `true` for, or one it throws on, ends the call as `robots-disallowed`, and the hop is never requested.
- Contract amendment (controller ruling): `FetchFail.url?: string`. On `robots-disallowed`, it is the URL robots.txt disallowed: the redirect hop SafeFetch refused, the URL collection declined to request, or, for a fetch that did not ask about its hops, the disallowed URL it ended at.
- Every collection fetch after robots.txt passes robots.txt's verdict as `allowUrl`. A page refused at a redirect hop takes that hop as its final URL for classification and the Markdown probe, so the probe is refused without being sent.
- robots.txt governs only its own origin (RFC 9309). Collection judges the input origin and the origin of the robots.txt fetch's `finalUrl` (when it was a `FetchOk`), since an apex-to-www redirect usually moves robots.txt too. A URL on any other origin is allowed, because Botside cannot judge it there.
- A `Sitemap:` line on an origin robots.txt does not govern is skipped in favour of the next acceptable line, else `/sitemap.xml`.
- The Markdown probe and the off-Shopify linked product sample run only when the page's final origin is judgeable; otherwise they are omitted (task `null`, no record). The Shopify sample always uses the input origin.
- `collect()` wraps `deps.fetch` so that a throw or rejection reads as a `network` failure. If gathering throws all the same, the snapshot holds what was found until then (records, the robots verdict, the page and its classification when reached), with every other field as could not be determined and a page not reached as a `network` failure, and every task still pending resolves null.
- The total time budget is one deadline signal from the start of collection, passed to every fetch. A fetch it cuts short is `budget-exceeded`, not `timeout`. A budget `AbortSignal.timeout` cannot take as it is is rounded up (fractional), aborts at once (negative), or sets no practical deadline (not finite, or over 2^31 - 1 ms).
