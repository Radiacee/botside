import type { ReactElement } from 'react';
import type { CheckView } from '@/lib/report/view-types';
import { CheckCard } from './check-card';

/** Informational items whose evidence is early or negative: shown, never scored. */
export function OptionalList(props: {
  checks: CheckView[];
}): ReactElement | null {
  if (props.checks.length === 0) return null;
  return (
    <div data-ui="optional">
      <p className="measure mb-2 text-ink-2">
        Nothing in this section counts toward the score. The evidence for each
        item is early or negative, and its stamp says which.
      </p>
      {props.checks.map((check) => (
        <CheckCard key={check.id} check={check} />
      ))}
    </div>
  );
}
