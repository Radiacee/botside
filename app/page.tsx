import type { ReactElement } from 'react';
import { AuthorCta } from '@/components/marketing/author-cta';
import { Differentiators } from '@/components/marketing/differentiators';
import { EvidencePolicy } from '@/components/marketing/evidence-policy';
import { Faq } from '@/components/marketing/faq';
import { Hero } from '@/components/marketing/hero';
import { SampleLinks } from '@/components/marketing/sample-links';
import { PAGES } from '@/lib/pages';
import { heroDemo, sampleTeasers } from './_data/samples';
import { pageMetadata } from './_lib/metadata';

export const ensureStatic = 'navigation';

export const metadata = pageMetadata(PAGES.home);

/**
 * The landing page. The hero and the sample entries come from the samples built over the
 * bundled fixtures (`app/_data/samples.ts`), so the page is static and needs no network.
 */
export default async function Home(): Promise<ReactElement> {
  const [demo, teasers] = await Promise.all([heroDemo(), sampleTeasers()]);
  return (
    <main
      id="main"
      tabIndex={-1}
      data-ui="page"
      data-width="wide"
      className="flex-1 px-5 pt-10 pb-12 outline-none md:px-8 md:pt-14 xl:px-12"
    >
      <div className="mx-auto grid w-full max-w-[72rem] gap-16 md:gap-24">
        <Hero demo={demo} />
        <div>
          <SampleLinks teasers={teasers} />
          <Differentiators />
          <EvidencePolicy />
          <Faq />
          <AuthorCta />
        </div>
      </div>
    </main>
  );
}
