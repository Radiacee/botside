import type { ReactElement } from 'react';
import { SubmitButton } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { POLICY } from '@/lib/data/policy-facts';
import type { Platform } from '@/lib/ids';
import { API_PATHS } from '@/lib/pages';
import { SUMMARY_SOURCE_NOTES } from '@/lib/report/labels';
import type { SummaryView } from '@/lib/report/view-types';

/** The report's summary in plain language: the offer, the summary with who wrote it, or why there is none. */
export function SummarySection(props: {
  summary: SummaryView;
}): ReactElement | null {
  const { summary } = props;
  if (summary.kind === 'none') return null;
  return (
    <div data-ui="summary" data-state={summary.kind} className="grid gap-4">
      {summary.kind === 'offer' ? (
        <Offer {...summary} />
      ) : summary.kind === 'refused' ? (
        <>
          <Notice>{summary.message}</Notice>
          <Offer {...summary} />
        </>
      ) : (
        <>
          <p data-part="text" className="measure">
            {summary.text}
          </p>
          <p className="text-sm text-ink-2">
            {SUMMARY_SOURCE_NOTES[summary.source]}
          </p>
          {summary.model === null ? null : (
            <p className="label-mono text-ink-2">Model: {summary.model}</p>
          )}
        </>
      )}
    </div>
  );
}

function Offer(props: {
  url: string;
  platform: Platform | null;
  usesModel: boolean;
}): ReactElement {
  return (
    <>
      <p className="measure">
        {props.usesModel
          ? 'Botside can ask an AI model to put these results into a few plain sentences. The model receives the check results only: no text from this page and not its address.'
          : 'Botside can put these results into a few plain sentences.'}
      </p>
      <form method="post" action={API_PATHS.explain}>
        <input type="hidden" name="url" value={props.url} />
        {props.platform === null ? null : (
          <input type="hidden" name="platform" value={props.platform} />
        )}
        <SubmitButton variant="secondary">Write a summary</SubmitButton>
      </form>
      <p className="text-sm text-ink-2">
        {props.usesModel
          ? `This can take up to ${POLICY.summaryTimeoutSeconds} seconds. The summary is kept with the report.`
          : 'The summary is kept with the report.'}
      </p>
    </>
  );
}
