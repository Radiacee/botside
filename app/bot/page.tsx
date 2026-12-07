import { cacheLife } from 'next/cache';
import type { ReactElement } from 'react';
import { DocList, DocSection } from '@/components/docs/doc-section';
import { ButtonLink } from '@/components/ui/button';
import { CodeBlock } from '@/components/ui/code-block';
import { PageShell } from '@/components/ui/page-shell';
import { AUTHOR } from '@/lib/config';
import { POLICY } from '@/lib/data/policy-facts';
import { highlight } from '@/lib/highlight';
import { PAGES } from '@/lib/pages';
import type { HighlightedCode } from '@/lib/report/view-types';
import { botUserAgent } from '@/lib/site';
import { pageMetadata } from '../_lib/metadata';

export const ensureStatic = 'navigation';

export const metadata = pageMetadata(PAGES.bot);

const BLOCK_RULE = `User-agent: ${POLICY.botToken}\nDisallow: /\n`;

/** The page's two code blocks, highlighted once: Shiki reads the clock, so it runs in a cache scope (U5). */
async function codeBlocks(): Promise<{
  userAgent: HighlightedCode;
  block: HighlightedCode;
}> {
  'use cache';
  cacheLife('max');
  const userAgent = botUserAgent();
  return {
    userAgent: {
      lang: 'txt',
      code: userAgent,
      html: await highlight(userAgent, 'txt'),
    },
    block: {
      lang: 'txt',
      code: BLOCK_RULE,
      html: await highlight(BLOCK_RULE, 'txt'),
    },
  };
}

const FETCHES: readonly string[] = [
  'robots.txt first. If robots.txt cannot be read (a server error, a timeout, a bot challenge), nothing else is requested.',
  'The page that was entered, then the sitemap and /llms.txt.',
  'On a store also /.well-known/ucp and, when the entered page is not a product page, one product page, or two when the first asks search engines not to index it.',
  "On Shopify also /agents.md and, to find that product page, the start of the store's public product list.",
  'The page once more with the header Accept: text/markdown.',
  `At most ${POLICY.maxRequests} fetches per scan, each following at most ${POLICY.maxRedirects} redirects, ${POLICY.requestTimeoutSeconds} seconds each (redirects included) and ${POLICY.totalBudgetSeconds} seconds in all. Pages are read up to ${POLICY.maxHtmlMegabytes} MB.`,
  `For a Shopify store, when a person asks for the product data sample: up to ${POLICY.catalogRequests} more fetches, each following at most ${POLICY.maxRedirects} redirects.`,
];

const NEVER: readonly string[] = [
  'It does not run JavaScript, send cookies, fill in forms or log in.',
  'It does not load images, style sheets or scripts.',
  "It never requests an address that the site's robots.txt disallows for it, redirect targets on that site included.",
  'It does not pretend to be another crawler.',
  'It does not crawl on its own or follow links beyond the files above.',
];

export default async function BotPage(): Promise<ReactElement> {
  const code = await codeBlocks();
  return (
    <PageShell
      title={PAGES.bot.title}
      width="text"
      lede={
        <p>
          BotsideBot is the crawler behind Botside. It fetches a page only when
          it is asked to: by a person on this site, or by a script or an AI
          agent that calls the API or the MCP endpoint.
        </p>
      }
    >
      <DocSection id="recognise" title="How to recognise it">
        <CodeBlock code={code.userAgent} label="BotsideBot's user agent" />
        <p className="measure">
          Its robots.txt token is <code>{POLICY.botToken}</code>. It has no
          published address range: its requests come from the hosting
          provider&apos;s network.
        </p>
      </DocSection>

      <DocSection id="fetches" title="What it fetches">
        <DocList items={FETCHES} />
      </DocSection>

      <DocSection id="never" title="What it never does">
        <DocList items={NEVER} />
      </DocSection>

      <DocSection id="often" title="How often">
        <p className="measure">
          A finished report is kept for {POLICY.cacheHours} hours, so opening
          the same report again fetches nothing; a fresh scan can be asked for
          once {POLICY.rescanCooldownSeconds} seconds have passed. One site is
          scanned at most {POLICY.scansPerSite} times in each{' '}
          {POLICY.windowMinutes}-minute window. The limits are best effort.
        </p>
      </DocSection>

      <DocSection id="block" title="How to block it">
        <CodeBlock
          code={code.block}
          filename="robots.txt"
          label="robots.txt rule that blocks BotsideBot"
        />
        <p className="measure">
          BotsideBot follows its own group when robots.txt has one, and the *
          group otherwise.
        </p>
      </DocSection>

      <DocSection id="questions" title="Questions">
        <p className="measure">Questions about BotsideBot go to the author.</p>
        <p>
          <ButtonLink href={AUTHOR.hireUrl}>
            Visit the author&apos;s site
          </ButtonLink>
        </p>
      </DocSection>
    </PageShell>
  );
}
