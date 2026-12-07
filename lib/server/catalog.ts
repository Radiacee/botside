import { sampleCatalog } from '../catalog/shopify';
import type { Platform } from '../ids';
import { logFailure } from '../log';
import { catalogCsvPath, reportPath } from '../pages';
import { catalogView } from '../report/catalog-view';
import { CATALOG_NOTICES, refusalMessage } from '../report/labels';
import { asPlatform } from '../report/params';
import type {
  CatalogNotice,
  CatalogSortKey,
  CatalogView,
} from '../report/view-types';
import type { AuditReport, CatalogSample, SafeFetch } from '../types';
import {
  isOwnNavigation,
  ownOrigins,
  resolveTarget,
  takeSlot,
  type Caller,
} from './admission';
import type { Runtime } from './runtime';

// The report's product data section, which every redirect and sort link lands on.
const SECTION = 'product-data';

/**
 * What the report's product data section shows, by the first rule that fits: nothing when
 * the report is shown on a platform other than Shopify; the table of a sample cached for the
 * report's origin (sorted by `sort`, with sort links and, for a sample that read the data,
 * the CSV link); the notice with the offer; the offer. It reads the cache only, so it never
 * fetches, and never rejects: a cache that fails reads as no sample.
 */
export async function catalogViewFor(
  runtime: Runtime,
  input: {
    report: AuditReport;
    shown: Platform;
    platform: Platform | null;
    notice: CatalogNotice | null;
    sort: CatalogSortKey;
  },
): Promise<CatalogView> {
  const { report, shown, platform, notice, sort } = input;
  if (shown !== 'shopify') return { kind: 'none' };
  const sample = await cachedSample(runtime, report.origin);
  if (sample !== null) {
    return catalogView(sample, {
      sort,
      sortHref: (key) =>
        reportPath(report.url, { platform, sort: key, hash: SECTION }),
      csvHref: sample.ok ? catalogCsvPath(report.url) : null,
    });
  }
  if (notice !== null) {
    return {
      kind: 'refused',
      message: CATALOG_NOTICES[notice],
      url: report.url,
      platform,
    };
  }
  return { kind: 'offer', url: report.url, platform };
}

export type CatalogOutcome =
  | { kind: 'redirect'; location: string }
  | { kind: 'problem'; status: 400 | 403; code: string; message: string };

/**
 * Samples a store's product data for a cached report, then says where to send the browser,
 * by the first rule that fits:
 *
 * 1. the URL may not be scanned (`resolveTarget`) → a `400` problem with the refusal;
 * 2. no report is cached for the URL → back with `no-report`;
 * 3. the chosen platform, else the detected one, is not Shopify → back with `not-shopify`;
 * 4. a sample is cached for the report's origin → back, nothing fetched or counted;
 * 5. the request is not the user's own navigation (`isOwnNavigation`, as a submitted form
 *    is) → back to the offer, nothing fetched or counted;
 * 6. no slot (`takeSlot`, for the host of the report's origin) → back with `rate-limited`
 *    or `busy`;
 * 7. otherwise the store is sampled as BotsideBot, refusing Botside's own origins with the
 *    request's host; the sample is cached whether it read the data or not, the slot is
 *    released, and the browser goes back.
 *
 * "Back" is the report page of the URL, on the chosen platform, at the product data section.
 * Never rejects: a throw is logged (`catalog-failed`) and answered as `busy`.
 */
export async function runCatalog(
  runtime: Runtime,
  input: {
    rawUrl: string;
    platform: string | null;
    caller: Caller;
    env?: Record<string, string | undefined>;
  },
): Promise<CatalogOutcome> {
  const { rawUrl, caller, env = process.env } = input;
  const platform = asPlatform(input.platform);
  let url = rawUrl;
  const back = (notice: CatalogNotice | null = null): CatalogOutcome => ({
    kind: 'redirect',
    location: reportPath(url, { platform, catalog: notice, hash: SECTION }),
  });
  try {
    const target = resolveTarget(rawUrl, caller, env);
    if (!target.ok) {
      return {
        kind: 'problem',
        status: 400,
        code: target.refusal.code,
        message: refusalMessage(target.refusal),
      };
    }
    url = target.url;
    const report = await runtime.peek(target.url);
    if (report === null) return back('no-report');
    url = report.url;
    if ((platform ?? report.detection.platform) !== 'shopify') {
      return back('not-shopify');
    }
    if ((await cachedSample(runtime, report.origin)) !== null) return back();
    if (!isOwnNavigation(caller)) return back();

    const slot = await takeSlot(
      runtime,
      caller,
      new URL(report.origin).hostname,
    );
    if (!slot.ok) {
      return back(
        slot.refusal.code === 'rate-limited' ? 'rate-limited' : 'busy',
      );
    }
    try {
      const own = ownOrigins(caller, env);
      const fetch: SafeFetch = (address, options) =>
        runtime.fetch(address, {
          ...options,
          selfOrigins: [...(options?.selfOrigins ?? []), ...own],
        });
      const sample = await sampleCatalog(report.origin, { fetch });
      await runtime.catalogs.set(report.origin, sample);
    } finally {
      slot.release();
    }
    return back();
  } catch (error) {
    logFailure('catalog-failed', error);
    return back('busy');
  }
}

/** The sample cached for `origin`, or null; a cache that fails reads as none. */
async function cachedSample(
  runtime: Runtime,
  origin: string,
): Promise<CatalogSample | null> {
  try {
    return await runtime.catalogs.get(origin);
  } catch {
    return null;
  }
}
