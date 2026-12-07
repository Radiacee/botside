import type { ReactElement } from 'react';
import type { CheckView } from '@/lib/report/view-types';
import { CheckCard } from './check-card';
import { ROLL_TITLES } from './check-roll';

/**
 * The checks that count toward the score and need fixing, most important first.
 * With no score, an empty list is no clean result: it says what it covers, and
 * where the checks that could not be assessed are.
 */
export function FixList(props: {
  checks: CheckView[];
  scored: boolean;
  unassessed: number;
}): ReactElement {
  return (
    <div data-ui="fix-list">
      {props.checks.length > 0 ? (
        props.checks.map((check) => <CheckCard key={check.id} check={check} />)
      ) : props.scored ? (
        <p className="measure">
          Nothing in the checks that count toward the score needs fixing.
        </p>
      ) : (
        <p className="measure">
          With no score, this list covers only the scored checks Botside could
          complete, and none of them needs fixing.
          {props.unassessed > 0
            ? ` The checks it could not complete are listed under "${ROLL_TITLES['not-assessed']}".`
            : null}
        </p>
      )}
    </div>
  );
}
