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
- CI uses `actions/checkout@v5` and `actions/setup-node@v5`, with read-only `contents` permission, and gets pnpm from Corepack at the `packageManager` version (`pnpm/action-setup@v4` runs on the deprecated Node.js 20 runtime). `corepack enable` runs after `setup-node`, so it uses Node 22's bundled Corepack rather than the runner image's default Node. `setup-node` sets `package-manager-cache: false`: `setup-node@v5` caches dependencies on its own when `package.json` has a `packageManager` field, which needs pnpm before `setup-node` runs. So CI does not cache the pnpm store. Check this again when CI moves to another `setup-node` major.
- Vitest resolves the `@/` alias with Vite 8's native `resolve.tsconfigPaths: true`, not the `vite-tsconfig-paths` plugin, which Vite reports as redundant on every run.
- Next.js telemetry is off for every Next command run from this repo. `next.config.ts` sets `process.env.NEXT_TELEMETRY_DISABLED ??= '1'`: `next build` and `next dev` load the config before they create their telemetry client, and `next start` creates none. CI also sets the variable workflow-wide. `NEXT_TELEMETRY_DEBUG=1` cannot confirm the opt-out, because Next prints debug events before it checks the opt-out; with the opt-out it sends none.
- `undici` ^7.30.1 is a direct dependency because `serverExternalPackages` lists it, and pnpm lets the app import only packages that `package.json` declares. It resolves to 7.30.5, the copy `cheerio` also uses; `guarded-fetch` keeps its own exact 7.30.1.
- `pnpm-workspace.yaml` accepts `eslint` 10 as the peer of `eslint-plugin-import`, `eslint-plugin-jsx-a11y` and `eslint-plugin-react`. `eslint-config-next` 16.5.0 brings in these plugins, whose peer ranges stop at ESLint 9, and `pnpm lint` runs them under ESLint 10.16 without errors. It also accepts the deprecated `whatwg-encoding` 3.1.1 that `cheerio` 1.2.0 pulls in through `encoding-sniffer`, so `pnpm install` prints no warnings.

## Task 2: contracts, check stubs, test helpers and fixture server (2026-12-05)

- Controller ruling: `pageReadable` and `productContext` live in `lib/audit/context.ts`, written in Task 2, so the checks share one rule for the page they read instead of each deriving it.
- Controller ruling: `pageReadable` is a type guard. `ReadablePage` is a page whose fetch succeeded with a 2xx and whose facts were parsed (and, since the Milestone 1 fix wave, its structured data), so the checks need no non-null assertions.
- Controller ruling: an override of `makePage` or `makeSnapshot` replaces the key-value maps (`og`, `htmlAttrs`, `headers`, `contentSignals`) whole instead of merging them, so a test can remove a key. `records` is replaced whole too, and its entries must be complete: a test that changes one record spreads the defaults (`records: { ...makeSnapshot().records, llms: record }`). Other objects merge key by key; arrays, primitives and `null` replace; `undefined` is ignored.
- A `FetchResult` override whose `ok` differs from the default's replaces it whole, so a failed fetch is passed whole, normally as `failFetch(code)`, and never inherits a status or a body from the default success.
- The `behaviors` fixture site's entry path is `/ok`, its plain 200 page.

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
- A bot-challenge marker found in the page body counts only on a 403, 429 or 503 response, the statuses of the spec's challenge row, and an interstitial title ("Just a moment...", "Attention Required!") only on a 403 or 503; the `cf-mitigated: challenge` header counts at any status, and a 429 is a challenge that names no vendor. Cloudflare's JavaScript detections and Imperva's scripts also appear on ordinary 200 pages, and some services add them to a site's own 404 or 500 page, which would otherwise be reported as unreadable. (The Task 7 review narrowed the markers from any non-2xx status to these three.)
- Links make a site a store only when they are same-origin and their path (after an optional locale segment) is `/cart`, starts with `/cart/`, or starts with `/products/`. A link to an external shop, or a path such as `/cartoons`, does not.

## Task 9: scoring, report cache, rate limiting and problem responses (2026-12-05)

- `scoreChecks` scores Reach and Read results only. Applicable weight is the weight of results that are not `na`, assessed weight that of `pass`, `warn` and `fail` results, and the score is `Math.round(100 × earned / assessed)`. Group sub-scores use the same formula without the cap and are `null` when nothing in the group was assessed.
- The score is not assessable (`score: null`, `capped: false`, group sub-scores still computed) when `read.raw-text` is not `pass`, `warn` or `fail`, or when the assessed weight is below `THRESHOLDS.coverageFloor` × the applicable weight. Exactly 60% is assessable. Each cause has its own one-sentence `reason`.
- `capped` is true only when the cap lowered the score: a failed critical check whose computed score is already 49 or less keeps that score, uncapped.
- `assessed` and `total` count results in every group, as the report header's "N of M checks assessed" does: `total` leaves out `na`, and `assessed` also leaves out `unknown`.
- `runtimeStore()` calls `getCache()` only when `VERCEL` is defined. Elsewhere `getCache()` does not throw: it prints a warning and falls back to its own unbounded map. On Vercel, too, a runtime cache that is not available means that map, not the shared `memoryStore`: `getCache()` only wraps the cache, which each operation looks up, so the `catch` around it guards only against an unexpected throw. With @vercel/functions 3.12.1, the library's runtime-cache client logs a failed request instead of rejecting (`get` resolves `null`); the report cache and the rate limiter still absorb any rejection, such as one from a cache that the request context supplies.
- Controller ruling: no raw key reaches a store. `getCache()` gets `keyHashFunction: sha256Hex` instead of its 32-bit default, and the rate limiter keeps each counter under `rl:`, the SHA-256 hex of its key and the window start, so no client IP is stored in clear or shown as a runtime-cache entry name. A hashed IPv4 address is pseudonymous, not anonymous: there are only 2^32 addresses, so hashing every one finds the address behind a key.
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

- Pages are parsed with cheerio's htmlparser2 backend (`cheerio/slim`), not its default parse5, behind a linear guard: parse5 is quadratic in nesting depth (200 KB of nested `<div>` took 11.5 s), and htmlparser2 is too through its open-element stack (2 MB took 13.6 s), so `lib/parse/parse-budget.ts` measures htmlparser2's open-element stack work in one pass and cuts a page before the tag at which that work would pass 50 million element operations. The guard first used a hand-written copy of htmlparser2's tokenizer, and the timings first recorded here were wrong; see Task 5 fix round 1.
- `wordCount` counts each Chinese or Japanese ideograph or kana (Unicode scripts Han, Hiragana and Katakana) as a word, as it does each run of other letters or digits beside them, and counts all other text by whitespace-separated tokens as before, so English counts are unchanged. `Intl.Segmenter` was measured first and rejected: on 2 MB it took 455 to 649 ms for Chinese or Japanese and 171 ms for English, against under 0.1 s for a whole parse of the hostile nesting pages, and it counts English differently (`e-mail and well-known` as 5 words, `Home | Shop — Sale` as 3). The per-character count takes 18 ms on 2 MB of Chinese or Japanese prose and at most 54 ms on adversarial text; a whole `parsePage` of 2 MB of Japanese takes 36 ms.

## Task 8: fixture sites (2026-12-05)

- The `catchall` site's one page starts with `<!doctype html>`, because Botside tells an HTML page served as robots.txt, llms.txt or a UCP profile by how its body starts, and `.prettierignore` excludes `fixtures/sites/`, so `pnpm format` never changes the bytes a fixture serves.
- `/slow-body` sends its headers and first bytes, then stalls until the client gives up or the server closes, rather than for a set time: it stays slower than every client timeout, which is its purpose.
- `tidewater`'s `/products/<handle>.js` answers are routed to `.json` files outside `public/`: ESLint lints every `.js` file, and a JSON object is not valid JavaScript.
- `/gzip-bomb` is 3,083 bytes on the wire, which is how far 3 MiB of zeros compress; its test asserts at most 30 KB on the wire and exactly 3 MiB decoded.
- `hostile` also carries its payload in `og:title` and `og:site_name`, because `og:site_name` becomes `FixContext.siteName`, the one way scanned text reaches Milestone 2's snippets.
- The review-loader scripts on `lumen` and `brightside` point at the vendors' own hosts (`cdn.judge.me`, `staticw2.yotpo.com`). Botside never fetches them, but a test that renders a fixture page in a browser must block third-party hosts.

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
- A robots.txt `*` group that holds only a `Content-Signal` line merges with the next group, because another record never ends a group's user-agent lines (RFC 9309 §2.2.4): a `Disallow` written for the next group's crawler then applies to every crawler. robots-parser 3.1.2 agrees. `User-agent: *foo` names no crawler, as in Google's parser; robots-parser reads it as `*`.
- `problem()` takes every status's reason phrase from `node:http`'s `STATUS_CODES`, superseding the six-status list in the Task 9 line; a status Node does not know still gets `Error`. Node's table keeps the older names of 413 (Payload Too Large, Content Too Large in RFC 9110) and 422 (Unprocessable Entity, Unprocessable Content in RFC 9110).
- Every test file still runs in a fresh worker (`isolate` keeps its default, true), because the DNS tests change process-wide resolver settings. `vitest.config.mts` sets `test.experimental.diagnostics.isolate: false`, which turns off only Vitest 5's end-of-run hint that `isolate: false` would be faster; the option's name and effect were checked in Vitest 5.1.2's types and reporter.

## Task 10 fix round 1 (2026-12-06)

- Contract amendment (controller ruling): `SafeFetchOptions.allowUrl?: (url) => boolean`. SafeFetch asks it about each redirect hop by its public URL, never about the first URL (the caller checks that), after its own URL policy and self-scan test and before any DNS lookup or request. A hop it does not answer `true` for, or one it throws on, ends the call as `robots-disallowed`, and the hop is never requested.
- Contract amendment (controller ruling): `FetchFail.url?: string`. On `robots-disallowed`, it is the URL robots.txt disallowed: the redirect hop SafeFetch refused, the URL collection declined to request, or, for a fetch that did not ask about its hops, the disallowed URL it ended at.
- Every collection fetch after robots.txt passes robots.txt's verdict as `allowUrl`. A page refused at a redirect hop takes that hop as its final URL for classification and the Markdown probe, so the probe is refused without being sent.
- robots.txt governs only its own origin (RFC 9309). Collection judges the input origin and the origin of the robots.txt fetch's `finalUrl` (when it was a `FetchOk`), since an apex-to-www redirect usually moves robots.txt too. A URL on any other origin is allowed, because Botside cannot judge it there.
- Superseded in the Milestone 1 fix wave: a `Sitemap:` line on an origin robots.txt does not govern is no longer skipped. The sitemap is the first line the URL policy accepts, on any origin (the Task 10 line above), else `/sitemap.xml`.
- The Markdown probe and the off-Shopify linked product sample run only when the page's final origin is judgeable; otherwise they are omitted (task `null`, no record). The Shopify sample always uses the input origin.
- `collect()` wraps `deps.fetch` so that a throw or rejection reads as a `network` failure. If gathering throws all the same, the snapshot holds what was found until then (records, the robots verdict, the page and its classification when reached), with every other field as could not be determined and a page not reached as a `network` failure, and every task still pending resolves null.
- The total time budget is one deadline signal from the start of collection, passed to every fetch. A fetch it cuts short is `budget-exceeded`, not `timeout`. A budget `AbortSignal.timeout` cannot take as it is is rounded up (fractional), aborts at once (negative), or sets no practical deadline (not finite, or over 2^31 - 1 ms).

## Task 5 fix round 1 (2026-12-06)

- Correction: the parse guard's hand-written tokenizer decided raw text by the whole element name, but htmlparser2 picks the raw-text end tag from a name's first two letters, so `<tmp>`, `<xitle>` and `<xextarea>` are raw text up to `</xmp>`, `</title>` and `</textarea>`, which never close them. 2 MB of `<tmp></tmp></xmp>` took 31 to 40 s with the guard keeping the whole page, so "2 MB hostile pages take at most 75 ms" was false. The guard now drives htmlparser2's own exported `Tokenizer`, with the options cheerio/slim parses with, and mirrors only the parser's element stack, so every tokenizer rule is the parser's by construction. Measured with Node 22 (`parsePage` / `extractStructuredData`): 2 MB hostile nesting pages at most 83 / 83 ms (2 MB of `<tmp></tmp></xmp>` 63 / 54 ms; 9,500 nested `<div>` around an `<xitle>`, then stray end tags, 19 / 16 ms), 2 MB of distinct links 229 / 119 ms, a 1.8 MB ordinary page 115 / 71 ms uncut; the guard itself takes 20 ms on 2 MB.
- `htmlparser2` is a direct dependency, pinned to exactly 10.1.0, the version cheerio resolves; a test fails when the two differ, so a cheerio upgrade cannot leave the guard on another tokenizer.
- A JSON-LD price of `"1,299"` reads as `null`: a comma before exactly three digits may separate thousands. `"18,50"` still reads as 18.5.

## Task 11: Reach and Read checks (2026-12-06)

