import type { ReactElement } from 'react';
import { BotPanel } from '@/components/ui/bot-panel';
import { Disclosure } from '@/components/ui/disclosure';
import type { FetchRowView } from '@/lib/report/view-types';
import { FetchRow } from './fetch-row';

/** Every request of the scan, in a disclosure that counts the requests actually sent. */
export function FetchLog(props: { rows: FetchRowView[] }): ReactElement {
  const sent = props.rows.filter(
    (row) => row.state === 'done' || row.state === 'failed',
  ).length;
  return (
    <div data-ui="fetch-log">
      <Disclosure
        summary={`What Botside fetched (${sent} ${sent === 1 ? 'request' : 'requests'})`}
      >
        <BotPanel label="Requests Botside sent" title="Fetch log">
          <ol data-ui="fetch-rows">
            {props.rows.map((row) => (
              <FetchRow key={row.id} row={row} />
            ))}
          </ol>
        </BotPanel>
      </Disclosure>
    </div>
  );
}
