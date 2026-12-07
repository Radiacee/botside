import Link from 'next/link';
import type { ReactElement } from 'react';
import { DocList, DocSection } from '@/components/docs/doc-section';
import { ButtonLink } from '@/components/ui/button';
import { PageShell } from '@/components/ui/page-shell';
import { countText } from '@/lib/audit/facts';
import { AUTHOR } from '@/lib/config';
import { POLICY } from '@/lib/data/policy-facts';
import { PAGES } from '@/lib/pages';
import { pageMetadata } from '../_lib/metadata';

export const ensureStatic = 'navigation';

export const metadata = pageMetadata(PAGES.privacy);

const KEPT: readonly string[] = [
  `The report: the address, the check results, an excerpt of up to ${countText(POLICY.botViewChars, 'character')} of the page's visible text and a summary of each request. No raw HTML is kept.`,
  `A report is kept for ${POLICY.cacheHours} hours. A report that could not be scored is kept for ${POLICY.shortCacheMinutes} minutes.`,
  `A product data sample is kept for ${POLICY.cacheHours} hours, or for ${POLICY.shortCacheMinutes} minutes when the data could not be read.`,
  "Reports are stored under a SHA-256 hash of the address, in the hosting platform's cache, or in the server's memory where there is none.",
];

export default function PrivacyPage(): ReactElement {
  return (
    <PageShell
      title={PAGES.privacy.title}
      width="text"
      lede={
        <p>
          Botside has no accounts, sets no cookies and runs no analytics. This
          page says what it fetches, what it keeps and for how long.
        </p>
      }
    >
      <DocSection id="fetches" title="What Botside fetches">
        <p className="measure">
          When you enter an address, BotsideBot requests that page and a few
          small files, from the same site or where it points: at most{' '}
          {POLICY.maxRequests} fetches for one report, each following at most{' '}
          {POLICY.maxRedirects} redirects. Enter only pages that are public.
        </p>
        <p className="measure">
          A script or an AI agent can send an address through the API or the MCP
          endpoint. The same limits apply, and its report is kept in the same
          way.
        </p>
        <p>
          <Link href={PAGES.developers.path}>The API and the MCP endpoint</Link>
        </p>
        <p>
          <Link href={PAGES.bot.path}>What BotsideBot fetches</Link>
        </p>
      </DocSection>

      <DocSection id="kept" title="What is kept, and for how long">
        <DocList items={KEPT} />
      </DocSection>

      <DocSection id="public" title="Reports are not private">
        <p className="measure">
          Anyone who has a report&apos;s link can open it while it is kept. That
          is what makes a report easy to hand to a client. Do not scan pages
          that should stay confidential.
        </p>
      </DocSection>

      <DocSection id="ip" title="Your IP address">
        <p className="measure">
          Botside uses your IP address only to limit how much one address can
          ask for: scans ({POLICY.scansPerClient} in each {POLICY.windowMinutes}
          -minute window) and, where the summary is on, summaries (
          {POLICY.summariesPerClient} in each window). These limits are best
          effort. It also uses the address to keep one address from running more
          than {POLICY.concurrentScansPerClient} scans at once. It stores a
          SHA-256 hash of the address, never the address itself, as the key of a
          counter per window, and each counter expires {POLICY.windowMinutes}{' '}
          minutes after the last request it counted. The number of scans an
          address has running is kept in memory under the same hash, and only
          while they run. A hash of an IP address is pseudonymous, not
          anonymous: someone who holds the hash could find the address by trying
          every possible one. Botside&apos;s own code writes no IP address to
          its logs. The hosting provider keeps access logs that Botside&apos;s
          code does not control.
        </p>
      </DocSection>

      <DocSection id="summary" title="The optional summary">
        <p className="measure">
          A deployment of Botside can turn on a summary of a report in plain
          language. Where it is on, a report shows a button for it, and nothing
          is sent until somebody presses it or asks for it through the API. When
          the deployment names an AI model, Botside then sends the check results
          to that model through the Vercel AI Gateway: the status of every check
          and whether it was checked on a sampled product page, the scores,
          whether a failed critical check capped the score, how many checks
          could be assessed, why no score could be given when there is none, the
          platform and whether it was detected, the kind of site and page, where
          each product fact was found, which product properties are missing and
          the names of the fixes. It does not send the page&apos;s address or
          any text from the page. When the deployment names no model, Botside
          writes the summary itself and sends nothing. The summary is kept for{' '}
          {POLICY.cacheHours} hours at most, and only the report it was written
          from shows it.
        </p>
      </DocSection>

      <DocSection id="not" title="What Botside does not do">
        <p className="measure">
          No cookies. No analytics or tracking scripts. No requests from your
          browser to other sites: fonts and scripts come from this one. No
          accounts, so there is nothing to delete.
        </p>
      </DocSection>

      <DocSection id="questions" title="Questions">
        <p className="measure">Questions about this page go to the author.</p>
        <p>
          <ButtonLink href={AUTHOR.hireUrl}>
            Visit the author&apos;s site
          </ButtonLink>
        </p>
      </DocSection>
    </PageShell>
  );
}
