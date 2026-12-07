# Deploy checklist

This checklist takes Botside from this repository to a public address. Botside is written for Vercel, and the steps name Vercel's features where Botside depends on them. Nothing about Vercel's plans, settings or firewall could be read while this checklist was written, so every step about the host tells you what to check there, not what you will find. Work through the sections in order and tick each item when what it says to see is what you saw. Write `<site>` for the deployed address, such as `https://botside.daveloper.space`.

## Decide first

- [ ] Confirm or replace the About line: `AUTHOR.bio` in `lib/config.ts` (the line below the first `OWNER REVIEW` comment), the clause that follows "Botside is built by Daev, " on the About page. Afterwards the About page reads the way you want it to.
- [ ] Choose Botside's own Content-Signal: `OWN_SITE.contentSignal` in `lib/config.ts` (the line below the second `OWNER REVIEW` comment). Leave `search=yes, ai-input=yes` to say nothing about AI training, or add `, ai-train=yes` or `, ai-train=no`. Afterwards `pnpm test` still passes.
- [ ] Confirm the copyright line of `LICENSE` (its third line): the display name and the account's address. It is the only file that names the account.
- [ ] Decide which model writes the summary, and whether the summary is on in production. It ships off, with `anthropic/claude-opus-5.5` as the default model (`EXPLAIN.defaultModel` in `lib/config.ts`).
- [ ] Decide whether an API or MCP caller may ask for a fresh scan. Today it may not: both answer from the cache while a report is kept.
- [ ] Decide whether "Developers" also goes in the header. Today it is in the footer only.
- [ ] Choose the plan of the host. Botside carries a hire link, so read the host's current terms before it goes on a free plan: the Hobby plan was understood to be for personal, non-commercial use, and that could not be checked. Afterwards you know which plan the project will run on.

## Import the repository

