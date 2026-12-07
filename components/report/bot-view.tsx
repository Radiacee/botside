import type { ReactElement } from 'react';
import { BotPanel } from '@/components/ui/bot-panel';
import { FactChip } from '@/components/ui/fact-chip';
import { POLICY } from '@/lib/data/policy-facts';
import type { ReportView } from '@/lib/report/view-types';

/** What a crawler that runs no JavaScript reads from the page: the text, its size and the key facts. */
export function BotViewPanel(props: { view: ReportView }): ReactElement {
  const { host, botView } = props.view;
  return (
    <div data-ui="bot-view" className="grid gap-3">
      <BotPanel
        label="Page text as the bot received it"
        title={host}
        meta={[
          `${botView.wordCount} ${botView.wordCount === 1 ? 'word' : 'words'}`,
          botView.size,
        ]}
      >
        {botView.excerpt === '' ? (
          <p data-part="empty" className="text-bot-dim">
            Botside could not read any text from this page.
          </p>
        ) : (
          <pre
            data-part="excerpt"
            className="bot-text whitespace-pre-wrap [overflow-wrap:anywhere]"
          >
            {botView.excerpt}
          </pre>
        )}
        {botView.truncated && botView.excerpt !== '' ? (
          <p data-part="truncated" className="mt-3 text-bot-dim">
            Excerpt cut at {POLICY.botViewChars} characters.
          </p>
        ) : null}
      </BotPanel>
      {botView.facts.length === 0 ? null : (
        <ul data-part="facts" className="flex flex-wrap gap-2">
          {botView.facts.map((fact) => (
            <li key={fact.label}>
              <FactChip
                label={fact.label}
                state={fact.state}
                stateLabel={fact.stateLabel}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
