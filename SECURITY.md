# Security

Botside fetches pages that its visitors name, from a server it runs. That makes it a fetcher anyone can point at an address, and most of its security work is about what such a fetcher must refuse. This file says how to report a problem, what Botside defends against, where each rule lives in the code, which test shows it, and what it does not defend against.

## Reporting a vulnerability

- Report a vulnerability through GitHub's private vulnerability reporting on the repository that holds this file. Where the repository does not offer it, use the contact page of the author's site, https://daveloper.space, and ask for a private channel before you send any detail.
- Do not open a public issue or pull request for a vulnerability.
- Send what is needed to see the problem: the address or request you sent, what Botside answered, what you expected, and the commit or the deployed address you tested. A request that can be replayed with `curl` is the most useful form.
- Test against your own deployment or a local build (`pnpm build && pnpm start`) where you can. Do not use a public deployment to scan addresses you are not allowed to reach.
- One maintainer reads reports as time allows. There is no bounty, and no response time is promised.

## Scope

In scope: the code in this repository, as built by `pnpm build` and served by `next start` or by the host it is written for. That covers the fetcher under `lib/fetch/`, the admission of a scan (`lib/server/admission.ts`, `lib/server/audit.ts`), the API routes under `app/api/`, the pages, the MCP endpoint (`app/api/mcp/route.ts`), the exports and the optional summary.

Out of scope:

- A site that Botside scans. Botside reports what it reads; a finding about a scanned site belongs to that site's owner.
- The hosting platform, its firewall and its access logs, which Botside's code does not control.
- Problems in a dependency that Botside uses as documented. Report those to the dependency, and tell Botside's maintainer if Botside should work around them.
- Using up a deployment's scan budget by sending many requests. The limits below exist to make that cheap to survive, not impossible.
- The test fixtures under `fixtures/`, which serve deliberately hostile and broken pages on the loopback address only.

## The fetcher

Every request Botside makes to a scanned site goes through one function, `createSafeFetch` in `lib/fetch/safe-fetch.ts`. Each rule below names the file that holds it and the test that shows it.

- **The URL policy, before any lookup.** `checkUrl` and `normalizeInput` in `lib/fetch/url-policy.ts` accept `http` and `https` only, the default port only, no user name or password in the URL, and a host that is neither an IP address (in any spelling, such as `2130706433` or `0x7f.0.0.1`) nor a single label nor a name ending in `.local`, `.internal` or `.localhost`. A URL longer than `LIMITS.maxUrlLength` in `lib/config.ts` is refused. The fragment and known tracking parameters are removed. `lib/fetch/url-policy.test.ts` holds the table; `test/e2e/abuse.spec.ts` sends every address of it to `POST /api/audit` and checks that each is refused with its code (`blocked-url` or `invalid-url`) at once, and that three of them are refused the same way by the MCP tool `audit_site` and by the report page. Those refusals and their codes are the proof that nothing was requested: a refused address is never looked up, so no local service can see a request for it.
- **DNS answers.** For a host that passes the policy, every A and AAAA answer must be a public unicast address (`isPublicAddress` in `lib/fetch/safe-fetch.ts`, from a c-ares lookup in `lib/fetch/dns-lookup.ts`); IPv6 answers must also lie in 2000::/3, and an IPv4 address wrapped in IPv6 is judged as IPv4. One private answer refuses the host as `blocked-address`. `lib/fetch/safe-fetch.test.ts` and `lib/fetch/dns-lookup.test.ts` show it against fake name servers.
- **The address it connects to.** The request itself is sent through the `guarded-fetch` package, which checks the address of the connection again, so a name that answers a public address to the lookup and a private one at connect time is still refused. That second check is the package's own: Botside maps its refusal to `blocked-address`, and its own tests do not stage such a name.
- **Redirects.** Redirects are followed by hand, at most `LIMITS.maxRedirects`, and every hop passes the URL policy, the self-scan rule, robots.txt and the DNS check again. `lib/fetch/safe-fetch.test.ts` shows redirects to the cloud metadata address, to a loopback address and to a name with a private answer refused; `test/e2e/abuse.spec.ts` shows a redirect to a private address end as `blocked-url` and a redirect loop end as `too-many-redirects`.
- **The body cap and refused encodings.** `readBodyCapped` in `lib/fetch/read-body.ts` reads at most the cap of the decoded body and cancels the rest, so a compressed body is capped after decompression. Requests ask only for gzip and deflate, and a Brotli or zstd answer is aborted before it is decoded. `lib/fetch/read-body.test.ts` and `lib/fetch/safe-fetch.test.ts` show both; `test/e2e/abuse.spec.ts` shows a gzip bomb read up to the page limit and no further, and an oversize page cut at the limit.
- **Time budgets.** Each fetch has its own timeout, which covers the lookup, every redirect and the body (`lib/fetch/safe-fetch.ts`). `withBudget` in `lib/fetch/budget.ts` caps the number of fetches of one scan, and collection (`lib/audit/collect.ts`) holds all of them to one deadline that cuts short any fetch still running. `lib/fetch/budget.test.ts` shows the caps; `test/e2e/abuse.spec.ts` shows a body that never ends given up on inside the budget.
- **Content types.** Only a text type (`text/*`, and JSON and XML types) is read, or a body that declares no type at all; a declared type outside that list ends as `bad-content-type` without reading the body. `lib/fetch/safe-fetch.test.ts` and the "not HTML" case of `test/e2e/abuse.spec.ts` show it.
- **The self-scan rule.** Botside refuses to fetch its own report pages and API on any of its own origins, before a request and again at every redirect hop (`isSelfScan` in `lib/fetch/url-policy.ts`), and refuses to start a scan for a request that carries its own bot's user agent (`resolveTarget` in `lib/server/admission.ts`). `lib/fetch/url-policy.test.ts`, `lib/fetch/safe-fetch.test.ts` and `lib/server/admission.test.ts` show it.
- **robots.txt.** A scan reads robots.txt first and requests nothing it disallows for BotsideBot, redirect hops included; when robots.txt cannot be read at all, it requests nothing else (`lib/audit/gate.ts`, `lib/audit/collect.ts`, shown in `lib/audit/collect.test.ts`).
- **The test switch.** `BOTSIDE_FIXTURE_ORIGINS` maps listed public origins of the test fixtures to ports on `127.0.0.1`, which are then reached without the DNS check (`parseFixtureOrigins` in `lib/fetch/safe-fetch.ts`). It is read only when `VERCEL` is unset (any value of `VERCEL` turns it off), an entry counts only when its public side passes the URL policy and its local side is exactly `http://127.0.0.1:<port>`, and a redirect to that local address is still refused. It is for tests and local development; the deploy checklist says never to set it. `lib/fetch/safe-fetch.test.ts` shows it.
- **One user agent.** Every request carries `botUserAgent()` from `lib/site.ts`, which names BotsideBot and links to the page that describes it, and no cookie or credential. `lib/fetch/safe-fetch.test.ts` shows the header.

