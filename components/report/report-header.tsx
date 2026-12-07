import type { ReactElement, ReactNode } from 'react';
import { Disclosure } from '@/components/ui/disclosure';
import { PlatformTabs } from '@/components/ui/platform-tabs';
import { CONFIDENCE_LABELS } from '@/lib/report/labels';
import type { ReportView } from '@/lib/report/view-types';

/**
 * The specimen label of a report: a ruled definition list with mono field names (page,
 * platform, scan, coverage), then the tabs that switch the platform the fixes are shown for.
 */
export function ReportHeader(props: { view: ReportView }): ReactElement {
  const { view } = props;
  const { platform } = view;
  const noPlatform =
    platform.detected === 'html' &&
    platform.confidence === CONFIDENCE_LABELS.low;
  return (
    <header data-ui="report-header" className="grid gap-5">
      <dl className="border-y-[1.5px] border-ink">
        <Field name="Page">
          <ScannedLink url={view.url} href={view.href} />
        </Field>
        <Field name="Platform">
          <p>
            {platform.detectedName}, {platform.confidence}
          </p>
          {noPlatform ? (
            <p className="text-ink-2">
              No platform detected: showing plain HTML fixes.
            </p>
          ) : null}
          {platform.overridden ? (
            <p className="text-ink-2">
              Showing fixes for {platform.shownName}.
            </p>
          ) : null}
          {platform.signals.length === 0 ? null : (
            <Disclosure summary="Detection signals">
              <ul className="grid gap-1 text-sm">
                {platform.signals.map((signal, index) => (
                  <li key={index} className="[overflow-wrap:anywhere]">
                    {signal}
                  </li>
                ))}
              </ul>
            </Disclosure>
          )}
        </Field>
        <Field name="Scanned">
          <p>
            {view.scannedAt}
            {view.region === null ? null : `, from ${view.region}`}
          </p>
          <p className="text-sm text-ink-2">
            Prices and availability can differ by market.
          </p>
        </Field>
        <Field name="Checks assessed">
          <p className="tabular-nums">
            {view.score.assessed} of {view.score.total}
          </p>
        </Field>
        {view.samplePage === null ? null : (
          <Field name="Sampled page">
            <p className="text-sm text-ink-2">
              Product checks ran on a sampled product page:
            </p>
            <ScannedLink
              url={view.samplePage.url}
              href={view.samplePage.href}
            />
          </Field>
        )}
      </dl>
      <PlatformTabs tabs={view.tabs} label="Show fixes for" />
    </header>
  );
}

function Field(props: { name: string; children: ReactNode }): ReactElement {
  return (
    <div className="grid gap-x-6 gap-y-1 border-b border-rule py-3 last:border-b-0 md:grid-cols-[11rem_1fr]">
      <dt className="label-mono pt-1 text-ink-2">{props.name}</dt>
      <dd className="min-w-0">{props.children}</dd>
    </div>
  );
}

// A scanned address: a link only when the engine accepted it as a public address.
function ScannedLink(props: {
  url: string;
  href: string | null;
}): ReactElement {
  const className = 'font-mono text-[0.9375rem] [overflow-wrap:anywhere]';
  return props.href === null ? (
    <span className={className}>{props.url}</span>
  ) : (
    <a href={props.href} rel="nofollow noopener" className={className}>
      {props.url}
    </a>
  );
}
