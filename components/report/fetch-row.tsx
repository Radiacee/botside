import type { ReactElement } from 'react';
import type { FetchRowView } from '@/lib/report/view-types';

const MARKS: Readonly<Record<FetchRowView['state'], string>> = {
  pending: '…',
  done: '✓',
  failed: '✕',
  skipped: '–',
};

const MARK_CLASSES: Readonly<Record<FetchRowView['state'], string>> = {
  pending: 'text-bot-dim',
  done: 'text-signal',
  failed: 'text-bot-fail',
  skipped: 'text-bot-dim',
};

/** One request Botside sent, or would have sent: what, where, how it went, how long and how big. */
export function FetchRow(props: { row: FetchRowView }): ReactElement {
  const { row } = props;
  return (
    <li
      data-ui="fetch-row"
      data-row={row.id}
      data-state={row.state}
      className="grid grid-cols-[1.25rem_1fr] gap-x-2 border-b border-bot-rule py-2 last:border-b-0"
    >
      <span aria-hidden="true" className={MARK_CLASSES[row.state]}>
        {MARKS[row.state]}
      </span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <span data-part="label" className="text-bot-fg">
            {row.label}
          </span>
          <span data-part="outcome" className="text-bot-fg">
            {row.outcome}
          </span>
        </div>
        {row.url === null ? null : (
          <span
            data-part="url"
            className="block text-bot-dim [overflow-wrap:anywhere]"
          >
            {row.url}
          </span>
        )}
        {row.time === null && row.size === null ? null : (
          <span data-part="numbers" className="block text-bot-dim">
            {[row.time, row.size].filter((part) => part !== null).join(' · ')}
          </span>
        )}
      </div>
    </li>
  );
}