- Controller ruling, from Task 8's check of the golden table: `read.reviews-visible` first gives the outcomes the other product checks give, `unknown` when the input page cannot be read and `na` on a site that does not sell products, before it looks for a product page. The golden table expects `na` on content sites.
- `reach.fetch` is `unknown`, not `fail`, when Botside's own limits kept it from the page (`budget-exceeded`, `self-scan`), so they cannot lower a site's score. When robots.txt refused a redirect hop rather than the page, its details name that redirect target.
- `read.metadata-in-head` can offer both of its fixes at once on Next.js: `next-metadata-in-head` for tags streamed into the body and `meta-open-graph` for tags that are missing.
- `read.reviews-visible` takes a rating from the product's structured data (an aggregate rating with a value or a count, or reviews) before the visible text, and ignores an aggregate rating that has neither.
- `read.key-facts` judges policy links by the robots.txt Botside read, which can be the one served after a redirect to another host (the judgeable origins of Task 10 fix round 1).
- Controller ruling: `reach.robots-ai` checks the audited path and the path the page ended at, when robots.txt governs that origin, and a crawler counts as blocked if either path disallows it. A page that ends on another origin is checked at the audited path only, with a "Final host" detail naming that origin. Redirect hops in between are not checked.
- `reach.robots-ai` finds where a page that robots.txt disallowed ended from `FetchFail.url` (Task 10 fix round 1): the page itself or the redirect hop robots.txt refused. A `robots-disallowed` failure without a `url` leaves the check `unknown`, since where the page leads cannot be told.
- `reach.robots-ai` is `unknown`, not `fail`, when robots.txt could not be read only because of Botside's own limits (`budget-exceeded`, `self-scan`, `blocked-url`): such a failure says nothing about the site. A robots.txt that timed out or answered with a server error or 429 still fails the check, since crawlers then treat the whole site as disallowed (RFC 9309); a site that could not be reached at all is `unknown` since the Milestone 1 fix wave.
- On a page cut off at the size limit, `read.key-facts` warns or fails only for what the part read shows is wrong. When nothing is, a fact or a policy link the part read does not show leaves it `unknown`.
- Controller ruling: scanned text that would inflate summaries and details is capped once, in the report (Task 13). The two caps the checks already had stay: the `<noscript>` detail at 300 characters and at most five rule names in `reach.indexability`.

## Task 12: Google and Agents checks (2026-12-06)

- Controller ruling: a product or business described only in microdata makes `google.product-listing`, `google.product-recommended` and `google.organization` `unknown`, with a summary saying that Botside does not read microdata, instead of the `fail`, `na` or `warn` the check tables give: the rule that what Botside did not read is unknown, not missing, outranks the tables. Calibration may add microdata parsing.
- Controller ruling: JSON-LD wins over microdata, for the business node as for products. Microdata counts only when the page has no JSON-LD product or business node, so a JSON-LD node that lacks a field gets the `fail` or `warn` it earns.
- Controller ruling: `google.organization` accepts every type in schema.org's Organization tree, `Organization` and `LocalBusiness` included, with subtypes such as `Restaurant`, `ClothingStore` and `Dentist`: 185 types in `lib/data/organization-types.ts`. They were transcribed without network access and are re-verified in calibration. The `warn` sentence says what Botside looked for.
- `lib/audit/merchant-listing.ts` holds what the two merchant-listing checks share, and `lib/audit/wording.ts` the wording helpers.
- `agents.ucp-profile` gives the UCP capabilities in its table plain names, seven of them (checkout, cart, fulfillment, buyer consent, discount, catalog search and catalog lookup) as the shopify.dev pages read while planning describe them, and shows any other capability by its name without the `dev.ucp.` prefix.

## Task 13: runAudit, report builder and runtime (2026-12-06)

