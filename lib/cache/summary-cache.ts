import { CACHE } from '../config';
import type { AuditReport } from '../types';
import { sha256Hex, type KeyValueStore } from './report-cache';

/** A summary of one report: of the scan of `url` at `fetchedAt`. */
export interface StoredSummary {
  url: string;
  fetchedAt: string;
  text: string;
  source: 'model' | 'fallback';
  model: string | null;
}

/** Summaries by report URL, each valid for one scan of it. */
export interface SummaryCache {
  /** null unless the stored summary is of this very report */
  get(
    report: Pick<AuditReport, 'url' | 'fetchedAt'>,
  ): Promise<StoredSummary | null>;
  /** 'long' (the default): CACHE.reportTtlSeconds; 'short': CACHE.shortTtlSeconds */
  set(summary: StoredSummary, keep?: 'long' | 'short'): Promise<void>;
}

/** `CACHE.summaryKeyPrefix` and the SHA-256 hex digest of `url`, hashed as given. */
export function summaryKey(url: string): string {
  return CACHE.summaryKeyPrefix + sha256Hex(url);
}

/** A stored value that is a summary of the scan of `url` at `fetchedAt`. */
function isSummaryOf(
  value: unknown,
  { url, fetchedAt }: Pick<AuditReport, 'url' | 'fetchedAt'>,
): value is StoredSummary {
  return (
    typeof value === 'object' &&
    value !== null &&
    'url' in value &&
    value.url === url &&
    'fetchedAt' in value &&
    value.fetchedAt === fetchedAt &&
    'text' in value &&
    typeof value.text === 'string' &&
    'source' in value &&
    (value.source === 'model' || value.source === 'fallback') &&
    'model' in value &&
    (typeof value.model === 'string' || value.model === null)
  );
}

/**
 * Summaries by report URL, kept for `CACHE.reportTtlSeconds`, or for `CACHE.shortTtlSeconds`
 * when stored with `'short'` (a summary that stands in for a model that failed, so a later
 * request can ask the model again). A summary is of one scan: a re-scan of the URL gives a
 * report with another `fetchedAt`, for which the stored summary is a miss. The cache never
 * fails a summary: when the store fails, `get` resolves `null` and `set` resolves.
 */
export function createSummaryCache(store: KeyValueStore): SummaryCache {
  return {
    async get(report) {
      try {
        const value = await store.get(summaryKey(report.url));
        return isSummaryOf(value, report) ? value : null;
      } catch {
        return null;
      }
    },
    async set(summary, keep = 'long') {
      try {
        const ttlSeconds =
          keep === 'short' ? CACHE.shortTtlSeconds : CACHE.reportTtlSeconds;
        await store.set(summaryKey(summary.url), summary, ttlSeconds);
      } catch {
        // If the summary cannot be stored, the next request for it writes it again.
      }
    },
  };
}
