import type { ReactElement } from 'react';
import type { CheckView } from '@/lib/report/view-types';
import { CheckCard } from './check-card';

/** The checks that count toward the score and need fixing, most important first. */
export function FixList(props: { checks: CheckView[] }): ReactElement {
  return (
    <div data-ui="fix-list">
      {props.checks.length === 0 ? (
        <p className="measure">
          Nothing in the checks that count toward the score needs fixing.
        </p>
      ) : (
        props.checks.map((check) => <CheckCard key={check.id} check={check} />)
      )}
    </div>
  );
}
