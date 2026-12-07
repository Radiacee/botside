import type { ReactElement } from 'react';
import { BotPanel } from '@/components/ui/bot-panel';
import { Disclosure } from '@/components/ui/disclosure';
import type { FetchRowView } from '@/lib/report/view-types';
import { FetchRow } from './fetch-row';

/** Every fetch of the scan, in a disclosure that counts the fetches actually sent. */
export function FetchLog(props: { rows: FetchRowView[] }): ReactElement {
  const sent = props.rows.filter(
    (row) => row.state === 'done' || row.state === 'failed',
  ).length;
  return (
    <div data-ui="fetch-log">
      <Disclosure
        summary={`What Botside fetched (${sent} ${sent === 1 ? 'fetch' : 'fetches'})`}
      >
        <BotPanel label="Requests Botside sent" title="Fetch log">
          <ol data-ui="fetch-rows">
            {props.rows.map((row, index) => (
              // A store's sample can take two rows with one id, so the id alone is no key.
              <FetchRow key={`${row.id}-${index}`} row={row} />
            ))}
          </ol>
        </BotPanel>
      </Disclosure>
    </div>
  );
}
