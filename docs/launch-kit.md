# Launch kit

Drafts, in my own words, for the week Botside goes live. Each piece says where it goes and how long it may be, then gives the text to paste. Every sentence in them is one the report or the code backs; where a text would need a number that only the live site can give, it does without the number. Read [Before you post](#before-you-post) first.

## LinkedIn post

Where: my LinkedIn profile, as a post. Length: 120 to 180 words.

```text
AI crawlers fetch the HTML of a page and do not run JavaScript. Vercel describes this in its write-up "The rise of the AI crawler". So when a store draws its prices, reviews or product text with a script, those crawlers receive a page without them.

I designed Botside, and built it with AI coding agents under my direction, to show what they do receive. Paste the address of a page, and Botside fetches it the way such a crawler does, shows you what arrived, and runs its checks on it.

A score alone does not tell you what to change. For each problem, the report gives the fix for your platform: Shopify, WordPress, Webflow, Next.js or plain HTML. Each check also says how strong the evidence behind it is, and the UNPROVEN ones, where studies found no effect, never count toward the score.

It is free, it needs no account, and the code is open source.

Try it on your own store, and tell me where it is wrong:
https://botside.daveloper.space
```

## Shopify Community post

Where: the Shopify Community forum, in a board whose rules allow it (see Before you post). Length: 150 to 250 words. This post offers no paid work.

```text
Hi all. I am Daev, a web developer who works on Shopify themes, and I designed a free tool called Botside, built with AI coding agents under my direction. It fetches a page the way an AI crawler does, without running JavaScript, and shows what that crawler receives.

On a Shopify store it looks at a few things in particular:

- robots.txt. Shopify's default file blocks /policies/, so crawlers that follow robots.txt cannot read your shipping and returns pages. The report says whether your product page links to pages that are blocked, and gives a templates/robots.txt.liquid that keeps every other default rule.
- Product facts in the HTML: whether the name, price, availability and description are in the page text, and not only in structured data.
- Reviews that only appear in the browser, because a review app loads them with JavaScript.
- What Shopify already serves for agents: agents.md, llms.txt and the commerce profile. The report lists those under "Handled for you", so it does not ask you to build them again.

Here is the sample report of a fictional candle shop:
https://botside.daveloper.space/report/sample/shopify-store

Each check says how strong the evidence behind it is, and each fix is Liquid you can paste or steps you can follow.

My question for you: where is the report wrong for your store? If it flags something your theme already handles, or misses something you know is there, I would like to hear about it.
```

## Upwork portfolio entry

Where: my Upwork profile, as a portfolio project. Length: a title of at most 70 characters and a description of 80 to 120 words. Before posting, replace the two addresses in angle brackets.

```text
Title: Botside: a free AI-crawler audit with fix code for each platform
Description: Botside is a free web tool that fetches a page the way an AI crawler does, without running JavaScript, and shows what the crawler receives. It checks whether crawlers are let in, whether the content is in the HTML, Google's rules for product data and the files agents read, rates each check by the strength of its evidence, and gives fix code for Shopify, WordPress, Webflow, Next.js and plain HTML. I designed it and built it with AI coding agents under my direction, writing the plans and reviewing every change. For a client, a report is where a project can start: the fixes it lists are the work I do.
Skills: Next.js, React, TypeScript, Node.js, Tailwind CSS, Shopify, Liquid, WordPress, Webflow, Technical SEO, Vitest, Playwright
Links: https://botside.daveloper.space · <the repository's address> · <the address of docs/case-study.md in the repository>
```

## Outreach e-mail

Where: an e-mail to one business, about its own site. Length: the e-mail Botside writes, plus three sentences.

What I do for each e-mail:

1. Scan one public page of the prospect's site from Botside's landing page.
2. In the report, open "E-mail for your client" and press "Copy the e-mail". The copied text starts with a `Subject:` line; use it as the subject.
3. Paste the rest into the text below where it says so, and send it from my own mail program.

```text
Subject: What AI crawlers receive from [the host, as Botside wrote it]

Hi there,

I am Daev, a web developer who works on Shopify, Webflow, WordPress and Next.js sites: themes and Liquid, CMS builds, storefront fixes and the technical side of search, and I designed Botside.

[Paste the copied e-mail here, from the paragraph that begins "I ran" up to and including the paragraph that begins "These checks cover". Leave out its greeting and its "[Your name]" line.]

Making these fixes is the work I do, and you can hire me for it at https://daveloper.space.

If this is not useful, ignore it: I will not write again.

Daev
```

## Before you post

- [ ] The site is deployed, and https://botside.daveloper.space in these texts is its address. If it lives at another address, change every text.
- [ ] The sample report link opens the Shopify sample.
- [ ] The two addresses in angle brackets in the portfolio entry are filled in.
- [ ] The self-description in the outreach e-mail and the Shopify Community post matches the About line (`AUTHOR.bio` in `lib/config.ts`). If I change one, I change the other.
- [ ] An outreach e-mail goes out soon after its scan. Botside keeps a report for 24 hours; after that, a reader who opens the link is asked to scan again.
- [ ] I have read the rules on self-promotion of LinkedIn, the Shopify Community and Upwork as they stand on the day I post.
- [ ] I have read the rules on unasked e-mail of the country I write to, and of my own, before I send an outreach e-mail.
- [ ] I have read each text once more beside a real report, and struck every sentence the report does not back.