- All 216 golden cells (18 checks on 12 fixture sites) follow from the checks and fixtures as they stand, so no fixture or check changed.
- Controller ruling: `AuditReport.url` is the normalised input URL (`snapshot.input.url`), never the final URL after redirects, because the report cache returns only a stored report whose `url` equals the requested URL.
- Controller ruling: the report caps scanned text in one place, so a page cannot inflate its own report: a check keeps at most 300 characters of summary and 50 details, each label and value at most 200 characters, and the bot-view excerpt at most `LIMITS.botViewMaxChars`. Every cut ends with "…" and never splits a surrogate pair: the report reuses `clip` from `lib/audit/wording.ts`, which also collapses white space.
- The report's checks leave out `data`. `buildFixContext` reads it, and all it holds is also in the fix context, the bot view or the details. Leaving it out keeps out scanned values that the caps do not bound (the policy links of `read.key-facts`, of any length) and a property named `facts` (the per-fact states of `read.key-facts`).
- The test that the report holds no page HTML, parsed page or response body walks the whole report for properties named `html`, `facts`, `structured` or `body`, and allows only `botView.facts`, the contract's fact chips, each just a label and a state.
- Each check in the report is copied field by field from its result, evidence included, so a caller that changes a report cannot change the check's definition in the registry.
- The bot view shows the page the product checks read (a store's readable product page, audited or sampled, by the rule of `read.key-facts`), else the input page when it is readable, else nothing; its word count and HTML bytes are that page's, or 0. Its fact chips: none where `read.key-facts` is `na` (a site that sells nothing), the four product facts as a crawler finds them on a readable product page, and the four as `unknown` otherwise (an unreadable input page, or a store without a readable product page).
- The bot view's `truncated` is true when the visible text is longer than `LIMITS.botViewMaxChars`: the parser collapses its white space, so `clip` only ever cuts it.
- Fix context: `robots.hasFile` means a robots.txt was read (`robots.file` is not null). `siteName` is the input page's `og:site_name`, white space collapsed and cut at 100 characters, or null when absent or blank. `sitemapUrl` is the sitemap collection read when it lists URLs or sitemaps, else the first `Sitemap:` line the URL policy accepts, else null, so it is always a full URL Botside could fetch, never a relative or cut one (changed in the Milestone 1 fix wave; it used to be the raw first `Sitemap:` line). `appShell` is true when `read.raw-text` fails, which it does only for an empty app shell. When only one product check produced data, the other's list is empty.
- Controller ruling: `region` is `VERCEL_REGION` or null (an empty value counts as unset), and `samplePage` is the URL the sampled product page was requested at, or null.
- Controller ruling: `runtime.audit()` keys audits by normalised URL. A call for a URL that is being audited joins that audit through an in-process map of promises, and an entry leaves the map when its audit settles. Only successful results (`ok: true`) are cached, before their callers get them, so a later call finds them. A call that joined an audit in flight answers `cache: 'miss'`.
- `createRuntime(env)` takes the site URL, the fixture host map and the region from `env`, and its store from `runtimeStore()`, which reads `process.env.VERCEL`; `getRuntime()` passes `process.env`, so the two agree. Controller ruling: `getRuntime()` builds the runtime on first use and keeps it.
- `runAudit` resolves `{ ok: false, error: { code: 'internal' } }`, with a fixed message that names no cause, when the audit throws all the same, which only a broken collaborator can cause (a clock that throws, for one). The report promise of `startAudit` never rejects: collection never fails, `runChecks` turns a throwing check into `unknown`, and scoring and the report builder only read what the snapshot and the results hold.
- `AuditInput.raw` is the input exactly as given, before trimming; the report does not carry it.

## Task 14: `POST /api/audit` (2026-12-06)

- The route refuses a body sent with a content type other than `application/json` with 415 `invalid-request` (parameters such as a charset are ignored, as RFC 8259 defines none), a body over 8,192 bytes with 413 (from `content-length` without reading it, else at the first chunk past the cap), and a body that is not UTF-8 JSON of an object with a `url` string with 400 `invalid-request`.
- Controller ruling: an `AuditResult` with code `internal` answers 500 `internal`, the brief table's row for an unexpected error, since `runAudit` returns that code only when a collaborator breaks; every other failed result answers 400 with its code. A thrown error answers 500 `internal` with a detail that names no cause.
- `TRACE /api/audit` gets Next's own 500 before the handler runs, since Next cannot build a `Request` for TRACE; nothing leaks. Milestone 5's hardening can answer it with 405 from `proxy.ts`.
- Controller ruling: the per-client limit keys a client by the first `x-forwarded-for` entry, else `x-real-ip`, else one shared `unknown` bucket. The first entry is the real client only behind a proxy that overwrites the header. Vercel, the reference deployment, does; a bare `next start` keeps a value the client sent, and fills the header from the socket when none was sent. On another host without such a proxy one client can dodge the per-client limit, while the per-site limit and the concurrency gate, which do not depend on the header, still bound the load. The README's Deploy section says so (Milestone 1 fix wave).
- Controller rulings carried out in the Milestone 1 fix wave (see there): a 503 busy refusal uses no scan budget, and Playwright always starts a fresh app server.

## Milestone 1 fix wave (2026-12-06)

- Tests never reach the system resolver, by construction: a Vitest setup file (`test/helpers/hermetic-dns.ts`) replaces `resolveAddresses` with a `vi.fn` that finds no address, so SafeFetch's default lookup fails any host outside a fixture host map as `dns` before guarded-fetch's connect-time lookup could run. `lib/fetch/dns-lookup.test.ts` opts out with `vi.unmock`; its guard now also covers `resolve` and `resolveAny`, and it stops when a mock reset removes the guard's implementation. One mechanism is enough, so `createFixtureFetch` keeps the default lookup.
- The app the e2e tests run looks names up for real, so `fixtures/sites.test.ts` follows every URL a scan of each fixture site can be sent to (the entry and route paths, the well-known files, `Sitemap:` lines, redirects, links on the page's own origin and the `/products.json` handles) and requires each to be on a fixture origin or refused by the URL policy.
- Ruling: `engines.node` stays `22.x`. The SafeFetch test of a refused zstd body feature-detects `zlib.zstdCompressSync`, which Node has from 22.15, and on an older 22.x skips that case with a note saying so (shown by the verbose reporter); the br case always runs.
- A robots.txt request that failed with `dns`, `blocked-address`, `tls` or `network` means the site itself could not be reached (`unreachableSite` in `lib/audit/facts.ts`). Collection still requests nothing else (RFC 9309), but `reach.fetch` fails with its wording for that code (details: the robots.txt URL, the code and the time), `reach.robots-ai` is `unknown` ("The site could not be reached (…), so we cannot tell which AI crawlers its robots.txt lets in."), and the unreadable-page sentence and `reach.sitemap` name the site instead of robots.txt. A timeout, a 5xx or 429 answer and Botside's own limits stay robots.txt findings. A failed fetch does not say which redirect hop failed, so a robots.txt that redirects to another host that fails this way counts as the site failing.
- Collection fetches the first `Sitemap:` line the URL policy accepts on any origin, since the sitemaps protocol accepts a sitemap robots.txt lists on another host (a CDN, or the other half of an apex and www pair); robots.txt still judges only the origins it governs. Fixture: `streamed` lists its sitemap at `https://assets.streamed-meta.example/sitemaps/sitemap.xml`, an alias host of the same fixture site (`FixtureSite.aliases`, included in every host map), and has no `/sitemap.xml`, so its golden `reach.sitemap` pass holds only when the cross-origin line is read. No golden cell changed.
- Ruling: a 503 busy refusal uses no scan budget. The route asks the gate's new `isFull()` after the cache and before the scan limits; a request that loses the last slot to another while its limits are counted is still refused with 503, and its scans count.
- `app/api/audit/route.test.ts` drives the route against `getRuntime()` with `peek`, `audit` and `limiter.hit` stubbed per test (each test counts in a fresh in-memory store, on a fixed clock) and the runtime's own gate. Vitest's `include` now covers `app/**/*.test.ts`.
- Ruling: Playwright runs one worker and always starts a fresh app server (`reuseExistingServer: false`), so port 3100 must be free; the stateless fixture server is still reused outside CI. The two tests that count up to a scan limit wait for the next ten-minute window when fewer than 15 s of the current one remain (the runner and the app share a clock).
- Failures the audit carries on from are logged server-side, one JSON line each, by `logFailure` (`lib/log.ts`): `check-failed` with the check's id from `runChecks`, and `audit-failed` from `runAuditWithCause`. Each line holds the error's name and its message on one line, clipped to 200 characters, with URL queries and fragments and double-quoted excerpts (where V8 quotes text it could not parse) left out; a thrown value that is not an Error is named by its type alone. The results are unchanged.
- `runAuditWithCause` returns the cause of an `internal` error beside the result (`AuditOutcome`), `runtime.audit` passes it on, and the route's `internal` log line ends with it; it never reaches `error.message` or a response. The route's catch-all logs the same `errorText`. `createRuntime` takes an optional `now` override, so a test can break an audit with a clock that throws.
- `runtime.audit()` joins an audit of the same URL in flight before it reads the cache, and again after (in `auditOnce`): a cache read that started while that audit ran may end after it settled and left the map. A read that started before the audit did and ends after it settled can still start a second audit; that needs a cache read slower than a whole audit.
- Ruling: a report that is not assessable (`score.assessable` false) is cached for 10 minutes instead of `CACHE.reportTtlSeconds` (24 h), so a brief outage does not stick. The report cache's `set` picks the TTL from the report, in that one place; the ten minutes are a constant beside it, since `lib/config.ts` is not this wave's to change.
- On a page cut off at `LIMITS.maxHtmlBytes`, what the part read lacks is not known to be missing. `read.raw-text` is `unknown` when that part holds fewer than `THRESHOLDS.thinTextWords` words, an app shell included ("…larger than the 2 MB of HTML Botside reads, and the part it read holds only N words of text…"), so `fixContext.appShell`, which comes from its `fail`, stays false and the score is not assessable; with enough words it passes as before. `read.reviews-visible` is `unknown` instead of `warn` when the part read shows no rating (vendors still in `data`, no fix). The "2 MB" wording is `HTML_LIMIT` in `lib/audit/facts.ts`, shared with `read.key-facts`. `read.semantic-html` is left for calibration.
- `fixContext.sitemapUrl`, which Milestone 2 writes into a `Sitemap:` line, names the sitemap collection read when that fetch parsed with URLs or child sitemaps, at the URL collection asked for rather than where a redirect led (the URL the `reach.sitemap` summary names); otherwise the first `Sitemap:` line the URL policy accepts, normalised; otherwise null. `listedSitemap` in `lib/audit/collect.ts` is the one rule for which line counts, used by collection and the fix context.
- `isAllowed` compiles each robots rule once, the first time it is matched, into a `WeakMap` keyed by the parsed rule, so the parsed file stays plain data. Measured with Node 22.23 on a 494 KB file of 1,200 `Disallow` rules of 200 `*a` wildcards each and a 2,002-character path: 60 calls took 1.2 to 1.45 s before (the time was `canonical` on every part, on every call) and about 66 ms after; with a path every rule matches, about 150 to 175 ms. The test (`robots.test.ts`, "on hostile input") allows 500 ms.
- Ruling: `google.organization` also accepts a business node nested in the node of the site or the page: an object of an Organization type (or any type below it) that is the `publisher`, `author` or `provider` of a WebSite node or of a WebPage node of any kind (`AboutPage`, `CollectionPage`, `ItemPage` and the other schema.org subtypes). It counts as if it stood right after that node, so the rule "fewest gaps, first in page order on a tie" is unchanged. The check reads it, not the parser, so `structured.nodes`, the block types `google.jsonld-valid` lists and site-type detection stay as they were; the check takes its type names from the parser's `typesOf`. A business nested anywhere else, such as a product's `brand`, is not the site's business. A node reference (`{"@id": …}`) is not followed: the node it names in the `@graph` is read on its own.
- Ruling (voice): every check that needs the input page (12 of the 18; the other six do not read it) says it could not be read in one sentence, `unreadablePage` in `lib/audit/facts.ts`, in the Reach/Read form with its reason: "We could not read this page because it timed out, so we could not check its structured data." The Google and Agents checks used to say "The page could not be read…" without a reason. `registry.test.ts` pins it for all twelve. The wider "Botside" and "we" mix is left to Milestone 3's copy pass.
- One copy of each helper that had drifted. `listText` (`facts.ts`) replaces `listPhrase`; where a Google or Agents list can pass eight items (schema.org types, UCP capabilities) the call passes that cap, so no summary changed. One `judgeableOrigins(origin, robotsResult)` in `facts.ts` serves collection and the checks. The two `parseUrl` wrappers gave way to the built-in `URL.parse`, which collection, SafeFetch and the URL policy already used and which returns null rather than throwing. `clip` replaces `shortened`, so the `<noscript>` detail is at most 300 characters with its ellipsis. `listingProduct` is built on `readableProductContext` (subject "product data"), so the merchant-listing checks give the shared early outcomes: the unreadable sentence, "This site does not appear to sell products, so there are no product data to check.", and the no-sample or unreadable-sample sentences, which now name the sample page and its reason. `pageReadable` also requires structured data, which collection always reads together with the facts, so the checks' separate `structured === null` branches are gone.
- Wording made accurate: `read.key-facts` says a policy page is blocked "for crawlers it does not name", since it judges by the `*` group alone, and a policy page it could not judge is "on another address, whose robots.txt Botside did not read" (its detail: "robots.txt for that address not read"), since another origin can be the same site. `reach.sitemap` says robots.txt lists the missing sitemap when the URL collection asked for is the one `listedSitemap` gives (the normalised first line the URL policy accepts), not when a raw line equals it. `agents.markdown-negotiation`, when no probe was sent (`records.markdown` absent: the page ended on an origin robots.txt cannot judge), says "Botside did not ask for a Markdown version of this page, so it could not tell whether there is one."
- Ruling: off Vercel, the rate limiter's counters have an in-memory store of their own (`runtimeStore('counters')`), apart from the reports (`runtimeStore('reports')`), so reports can no longer evict counters and reset the limits; the runtime cache's failure fallback keeps them apart too. The counters store holds 10,000 entries instead of the reports' 200, since a counters store of 200 would be emptied by fewer audits than before: counters are small, two per audit, and expire with their window, and 10,000 are more than one instance with 4 audits at a time writes in ten minutes. On Vercel both still use the runtime cache, under different key prefixes.
- Ruling (scheduled): the README's Deploy section says how the limits see clients off Vercel: the first `x-forwarded-for` entry (else `x-real-ip`) is the real client only behind a proxy that overwrites it, as Vercel does and a bare `next start` does not; without either header all clients share the `unknown` bucket; the per-site limit and the concurrency gate do not depend on the headers; the cache and counters live in memory per instance.
- `react/no-danger` is an error for every file the React plugin lints (spec §11). The code-block component will get a scoped override for its own file when it is written. `test/lint.test.ts` lints a probe through the real config and expects the error; Vitest's `include` gains `test/*.test.ts`.

## Milestone 2, Task 1 (2026-12-06)

- Test-only dependencies, pinned exactly: `@shopify/liquid-html-parser` 2.12.3 and `php-parser` 3.7.0 parse every Liquid and PHP snippet, and `liquidjs` 10.31.0 renders the Liquid ones, because rendered output is the only proof that a Liquid snippet writes valid JSON on every branch: the parser keeps malformed markup as raw text instead of refusing it (V1 below). `robots-parser` stays as it was, and `pnpm install` prints no warning.
- `lib/catalog/csv.ts` is a file of its own beside `lib/catalog/shopify.ts` (the spec's module map names one file for the product sample, its gap rules and the CSV), so each file keeps one responsibility.
- `lib/audit/gate.ts` holds the robots.txt gate and the fetch guards that collection kept privately (`neverThrowing`, `withinDeadline`, `deadlineAfter`, `robotsGate`, `disallowed`, `concurrencyLimit`), moved unchanged out of `collect.ts`, which imports them back, so the catalog sample judges and times its URLs exactly as collection does. `judgeableOrigins(origin, robotsResult): string[]` keeps its one copy in `lib/audit/facts.ts`, the Milestone 1 fix wave's, which collection and the checks share, and `gate.ts` re-exports it, so the whole gate comes from one module. `robotsGate` therefore keeps `judgeable: readonly string[]` instead of the plan's `ReadonlySet<string>`, and its body is unchanged.
- `Snippet` keeps its contract (spec §10.3), which has no field for placement: a `filename` says where a file-based snippet lives, a code snippet starts with a short comment in its own language that says what it does, and the first caveat of a code snippet that is not a whole file says where to paste it or how to render it.
- Ruling for the owner to confirm: the Shopify `product-jsonld` snippet is a complete Product block rendered in place of the theme's `structured_data` output (D3: "write your own JSON-LD in your theme"), not a second block beside it, because Botside and the consumers it cannot test read one Product node per page; the two-block form needs the engine to merge nodes by `@id` first.
- `generateFix` never throws: a generator that throws all the same gives its fix's metadata with no snippets, and the failure is logged as one JSON line (`fix-failed`, with the fix's id), as `runChecks` logs `check-failed`.
- `makeReport(patch)` (`test/helpers/report.ts`) builds a real report from `makeSnapshot(patch.snapshot)` and patches a structured clone of it. A check patch replaces the fields it gives, and a field given as undefined is removed (`fixIds: undefined` removes the check's fixes), except `status` and `summary`, which every check has. The fix-context patch merges as `makeSnapshot`'s overrides do, and a partial `product` over a context without one is completed with empty lists. Patches are copied, so a report shares nothing with them.

### Calibration list (Milestone 2)

Facts the fix kit rests on that the sandbox cannot re-check, or that a dependency upgrade can change. Check each again before relying on it.

- V1, re-check on upgrade: `@shopify/liquid-html-parser` 2.12.3 does not read `mode`. `toLiquidHtmlAST` keeps malformed markup (`{{ product.title | }}`, `{{ 7*7 }}`, `{% assign x = %}`, `{% if a == %}`, an unknown tag) as a raw `markup` string instead of throwing; only unclosed tags, an unclosed `{{` and stray or unclosed HTML elements throw `LiquidHTMLASTParsingError`.
- V6, re-check on upgrade: `liquidjs` 10.31.0 processes backslash escapes inside string literals (`'\u003c'` becomes `<`) and Shopify's Liquid does not, so a template that must write the six characters `\u003c` in both builds them with `'%5Cu003c' | url_decode`. `liquidjs` has no `image_url` filter, so the render helper registers a stub.
- D1 (`/docs/storefronts/themes/seo/robots-txt`): the documented `robots.txt.liquid` loop over `robots.default_groups` and its three customisations (add a rule inside the `*` group with `group.user_agent.value == '*'`; skip a rule with `unless rule.directive == 'Disallow' and rule.value == '/policies/'`; plain-text groups after the loop), and the warning that rendered template output does not always match Shopify's generated file. Shopify's documentation search flattens white space, so the template's line layout is the planner's reading of the page.
- D2 (`/docs/storefronts/themes/architecture/templates/agents-md-liquid`): `agents.md.liquid` renders with only `request` and `agents`, so `shop` and the other global objects render blank there. The page's example uses `agents.store_name`, `store_url`, `ucp_discovery_url`, `mcp_endpoint_url`, `ucp_versions` (with `forloop.first`), `sitemap_url` and `currency`, and warns against printing contact details.
- D3 (`/docs/api/liquid/filters/structured_data`): `structured_data` takes no parameters ("To output a different structure, write your own JSON-LD in your theme"). The Horizon theme calls it in `sections/product-information.liquid`, and its example output for a product without variants carries `"@id": "/products/<handle>#product"`.
- D4 (`/docs/storefronts/themes/seo/metadata`, `/docs/api/liquid/objects/page_image`): the documented head is `<title>{{ page_title }}…</title>` and `<meta name="description" content="{{ page_description | escape }}">`, and Shopify adds `og:image` tags itself when a theme has none.
- D5 (`/docs/apps/build/metafields/list-of-standard-definitions`): `reviews.rating` (type `rating`) and `reviews.rating_count` are standard metafields that review apps are asked to write; the Shopify admin does not show them.
- Platform APIs with source code C (named from the planner's knowledge; the plan's allowlist, which Task 2 writes into `test/helpers/platform-apis.ts`): the WordPress hook `wp_head`; the functions `add_filter`, `add_action`, `get_bloginfo`, `home_url`, `is_front_page`, `is_singular`, `get_permalink`, `get_the_excerpt`, `has_post_thumbnail`, `get_the_post_thumbnail_url`, `wp_get_document_title`, `wp_strip_all_tags`, `wp_json_encode`, `esc_attr` and `esc_url`; and the WooCommerce method `$product->get_sku()`.
- The `/*/policies/` rule: the Shopify robots template also skips a default `Disallow: /*/policies/`, the locale-prefixed form in the fixture's rendition of Shopify's default file (an Appendix B item). D1 names only `/policies/`; the comparison is harmless where the rule does not exist.
- The assumption that the objects Shopify's `robots.txt.liquid` prints (`group.user_agent`, each `rule`, `group.sitemap`) render one line each with its line break; the Liquid render harness models them that way.
- Shopify's `json` filter is not relied on to escape `<`: every Liquid JSON-LD block passes once through `replace` with an escaped `<` built as in V6 (S3).
- The layout of D1's template, now also in the Content Signals block of `content-signals`, whose `{% endif -%}` sits at column 0 with no left strip so the signal line ends with its line break; whether Shopify's real `robots` objects print a trailing line break, as the render harness assumes, decides whether that holds.
- Shopify's `image_url` returns a protocol-relative `//` URL, so the Liquid JSON-LD prepends `https:`; variant prices are in hundredths (`divided_by: 100.0`); `product.id` is a number, so `productGroupID` is written as a JSON number where schema.org expects Text (check it in Google's Rich Results Test).
- The nested shapes `MerchantReturnPolicy` and `OfferShippingDetails` (with `MonetaryAmount` and `DefinedRegion`) that the product snippets write for return and shipping terms are not in Appendix A.
- The WooCommerce `woocommerce_structured_data_product` filter: the PHP handles `offers` as one Offer and as a list of Offers; which of the two shapes current WooCommerce passes is unverified.
- Whether Yoast SEO or Rank Math replaces WooCommerce's product schema is unverified, so the WordPress caveat hedges instead of naming plugin hooks.
- WordPress stores the blog name with HTML entities, so the `organization-jsonld` PHP decodes `get_bloginfo( 'name' )` with PHP's own `html_entity_decode( …, ENT_QUOTES | ENT_HTML5, 'UTF-8' )` before it writes the JSON.
- WordPress: the `agents-files` step says to upload `llms.txt` to the root folder "where `wp-config.php` is", but some installs keep `wp-config.php` one folder up. The noindex setting (Settings, Reading, "Discourage search engines from indexing this site") is source C.
- Webflow's field and setting names: "head custom code", the "Schema markup setting", binding values to CMS collection fields, the indexing options in the site's and the page's SEO settings, and "Site settings, then SEO" for the robots.txt field, the generated sitemap and uploads (source C, Appendix B items).
- The owner has yet to confirm the ruling of Milestone 2, Task 1 on the Shopify `product-jsonld` snippet: a complete Product block rendered in place of the theme's `structured_data` output, not a second block beside it.

## Milestone 2, Task 2 (2026-12-06)

- `FIXTURE_CONTEXTS` follow the engine where it differs from the plan's "Fixture facts" table, and `test/helpers/fix-context.test.ts` compares all ten entries with `runAudit` on the fixture server. One entry differs: streamed's `sitemapUrl` is `https://assets.streamed-meta.example/sitemaps/sitemap.xml`, not `https://streamed-meta.example/sitemap.xml`. Since the Milestone 1 fix wave, collection reads the first robots.txt `Sitemap:` line the URL policy accepts, on any origin, and `fixContext.sitemapUrl` names the sitemap collection read; streamed lists its sitemap on its alias host and serves no `/sitemap.xml`. No engine code changed.
- `lib/fixes/escape.ts`: `safeOrigin` keeps an origin only when it is `http:` or `https:`, equals its own `URL.origin` (so no path, credentials or trailing slash), has no port and a host of `[a-z0-9._-]`. `safeUrl` refuses a host with a port too, for the same reason, and percent-encodes the braces, backtick, bar, backslash and caret that URL serialisation leaves. `safeJson` writes `<`, `>`, `&`, U+2028 and U+2029 as Unicode escapes everywhere and braces inside string tokens, where scanned text can be; the braces of the JSON's own objects stay. `mdText` folds every run of white space and Unicode control characters (general category Cc, C1 controls included) into one space, trims, writes `&`, `<`, `>`, braces as entities and backslash-escapes the other Markdown punctuation.
- `lib/fixes/vocabulary.ts`: `blockedCrawlers` lists the blocked search and user crawlers together in `AI_BOTS` order.
- `test/helpers/fix-context.ts` exports `deepFreeze` and `plainContext` beside the brief's names, and `FIXTURE_CONTEXTS` is deep-frozen, so a test that changes one fails at once. The contract kit freezes its contexts with `deepFreeze`. `plainContext(base)` keeps what `hostileContext` and `blankContext` keep and puts another plain value that `escape.ts` and `vocabulary.ts` keep in every string: the origin `https://other-shop.example` and its host, a site name and a theme, a sitemap URL on that origin, `Cloudflare`, `Judge.me`, and names the engine gives in the product and metadata lists. Its robots lists name `Nutch`, a crawler that is not an `AI_BOTS` token, since which tokens they name may change a snippet (S1). Its merge helper repeats the private one of `test/helpers/report.ts`, which this task may not edit.
- `test/helpers/snippet-parsers.ts`: `assertLiquid` refuses `{% raw %}` (Liquid inside it would go unchecked), reports branch names (`else`, `elsif`, `when`) in `tags` and a `capture` target in `assigned`, and lists each name once, in source order. `assertPhp` also refuses shell backticks, applies the closing-quote check (V3) to quoted strings but not to the literal parts of an interpolated string or a heredoc, which php-parser gives without quotes (an unterminated double-quoted string, heredoc or nowdoc is a syntax error already), and runs `php -n -l` when a PHP binary exists, once per source. `runPhp` runs `php -n` with every error reported, counts any output on stderr (a warning or a notice) as a failure, stubs `add_filter` and `add_action`, and stops after 10 s. `assertNextTypes` keeps the library files it has read between calls (the first call takes about 650 ms, later ones under 100 ms). `evaluateTs` refuses source with transpile diagnostics. `assertHtml` parses a fragment (no implied `html`, `head` or `body`) and allows only `script` (JSON-LD), `meta`, `title`, `link` and comments, with no `on…` attribute. In instructions, fences sit at column 0, a step is `N. text`, a continuation line is indented by three spaces, and `<` outside a code span is raw HTML. A `txt` snippet is checked as a robots.txt when it has a `User-agent:` line.
- `test/helpers/liquid-render.ts`: the `image_url` stub throws without a width, as Shopify refuses the filter without a size, and `robotsDrops` leaves out Content-Signal lines, which the stand-in `robots` object has no field for.
- `test/helpers/platform-apis.ts`: each name carries the first source code the plan's allowlist gives it. `else` and `elsif` are listed with the tags (they are branches of `if` and `unless`), `is_array` and `is_object` are kept apart as PHP's own functions, and the aliases `rating.rating`, `rating.scale_max` and `rating_count` carry the source of the metafields they stand for (A). Its tests open `test/helpers/fix-contract.test.ts`, as the brief lists no test file of its own.
- `test/helpers/fix-contract.ts`: `contractProblems` gives one line per broken rule, `<rule>: <context>[/<platform>]: <first problem> (and N more)`, with contexts in `CONTRACT_CONTEXTS` order. A generator that throws breaks `pure`, and nothing else is checked for that context. `pure` also compares the context before and after a call, and compares the JSON round trip with `isDeepStrictEqual`, so a property set to `undefined` (such as `filename: undefined`) breaks it. `S1` and `inert` run over three versions of each of the 13 contexts, with the strings of `hostileContext(base)`, `blankContext(base)` and `plainContext(base)`, and the other rules over the 13 contexts themselves. Each version keeps the `AI_BOTS` tokens of the base's crawler lists in front of the list's replacement: S1 lets a snippet depend on which tokens the lists name, and code that runs only while a crawler is blocked must meet the replaced strings too. `S1` compares the Liquid and PHP snippets of the hostile version with the blank one, where `escape.ts` and `vocabulary.ts` refuse every string as they refuse HOSTILE, then with the plain one, where they keep every string, and reports the first difference for each platform; `inert` reads the hostile version. `S1` compares only Liquid and PHP snippets, as the rule says, while `S6` and `inert` also read fenced blocks inside instructions. Hygiene: indentation is a multiple of two (four in PHP), and the lines of a block comment that start with `*` may sit one space further in; Markdown is checked only inside its fenced blocks, by each block's language, since a list item continues three spaces in; a caveat has at most 300 characters on one line, starts with a capital letter or a digit, ends with `.`, and has at most two sentences (a break is `.`, `!` or `?`, optional closing quotes or parentheses, spaces, then a capital letter or a digit). `S8` looks for the banned words in any letter case in caveats and instructions; `metadata` and `lib/fixes/registry.test.ts` cover titles and `why` texts. `expectFixSnapshots` passes an absolute path, since Vitest resolves a relative `toMatchFileSnapshot` path against the calling test file's folder (`resolveRawPath` in `node_modules/vitest/dist/chunks/node.*.js`); it must run inside a test.

## Milestone 2, Tasks 3 to 8 (2026-12-06)

One line per ruling or reading of the briefs that the tasks and their reviews settled.

- Task 3: `robots-unblock-policies` names `robots-ai-rules` in a caveat only where that fix has work to do (a blocked crawler or a training opt-out), so for Lumen both fixes name each other and for Tidewater only `robots-ai-rules` names the other.
- Task 3: in the WordPress caveat the list of blocked crawlers takes the place of the words "AI search crawlers" instead of being appended, so the caveat stays within 300 characters.
- Task 3: in the Shopify robots render tests, every crawler whose verdict comes from the `*` group gets the three policy paths, and crawlers with a group of their own keep their earlier verdicts.
- Task 3: Webflow's "no crawler for the default context" applies to the steps; the fenced opt-out example still names the training tokens.
- Task 3: the Next.js robots file also gets the blocked-crawlers caveat, so Lumen's fixes name PerplexityBot on every platform.
- Task 3 (pre-flight ruling): the WordPress `robots-ai-rules` code manages only the training opt-out; unblocking AI search crawlers is a caveat, because a named allow group would replace the `*` rules for that crawler (RFC 9309) and open `/checkout` and `/wp-admin`.
- Task 3 (review): the verdict tests compare Botside's robots parser with `robots-parser` for each crawler against `*` on every tested path.
- Task 4: `organization-jsonld` has a caveat on every platform that says to complete existing Organization or LocalBusiness data that lacks a name or web address, perhaps inside WebSite or WebPage data, instead of adding a second block.
- Task 4 (pre-flight ruling): the WordPress `product-jsonld` code is the WooCommerce filter for every context; the SEO plugin changes only its caveats, since Yoast and Rank Math hooks are not in Appendix A.
- Task 4: the Webflow comment of both structured-data fixes says where to paste the block, so it differs from the HTML comment.
- Task 4: the caveat about missing product data names required gaps (`name`, `image`, `offers.price`, `offers.priceCurrency`, a single Offer, no Product) before recommended ones.
- Task 5: the HTML `meta-open-graph` snippet always has a placement caveat (paste inside the head, take out copies the page already prints), and the in-body caveat is added when the scan found items in the body.
- Task 5: the Webflow meta steps cover the same items as the HTML snippet: the missing and in-body-only ones, or all five when the scan named none.
- Task 5 (review): the Next.js caveat of `meta-open-graph` appears only when the platform is `nextjs`, an empty site name gives the placeholder, and each call returns fresh objects.
- Tasks 5 and 6: tests whose brief says "the hostile context" but need an origin that `safeOrigin` refuses use `hostileContext()`, in which every string is hostile; the fixture `hostile` context, whose origin `https://hostile.example` is kept, is snapshotted.
- Task 6: `lib/fixes/instructions.ts` holds the one `instructions(steps, blocks)` helper that writes a numbered list and fenced blocks for every instructions snippet.
- Task 6: the Shopify `content-signals` block shows D1's whole default loop with the signal lines after the rules loop.
- Task 6 (review ruling): that block's `{% endif -%}` sits at column 0 with no left strip, departing from D1's white-space control, because `{%- endif -%}` swallowed the line break and ran the signal into the next line; a step tells the merchant to keep it there, and a render test pins it.
- Task 6: the Next.js `content-signals` step names `other: { 'Content-Signal': … }` on the `userAgent: '*'` rule of `app/robots.ts` (source N, "Non-standard directives"), as prose in a code span.
- Task 6: the sitemap step shows `/sitemap.xml` and asks for "your sitemap's real address", which matters for WordPress's `/wp-sitemap.xml`.
- Task 7: the catalog schemas use zod 4's `z.looseObject`, as `lib/parse/ucp.ts` does, instead of the deprecated `.passthrough()`.
- Task 7: a successful fetch that ended at a URL robots.txt disallows counts as disallowed, as `fetchPage` in `collect.ts` treats it.
- Task 7: with no variants SKU and barcode are unknown; a blank value in any variant makes the field missing; a value that is not a string reads as unknown; `atLimit` compares the number of products the list held, with or without a usable handle, with `CATALOG.maxProducts`.
- Task 8: scanned text in the Markdown export goes through `mdText`, which also escapes `://`, `www.` and `@` (since the final fix wave), so a GFM renderer turns no scanned URL or email address into a link.
- Task 8 (review ruling): the email's Google sentence follows the most serious finding: merchant-listing gaps, then missing recommended product properties, then other structured data, else no sentence.
- Task 8 (review): a fix with no snippets at all, which only a failed generator gives, prints "This fix could not be generated here; see the report online."; a fix with no snippet for the chosen platform says there is no version for it.
- Task 8: in the email the "Nothing … needs fixing" sentence replaces the "What stood out" list, and a subject that would pass 100 characters says "your site".

## Milestone 2, Task 9 (2026-12-06)

- The brief's numbers hold against the code: for `makeFixContext()` the fixes give 66 snippets, 24 of code and 42 of instructions, with code for seven fixes on Shopify and five on plain HTML. Every row of the plan's "Fixture facts" fix table equals `fixesForReport` on the live fixture reports, and the ten `FIXTURE_CONTEXTS` entries equal the engine's fix contexts (streamed's sitemap URL was settled in Task 2), so neither table changed.
- `lib/fixes/kit.test.ts` and `lib/report/exports.test.ts` each start the fixture server once and audit each of the 13 sites at most once; the fix-context comparison runs only for the ten sites `FIXTURE_CONTEXTS` names.
- A report that could not be scored reads "**Not assessable.**" under "## Score" in the Markdown and "It could not be scored" in the email; the export tests pin those two wordings.
- The calibration list above now covers every allowlist entry with source C and the items the brief names.

## Milestone 3, Task 1 (2026-12-06)

- Two new dependencies, pinned exactly: `shiki` 4.6.0 and `@axe-core/playwright` 4.14.1 (the current releases on 2026-12-06). Shiki is a runtime dependency, not a dev one, because the report page highlights fix snippets at request time (`lib/highlight.ts`, after `connection()`); axe runs only in the end-to-end tests.
- `BOTSIDE_PORT_OFFSET` (unset, or 200, 400, 600 or 800; anything else throws) shifts the app port 3100, the fixture ports 4100–4114 and the control port 4199 by that much, so that two checkouts can run `pnpm test:e2e` at once. `fixtures/manifest.ts` owns the offset and exports `APP_PORT` and `APP_ORIGIN`.
- `pnpm build` runs inside Playwright's web server command (`pnpm build && pnpm start --port <APP_PORT>`), so the build and the server see one environment: static pages bake the site URL in. `test:e2e` is `playwright test`.
- Botside's own origins come from the environment (`siteUrl()`, then `VERCEL_PROJECT_PRODUCTION_URL`, `VERCEL_URL` and `VERCEL_BRANCH_URL` as `https://` hosts: `selfOrigins()`) and from each request's host (`ownOrigins(caller)`), and the request's are passed per call (`SafeFetchOptions.selfOrigins`, `AuditOptions.selfOrigins`), so the shared fetch needs no mutable state. `POST /api/audit` uses the same list, which settles the deferred alignment of its own check with the fetch's.
- The page-scan trigger is `Sec-Fetch-Site: same-origin` and `Sec-Fetch-Mode: navigate` with no prefetch purpose (`isOwnNavigation`), stricter than the spec's wording, so that a router prefetch or a same-origin `fetch` cannot start a scan. A reload repeats the Fetch Metadata the page was first loaded with (fact V4): reloading a report reached through Botside's own form or links counts as the user's navigation, while reloading a typed, bookmarked or shared address does not, and only asks. (Amended in Task 9's fix: a non-empty `Referer` is now required as well, and fact V4 holds only without JavaScript; see Milestone 3, Task 9.)
- The re-scan cooldown (`RATE.rescanCooldownMs`) is measured from the cached report's `fetchedAt`, with no extra state.
- A joined audit takes no slot and counts against no limit. Two navigations for one URL that arrive together are admitted once: `decideScan` keeps, per runtime, the admissions it is making (from the look for an audit in flight until the audit has started), and a second navigation waits for the first one's admission.
- `isCrossSite` refuses every `Sec-Fetch-Site` value other than `same-origin` and `none`, as `POST /api/audit` did before, not only `cross-site` and `same-site`.
- A link to the source repository comes from `BOTSIDE_REPO_URL` (`repoUrl()`: an `https:` URL without credentials), or is not shown, so no account name sits in the repository.
- Product data samples are cached by store origin in the store that holds the reports (`createCatalogCache(runtimeStore('reports'))`), for a day when read and for `CACHE.shortTtlSeconds` (ten minutes) when not; the report cache's ten minutes for a report that could not be scored is the same constant.

