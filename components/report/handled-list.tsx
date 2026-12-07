import type { ReactElement } from 'react';
import type { CheckView } from '@/lib/report/view-types';

/** What the platform takes care of, with its note: nothing to do here. */
export function HandledList(props: {
  checks: CheckView[];
}): ReactElement | null {
  if (props.checks.length === 0) return null;
  return (
    <ul data-ui="handled" className="grid">
      {props.checks.map((check) => (
        <li
          key={check.id}
          data-check={check.id}
          className="grid gap-1 border-b border-rule py-4 first:pt-0 last:border-b-0"
        >
          <h3>{check.title}</h3>
          <p className="measure">{check.summary}</p>
          {check.managedNote === null ? null : (
            <p className="measure text-sm text-ink-2">{check.managedNote}</p>
          )}
        </li>
      ))}
    </ul>
  );
}
