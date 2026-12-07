import Link from 'next/link';
import type { ReactElement } from 'react';
import type { SampleTeaser } from '@/lib/samples/hero';
import { MarketingSection } from './section';

/** The three sample reports, as the entries of a ledger: what each is, and what it found. */
export function SampleLinks(props: { teasers: SampleTeaser[] }): ReactElement {
  return (
    <MarketingSection
      id="samples"
      title="Sample reports"
      intro={
        <p>
          Three fictional sites that ship with Botside, audited by the same
          engine that scans your page.
        </p>
      }
    >
      <ul className="grid border-b border-rule">
        {props.teasers.map((teaser) => {
          const titleId = `sample-${teaser.slug}-title`;
          return (
            <li
              key={teaser.slug}
              data-ui="sample-link"
              className="grid gap-x-8 gap-y-2 border-t border-rule py-5 md:grid-cols-[minmax(0,1fr)_auto] md:items-center"
            >
              <div className="grid gap-1.5">
                <p className="label-mono text-ink-3">
                  {teaser.brand} · {teaser.platformName}
                </p>
                <h3 id={titleId}>{teaser.title}</h3>
                <p className="font-mono text-[0.8125rem] text-ink-2">
                  {teaser.finding}
                </p>
              </div>
              <Link
                href={teaser.href}
                aria-describedby={titleId}
                className="justify-self-start font-semibold whitespace-nowrap"
              >
                Open the report
              </Link>
            </li>
          );
        })}
      </ul>
    </MarketingSection>
  );
}