The calibration list of Milestone 3 is at the end of this file, under Task 14.

## Milestone 3, Task 2 (2026-12-06)

- A view (`lib/report/view-types.ts`) is plain JSON: no function, class instance, `Date`, `Map` or `undefined`, because it crosses a `'use cache'` boundary on the static pages.
- `lib/highlight.ts` is the only maker of HTML strings. It returns one `<pre class="shiki botside">` and, when Shiki fails, the same `<pre>` with the code escaped; `components/ui/code-block.tsx` is the only file that may hand such a string to `dangerouslySetInnerHTML`.
- The Google panel shows a product property by its label (`PRODUCT_PROPERTY_LABELS`, read with `propertyLabel`). A name without a label is shown as text, cut at 60 characters, never as markup.
- `genericFixContext` holds no finding: no SEO plugin, WooCommerce assumed on WordPress and every list empty, so a page without a scan (the tools, the check pages) says nothing about what Botside saw (fact V22). A caller that overrides one of those fields owns the sentence it adds.
- The four copies of `reportOf` are one helper, `useFixtureReports` in `test/helpers/fixture-reports.ts`, and test files find repository files through `repoPath` (`test/helpers/repo.ts`), never through a path relative to the working directory.
- `reportSections` keeps `toSorted`. The Milestone 2 review asked for `[...x].sort` only if a client component calls it, and rule U3 (a client file imports from `react` and `next/link` only, enforced by `test/helpers/ui-rules.test.ts`) means none can. A later milestone that lets a client file import from `lib/` makes that change first.
- The style guide's description reads "Every Botside interface part in every state, gathered on one page for review." The plan's wording was 44 characters, and every description must be 50 to 200.
- `POLICY.weights` leaves out the `none` weight: copy says "never scored" for it, not a number.

