import Link from 'next/link';
import type { ReactElement } from 'react';
import { Stamp } from '@/components/ui/stamp';
import { PAGES } from '@/lib/pages';
import { EVIDENCE_MEANINGS } from '@/lib/report/labels';
import type { EvidenceLevel } from '@/lib/types';
import { MarketingSection } from './section';

const LEVELS: readonly EvidenceLevel[] = [
  'required',
  'strong',
  'emerging',
  'unproven',
];

/** The four evidence stamps, what each means and what it does to the score. */
export function EvidencePolicy(): ReactElement {
  return (
    <MarketingSection
      id="stamps"
      title="What the stamps mean"
      intro={
        <p>
          <Link href={PAGES.methodology.path}>How the score is calculated</Link>
        </p>
      }
    >
      <dl className="grid border-b border-rule">
        {LEVELS.map((level) => (
          <div
            key={level}
            className="grid gap-x-8 gap-y-3 border-t border-rule py-5 md:grid-cols-[9rem_minmax(0,1fr)_11rem] md:items-baseline"
          >
            <dt>
              <Stamp level={level} />
            </dt>
            <dd className="measure">{EVIDENCE_MEANINGS[level].meaning}</dd>
            <dd className="label-mono text-ink-2 md:text-right">
              {EVIDENCE_MEANINGS[level].scoreEffect}
            </dd>
          </div>
        ))}
      </dl>
    </MarketingSection>
  );
}
