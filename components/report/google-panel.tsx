import type { ReactElement } from 'react';
import type { ReportView } from '@/lib/report/view-types';
import { CheckCard } from './check-card';

const VERDICT_CLASSES: Readonly<
  Record<ReportView['googleVerdict']['state'], string>
> = {
  eligible: 'border-signal-ink text-signal-ink',
  'not-eligible': 'border-fail-ink text-fail-ink',
  'not-assessed': 'border-ink-2 text-ink-2',
  'not-applicable': 'border-ink-2 border-dashed text-ink-2',
};

/** Google merchant-listing eligibility: a verdict, what is missing, and the Google checks. Outside the score. */
export function GooglePanel(props: { view: ReportView }): ReactElement {
  const { googleVerdict: verdict, google } = props.view;
  return (
    <div data-ui="google" className="grid gap-4">
      <p
        data-part="verdict"
        data-state={verdict.state}
        className={`w-fit border-[1.5px] bg-paper px-3 py-1.5 font-bold ${VERDICT_CLASSES[verdict.state]}`}
      >
        {verdict.label}
      </p>
      <p className="label-mono text-ink-2">
        This panel is not part of the score.
      </p>
      {verdict.missingRequired.length === 0 &&
      verdict.missingRecommended.length === 0 ? null : (
        <dl className="grid gap-3 md:grid-cols-2">
          <PropertyList
            title="Required and missing:"
            items={verdict.missingRequired}
          />
          <PropertyList
            title="Recommended and absent:"
            items={verdict.missingRecommended}
          />
        </dl>
      )}
      <div>
        {google.map((check) => (
          <CheckCard key={check.id} check={check} />
        ))}
      </div>
    </div>
  );
}

function PropertyList(props: {
  title: string;
  items: string[];
}): ReactElement | null {
  if (props.items.length === 0) return null;
  return (
    <div className="border-t border-rule pt-2">
      <dt className="label-mono mb-1 text-ink-2">{props.title}</dt>
      {props.items.map((item, index) => (
        <dd key={index} className="[overflow-wrap:anywhere]">
          {item}
        </dd>
      ))}
    </div>
  );
}