A page is read up to 2 MB and any other file up to 512 KB, after decompression.

The product data sample of a Shopify store, which a visitor asks for from its report, makes at most 12 requests within a time budget of its own (`CATALOG` in `lib/config.ts`), through the same fetcher and robots.txt gate, and takes its place through the same `takeSlot` (`lib/server/catalog.ts`).

## Content from scanned sites

- A scanned page is never shown as HTML. Its text reaches a page only as React text, which escapes it; the one use of `dangerouslySetInnerHTML` is the code-block component (`components/ui/code-block.tsx`), which renders code Botside generated, and `test/lint.test.ts` keeps it the only one.
- Botside loads no image, script, style or frame from a scanned site. `test/e2e/headers.spec.ts` shows that its pages load nothing from another origin.
- A cached report holds no raw HTML: an excerpt of the visible text, the results of the checks and a summary of each request.
- Every string taken from a scanned site passes through one cap, `clip` in `lib/audit/wording.ts`, which also folds every control character into a space. The Markdown export escapes text through `mdText` (`lib/fixes/escape.ts`), and the product data CSV puts an apostrophe in front of a cell that would start a spreadsheet formula (`csvCell` in `lib/catalog/csv.ts`).
- In a result of the MCP endpoint, text from a scanned site sits only under keys named `untrusted`, and the tool's description tells an agent to treat it as data (`lib/agents/digest.ts`, `lib/agents/spec.ts`).
- `test/e2e/hostile.spec.ts` scans a fixture page full of markup, script and template strings and spreadsheet formulas, and checks every surface: the report on each platform, its snippets, the Markdown export, the client e-mail, the product data table and its CSV, the tool result, the JSON API and the summary.

## Limits

Scans are limited to 10 per address and 6 per site in each 10-minute window, 4 at once on one server and 2 at once for one address.

A scan makes at most 10 fetches, each following at most 5 redirects, with 8 seconds for each fetch and 25 seconds in all.