- [ ] Push the branch to deploy to the repository on GitHub, and check that the CI workflow (`.github/workflows/ci.yml`) passes on it.
- [ ] Import the repository as a new project on the host. Check that the host treats it as a Next.js project (on Vercel a framework preset; the setting's name could not be checked), with `pnpm install` as the install command and `pnpm build` as the build command. Afterwards the project's settings show those commands, under whatever names the host gives them.
- [ ] Check that the host builds with Node 22, 22.19 or later and not 23 or later (the `engines` field of `package.json`), and with the pnpm version of its `packageManager` field. Check the first build's log, or the project's settings, for the versions used; if the host shows neither, check its documentation.
- [ ] Check that the plan allows the longest function duration the API routes ask for (`maxDuration` in each route under `app/api/`). Afterwards the build log shows no warning about it.

## Environment variables

Set these in the project's settings before the first build. "Build" means the value is baked into the static pages and needs a new deployment to change; "run" means it is read when a request arrives.

| Name                      | Value                                                                                       | Read at       | Needed              |
| ------------------------- | ------------------------------------------------------------------------------------------- | ------------- | ------------------- |
| `BOTSIDE_SITE_URL`        | The final public address, such as `https://botside.daveloper.space`, with no `/` at the end | build and run | Needed              |
| `BOTSIDE_REPO_URL`        | The `https:` address of the source repository; leave it unset to show no source link        | build and run | Optional            |
| `BOTSIDE_AI_SUMMARY`      | `1` turns the summary on; unset or any other value leaves it off                            | run           | Optional            |
| `BOTSIDE_AI_MODEL`        | A `creator/model` name for the AI Gateway, or `none` to write the summary without a model   | run           | Optional            |
| `AI_GATEWAY_API_KEY`      | A key for the AI Gateway, needed only off Vercel when a model is named                      | run           | Optional            |
| `BOTSIDE_FIXTURE_ORIGINS` | Never set it: it maps test hosts to local ports, and it is ignored when `VERCEL` is set     | never         | Never in production |
| `BOTSIDE_PORT_OFFSET`     | Never set it: it shifts the ports of the end-to-end tests                                   | never         | Never in production |

- [ ] Set `BOTSIDE_SITE_URL` for the production environment. Afterwards the variable list shows it for production builds.
- [ ] Set `BOTSIDE_REPO_URL` if the repository is public. Afterwards, once deployed, the footer and the About page link to it.
- [ ] Leave `BOTSIDE_AI_SUMMARY`, `BOTSIDE_AI_MODEL` and `AI_GATEWAY_API_KEY` unset for the first deployment (see "The summary").
- [ ] Check that `BOTSIDE_FIXTURE_ORIGINS` and `BOTSIDE_PORT_OFFSET` are not set in any environment of the project.
- [ ] Check that the host sets its own system variables (`VERCEL`, `VERCEL_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, `VERCEL_BRANCH_URL`, `VERCEL_REGION`) for the deployment. Botside reads them to know its own addresses (`lib/site.ts`) and where it runs; you do not set them.

## Domain

- [ ] Add the domain. `botside.daveloper.space` is the suggested address. Afterwards the host shows the DNS record to create.
- [ ] Create that record at the DNS provider of `daveloper.space`, and wait until the host shows the domain as valid and its certificate as issued.
- [ ] Set `BOTSIDE_SITE_URL` to the final address, exactly as visitors will type it, and deploy again. The static pages, `robots.txt`, the sitemap and `llms.txt` bake the address in when they are built, so a deployment built before the change keeps the old one. Afterwards `<site>/robots.txt` names `<site>`.
- [ ] If the host also serves the project on its own default address, decide whether that address redirects to `<site>`. Botside refuses to scan its own pages on every address the host tells it about, whichever one a visitor uses.

## Firewall

The app keeps its own limits (`SECURITY.md`, "Limits"), and they hold without a firewall. A rule at the host stops a flood before it reaches a function and costs nothing per request.

- [ ] Read which rule types the host's firewall offers on the chosen plan, and their limits. Afterwards you know whether it can rate-limit by path and deny by method.
- [ ] Add one rate-limit rule for requests whose path starts with `/api/` or is `/report`, counted per client address. The limit is yours to choose: nothing in the code or in a measurement gives one. As an unmeasured starting suggestion, 60 requests a minute from one address leaves room for someone reading several cached reports; adjust it after launch. Afterwards send more requests in one minute than the rule allows, from one address, to the report page of a report that is cached (`<site>/report?url=<page>`, after scanning `<page>` once): a cached report never counts against the app's own limits, so the refusals you see past the rule's limit are the host's.
- [ ] Add one rule that denies the method `TRACE` on every path. The framework cannot answer `TRACE` to an API route except with its own `500` (`SECURITY.md`, "Known limits"). Afterwards `curl -s -o /dev/null -w '%{http_code}' -X TRACE <site>/api/audit` prints the firewall's refusal, not `500`.

## The summary

The summary is off by default, and the report shows no button for it while it is off.

- [ ] Before you turn it on, set a spending limit for the AI Gateway, if the host offers one (where it is set, and what it is called, could not be checked). If none can be set, keep the summary off.
- [ ] Check that the deployment's own token authenticates to the gateway with no key set (on another host, set `AI_GATEWAY_API_KEY`).
- [ ] To turn it on, set `BOTSIDE_AI_SUMMARY` to `1`, and `BOTSIDE_AI_MODEL` if you chose another model, and deploy again. Afterwards a report shows the summary button, and pressing it writes a summary.
- [ ] Read the log after the first summaries: a line with the event `explain-failed` means the model's answer was not used (the call failed, or its text was refused), and the summary was written without it.

## Repository

- [ ] Set `BOTSIDE_REPO_URL` to the repository's `https:` address and deploy again, if you did not set it before the first build.
- [ ] Turn on private vulnerability reporting in the repository's security settings, if GitHub offers it for the repository. Afterwards the repository offers a private way to report, as `SECURITY.md` says. If it is not offered, `SECURITY.md` sends reporters to the contact page of https://daveloper.space.
- [ ] Merge the branch that was deployed into the default branch, and delete the task branches that are merged. Afterwards the default branch is what runs at `<site>`.

## Check the deployment

Send each request and compare the answer. A public page you may scan stands for `<page>`.

- [ ] `curl -s <site>/robots.txt` holds `Sitemap: <site>/sitemap.xml` and `Disallow: /api/`.
- [ ] `curl -s <site>/sitemap.xml` lists every indexable page, all on `<site>`: as many addresses as `indexablePaths()` in `lib/pages.ts` returns, 30 when this checklist was written.
- [ ] `curl -s -X POST <site>/api/audit -H 'content-type: application/json' -d '{"url":"<page>"}'` answers `200` with `"ok":true` and a report of `<page>`.
- [ ] The same request with `<site>/report` as the URL answers `400` with the code `self-scan`.
- [ ] The same request with `http://127.0.0.1/` as the URL answers `400` with the code `blocked-url`.
- [ ] `curl -sI <site>/` shows `content-security-policy` with `default-src 'self'`, `x-content-type-options: nosniff` and `referrer-policy: strict-origin-when-cross-origin`.
- [ ] The same headers show `strict-transport-security`, which the host is expected to send and the app does not. If it is missing, add it at the host.
- [ ] `curl -sI <site>/api/audit` shows `x-robots-tag: noindex`; `curl -sI <site>/methodology` does not.
- [ ] `curl -s -o /dev/null -w '%{http_code}' -X POST <site>/api/explain -H 'content-type: application/json' -d '{"url":"<page>"}'` prints `404` while the summary is off.
- [ ] `curl -s -A 'Twitterbot/1.0' <site>/report/sample/shopify-store` answers a whole page: its `<title>` and `og:image` tag are in the head, and the report is in the body.
- [ ] Open `<site>` in a browser, scan `<page>` through the form, and see the rows of the scan and then the report. Afterwards the browser's console shows no Content-Security-Policy error.
- [ ] Read the deployment's log for the requests above: no line holds a client address, a request body or text of `<page>`.

## After launch

- [ ] Run the calibration runbook (`docs/calibration.md`) against 15 to 20 real sites, and record what it finds in `docs/decisions.md`.
- [ ] Fill in the placeholders of the case study (`docs/case-study.md`) once the numbers they ask for exist.
- [ ] Use the launch kit (`docs/launch-kit.md`) only after the site is live at `<site>` and the address in every text is that address.
- [ ] After 30 days, request a sample page with a link-preview user agent again, as in "Check the deployment", to see that the deployment still finds its files.