## Milestone 3, Task 3 (2026-12-07)

- The REQUIRED stamp has a 4px double border: a 1.5px `double` border draws as solid, so REQUIRED would look like STRONG apart from its colour. STRONG and EMERGING keep 1.5px borders, UNPROVEN's dotted border is 2px so the dots show.
- The style guide's screenshots in Task 3 were taken at deviceScaleFactor 1, following the dispatch; `pnpm screenshots` (Task 14) takes the owner's set at 2.
- `PlatformTabs` picks the link type from the href: a link into `/report` is a plain `<a>` (U1), any other (a sample report path) a `next/link`.
- `UrlForm` ties its label to its field with `useId()`, so two forms on one page never share an id. Its defaults: the label "Page address", the button "Audit this page", the placeholder `your-store.example/products/…`.
- A bot panel's body is `role="group"` with the panel's `aria-label` and `tabIndex=0`, so it is focusable and labelled without another landmark (a bare `aria-label` on a `div` trips axe). A code block is its own labelled group; its Copy button is named `Copy: <label>`, and the visible "Copy" turns into a `role="status"` "Copied" or "Copy failed" for 2 s.
- The scanline is a full-height `::after` with a 2px `signal` top border, moved by `translateY`; it exists only under `prefers-reduced-motion: no-preference`.
- `Notice` prints a mono label ("Note" or "Warning") before its text, so its tone is not told by colour alone. `SourceList` shows a small "Sources" label and each item as `PUBLISHER Title`; `Cite` draws its brackets and separators in CSS, and each link's `aria-label` carries the full name.
- `PageShell` defaults to the wide width and sets `tabIndex={-1}` on `<main>`, so the skip link moves focus there. The text, report and wide widths are 46, 56 and 72rem.
- A snippet's caveat heading is an `h4` ("Before you use this"), so a snippet sits under an `h3`. Since the final fix wave `SnippetBlock` takes `caveatLevel?: 4 | 5` (default 4): a report's fix card, whose title is an `h4`, passes 5; check pages and tool output keep the `h4`.
- `rfc9309` in `lib/data/sources.ts` is `confidence: 'doc'` (controller ruling): it is not marked in Appendix C, and the robots parser is tested against the RFC's own examples, so the RFC carries no `†`.

## Milestone 3, Task 4 (2026-12-07)

- Voice (U11): Botside speaks of itself as "Botside", in the third person, and of the scanned page as "this page" or "this site", never "we", "our" or "us": the tool is one developer's work, reports are forwarded to clients (where "we" would read as the agency), and the Milestone 2 texts already said "Botside". The client e-mail keeps its sender's "I". No status or `data` field changed. Where a sentence would say "Botside" twice, the second becomes "it" or the clauses merge; "crawlers like ours" and "our crawler" became "BotsideBot".
- The unreadable-page sentence is "This page could not be read because <reason>, so Botside could not check <what>.": the reason often starts with "it", so the page is the first clause's subject. A reason that names Botside keeps the sentence as it was.
- One name for the sampled page: "the sampled product page"; the product on it is "The sampled product"; the detail label "Sampled product page". No engine string says "sample product".
- The not-assessable score reason is "Botside could not read enough of this page's content, so a score would be misleading.", which is also true for a page cut off at the size limit.
- `reach.content-signals` on an unreachable site says "The site could not be reached (<reason>), so Botside cannot tell whether its robots.txt declares Content Signals.", the same rule as `reach.robots-ai`; any other robots.txt failure keeps "This site's robots.txt <problem>, so…".
- "Did not request" (`notRequested`) is said only when no request was sent (fact V24), with the true reason: the budget ran out (`budget-exceeded` with `ms` 0), robots.txt could not be read, or robots.txt disallows the file. A sent request, a deadline-cut one (`ms` above 0) or a refused redirect hop keeps "did not get a usable answer". In `agents.discovery-files` the reason appears only when all files share it, and a mix of asked and not-asked files names each group (review ruling).
- The Next.js organization snippet's comment reads "Check that the name and web address are those of the business, and replace any value that starts with REPLACE_WITH_.", as the HTML and Webflow ones do; the web address is `https://your-site.example/` whenever `safeOrigin` refuses the origin.
- Webflow's SEO settings are "Site settings, then SEO" (`WEBFLOW_SEO_SETTINGS` in `lib/fixes/vocabulary.ts`), in all five Webflow sentences; the Milestone 2 calibration line now quotes the same words.
- `mdText` escapes every leading `-` and `+` and the dot of a leading `N.` (decision 21), wherever a scanned text starts a block in the export; one rule that cannot miss a case was preferred to Markdown's list grammar. `=` needs nothing.

## Milestone 3, Task 5 (2026-12-07)

- A fetch row's outcome is `HTTP <status>`; a failed fetch with a status reads `<label> (HTTP <status>)`; a done row with no status, which a real report never has, reads `answered`.
- A failed row keeps its time and, when it has bytes, its size; skipped, pending and not-needed rows have neither.
- A fetch row is "skipped" only when its `ms` is 0 (no request was sent, fact V24); a `robots-disallowed` or `budget-exceeded` record with `ms` above 0 is a sent request and reads as failed, with its sent label (review ruling).
- A not-assessable score with no reason reads "The score could not be calculated." (a real report always has one).
- Details are copied without an `undefined` `status` key, so a view survives the JSON round trip.
- `buildReportView` falls back once to a view built without fixes; if that also throws (not an `AuditReport` at all), the promise rejects, and the first failure is logged before the retry. No hand-made third view.
- `escapedHtml` is exported from `lib/highlight.ts` and its copy in the view model is gone (review ruling), so `lib/highlight.ts` stays the one maker of HTML strings.

## Milestone 3, Task 6 (2026-12-07)

- Fix labels come from `FIX_META[fix.id].title`, never from the view's `fix.title`, so no scanned text reaches an attribute (U2); the titles are the same for every context.
- A detail's status is a small labelled tag (`data-part="detail-status"`), not a `StatusPill`, so each check card has one pill.
- The `h2`s of the three check rolls are `sr-only`; each disclosure's summary ("Passed (3)") is the visible title.
- The hostile-text test of the fresh-scan and refusal panels ignores the field's `value` attribute: the address goes back to Botside as a form value, escaped by React, never as markup.
- `platform` is a hidden form field only when one is set, in the catalog offer, the fresh-scan and the re-scan forms.
- The product data section is `id="product-data"`, the anchor Task 12 redirects to.
- The fetch log is a bot panel ("Requests Botside sent", "Fetch log"), because fetch rows are bot side; one request reads "1 request" (since the fix wave the summary counts fetches: "1 fetch", "7 fetches").
- Section `h2` ids are fixed strings (`score-heading` and so on): no page shows two reports.
- Each product data row shows its handle under its title, as text.

## Milestone 3, Task 7 (2026-12-07)

- A check without sources (`reach.redirects-canonical`, `read.semantic-html`) keeps its Sources `h2`, which says "This check cites no outside source: it reports what the page's response shows."
- The "How Botside decides" texts do not mention `unknown`: every check can be unknown when a page or file cannot be read, so "Always informational" means never scored, not never unknown. Each text still names an outcome word (the test accepts "Informational" with a capital).
- The methodology's "out of 100" is the scale of the score, not a policy number, so it does not come from `POLICY`. The methodology lede is `PAGES.methodology.description`.
- A fix version is labelled `<fix title>, <platform name>`.
- The methodology's Google sentence was rewritten so the publisher citation reads naturally, and on the page of an informational check the Fixes section opens with "A report lists these as optional extras when this check finds nothing in place." instead of "A report offers these fixes when this check finds a problem." (review rulings): a fix's `why` is still never printed on a check page (decision 17).

## Milestone 3, Task 8 (2026-12-07)

- The tools set no finding. `robotsToolContext` changes the generic context only in `robots.blockedTraining` (every training token for "block", none otherwise) and in `origin`, `host` and `sitemapUrl`, which come from the typed site only when `normalizeInput` accepts it. `productToolContext` is `genericFixContext(platform)` and never sets `seoPlugin` (decision 16); the product page says the general thing about SEO plugins in its own sentence, for WordPress only. A test covers both tools, every platform and both choices: no text says "Botside saw / found / did not detect" or "Your current".
- The typed site is trimmed and cut at `LIMITS.maxUrlLength`; it reaches a snippet only as the origin of a URL `normalizeInput` accepted, through the generators' `safeOrigin` and `safeUrl` (S2), and the form shows it back only as the field's `defaultValue`.
- The tool forms are plain `<form method="get">` to their own page, so every result has an address that can be shared and works without JavaScript. The radios are native inputs styled with Tailwind utilities, because `globals.css` is frozen.
- A tool's `why` sentences that make a sourced claim render their `<Cite>` (U10, review ruling).

## Milestone 3, Task 9 (2026-12-07)

- `/report` is a blocking dynamic route (`instant = false`): a cached report is complete HTML in document order with no `<Suspense>` above it, and needs no JavaScript.
- The report page answers 200 in every state, refusals included, because an App Router page cannot set a status while rendering its own content.
- A scan in progress needs JavaScript to show its rows, and says so in a `<noscript>` with a plain link to the same address.
- An address that holds `rescan=1`, reloaded after the cooldown by the visitor who made the re-scan, scans again and counts against that visitor's limits; anyone who opens it from outside gets the cached report.
- The Markdown export is a cache-only GET route, so "copy" and "download" share one source and the page does not carry the Markdown twice.
- Fact V4, amended: with JavaScript on, the reload of a typed address sends `Sec-Fetch-Site: same-origin` with no `Referer`, because Next's router calls `history.replaceState` when it hydrates. Without JavaScript it repeats `Sec-Fetch-Site: none`.
- Task 1's ruling now requires a `Referer`: `isOwnNavigation` holds only for `Sec-Fetch-Site: same-origin`, `Sec-Fetch-Mode: navigate`, no prefetch purpose and a non-empty `Referer` (`Caller.referred`). It relies on `Referrer-Policy: strict-origin-when-cross-origin` (`next.config.ts`): a same-origin form submit always sends a Referer, and a reload re-sends the original one. The fresh-scan hint names both headers.
- A report whose view cannot be built shows an `internal` refusal in place ("Botside could not show the report on this address."), so it works without JavaScript. This replaces the earlier ruling that the root `app/error.tsx` shows it. Next.js signals are passed on with `unstable_rethrow`, in `CachedReport` and in the export route.
- The process runtime lives on `globalThis` (`Symbol.for('botside.runtime')`), because each route is bundled with its own copy of the module. Its cost is in development only: after an edit to `lib/server/runtime.ts`, `next dev` keeps the old runtime until it restarts.

## Milestone 3, Task 10 (2026-12-07)

