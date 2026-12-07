import { unstable_rethrow } from 'next/navigation';
import { Suspense, type ReactElement } from 'react';
import { FetchRow } from '@/components/report/fetch-row';
import { RefusalPanel } from '@/components/report/refusal-panel';
import { Report } from '@/components/report/report';
import { BotPanel } from '@/components/ui/bot-panel';
import { highlight } from '@/lib/highlight';
import { FETCH_IDS, type FetchId } from '@/lib/ids';
import { reportPath } from '@/lib/pages';
import { refusalMessage } from '@/lib/report/labels';
import type { ReportParams } from '@/lib/report/params';
import { buildReportView, fetchRowView, liveTabHref } from '@/lib/report/view';
import type { ReportView } from '@/lib/report/view-types';
import { catalogViewFor } from '@/lib/server/catalog';
import { getRuntime, type LiveAudit } from '@/lib/server/runtime';
import { summaryViewFor } from '@/lib/server/summary-view';
import { siteUrl } from '@/lib/site';
import type { AuditReport, FetchSummary } from '@/lib/types';

/*
 * The asynchronous parts of the report page. Each only waits for its data and wraps a
 * synchronous component. Every one of them renders after the page's `await connection()`,
 * so highlighting (which reads the clock, U5) never runs in a prerender or a prefetch.
 */

/**
 * A finished report. `buildReportView` rejects only for a structurally broken report, after
 * logging `view-failed`; a refusal is then shown in its place, so the page still works
 * without JavaScript. A signal of Next.js itself is passed on.
 */
export async function CachedReport(props: {
  report: AuditReport;
  params: ReportParams;
  rescanWaitSeconds: number | null;
}): Promise<ReactElement> {
  const { report, params, rescanWaitSeconds } = props;
  let view: ReportView;
  try {
    view = await buildReportView(report, {
      mode: 'live',
      platform: params.platform,
      tabHref: liveTabHref(report.url),
      siteUrl: siteUrl(),
      rescanWaitSeconds,
      highlight, // allowed here: the page awaited connection() first (U5)
    });
  } catch (error) {
    unstable_rethrow(error);
    // buildReportView has logged view-failed already.
    return (
      <RefusalPanel
        code="internal"
        message="Botside could not show the report on this address."
        defaultUrl={report.url}
      />
    );
  }
  const catalog = await catalogViewFor(getRuntime(), {
    report,
    shown: view.platform.shown,
    platform: params.platform,
    notice: params.catalogNotice,
    sort: params.sort,
  });
  const summary = await summaryViewFor(getRuntime(), {
    report,
    platform: params.platform,
    notice: params.summaryNotice,
  });
  return <Report view={view} catalog={catalog} summary={summary} />;
}

/**
 * A scan as it runs: one row per fetch, each streamed in its own <Suspense> as its request
 * settles, then the report in a last one. Without JavaScript the streamed parts stay hidden
 * (fact V2), so a <noscript> says so and links to the same address.
 */
export function ScanStream(props: {
  audit: LiveAudit;
  host: string; // the page's h1: the audited URL's host
  params: ReportParams;
}): ReactElement {
  const { audit, host, params } = props;
  return (
    <section data-ui="scan" className="grid gap-8">
      <BotPanel
        motion="scan"
        label="Scan progress"
        title={`BotsideBot is fetching ${host}`}
      >
        <ol data-ui="fetch-rows">
          {FETCH_IDS.map((id) => (
            <Suspense
              key={id}
              fallback={<FetchRow row={fetchRowView(id, 'pending')} />}
            >
              <LiveRow id={id} row={audit.rows[id]} />
            </Suspense>
          ))}
        </ol>
      </BotPanel>
      <noscript>
        <p className="measure">
          This scan streams its progress and needs JavaScript to show it.
          Without JavaScript, open this address again in about half a minute: a
          finished report needs none.{' '}
          <a href={reportPath(audit.url, { platform: params.platform })}>
            Open this address again
          </a>
        </p>
      </noscript>
      <Suspense
        fallback={
          <p data-ui="report-pending" className="measure text-ink-2">
            The report appears here when the last request has finished.
          </p>
        }
      >
        <LiveReport audit={audit} params={params} />
      </Suspense>
    </section>
  );
}

/** One fetch of a running scan, once its request has settled. */
export async function LiveRow(props: {
  id: FetchId;
  row: Promise<FetchSummary | null>;
}): Promise<ReactElement> {
  return <FetchRow row={fetchRowView(props.id, await props.row)} />;
}

/** The report of a running scan once it has finished, or why it could not be completed. */
export async function LiveReport(props: {
  audit: LiveAudit;
  params: ReportParams;
}): Promise<ReactElement> {
  const { result } = await props.audit.outcome;
  if (result.ok) {
    return (
      <CachedReport
        report={result.report}
        params={props.params}
        rescanWaitSeconds={null}
      />
    );
  }
  const { code, message } = result.error;
  return (
    <RefusalPanel
      code={code}
      message={
        code === 'internal' ? refusalMessage({ code: 'internal' }) : message
      }
      defaultUrl={props.audit.url}
    />
  );
}
