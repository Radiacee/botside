import type { ReactElement } from 'react';
import { SubmitButton } from '@/components/ui/button';
import { CopyButton } from '@/components/ui/copy-button';
import { Disclosure } from '@/components/ui/disclosure';
import { Notice } from '@/components/ui/notice';
import { PrintButton } from '@/components/ui/print-button';
import { PAGES } from '@/lib/pages';
import type { ReportView } from '@/lib/report/view-types';

const BLANK_LINE = '\n\n';

/**
 * What a reader can do with a report: scan again, take the Markdown, send the client an
 * e-mail, print. A sample report can only be printed; printing by button needs JavaScript,
 * so a bar with nothing else is marked `data-print-only` and hidden without it.
 */
export function ReportActions(props: { view: ReportView }): ReactElement {
  const { rescan, rescanWait, markdownHref, email } = props.view.actions;
  const printOnly =
    rescan === null &&
    rescanWait === null &&
    markdownHref === null &&
    email === null;
  return (
    <div
      data-ui="report-actions"
      data-print-only={printOnly ? '' : undefined}
      className="grid gap-4 py-4"
    >
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        {rescan === null ? null : (
          <form method="get" action={PAGES.report.path}>
            <input type="hidden" name="url" value={rescan.url} />
            {rescan.platform === null ? null : (
              <input type="hidden" name="platform" value={rescan.platform} />
            )}
            <input type="hidden" name="rescan" value="1" />
            <SubmitButton variant="secondary">Re-scan</SubmitButton>
          </form>
        )}
        {markdownHref === null ? null : (
          <div
            data-part="markdown"
            className="flex flex-wrap items-center gap-3"
          >
            <span className="label-mono text-ink-2">Markdown</span>
            <CopyButton label="Copy as Markdown" from={markdownHref} />
            <a href={markdownHref}>Download Markdown</a>
          </div>
        )}
        <PrintButton label="Print" />
      </div>
      {rescanWait === null ? null : <Notice>{rescanWait}</Notice>}
      {email === null ? null : (
        <Disclosure summary="E-mail for your client">
          <div className="grid gap-3">
            <p>
              <span className="label-mono mr-2 text-ink-2">Subject</span>
              {email.subject}
            </p>
            <pre
              data-ui="email-body"
              className="border border-rule bg-paper-2 p-4 font-sans whitespace-pre-wrap [overflow-wrap:anywhere]"
            >
              {email.body}
            </pre>
            <CopyButton
              label="Copy the e-mail"
              text={`Subject: ${email.subject}${BLANK_LINE}${email.body}`}
            />
          </div>
        </Disclosure>
      )}
    </div>
  );
}