- The build reads the fixtures through `createOfflineFetch`: the engine runs at build time over the bundled fixture folders, answering each request from `fixtures/sites/<slug>/` with the fixture server's own resolver (`fixtures/resolve.ts`) and opening no socket, so `pnpm build` needs neither the network nor `pnpm fixtures`. The functions of `app/_data/samples.ts` are `'use cache'` scopes, so the pages that call them are static, and `next.config.ts` traces the three fixture folders, because Next.js runs these functions again for link-preview bots and when a page is regenerated.
- The Shopify sample is the lumen product page: its report shows the most fixes and it is the hero's subject. lumen gained a product list (8 products, 3 of them Ajax products) for the product data section; an audit of the product page never requests it, so no golden cell changed.
- `lib/samples` is the first `lib/` module that imports from `fixtures/` (the manifest, the offline fetch and lumen's site definition), through a type-only chain: the HTTP server never enters the build.
- Samples carry a fixed clock (`2026-12-06T10:00:00.000Z`) and modelled request times (controller's override of "zero request times"): each request the offline fetch sends takes `120 ms + 1 ms/KiB + any route delay`, the same on every build, and a request never sent takes 0 ms, so the skipped rule (`ms === 0`) labels a sample's fetch rows as it would a live scan's.
- The fixture code that runs inside a Next route builds its paths so that Turbopack cannot read them as file references: `fixtures/resolve.ts` takes `path` from `process.getBuiltinModule('node:path')`, and `lib/samples/build.ts` writes the site folder as a template string. Otherwise every sample route would trace all of `fixtures/`; the intended trace comes only from `outputFileTracingIncludes`. A `/* turbopackIgnore: true */` comment also stops the tracing, but only when it sits on every `path` call over the run-time folder; `getBuiltinModule` was chosen as the documented Node API, one line for the whole file (wording corrected in the final fix wave). `process.getBuiltinModule` exists from Node 22.3.0, and the end-to-end accessibility tests need 22.12, so `package.json` sets `engines.node` to `>=22.12.0 <23` (final fix wave; it said `22.x` before).
- `fixtures/manifest.ts` checks `BOTSIDE_PORT_OFFSET` when it loads, and since the sample build imports the manifest, that check now runs in production too: a value other than unset, 200, 400, 600 or 800 throws there as well (ruling: accepted).

## Milestone 3, Task 11 (2026-12-07)

- One share image serves every page (`app/opengraph-image.tsx`, generated at build time as `○ /opengraph-image`), and `pageMetadata` points every page at it.
- The share image's two `woff` files are `@fontsource/bricolage-grotesque@5.3.0` `files/bricolage-grotesque-latin-700-normal.woff` (27,044 B) and `@fontsource/jetbrains-mono@5.3.0` `files/jetbrains-mono-latin-500-normal.woff` (28,208 B), from `npm pack`. 5.3.1 was current; 5.3.0 is kept (fact V10). The OFL texts in `app/fonts/` cover both families.
- Botside's own robots.txt lets every crawler in, keeps `/api/` out and states `Content-Signal: search=yes, ai-input=yes`; `ai-train` is left unstated for the owner.
- `/report` is `noindex` and deliberately not disallowed, so crawlers can read its noindex.
- The fetch limits are stated as fetches, each following at most `maxRedirects` redirects, with the timeout covering the redirects, and the rate limits as fixed windows ("in each N-minute window"), because that is what `withBudget` and `lib/http/rate-limit.ts` do (review ruling).
- The About paragraph on the author waits for the owner's review.

## Milestone 3, Task 12 (2026-12-07)

- The product data sample is a POST that redirects to the report (post, redirect, get): no GET fetches product data, no client script is involved, and it works without JavaScript.
- The sample needs a cached report and a Shopify platform, detected or chosen; a chosen platform wins in both directions (`platform=shopify` samples a store detected as something else, and a chosen non-Shopify platform refuses with `not-shopify`).
- The POST samples only for the user's own navigation (`isOwnNavigation`, the same rule as the report page's GET). Any other POST is sent back to the offer with nothing fetched or counted, so a browser that sends no `Referer` gets the offer back without a word. The refusal, no-report, not-Shopify and already-cached answers are the same for every caller. When the report has expired, the POST answers 303 to the report address, which then starts a fresh, counted scan.
- A sample counts as one scan against both limits (per client, and per site keyed on the report origin's host) and takes a place in the gate.
- Samples are cached by origin: ok ones for the report TTL, failed ones for ten minutes (`CACHE.shortTtlSeconds`); a cached sample, ok or failed, is shown without a new fetch.
- The CSV is a cache-only GET: it never fetches, counts no limit and answers 404 unless an ok sample is cached for the report's origin.
- The table sorts on the server through `?sort=`; the sort links keep the chosen platform and end in `#product-data`, the report's product data anchor (the Task 2 helper was aligned to it).

## Milestone 3, Task 13 (2026-12-07)

- Sample reports switch platform by path (`/report/sample/<slug>/<platform>`), because a static page cannot read `?platform=`. All 3 × 5 pages are generated, the detected platform's included, and the detected tab links to the base page. Every platform variant's canonical link is the base sample.
- The hero is the lumen sample's real bot view beside a drawn product card; a test pins the card's name and price to the fixture (the bot side holds the name and not the price). No review number is shown. A hero chip whose state is `not-in-html` shows the `missing` mark and the words "not in the HTML".
- The print snapshot is an ARIA snapshot under print media, not a pixel image, so it is the same on every machine.
- True copy overrides the plan's verbatim text: the plan's hero small print ("at most {maxRequests} requests") and FAQ answer ("at most {maxRequests} requests as BotsideBot") are superseded by "at most {maxRequests} fetches, each following at most {maxRedirects} redirects", and the FAQ adds that a Shopify product data sample makes up to {catalogRequests} more fetches, only when a person asks for it (review ruling).

## Milestone 3, Task 14 (2026-12-07)

- `test/e2e/a11y.spec.ts` (client 51) and `test/e2e/headers.spec.ts` (client 61) sweep every page. The link sweep GETs each internal address from the request context without following redirects; such a GET is never the user's own navigation, so a `/report?…` link answers from the cache or asks, and starts no scan.
- The end-to-end app server's output (build and `next start`) is shown in the Playwright output and copied to `APP_LOG` (`test/e2e/app-log.ts`, a file in the system temp folder per port), where the link-preview sweep looks for error lines.
- "Pages load nothing from another origin" waits for the fonts and one second instead of `networkidle`: the router's prefetches of the header links can stay open, so the page never reaches it.
- `pnpm screenshots` (`playwright.screenshots.config.ts`, `test/screenshots/capture.spec.ts`) reuses the end-to-end web servers, takes its own client address (71) and refuses to run unless `BOTSIDE_SHOTS_DIR` names a folder outside the repository.
- The site URL is baked in at build time: robots.txt, the sitemap, llms.txt, canonical links and the share image's absolute address come from `siteUrl()` when the static pages are built, and a link-preview bot gets those pages rendered again at request time (fact V7). A production build must therefore see `BOTSIDE_SITE_URL` (or, on Vercel, `VERCEL_PROJECT_PRODUCTION_URL`) both when it builds and when it runs; without either it falls back to `http://localhost:3000`. The README's Deploy section says so.

### Final fix wave (Milestone 3)

- Every limit is worded in fetches: "at most {maxRequests} fetches, each following at most {maxRedirects} redirects" (methodology, privacy, hero, FAQ, bot page), "up to {catalogRequests} fetches, each following at most {maxRedirects} redirects" (the catalog offer), and the fetch log's summary counts fetches ("1 fetch", "7 fetches"). The methodology page lists the fetches in collection's order (robots.txt, the page, the Markdown probe, the sitemap and small files) and no longer says the page is fetched once.
- `ReportView.platform.undetected` is `report.detection.confidence === 'low'` (only `UNKNOWN_DETECTION` is low); the header reads it instead of comparing the confidence label's text.
- A report's action bar that holds only the print button is marked `data-print-only` and hidden under `@media (scripting: none)`, so a sample report without JavaScript shows no empty bar.
- `SourceList` takes `label={false}` where an `h2` "Sources" already names the list (check pages, methodology); report check cards keep the label.
- Platform tabs draw a hairline left of every tab and shift each tab 1px left inside a `clip-path`, so the first tab of a wrapped row has no stray divider; a focused tab's outline sits inside it.
- The info and unknown status pills keep their paper-2 fill and gain a `rule-strong` border, so they keep a box on a paper-2 strip.
- The catalog table fits the 56rem column at 1440 px: gap chips wrap, the Gaps column's minimum is 8rem and the Product column's 10rem; the label "Description words" stays.
- The `no-report` catalog notice says what happened and what to do next, true both before any scan and after an expired report's redirect started a fresh one.
- The API routes share `app/api/_lib/request.ts` (`readText`, `fileHost`).
- The offline fetch spends its modelled time within `timeoutMs` for the whole call, redirects included: once the time reaches `timeoutMs` the call is a `timeout` with `ms` equal to `timeoutMs`. A redirect's body costs no time (SafeFetch discards it), and a final body costs time only up to `maxBytes`.
- The per-client limit test spends `RATE.perIpScans` (10) slots from one address, each on a host of its own; the review's "six" is the per-host limit.

### Calibration list (Milestone 3)

- Fetch Metadata in Safari and Firefox, for a same-origin form GET, a link click, a typed address, `fetch()` and a reload (fact V4 and its Task 9 amendment were measured in Chromium only).
- Whether Safari and Firefox re-send the original `Referer` on a reload of a report reached through Botside's form or links, and send none on the reload of a typed address (the scan trigger now needs a non-empty `Referer`).
- How each host's proxy sets `x-forwarded-host` and `x-forwarded-for` (fact V21 is `next start`).
- Next's HTML-limited bots list and what it does for those bots: re-check fact V7 on every Next.js upgrade.
- The two Vercel variable names `VERCEL_URL` and `VERCEL_BRANCH_URL`: that Vercel sets both, as host names without a scheme, in a deployment's system environment, and that `VERCEL_PROJECT_PRODUCTION_URL` is set at build time as well as at run time (Vercel's documentation was not reachable from the sandbox).
- `details::details-content` and `@media (scripting: none)` in Safari and Firefox (fact V15).
- Shiki's clock read: re-check facts V8 and V9 on every Shiki upgrade.
- The file traces on the real host: after the first deployment, request a sample page with a link-preview user agent, and again after 30 days.
- The share image in real link previews.
- The copy buttons in Safari and Firefox (the `ClipboardItem` promise and the `writeText` fallback).
- The status 200 of refusals on the report page.
- The About paragraph and the Content-Signal choice (`ai-train`), both waiting for the owner.

## Milestone 4, Task 1 (2026-12-07)

- Four packages are pinned to exact versions: `mcp-handler` 2.5.0, `@modelcontextprotocol/server` 2.4.0 and `ai` 7.1.1 as dependencies, `@modelcontextprotocol/client` 2.4.0 as a development dependency. `next.config.ts` needs no entry for them: `pnpm build` passes with its `serverExternalPackages` unchanged (fact F1).
- Unit tests reach loopback addresses only: the Vitest setup file `test/helpers/hermetic-fetch.ts` makes the global `fetch` reject every other host, so no test can call a real site or a model API by accident (rule A6). `SafeFetch` does not use the global `fetch`; `hermetic-dns.ts` still covers it.
- `auditForCaller` (`lib/server/audit.ts`) is the one admission of `POST /api/audit` and of the MCP tool `audit_site` (rule A1): the URL policy and the self-scan refusals, the cache, a slot within the shared limits, then the audit. It may reject, so that each caller logs a failure in its own format; it gives the slot back however the audit ends.
- The request helpers of `app/api/_lib/request.ts` (`MAX_BODY_BYTES`, `mediaTypeOf`, `readJsonBody`, `readFormBody`) are shared by three routes: the audit route, the catalog route and the explain route of Task 5.
- `describeError`, `errorText` and `logFailure` never throw: a name or message that is not a string, a throwing getter, a proxy and a console that throws are all survived. Pulled forward from Milestone 5 because this milestone passes errors of third-party libraries (the MCP SDK, the AI SDK) to the logger from code that must never reject. The scrub's open item (that it keep its doc comment's promise) stays with Milestone 5.
- A summary is cached per report, under the report's URL and checked against its `fetchedAt`, so a re-scan drops it. A summary that stands in for a model that failed is kept for `CACHE.shortTtlSeconds` (ten minutes) only, so a later request can ask the model again; one the model wrote is kept as long as the report.

### Calibration list (Milestone 4)

