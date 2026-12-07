import Link from 'next/link';
import type { ReactElement } from 'react';
import { sourceViews } from '@/app/_data/checks';
import { CheckTable } from '@/components/docs/check-table';
import { DocList, DocSection } from '@/components/docs/doc-section';
import { EvidenceTable } from '@/components/docs/evidence-table';
import { Cite } from '@/components/ui/cite';
import { PageShell } from '@/components/ui/page-shell';
import { SourceList } from '@/components/ui/source-list';
import { POLICY } from '@/lib/data/policy-facts';
import { SOURCE_IDS } from '@/lib/ids';
import { PAGES } from '@/lib/pages';
import { pageMetadata } from '../_lib/metadata';

export const ensureStatic = 'navigation';

export const metadata = pageMetadata(PAGES.methodology);

const { weights } = POLICY;

const LIMITS: readonly string[] = [
  'Botside is an unverified client on a cloud network. Bot protection can treat verified AI crawlers differently.',
  'It does not run JavaScript. That is the point, and it means Botside cannot tell you what a browser shows.',
  'It reads one page and, on a store, one sampled product page (it fetches a second one when the first is noindex). Other pages can differ.',
  'It scans at one moment, from one region. Prices, availability and redirects can differ by market and by day.',
  'It cannot measure whether an assistant cites or recommends a site.',
];

export default function MethodologyPage(): ReactElement {
  return (
    <PageShell
      title={PAGES.methodology.title}
      width="report"
      lede={<p className="measure">{PAGES.methodology.description}</p>}
    >
      <DocSection id="what" title="What Botside does">
        <p className="measure">
          Botside first reads the site&apos;s robots.txt, then requests your
          page as BotsideBot: a plain GET, no cookies, no JavaScript. AI
          crawlers fetch HTML and do not run JavaScript{' '}
          <Cite ids={['vercel-ai-crawler']} />, so what Botside receives is
          close to what they receive. It also asks for the page a second time as
          Markdown, unless the page ended on another site whose robots.txt it
          has not read, and reads the sitemap and a few small files: at most{' '}
          {POLICY.maxRequests} fetches, each following at most{' '}
          {POLICY.maxRedirects} redirects, and none that robots.txt disallows.
        </p>
        <p>
          <Link href={PAGES.bot.path}>More about BotsideBot</Link>
        </p>
      </DocSection>

      <DocSection id="evidence" title="Evidence levels">
        <EvidenceTable />
        <p className="measure">
          Every check names its scope, and every claim on this site links its
          source.
        </p>
      </DocSection>

      <DocSection id="checks" title="The checks">
        <CheckTable />
      </DocSection>

      <DocSection id="score" title="The score">
        <p className="measure">
          The score counts Reach and Read checks only. Each check has a weight:
          critical {weights.critical}, high {weights.high}, medium{' '}
          {weights.medium}, low {weights.low}. A pass counts in full, a warning
          for half, a fail for nothing; the score is the weighted share out of
          100. A failed critical check caps the score at {POLICY.criticalCap}.
          Checks that are informational, not applicable or unknown are left out.
        </p>
        <p className="measure">
          Botside shows no score when less than {POLICY.coverageFloorPercent}%
          of the applicable weight could be assessed, or when the page&apos;s
          text could not be read. A number would mislead.
        </p>
      </DocSection>

      <DocSection id="outside" title="What is not in the score">
        <p className="measure">
          Google&apos;s merchant-listing rules have their own panel. Google sets
          them for its own results <Cite ids={['google-merchant-listing']} />,
          and a controlled study found no measurable effect of schema markup on
          AI citations <Cite ids={['ahrefs-schema-study']} />.
        </p>
        <p className="measure">
          Agent files and protocols are reported for information. Studies found
          that most llms.txt files are never fetched by AI crawlers{' '}
          <Cite ids={['ahrefs-llms-study']} />{' '}
          <Cite ids={['seranking-llms-study']} />.
        </p>
      </DocSection>

      <DocSection id="limits" title="What the method cannot see">
        <DocList items={LIMITS} />
      </DocSection>

      <DocSection id="sources" title="Sources">
        <SourceList sources={sourceViews(SOURCE_IDS)} label={false} />
      </DocSection>
    </PageShell>
  );
}
