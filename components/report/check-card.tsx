import Link from 'next/link';
import type { ReactElement } from 'react';
import { Disclosure } from '@/components/ui/disclosure';
import { SourceList } from '@/components/ui/source-list';
import { Stamp } from '@/components/ui/stamp';
import { StatusPill } from '@/components/ui/status-pill';
import { STATUS_LABELS } from '@/lib/report/labels';
import type { CheckView } from '@/lib/report/view-types';
import { FixCard } from './fix-card';

const DETAIL_STATUS_CLASSES = {
  pass: 'text-signal-ink',
  warn: 'text-warn-ink',
  fail: 'text-fail-ink',
  info: 'text-ink-2',
  na: 'text-ink-2',
  unknown: 'text-ink-2',
} as const;

/**
 * One check: its title, status and evidence, what Botside found, the details and sources in
 * disclosures, then the fixes printed under it and links to the fixes printed above it.
 */
export function CheckCard(props: { check: CheckView }): ReactElement {
  const { check } = props;
  return (
    <article
      data-ui="check"
      data-check={check.id}
      data-status={check.status}
      id={check.anchor}
      className="grid gap-3 border-b border-rule py-6 first:pt-2 last:border-b-0"
    >
      <header className="grid gap-2">
        <h3>{check.title}</h3>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <StatusPill status={check.status} />
          <Stamp level={check.evidence.level} scope={check.evidence.scope} />
        </div>
      </header>
      <p data-part="summary" className="measure">
        {check.summary}
      </p>
      {check.appliesTo === null ? null : (
        <p data-part="applies-to" className="text-sm text-ink-2">
          {check.appliesTo}
        </p>
      )}
      {check.managedNote === null ? null : (
        <p data-part="managed" className="text-sm text-ink-2">
          {check.managedNote}
        </p>
      )}
      <p data-part="weight" className="label-mono text-ink-3">
        {check.weightNote}
      </p>
      <div>
        {check.details.length === 0 ? null : (
          <Disclosure summary="Details">
            <dl className="grid gap-2">
              {check.details.map((detail, index) => (
                <div
                  key={index}
                  className="grid gap-x-4 border-b border-rule pb-2 last:border-b-0 md:grid-cols-[12rem_1fr]"
                >
                  <dt className="text-sm text-ink-2">{detail.label}</dt>
                  <dd className="[overflow-wrap:anywhere]">
                    {detail.value}
                    {detail.status === undefined ? null : (
                      <span
                        data-part="detail-status"
                        data-status={detail.status}
                        className={`label-mono ml-2 border border-current px-1 ${DETAIL_STATUS_CLASSES[detail.status]}`}
                      >
                        {STATUS_LABELS[detail.status]}
                      </span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </Disclosure>
        )}
        <Disclosure summary="Why this is checked, and sources">
          <div className="grid gap-3">
            <SourceList sources={check.sources} />
            <p>
              <Link href={check.docsHref}>How this check works</Link>
            </p>
          </div>
        </Disclosure>
      </div>
      {check.fixes.map((fix) => (
        <FixCard key={fix.id} fix={fix} />
      ))}
      {check.fixRefs.map((ref) => (
        <p key={ref.anchor} data-part="fix-ref">
          Fix: see <a href={`#${ref.anchor}`}>{ref.title}</a> above.
        </p>
      ))}
    </article>
  );
}