- The AI Gateway on the host: that the deployment's OIDC token authenticates with no key set; that the default model is served under the name `anthropic/claude-opus-5.5`; how long a summary takes against the 20-second limit; how many output tokens it uses, thinking included, against the limit of 4,000.
- The model behaviour of fact F16 (carried from the vendor's guidance, not measured): that Claude Opus 5.5 rejects sampling settings, always thinks first, honours `reasoning: 'low'`, and declines with a stop reason rather than an error.
- The endpoint against real MCP clients (desktop and editor clients): which protocol generation each speaks (the 2025 handshake or 2026-07-28), whether any sends a JSON-RPC batch (refused with 400) or needs a GET stream (answered 405), and each client's own configuration file and list name for the two entries `/developers` prints (`{ url }` and `npx -y mcp-remote <url>`).
- `mcp-remote` as the bridge for clients that only start local servers: that the printed `npx -y mcp-remote <url>` entry starts and reaches the endpoint.
- How the host treats an event-stream answer from a route handler (buffered, streamed or cut off), and the host's own limit on request bodies in front of the route's 64 KB.
- What `x-forwarded-for` holds for an MCP caller on the host: the per-address limit, shared by the API, the MCP endpoint and the website, rests on it.
- A spending limit for the AI Gateway, set by the owner before the summary is turned on in production.
- `print:hidden` and the summary offer in a printed report outside Chromium (fact F18 was measured on the built CSS and in Chromium only).
- Three owner decisions of this plan, open until the owner answers: which model writes the summary and whether it is on in production (shipped off, with `anthropic/claude-opus-5.5` as the default); whether an API or MCP caller may ask for a fresh scan (not today); whether "Developers" also goes in the header (footer only today).

## Milestone 4, Task 2 (2026-12-07)

- `knownChecks` (`lib/report/sections.ts`) gives a report's checks with the definitions' own titles, groups, evidence and weights, one per known id, and a status from the closed list (any other reads `unknown`), because `reportSections` throws for a status it does not know (fact F19). Fix ids outside `FIX_IDS`, a `page` outside its three values and a `handledByPlatform` that is not a boolean are dropped; the summary and the details stay the report's own. For every report of the engine it gives `report.checks` unchanged.
- `/developers` is a footer link, in the sitemap and in llms.txt, and not in the header (decision 6). Until Task 6 the page is a placeholder, so that every sweep of `indexablePaths()` passes.
- llms.txt names the MCP endpoint as text, not as a link: a GET of it answers 405, and Botside's own robots.txt keeps crawlers out of `/api/`.
- The tools' names, descriptions and schemas are data in one file, `lib/agents/spec.ts`, which the route registers and the developers page prints. Every number of the copy is read from `POLICY`, `CHECK_IDS` or `PLACEHOLDER_ORIGIN`.
- The output schemas are strict objects, so a result with a key the schema lacks fails in the tests rather than reaching a caller.
- A tool result's text block is `safeJson` on one line (`toolText`): no tag, template expression or line separator a page wrote survives in it, and `JSON.parse` gives every string back.
- `BOTSIDE_AI_MODEL=none` writes the summary without a model, and a model name that does not parse counts as `none`, so that a typing error cannot spend money. The pattern of the plan is kept, except that the model's name may also hold `_` (so that `Example/Model_1:beta` parses, as the brief's test asks).
- The end-to-end app runs with the summary on and no model (`BOTSIDE_AI_SUMMARY=1`, `BOTSIDE_AI_MODEL=none`, rule A6).
- The banned words are library data now (`lib/data/banned-words.ts`, `BANNED_WORDS`), because a model's text is checked against them; the test helpers re-export them as `S8_WORDS`.

## Milestone 4, Task 3 (2026-12-07)

- `audit_site` is `POST /api/audit` with another envelope: it calls `auditForCaller` with `callerFrom` of the MCP request, in the order URL policy and self-scan refusals, cache, `takeSlot`, `runtime.audit`.
- A cached report is answered with `cache: 'hit'`, with no fetch, no count and no slot; there is no forced re-scan, and the result names `scannedAt`, `cache` and the `reportUrl` where a person can press Re-scan.
- The API and the tool share one per-address and per-site budget (keys `ip:` and `host:`); five API calls and five tool calls from one address prove it.
- Only `audit_site` returns text from a site, only under keys named `untrusted`, on one line of at most 300 characters (200 per detail field); the bot view's excerpt is never returned.
- Every title, label, scope and fix text of a tool result comes from the registries by id, so a tampered report cannot name its own titles, statuses, platform or confidence, and malformed details entries are dropped.
- `get_fix_snippet` returns the general version (`genericFixContext`, the placeholder origin) and no `why`, because three of the fourteen whys state a finding that is false without a scan; `audit_site` lists the report's fixes with their `why`.
- A refusal inside a tool is an `isError` result with the API's codes, `refusalMessage`'s sentence and `retryAfterSeconds` for `rate-limited` and `busy`; a refusal at the route is an RFC 9457 problem document.
- A throw inside a tool is logged once as `mcp-failed` and answered with the fixed `internal` sentence, never the error's text (fact F6).
- The route refuses before the handler sees the request: bodies over 64 KB (`MCP.maxBodyBytes`; the handler would take 5 MB), JSON-RPC batches (400; fact F4) and cross-site browsers; `maxSubscriptions: 0` and `tools.listChanged: false` hold no `subscriptions/listen` stream open (fact F5); telemetry is off; every answer is `noindex`.
- The route exports all seven methods as one handler, so every method but POST answers 405 with `allow: POST`, OPTIONS included; the endpoint is stateless and opens no stream.
- `/bot` and `/privacy` now say that a script or an AI agent can ask for a scan through the API or the MCP endpoint, within the same limits, and `/privacy` links to `/developers`.
- `reach.fetch`'s text says "a plain GET" instead of "one GET", because the page is fetched a second time as the Markdown probe.

## Milestone 4, Task 4 (2026-12-07)

- `ExplainFacts` holds only enums, numbers, booleans and ids, each checked against its closed list; a value outside its list is left out or replaced by the list's neutral member (`html`, `site`, `other`, `unknown`, reason `other`), and numbers are clamped.
- `explainPrompt` reads only `ExplainFacts` and Botside's registries: no URL, host, site name, excerpt or check summary can reach it, and twin hostile reports give byte-identical prompts.
- The summary is not streamed, because a fallback cannot replace half a stream: `generateText` is called once.
- A model's text is used only when the finish reason is `stop` and `acceptSummary` takes it (white space collapsed; not empty, at most `EXPLAIN.maxChars`, no word of `BANNED_WORDS`); every other outcome, a rejection or a timeout included, gives `fallbackSummary(facts)` and one `explain-failed` line without the model's text.
- Model settings (fact F16): no `temperature`, `topP` or `topK`; `reasoning: 'low'`; `maxOutputTokens: 4000`; `maxRetries: 1`; the timeout is `EXPLAIN.timeoutMs`; a declined request becomes the deterministic text and no fallback model is asked.
- The fallback has three sentences: the score (or why the page could not be scored), the fix list (at most three checks named, the rest counted), and Google's merchant-listing rule when `google.product-listing` passed or failed.

## Milestone 4, Task 5 (2026-12-07)

- The summary is a form POST to `/api/explain` that answers 303 to `/report?url=…#summary`, with no client script; GET on the route is 405, and the report page reaches only `summaryViewFor`, which reads the cache, so no GET calls a model.
- One summary per report, stored under the report URL and valid only for its `fetchedAt`; writes running in one process are shared, so concurrent requests call the model once.
- Accepted trade-off: a request that reads no summary while another writer is storing one, and passes the limiter after that writer has finished, writes a second time. The window is about one limiter round trip; it costs at most one extra model call, counted against the second caller's own limit, and either stored summary is valid. A re-read of the cache after the limit would cost a store read on every miss and still leave the cross-instance case open, so the plan's order stands.
- Five summaries per address in each window, counted for every request the cache does not answer, a request that waits for a running write included; cache hits count nothing.
- The route never scans: an address without a report answers 404 for JSON, or a 303 with `summary=no-report` for a form.
- JSON answers `{ ok, url, scannedAt, summary: { text, source, model } }` with `no-store`, `noindex` and `X-Botside-Cache`, or a problem document (429 with `Retry-After`, its detail `SUMMARY_NOTICES['rate-limited']`); a form always gets a 303 back to the Summary section, with a notice when no summary was written.
- The summary's label says who wrote it (`SUMMARY_SOURCE_NOTES[source]`) and names the model; the offer and its refusals are `print:hidden`, a written summary is printed.
- `/privacy` gains "The optional summary" and a reworded IP paragraph that names the summary limit.

## Milestone 4, Task 6 (2026-12-07)

- Every request and client entry `/developers` prints is built by `lib/agents/examples.ts` (`MCP_HEADERS`, `toolCall`, `urlBody`, `mcpEntry`, `mcpRemoteEntry`), and `developers.spec.ts` sends those same values to the running app (rule A7); no test sends `urlBody()` with its default, so the placeholder host is never fetched.
- The sample result on the page is real engine output: `auditDigest` of `buildSample('shopify-store')`, built from the fixture files at build time and again for a link-preview bot (fact V7).
- The client entries are the two generic shapes `{ url }` and `npx -y mcp-remote <url>`; the copy says the file and the list name differ from client to client.
- The page names no external address: the input schemas drop `$schema`, and are otherwise the SDK's own conversion, compared in the end-to-end test with `tools/list`.
- The report fields that hold text from a site (`detection.theme`, `samplePage`, `checks[].summary`, `checks[].details`, `botView.excerpt`, `fetches[].url`, `fixContext`) are listed under "Text from the audited site", from the `fromSite` rows of `REPORT_FIELDS`.

## Milestone 4, Task 7 (2026-12-07)

- `test/e2e/agent-path.spec.ts` (client 111) follows an agent from `list_checks` through `audit_site` and `get_fix_snippet` to `POST /api/audit`, `POST /api/explain` and the report page: one cached report, no second scan. It also pins that the tool description, `/developers` and `/bot` state the per-site limit from `POLICY`.
- The accessibility sweep asks for the lumen report's summary after its product data, so in a full end-to-end run the lumen report shows a written summary from then on; only `pnpm screenshots`, on a fresh app, shows lumen's summary offer.
- The plan's model-name pattern now reads as `lib/explain/config.ts` does: the model part may hold `_`.

### Final fix wave (Milestone 4)

- An internal audit failure inside `audit_site` logs two lines, `audit-failed` (from `runAuditWithCause`) and then `mcp-failed`, as `POST /api/audit` logs the cause twice; accepted, because A3's "logged once" is about a throw inside a handler, which the `guarded` wrapper logs once.
- With no score and an empty fix list, the fallback summary says "With no score, the fix list covers only the scored checks Botside could complete, and none of them needs fixing." and the prompt's fix-list line says the same, instead of "Nothing in the scored checks needs fixing": next to "could not score", that sentence read as a clean result, against S8. Beside a score the old sentence stands. The plan's Task 4 tables and "The summary" section say so.
- `/privacy` lists everything the prompt holds: also whether a failed critical check capped the score, how many checks could be assessed, why no score could be given, and whether the platform was detected.
- `/developers` now names fields its rows had left out: `checks[].page` and `handledByPlatform`, `botView.truncated`, and `detection.ecommerce`, `woocommerce` and `seoPlugin`.
- `describeError` gives each caller its own copy of the "could not be described" result, so no caller can change what the next one gets.
- `lib/agents/spec.test.ts` pins the six agent texts word for word (numbers from `POLICY`, `CHECK_IDS` and `PLACEHOLDER_ORIGIN`), walks every output schema, in both the output and the input conversion, for `additionalProperties: false` on every object (the input conversion tells `z.strictObject` from `z.object`), and ties `DIGEST_SECTIONS` to the keys of `ReportSections`.

## Milestone 5, Task 1 (2026-12-07)

- `lighthouse` 13.7.0 is pinned exactly as a development dependency (the current release on the registry, which needs Node 22.19), so the Node floor in `engines.node` and the README rises from 22.12 to 22.19. It is the only dependency Milestone 5 adds; the launch checks run its CLI with the pre-installed Chromium.
- Vitest's end-of-run diagnostics are off (`experimental: { diagnostics: false }`). The hint printed after every run ("… faster with isolate: false") came from the `import` diagnostic, not from the `isolate` one the configuration had turned off; every test file still keeps its own worker.
- `next.config.ts` sets `htmlLimitedBots` to BotsideBot followed by `HTML_LIMITED_BOTS_PATTERN`, the pattern Botside's own `next-metadata-in-head` fix prints. Why: on a cold server the first dynamic page streamed its `<title>` and description into the body for any user agent not on Next.js's built-in list, so `read.metadata-in-head` warned on Botside's own tool pages for the AI crawlers the fix names, and for Botside's audit of itself, and a serverless host starts cold often (facts K4 and K5). The cost (fact K6): a listed user agent gets every page rendered at request time instead of from the prerender. Googlebot and browsers still get streamed metadata.
- `TRACE` cannot be answered from a `proxy.ts`: Next.js builds a `Request` for the proxy too, and Node's `Request` refuses the method before any code of the app runs (fact K7). No `proxy.ts` is added; the deploy checklist asks for a firewall rule, and the calibration list asks what the host answers.
- Three alias hosts reach existing fixture sites under names with scan budgets of their own: `abuse-lab.example` and `bomb-lab.example` (the behaviors site, for the abuse scans) and `slow-lab.example` (the selftest site, for the slow-page scans). The six-per-site limit counts each name apart, so these scans take nothing from the budgets earlier specs rely on. `fixtures/sites.test.ts` follows every URL a scan can be sent to under each alias as well.
- The hostile site serves `/products.json`: eight products whose titles are spreadsheet formulas (`=`, `+`, `-`, `@`), the hostile markup string, and a tab-led title with a line break; their handles include `=cmd`, `..` and `.`. It is written by a script through `JSON.stringify`, so the control characters are real. An audit of the hostile product page never requests it (the site is not detected as Shopify), so no golden expectation changes.
- `playwright.launch.config.ts` (`pnpm test:launch`) builds and starts the app under `LAUNCH_SITE` (`https://botside.example`) and maps that address to the app's own port. The self-audit needs a build under a public address because the build bakes the site address into every canonical link, robots.txt and the sitemap: under the loopback address of `pnpm test:e2e` the URL policy refuses the app's own pages. It uses the ports and the `.next` folder of `pnpm test:e2e`, so the two never run at once.
- `test/docs.test.ts` holds every document (`README.md`, `SECURITY.md` and the `*.md` files directly under `docs/` except this record) to S8 and L1 to L4: no banned word; no "we", "our", "ours" or lower-case "us"; no e-mail address outside `.example`, no telephone number and not the account name of `LICENSE`; no outside address but `SOURCES` entries, `.example`, loopback and the author's address, and no relative link to a missing file; `[TBD after launch: …]` placeholders, and no percentage or multiplier, only in the case study and the launch kit; and the five counts it knows read from `POLICY` and `FIX_IDS`. The README's API example now uses `https://your-store.example/`.
- `engines.node` in `package.json` is `>=22.19.0 <23`.
- Botside serves blocking metadata (the `<title>` and the meta description in the head, on a cold server too) to BotsideBot and to every AI crawler on its own `htmlLimitedBots` list; every other user agent, browsers and Googlebot included, still gets streamed metadata.
- `AUTHOR.bio` (the About page's clause after "Botside is built by <name>, ") and `OWN_SITE.contentSignal` (the Content-Signal line of Botside's own robots.txt) are the owner's one-line choices, each marked `OWNER REVIEW` in `lib/config.ts`. `RATE.perIpConcurrency` (2) and `POLICY.concurrentScansPerClient` are added for Task 2; nothing reads the three new values yet.

