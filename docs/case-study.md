# Case study: Botside

This is a draft, in my own words, of why I made Botside, how it works, and what making it taught me. I build and fix Shopify, Webflow, WordPress and Next.js sites; you can hire me at https://daveloper.space.

## The problem

The question I wanted to answer well for site owners is a plain one: can AI assistants read my site? The honest answer starts with how those assistants fetch a page. AI crawlers fetch the HTML and do not run JavaScript ([Vercel, "The rise of the AI crawler"](https://vercel.com/blog/the-rise-of-the-ai-crawler)), so a price, a review or a product description that only a script draws is not there for them.

Free scanners for this already exist, among them [Shopify's agentic commerce readiness scanner](https://commerce-readiness.shopify.io/) and [Cloudflare's agent readiness check](https://blog.cloudflare.com/agent-readiness/). They diagnose. The owner still has to find out what to change, in which file, on which platform.

Much of what gets checked is also weakly supported. A controlled study found no measurable effect of schema markup on AI citations ([Ahrefs](https://ahrefs.com/blog/schema-ai-citations/)). Log studies found that most llms.txt files are never requested by AI crawlers ([Ahrefs](https://ahrefs.com/blog/llmstxt-study/), [SE Ranking](https://seranking.com/blog/llms-txt/)). Google says that its AI features need an indexed page that can be shown with a snippet, and no special markup or AI file ([Google Search Central](https://developers.google.com/search/docs/appearance/ai-features)). On the other side, one test found that assistants which fetch a page live did not read a price that existed only in JSON-LD ([searchVIU](https://www.searchviu.com/en/?p=8563)). So the useful questions are simple: are the crawlers let in, and is the content in the HTML they receive?

## What I built

Botside is a free web tool at https://botside.daveloper.space. You paste the address of a page. Botside fetches it the way a crawler that runs no JavaScript does, shows you what arrived, and runs 18 checks in four groups: Reach, Read, Google and Agents. Each check carries an evidence level (REQUIRED, STRONG, EMERGING or UNPROVEN), a scope that says what the level covers, and its sources.

Where a check finds a problem, the report gives the fix: Botside has 14 fixes, written for 5 platforms (Shopify, WordPress, Webflow, Next.js and plain HTML), as code to paste or as exact steps. It knows what a platform already does: a Shopify store serves agents.md, llms.txt and a commerce profile on its own, and the report lists those under "Handled for you" instead of raising them as problems.

A report can be shared by its link, copied or downloaded as Markdown, printed, or turned into a short e-mail for a client. Coding agents can use the same engine through `POST /api/audit` and an MCP endpoint. There are no accounts and no database. The code is open source under the MIT license.

I designed Botside and built it with AI coding agents working under my direction: I wrote the plans, set the rules the code must keep, and reviewed every change before it went in.

## How it works

A scan starts from Botside's form, its API or its MCP endpoint. Botside reads the site's robots.txt, then requests the page as BotsideBot: a plain GET, no cookies, no JavaScript. It asks for the page a second time as Markdown, and reads the sitemap and a few small files: at most 10 fetches, each following at most 5 redirects, and none that robots.txt disallows.

Every fetch goes through one guard. It refuses IP-address hosts, local names, other ports and credentials in the address before any lookup, checks every DNS answer and the address it connects to, checks every redirect hop again, caps the decoded body and bounds the time. Botside also refuses to scan its own report pages and API.

The checks run over what the fetches returned. The score counts only the Reach and Read checks, weighted by how much each matters; an UNPROVEN check never counts, and a failed critical check caps the score. When too little could be read to score fairly, the report shows no score and says why. Google's merchant-listing rules get their own panel, and agent files are reported for information.

The report is kept in a cache for 24 hours. Opening a report address never starts a scan by itself: on a miss, the page offers a button. The pages are rendered on the server and work without JavaScript, apart from the copy and print buttons and the rows of a scan in progress.

## Decisions that shaped it

**Fixes rather than a score.** The alternative was one more scanner with a number at the top. I chose to make the fix the product, because the fix is the work a site owner needs done, and it is the work I do. The score is still there, but the report leads with the fix list.

**An evidence level on every check.** The alternative was to treat every item as a must-fix, as most checklists do. The studies above say some popular items have no measured effect, so each check states its evidence, and UNPROVEN items never touch the score. A report that cries wolf teaches its reader to ignore it.

**A GET never starts a scan on its own.** The alternative was to scan whenever someone opened `/report?url=…`. Link previews in chat apps, crawlers and unfurlers would then have made Botside fetch other people's sites. A report page scans only when the visit is a navigation from Botside's own form or links; any other visit gets the cached report or a button.

**No headless browser.** The alternative was to render each page in a browser. The point of the tool is what a crawler that runs no JavaScript receives, so the raw HTML is the measurement.

**The fetch guard behind an interface.** The alternative was to call the fetch library from each place that needs it. Instead, every fetch goes through one `SafeFetch` interface over `guarded-fetch`, so the URL policy, the DNS checks, the redirects and the limits live in one place, and the tests swap in a fetch that serves fictional fixture sites and never leaves the machine.

**Server-rendered, with client script in three files.** The alternative was a client-side app. The pages are rendered on the server; client JavaScript lives in three files only (the copy button, the print button and the error page), so a report reads and prints without it.

**What reaches a model is kept apart.** The alternative was to hand agents and models the scanned text as it came. A tool result keeps text from a scanned site under a key named `untrusted`, because a page can carry instructions aimed at an agent. The plain-language summary is off unless the deployment turns it on, and its prompt holds the structured check results only: no page text and no address.

## What the tests caught

Each of these is recorded in [the decision record](decisions.md) under the heading named.

**Parsers that slowed down with nesting depth** (under "Task 5: HTML and JSON-LD parsers" and "Task 5 fix round 1"). Hostile pages made of deeply nested tags took seconds to parse: 200 KB of nested `<div>` took 11.5 s in one parser, and 2 MB took 13.6 s in the other. I added a guard that measures the parser's work in one pass and cuts a page before it gets expensive. My first guard used a hand-written copy of the tokenizer, and a test page of `<tmp></tmp></xmp>` showed that it disagreed with the real one: 2 MB of it took 31 to 40 s, and the timing I had first recorded was wrong. The guard now drives the parser's own tokenizer, and every hostile nesting page of 2 MB I measured now parses in at most 83 ms.

**A Liquid tag that ate a line break** (under "Milestone 2, Tasks 3 to 8"). In the Shopify robots.txt template of the Content-Signal fix, `{%- endif -%}` swallowed the line break after the signal line and ran it into the next robots.txt line. Rendering the template in review showed it. The tag now sits at the start of its line without a left strip, a step tells the merchant to keep it there, and a render test now pins it.

**A reload that would have started a scan** (under "Milestone 3, Task 9"). The first rule for starting a scan held without JavaScript, but with JavaScript on, the reload of a typed report address arrives as a same-origin navigation, because the router replaces the state of the history entry when the page loads. The rule now also needs a `Referer`, and an end-to-end test reloads a typed address with JavaScript on and off and checks that nothing was fetched.

**A gzip bomb that filled a report with NUL characters** (under "Milestone 5, Task 2"). A fixture that sends a compressed stream of zero bytes put 7,999 NUL characters into the report's bot view and into the HTML of the report page. The function that shortens scanned text for display only collapsed white space. It now folds every control character as well, so no text from a scanned site carries one into a report, a tool result or a log line.

## Botside audits itself

Before launch I pointed Botside's own engine at a production build of Botside, all 30 pages that are meant to be indexed. The first sweep found three things: three thin pages, metadata in the wrong place on a cold start, and one warning I chose to keep.

First, `/tools` had 89 words, and the pages for the UCP check and the Markdown check had 139 and 144, under the 150 words at which Botside calls a page thin. I rewrote them so that they say more about what each tool and check does; they now have 165, 172 and 168 words.

Second, and more interesting: on a cold server, the first dynamic page Next.js rendered streamed its `<title>` and meta description into the body instead of the head, for any user agent not on the framework's own list. A warm server did not, so a test against a warm server would have missed it, and on a serverless host a cold start is common. Botside has a check for exactly this, and a fix for it. I took the fix from Botside's own kit: `next.config.ts` now lists BotsideBot and the AI crawlers that the `next-metadata-in-head` fix names, so they get the metadata in the head on a cold start too. The price is that those user agents get each page rendered at request time instead of from the prerender.

Third, the warning I kept. The home page has no Organization data, so `google.organization` warns there. The check is unscored, and Botside is a tool made by one developer, not a business. Adding a block only to turn its own report green is what the tool argues against.

The self-audit now runs as a test, [test/launch/self-audit.spec.ts](../test/launch/self-audit.spec.ts), and pins the status of every check on every page.

## In numbers

| What                                       | Number                                                                             | From                                                                            |
| ------------------------------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Checks                                     | 18 checks in 4 groups                                                              | `lib/ids.ts`                                                                    |
| Evidence levels                            | 4                                                                                  | `lib/types.ts`                                                                  |
| Fixes                                      | 14 fixes                                                                           | `lib/ids.ts`                                                                    |
| Platforms with fix code                    | 5 platforms                                                                        | `lib/ids.ts`                                                                    |
| Snippets for a site with no findings       | 66: 24 of code and 42 of steps                                                     | `lib/fixes/kit.test.ts`                                                         |
| Sources cited                              | 35                                                                                 | `lib/ids.ts`                                                                    |
| Fetches per scan                           | at most 10 fetches                                                                 | `lib/config.ts`                                                                 |
| Redirects per fetch                        | at most 5 redirects                                                                | `lib/config.ts`                                                                 |
| How long a report is kept                  | for 24 hours                                                                       | `lib/config.ts`                                                                 |
| Unit tests                                 | 4,178 passed and 1 skipped (it runs only where PHP is not installed), in 163 files | `pnpm test`, 2026-12-07                                                         |
| End-to-end tests                           | 120 passed                                                                         | `pnpm test:e2e`, 2026-12-07                                                     |
| Launch checks                              | 5 passed                                                                           | `pnpm test:launch`, 2026-12-07                                                  |
| Self-audit                                 | 30 pages, each scored 100; one warning, `google.organization` on `/`               | [test/launch/self-audit.spec.ts](../test/launch/self-audit.spec.ts), 2026-12-07 |
| Lighthouse, `/`                            | performance 100, accessibility 100, best practices 100, SEO 100                    | [test/launch/lighthouse.spec.ts](../test/launch/lighthouse.spec.ts), 2026-12-07 |
| Lighthouse, `/report/sample/shopify-store` | performance 99, accessibility 100, best practices 100, SEO 100                     | [test/launch/lighthouse.spec.ts](../test/launch/lighthouse.spec.ts), 2026-12-07 |

The Lighthouse runs used Lighthouse 13.7.0 with its defaults (mobile form factor, simulated throttling) against a local production build, on a shared Linux machine with 4 CPUs and Node 22.23.5, one run a page.

## After launch

These numbers need the site to be live. I will fill them in when they exist.

- Reports run: [TBD after launch: reports run in the first month]
- Replies to outreach: [TBD after launch: outreach e-mails sent and replies received]
- Calibration: [TBD after launch: mismatches found against real sites, and how many were fixed]
- Work that started from a report: [TBD after launch: client projects that began with a Botside report]
- What readers said was wrong: [TBD after launch: reports of a wrong verdict, and what changed]

## What comes next

First, calibration: I will run the live tool against real sites of each kind, compare every verdict with what I see by hand, and fix what disagrees. The runbook for it is [the calibration runbook](calibration.md), and the facts to check again are listed in [the decision record](decisions.md).

After that, the spec leaves room for a launch-QA pack on the same engine, for agencies that hand over new builds. Neither is promised; both depend on what the first reports and readers show me.
