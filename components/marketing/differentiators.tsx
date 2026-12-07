import type { ReactElement, ReactNode } from 'react';
import { Cite } from '@/components/ui/cite';
import { MarketingSection } from './section';

const ENTRIES: { title: string; body: ReactNode }[] = [
  {
    title: 'Fix code for your platform',
    body: 'Every check that fails comes with code or exact steps for the platform Botside detects: a Liquid template, a WordPress filter, a Webflow setting, a Next.js file.',
  },
  {
    title: 'Evidence on every line',
    body: 'Each check is stamped REQUIRED, STRONG, EMERGING or UNPROVEN, says what the stamp covers and links its sources. Unproven items never touch the score.',
  },
  {
    title: 'It knows what your platform already does',
    body: (
      <>
        Shopify serves agents.md, llms.txt and a commerce profile on its own{' '}
        <Cite ids={['shopify-agents-md', 'shopify-ucp-profiles']} />. Botside
        lists those under &ldquo;Handled for you&rdquo; instead of raising an
        alarm.
      </>
    ),
  },
  {
    title: 'A report you can hand over',
    body: 'Share the link, copy the report as Markdown, print it, or copy a short e-mail for your client.',
  },
];

/** What sets Botside apart, in four ruled entries. */
export function Differentiators(): ReactElement {
  return (
    <MarketingSection
      id="why-botside"
      title="Fixes, not scores. Evidence, not hype."
    >
      <ul className="grid gap-x-10 md:grid-cols-2">
        {ENTRIES.map((entry) => (
          <li
            key={entry.title}
            className="grid content-start gap-2 border-t border-ink py-5 md:pb-8"
          >
            <h3>{entry.title}</h3>
            <p className="text-ink-2">{entry.body}</p>
          </li>
        ))}
      </ul>
    </MarketingSection>
  );
}
