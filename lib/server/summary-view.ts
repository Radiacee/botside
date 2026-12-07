import type { StoredSummary } from '../cache/summary-cache';
import { explainConfig } from '../explain/config';
import type { Platform } from '../ids';
import { SUMMARY_NOTICES } from '../report/labels';
import type { SummaryNotice, SummaryView } from '../report/view-types';
import type { AuditReport } from '../types';
import type { Runtime } from './runtime';

/*
 * The report page's view of the summary. It imports nothing from lib/explain/ but its
 * configuration (rule A8), so the page cannot reach the code that calls a model.
 */

/**
 * What the report's Summary section shows, by the first rule that fits: nothing when the
 * summary is off; the summary of this very report when one is cached; the notice with the
 * offer; the offer. `usesModel` says whether the deployment names a model. It reads the
 * summary cache only, so it never writes, counts or fetches, and never rejects: a cache that
 * fails reads as no summary.
 */
export async function summaryViewFor(
  runtime: Runtime,
  input: {
    report: AuditReport;
    platform: Platform | null;
    notice: SummaryNotice | null;
    env?: Record<string, string | undefined>;
  },
): Promise<SummaryView> {
  const { report, platform, notice, env = process.env } = input;
  const config = explainConfig(env);
  if (!config.enabled) return { kind: 'none' };
  const summary = await cachedSummary(runtime, report);
  if (summary !== null) {
    return {
      kind: 'summary',
      text: summary.text,
      source: summary.source,
      model: summary.model,
    };
  }
  const usesModel = config.model !== null;
  if (notice !== null) {
    return {
      kind: 'refused',
      message: SUMMARY_NOTICES[notice],
      url: report.url,
      platform,
      usesModel,
    };
  }
  return { kind: 'offer', url: report.url, platform, usesModel };
}

/** The summary cached for this report, or null; a cache that fails reads as none. */
async function cachedSummary(
  runtime: Runtime,
  report: AuditReport,
): Promise<StoredSummary | null> {
  try {
    return await runtime.summaries.get(report);
  } catch {
    return null;
  }
}
