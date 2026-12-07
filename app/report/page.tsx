import type { Metadata } from 'next';
import { connection } from 'next/server';
import { headers } from 'next/headers';
import type { ReactElement } from 'react';
import { EmptyState } from '@/components/report/empty-state';
import { FreshScan } from '@/components/report/fresh-scan';
import { RefusalPanel } from '@/components/report/refusal-panel';
import { PageShell } from '@/components/ui/page-shell';
import { PAGES } from '@/lib/pages';
import { refusalMessage } from '@/lib/report/labels';
import { readReportParams } from '@/lib/report/params';
import { callerFrom } from '@/lib/server/admission';
import { getRuntime } from '@/lib/server/runtime';
import { decideScan } from '@/lib/server/scan';
import { pageMetadata } from '../_lib/metadata';
import { CachedReport, ScanStream } from './_live';

// A blocking route on purpose: a cached report must arrive as complete HTML, with no
// <Suspense> boundary above it, so that it needs no JavaScript (fact V1).
export const instant = false;
export const maxDuration = 60;
export const metadata: Metadata = pageMetadata({
  ...PAGES.report,
  index: false,
});

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * `/report?url=…`: the empty form, a refusal, the question before a fresh scan, a cached
 * report or a scan as it streams, as `decideScan` rules (see "The report page" in the plan).
 * Every state answers 200: the response has started before the decision is known.
 */
export default async function ReportPage({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<ReactElement> {
  const params = readReportParams(await searchParams);
  const caller = callerFrom(await headers());
  await connection(); // nothing below runs in a prerender or a prefetch (fact V3)
  if (params.url === null) {
    return (
      <PageShell title={PAGES.report.title} width="report">
        <EmptyState />
      </PageShell>
    );
  }
  const decision = await decideScan(getRuntime(), {
    rawUrl: params.url,
    rescan: params.rescan,
    caller,
  });
  switch (decision.kind) {
    case 'refused':
      return (
        <PageShell title={PAGES.report.title} width="report">
          <RefusalPanel
            code={decision.refusal.code}
            message={refusalMessage(decision.refusal)}
            defaultUrl={params.url}
          />
        </PageShell>
      );
    case 'ask':
      return (
        <PageShell title={hostTitle(decision.url)} width="report">
          <FreshScan url={decision.url} platform={params.platform} />
        </PageShell>
      );
    case 'report':
      // Awaited in place: no <Suspense> above a cached report (Review Focus 2).
      return (
        <PageShell title={hostTitle(decision.report.url)} width="report">
          <CachedReport
            report={decision.report}
            params={params}
            rescanWaitSeconds={decision.rescanWaitSeconds}
          />
        </PageShell>
      );
    case 'scanning': {
      const host = hostTitle(decision.audit.url);
      return (
        <PageShell title={host} width="report">
          <ScanStream audit={decision.audit} host={host} params={params} />
        </PageShell>
      );
    }
  }
}

/** The page's h1 for an address: its host, shown as text; the page's title for one without. */
function hostTitle(url: string): string {
  return URL.parse(url)?.host || PAGES.report.title;
}