### Calibration list (Milestone 5)

- What the host answers to `TRACE` on a page and on an API route (the framework answers 405 on a page and a bare 500 on a route handler under `next start`).
- Whether a caching host serves a prerendered page with streamed metadata to a user agent on the `htmlLimitedBots` list instead of rendering it for that request, naming `bingbot` explicitly (the pattern spells it `Bingbot`; Next.js matches the list without regard to case when it renders, its build-time route matcher may not), and what rendering for each request costs in function time.
- That the host sends `Strict-Transport-Security`.
- Lighthouse against the deployed address, against the scores of the verification run below.
- The live tool run on its own address, against the self-audit table that `test/launch/self-audit.spec.ts` pins.
- What `x-forwarded-for` holds on the host, and how many server instances share the per-address cap of two scans at once (each instance counts its own).
- The firewall's rule types and limits on the chosen plan, and the names of the settings the deploy checklist uses.
- The host's terms for a site that carries a hire link, before it goes on a free plan.
- Private vulnerability reporting on the repository: that it is offered and turned on.
- `:focus-visible`, the print style sheet and reduced motion in Safari and Firefox (proven in Chromium only).
- The CSV opened in real spreadsheet programs (a cell behind an apostrophe stays text), and the Markdown export in real renderers.
- The open owner choices: the About line (`AUTHOR.bio`), the copyright line of `LICENSE`, `ai-train` in `OWN_SITE.contentSignal`, Organization data on the home page, and the three questions still open from Milestone 4.

## Milestone 5, Task 2 (2026-12-07)

- One client address holds at most 2 of an instance's 4 concurrent scans (`RATE.perIpConcurrency` of `RATE.concurrency`). The cap is checked after the full gate and before any count, and answered as a client rate limit (`rate-limited`, scope `client`) with 5 seconds to wait (`BUSY_RETRY_AFTER_SECONDS`); such a refusal counts nothing. If the address's place goes while its limits are counted, the answer is `busy` when the gate is full and otherwise the client refusal, and in both cases its scans count.
- The gate's key is the limiter's hash, `sha256Hex('ip:' + caller.ip)`, kept in memory only while the key holds a place; clients without a forwarded address share the `unknown` key and its two places.
- `clip` folds every run of white space and C0, DEL and C1 control characters (Unicode `Cc`) into one space before it trims and cuts. Bidirectional-control characters are left as they are. The gzip bomb's `botView.excerpt`, 7,999 NUL characters and an ellipsis before, is now `''`, and no report page, scanned summary or detail, or untrusted tool-result string carries a control character.
- The log scrub (`describeError`), in order: ANSI escape sequences removed; URL credentials, then the query and fragment, removed; double-quoted excerpts become `"…"` (with an odd count of quotes, from the first to the end); backtick-quoted ones `` `…` ``; quoted tokens after `token` or `identifier` become `'…'`; IPv4, bracketed IPv6 and bare IPv6 addresses become `<ip>`; then `clip` (200 characters; the name: escapes removed, then `clip` at 60).
- The API's 429 detail for the per-address cap is `Too many audits from your address.`, the sentence the route already had. The plan's "Too many scans from your address." for that detail was a plan error: the report page and `audit_site` keep their own sentence.
- The 413 sentence reads `The request body is larger than <n> KB.` for a limit of whole kilobytes, else `<n> bytes`.
- `list_checks` works out each fix's platforms once per process and returns a fresh array on each call.

## Milestone 5, Task 3 (2026-12-07)

- With no score, the report's empty fix list, the client e-mail and the fallback summary each say that the scored checks that could be completed found nothing to fix, and point to the checks that could not be assessed; none of them reads as a clean result. The summary's prompt is unchanged.
- The e-mail's "could not be assessed" count is the number of checks in the report's own "Could not be assessed" section (`reportSections(report).notAssessed`), so Google and platform-handled checks are not counted; at 0 the first sentence stands alone.
- The bot panel says `1 word`; every other count reads as before.
- The product data summary at the limit says `Botside read {rows} of the first {CATALOG.maxProducts} products…` when a product was left out; a handle of `.` or `..` gives no row and no request, and still counts toward the limit.
- `/tools`, `/checks/agents.ucp-profile` and `/checks/agents.markdown-negotiation` were lifted over the thin-text threshold, to 165, 172 and 168 words; `/methodology` says the Markdown request is skipped when the page ended on another site whose robots.txt was not read.
- `AUTHOR.bio` and `OWN_SITE.contentSignal` in `lib/config.ts` are one line each, so the owner changes either by replacing one string.

## Milestone 5, Task 4 (2026-12-07)

- Long citations wrap between their sources (`app/globals.css`), so no page overflows at 390 pixels.
- The accessibility sweep covers 33 pages, the 404, five states of a live report and the 15 sample versions; the contrast rule is asserted to have run on two pages, and in print on three.
- Focus is proven with real Tab presses on five pages: every stop matches `:focus-visible` with an outline of at least 2 pixels and lies in the viewport, and the first stop is the skip link.
- With reduced motion nothing moves on `/`, on a sample or during a live scan; a printed live report hides the chrome, opens its disclosures and prints every fix's snippet for the chosen platform.
- The header sweep reads 66 answers of every kind of route, and three cross-origin requests; it scans nothing.

## Milestone 5, Task 5 (2026-12-07)

- Each abuse case ends as fact K8 measured, and `test/e2e/abuse.spec.ts` pins it: a redirect to a private address ends as `blocked-url` with no score; a redirect loop as `too-many-redirects`; the gzip bomb is read to exactly the HTML limit, with no NUL in the report or its page; a body that never ends times out inside the scan's budget; an oversize page is cut and marked truncated; a PNG is `bad-content-type`.
- The URL policy's table is proven on three surfaces: every address through the API, three of them through `audit_site` and the report page.
- `TRACE` to an API route keeps the framework's 500 with the body `Internal Server Error`, the security headers and `noindex`, and leaks nothing; a page answers 405. No `proxy.ts` can change it (fact K7), so the deploy checklist adds a firewall rule that denies the method.

## Milestone 5, Task 6 (2026-12-07)

- The hostile report is inert on seven surfaces: the report page on every platform, the snippets, the Markdown export, the client e-mail, the product data table and CSV, the tool output and the summary.
- `POST /api/audit` returns a page's text as it came, after `clip`: it is only ever a JSON string value in an `application/json` answer with `nosniff` and no CORS header. A consumer that puts it into HTML must escape it, as Botside's own pages do.
- `test/e2e/zz-app-log.spec.ts` reads the app's log of the whole run: no address of the documentation ranges, no page text and no control character. The only error stack it allows is the known `TypeError: 'TRACE' HTTP method is unsupported` of Task 5, and Botside itself writes no line in a healthy run.

## Milestone 5, Task 7 (2026-12-07)

- The self-audit runs the engine as a library over all 30 indexable pages of a build served under `https://botside.example`, and through the app's own API for the landing page; the app's report pages, its API and a request with its own user agent answer `self-scan`. It pins one row of expected statuses per page, with `google.organization` `warn` on `/` as the only exception (decision 4).
- The self-audit runs in CI, after the end-to-end tests (`pnpm test:launch self-audit`). Lighthouse is a local release check and not a CI gate, because a performance score depends on the machine.
- Lighthouse's retry rule: performance alone may be measured up to three times a page, the best run counting; accessibility, best practices and SEO must reach 95 in every run.

## Milestone 5, Task 8 (2026-12-07)

- Vulnerabilities are reported through GitHub's private vulnerability reporting, or where it is not offered through the contact page of https://daveloper.space; `SECURITY.md` publishes no e-mail address and promises no response time and no bounty.
- `SECURITY.md`'s "Known limits" admits what Botside does not defend against: best-effort counters and a per-instance cap, the shared `unknown` address, the framework's 500 on `TRACE`, `X-Powered-By`, inline scripts and styles in the Content-Security-Policy, and a report open to anyone with its address while it is kept.
- The firewall's rate limit is the owner's choice: the deploy checklist's 60 requests a minute per address on `/api/` and `/report` is a starting suggestion that nothing has measured, and the app's own limits hold without it. A second rule denies `TRACE` on every path.
- Calibration is a runbook (`docs/calibration.md`): it names no site, and nothing in it has been run, because it needs a deployment and the network.

## Milestone 5, Task 9 (2026-12-07)

- The case study and the launch kit are drafts in the author's voice. The launch copy says that Daev designed Botside and built it with AI coding agents under his direction, and reviewed every change; it claims no sole authorship.
- The case study's four stories of what the tests caught each name their heading in this record; the "Milestone 5, Task 2" story is the gzip bomb.
- Numbers that need a launch are placeholders of the form `[TBD after launch: …]`, five of them, in the case study's "After launch"; nothing else in either document is a placeholder.
- The outreach e-mail is the report's own client e-mail with three sentences added: who writes, the offer with the hire link, and that no second e-mail follows without a reply.

## Milestone 5, Task 10 (2026-12-07)

- The README follows the outline of "The documents" and takes its test counts and Lighthouse scores from the verification section below only; `test/readme.test.ts` compares the two.
- Three screenshots of the fictional sample store are committed under `docs/screenshots/` (`pnpm screenshots:readme`, a viewport of 1280 by 960 at scale factor 1); every other screenshot stays outside the repository.
- The comment above `buildBotView`'s `truncated` now says that `clip` also folds control characters.

## Milestone 5, fix wave (2026-12-07)

- `next.config.ts` sets `poweredByHeader: false`, so no answer sends `X-Powered-By: Next.js`; `test/e2e/headers.spec.ts` checks its absence on every answer of the sweep, and `SECURITY.md`'s "Known limits" no longer lists it. The Task 8 line above records the list as it was then.
- The header sweep reads 67 answers, not the 66 recorded under Task 4: that count added its own list wrongly (30 + 15 + 2 + 1 + 1 + 5 + 2 + 5 + 1 + 5 is 67). The spec now asserts the exact number.
- The log scrub masks a bare IPv6 address of up to nine colon-separated groups, so a full address followed by its port, and drops URL credentials up to the last `@` of the authority, so a password that holds `@` leaves nothing behind.
- The README's route table names `POST /api/catalog`, which samples a store through the fetcher, apart from `GET /api/export` and `GET /api/catalog`, which never fetch; `test/readme.test.ts` checks that every method an API route exports as a function of its own has a row.
- The end-to-end specs are stricter: the print check expects every part it hides to exist and exactly one version per fix, the print contrast check expects the rule to find text, and `abuse.spec.ts` runs serially, takes its refusal codes from its own table and compares `TRACE`'s Content-Security-Policy with the one `next.config.ts` exports.

## Milestone 5, verification (2026-12-07)

The final run of Milestone 5, at 4df5a23, the last commit of the fix wave that changes code (40c1398, which records these lines, changes documents only), on an otherwise idle shared Linux machine with 4 CPUs, Node 22.23.5, pnpm 10.28.0, Next.js 16.5.0, Playwright 1.63.0 and Vitest 5.1.2. These lines are the only source of the README's numbers.

- Unit and integration tests (`pnpm test`): 4,149 passed and 1 skipped, in 163 files, in about 32 seconds. The skipped test checks what happens when no PHP binary exists, so it runs only where PHP is not installed; this machine has PHP 8.3, so every PHP snippet ran.
- End-to-end tests (`pnpm test:e2e --trace off`): 120 passed, in 2.7 minutes, `zz-app-log.spec.ts` last. The app's log holds no `unstable value` line and no `blocking` line; its only error lines are the two expected `TypeError: 'TRACE' HTTP method is unsupported` stacks of Task 5.
- Launch checks (`pnpm test:launch`): 5 passed (two Lighthouse tests and three self-audit tests), in 38 seconds.
- Lighthouse 13.7.0, mobile form factor with simulated throttling (its defaults), against a local production build under `next start`, one run each: `/` performance 100, accessibility 100, best practices 100, SEO 100; `/report/sample/shopify-store` performance 99, accessibility 100, best practices 100, SEO 100. The first run of Task 10, at d08ccfb, read 99 for `/` and 100 for the sample report: a performance score moves by a point between runs on one machine.
- The self-audit, in one line: all 30 indexable pages score 100, assessable and not capped (13 of 13 checks on `/`, 12 of 12 elsewhere), platform `nextjs`, five fetches each, all 200; pass for `reach.fetch`, `reach.robots-ai`, `reach.indexability`, `reach.sitemap`, `reach.redirects-canonical`, `read.raw-text`, `read.metadata-in-head` and `read.semantic-html`; info for `reach.content-signals`, `google.jsonld-valid`, `agents.discovery-files` and `agents.markdown-negotiation`; na for `read.key-facts`, `read.reviews-visible`, `google.product-listing`, `google.product-recommended` and `agents.ucp-profile`; `google.organization` na everywhere but `warn` on `/`.
- `pnpm lint`, `pnpm typecheck`, `pnpm exec prettier --check .` and `pnpm build` (with no fixture server running) pass without warnings.
