import type { ReactElement } from 'react';
import { DocList, DocSection } from '@/components/docs/doc-section';
import { ButtonLink } from '@/components/ui/button';
import { Cite } from '@/components/ui/cite';
import { PageShell } from '@/components/ui/page-shell';
import { AUTHOR } from '@/lib/config';
import { PAGES } from '@/lib/pages';
import { repoUrl } from '@/lib/site';
import { pageMetadata } from '../_lib/metadata';

export const ensureStatic = 'navigation';

export const metadata = pageMetadata(PAGES.about);

export default function AboutPage(): ReactElement {
  const source = repoUrl();
  return (
    <PageShell
      title={PAGES.about.title}
      width="text"
      lede={<p>{PAGES.about.description}</p>}
    >
      <DocSection id="why" title="Why it exists">
        <p className="measure">
          Free scanners that grade a site for AI crawlers exist, Shopify&apos;s
          own <Cite ids={['shopify-readiness-scanner']} /> and Cloudflare&apos;s{' '}
          <Cite ids={['cloudflare-agent-readiness']} /> among them. They end
          with a score. Botside starts where they stop: it gives the fix for
          your platform, and it labels every check with how much evidence stands
          behind it.
        </p>
      </DocSection>

      {/* OWNER REVIEW: this paragraph describes the author. Confirm or replace it before launch. */}
      <DocSection id="who" title="Who builds it">
        <p className="measure">
          Botside is built by {AUTHOR.name}, a web developer who works on
          Shopify, Webflow, WordPress and Next.js sites: themes and Liquid, CMS
          builds, storefront fixes and the technical side of search.
        </p>
        <p>
          <ButtonLink href={AUTHOR.hireUrl}>Hire the author</ButtonLink>
        </p>
      </DocSection>

      <DocSection id="how" title="How it is built">
        <DocList
          items={[
            'Next.js with React Server Components, TypeScript and Tailwind CSS.',
            'No database, no accounts, no cookies, no analytics.',
            'Every fix snippet is parsed in tests, and the Liquid and TypeScript ones are also run.',
            'The fetcher refuses private addresses, checks every redirect again and obeys robots.txt.',
            <>
              Open source under the MIT licence.
              {source === null ? null : (
                <>
                  {' '}
                  <a href={source} rel="noopener">
                    Read the source
                  </a>
                </>
              )}
            </>,
          ]}
        />
      </DocSection>

      <DocSection id="not" title="What it is not">
        <p className="measure">
          Botside does not track what assistants say about a brand, does not
          render JavaScript and does not promise results. It reports what can be
          verified from outside.
        </p>
      </DocSection>
    </PageShell>
  );
}