- The numbers come from `RATE` and `LIMITS` in `lib/config.ts`, through `POLICY` in `lib/data/policy-facts.ts`; the pages that state them read the same values.
- A finished report is kept for 24 hours and reused: asking again for the same address fetches nothing. From the report page, a fresh scan can be asked for once 60 seconds have passed; the API and the MCP endpoint always answer from the cache. A report that could not be scored is kept for 10 minutes.
- The admission (`takeSlot` in `lib/server/admission.ts`) refuses a full server first, then an address that already runs its share of scans, and only then counts the scan against the address and the site. A request that the URL policy, the self-scan rule, a body limit, a full server or the per-address cap refuses counts against no limit and fetches nothing. `lib/server/admission.test.ts` shows the order; `test/e2e/limits.spec.ts` shows a third scan at once from one address refused without cost.
- The address is read from the first `x-forwarded-for` entry, else `x-real-ip`. The counters are keyed by a SHA-256 hash of it, never by the address itself.
- Request bodies have a limit: the MCP endpoint reads at most 64 KB per request, and the other routes a smaller fixed limit (`MAX_BODY_BYTES` in `app/api/_lib/request.ts`). `test/e2e/limits.spec.ts` shows every POST route refuse a larger body.
- The limits are best effort. On the host Botside is written for, Vercel, the counters live in the host's runtime cache (`runtimeStore` in `lib/cache/report-cache.ts`). On any other host they live in the memory of each server instance and start empty after a restart, and the per-address limit is only as good as the proxy in front: a bare `next start` keeps whatever `x-forwarded-for` a client sends. The deploy checklist (`docs/deploy.md`) adds a firewall rule in front, and the app's own limits hold without it.

## Agents and the summary

- The MCP endpoint (`POST /api/mcp`) and `POST /api/audit` share one admission, `auditForCaller` in `lib/server/audit.ts`, and the report page takes its place through the same `takeSlot` (`lib/server/scan.ts`): one URL policy, one self-scan rule, one cache and one set of limits for all three. An agent cannot ask for a fresh scan of an address whose report is cached.
- The summary is off unless `BOTSIDE_AI_SUMMARY` is `1` (`lib/explain/config.ts`); while it is off, `POST /api/explain` answers 404 before it reads the body. Each address may ask for 5 summaries in each 10-minute window (`lib/server/explain.ts`).
- The model that writes the summary receives check results only: statuses, scores, counts, the platform and the names of fixes, all from closed lists. It receives no text of the scanned page and no address (`lib/explain/facts.ts`, `lib/explain/prompt.ts`, shown in `lib/explain/facts.test.ts` and `lib/explain/prompt.test.ts`). A summary that holds a word of `lib/data/banned-words.ts` is not shown.

## Logs and privacy

- Botside writes a log line only for a failure. One it carried on from is one JSON line with an event name, ids from closed lists, and the error's name and message as `describeError` in `lib/log.ts` gives them; one an API route did not expect is one line that names the method and the route, followed by the same description. Before the message is logged, escape sequences, a URL's credentials, query and fragment, quoted excerpts of parsed text and IP addresses are removed, and the name and the message are each cut to a fixed length. `lib/log.test.ts` holds the cases.
- No code logs a request body, a header value, a field of a report or a client address. `test/e2e/zz-app-log.spec.ts` reads the server log of a whole end-to-end run and checks that it holds none of the run's client addresses, no text of the hostile fixture page and no control character.
- Botside sets no cookie and runs no analytics. It keeps reports, product data samples, summaries and counters, each under a SHA-256 hash: of the scanned address (of its site, for a product data sample) or of the client address, for the counters. The privacy page (`app/privacy/page.tsx`) says what is kept and for how long.

## Response headers

Every route sends `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` and, in a production build, this Content-Security-Policy (`next.config.ts`):

```
default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'
```

- Scripts, styles and fonts come from Botside's own origin only, and images from it or from `data:` addresses; no other site can frame a page, and a form can post only to Botside.
- `'unsafe-inline'` is in `script-src` and `style-src` because the framework's static pages start with inline scripts and styles, and a policy fixed at build time has no per-request nonce to allow them by. What keeps a scanned page's content from running is not the policy but that it is only ever written as text (see "Content from scanned sites").
- `X-Robots-Tag: noindex` is sent on `/report`, `/styleguide` and every path under `/api/`.
- No route sends an `Access-Control-` header or `Set-Cookie`.
- `test/e2e/headers.spec.ts` checks these headers on every kind of route.
- The app does not send `Strict-Transport-Security`; the deploy checklist asks you to check that the host sends it.

## Known limits

- The counters are best effort. Two requests that overlap can both pass, because the store has no atomic increment, and a store that fails lets the scan through (`createRateLimiter` in `lib/http/rate-limit.ts`). The cap on scans at once is kept in each server instance, so a host that runs several instances allows that many times more.
- Clients that reach Botside without a forwarded address all share one address, `unknown`, and its limits.
- `TRACE` to an API route answers the framework's 500, with the plain body `Internal Server Error` and nothing from the request, because the framework builds a request object that refuses the method before any of Botside's code runs; the server log then gets the framework's error and stack. A page answers 405. `test/e2e/abuse.spec.ts` shows that the answer leaks nothing, and the deploy checklist denies the method at the host.
- Pages send `X-Powered-By: Next.js`.
- The Content-Security-Policy allows inline scripts and styles (see "Response headers").
- A report can be opened by anyone who has its address while it is kept. Its address is the scanned page's address, so anyone who can guess that can open it. Scan only public pages.
- The connect-time address check belongs to `guarded-fetch` and is not staged by Botside's own tests (see "The fetcher").
