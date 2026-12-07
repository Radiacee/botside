import Link from 'next/link';
import type { ReactElement, ReactNode } from 'react';
import { Cite } from '@/components/ui/cite';
import { Disclosure } from '@/components/ui/disclosure';
import { POLICY } from '@/lib/data/policy-facts';
import { PAGES } from '@/lib/pages';
import { MarketingSection } from './section';

const QUESTIONS: { question: string; answer: ReactNode }[] = [
  {
    question:
      'Does Botside tell me whether an AI assistant will recommend my store?',
    answer:
      "No. Nobody outside those companies can measure that. Botside checks what can be verified from outside: whether crawlers are let in, whether your content is in the HTML they receive, and whether your product data meets Google's published rules.",
  },
  {
    question: 'Why did my site get a bot-challenge warning?',
    answer:
      'Botside is an unverified client on a cloud network, so bot protection treats it like any unknown script. Verified AI crawlers may be treated differently. The report says so instead of failing you.',
  },
  {
    question: 'Do I need an llms.txt file?',
    answer: (
      <>
        It is optional. Studies found that most llms.txt files are never fetched
        by AI crawlers, and found no link to AI citations{' '}
        <Cite ids={['ahrefs-llms-study', 'seranking-llms-study']} />. Botside
        reports the file as UNPROVEN and never scores it.
      </>
    ),
  },
  {
    question: 'Does schema markup help with AI answers?',
    answer: (
      <>
        Product structured data is required by Google for merchant listings{' '}
        <Cite ids={['google-merchant-listing']} />. A controlled study found no
        measurable effect of schema markup on AI citations{' '}
        <Cite ids={['ahrefs-schema-study']} />. Botside reports Google
        eligibility in its own panel, outside the score.
      </>
    ),
  },
  {
    question: 'What does Botside fetch from my site?',
    answer: (
      <>
        The page you enter, robots.txt, the sitemap and a few small files: at
        most {POLICY.maxRequests} fetches as BotsideBot, each following at most{' '}
        {POLICY.maxRedirects} redirects, and nothing that robots.txt disallows.
        For a Shopify store, the product data sample adds up to{' '}
        {POLICY.catalogRequests} more fetches, only when a person asks for it.{' '}
        <Link href={PAGES.bot.path}>About BotsideBot</Link>
      </>
    ),
  },
  {
    question: 'Is my report private?',
    answer: `No. A report is kept for ${POLICY.cacheHours} hours, and anyone who has its link can open it. Do not check pages that are not public.`,
  },
  {
    question: 'Which platforms get fix code?',
    answer:
      'Shopify, WordPress with WooCommerce, Webflow, Next.js and plain HTML. Where a platform has no code for a fix, Botside gives the steps.',
  },
  {
    question: 'How is the score calculated?',
    answer: (
      <>
        Only the Reach and Read checks count, by weight. A failed critical check
        caps the score at {POLICY.criticalCap}, and when too little could be
        assessed there is no score at all.{' '}
        <Link href={PAGES.methodology.path}>Methodology</Link>
      </>
    ),
  },
];

/** Eight questions, each a native disclosure, so they open without JavaScript. */
export function Faq(): ReactElement {
  return (
    <MarketingSection id="questions" title="Questions">
      <div>
        {QUESTIONS.map((item) => (
          <Disclosure key={item.question} summary={item.question}>
            <p className="measure text-ink-2">{item.answer}</p>
          </Disclosure>
        ))}
      </div>
    </MarketingSection>
  );
}
