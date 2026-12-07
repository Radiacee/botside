import type { ReactElement } from 'react';
import { Disclosure } from '@/components/ui/disclosure';
import type { CheckView } from '@/lib/report/view-types';

/** The title of each roll: its disclosure's summary and its section's hidden h2. */
export const ROLL_TITLES = {
  passed: 'Passed',
  'not-assessed': 'Could not be assessed',
  'not-applicable': 'Not applicable',
} as const;

/** The checks that need nothing, by kind, in a disclosure; what could not be assessed starts open. */
export function CheckRoll(props: {
  kind: 'passed' | 'not-assessed' | 'not-applicable';
  checks: CheckView[];
}): ReactElement | null {
  if (props.checks.length === 0) return null;
  return (
    <div data-ui="check-roll" data-kind={props.kind}>
      <Disclosure
        summary={`${ROLL_TITLES[props.kind]} (${props.checks.length})`}
        open={props.kind === 'not-assessed'}
      >
        <ul className="grid">
          {props.checks.map((check) => (
            <li
              key={check.id}
              data-check={check.id}
              className="grid gap-0.5 border-b border-rule py-2 last:border-b-0"
            >
              <span className="font-bold">{check.title}</span>
              <span className="text-ink-2">{check.summary}</span>
            </li>
          ))}
        </ul>
      </Disclosure>
    </div>
  );
}
