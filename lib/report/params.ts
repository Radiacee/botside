import { PLATFORMS, type Platform } from '../ids';
import type {
  CatalogNotice,
  CatalogSortKey,
  SummaryNotice,
} from './view-types';

/** A page's `searchParams`, as Next.js gives them. */
export type RawParams = Record<string, string | string[] | undefined>;

/** The query of `/report`, read. Only `url` reaches the cache key. */
export interface ReportParams {
  url: string | null;
  platform: Platform | null;
  rescan: boolean;
  catalogNotice: CatalogNotice | null;
  summaryNotice: SummaryNotice | null; // from ?summary=
  sort: CatalogSortKey;
}

const NOTICES: readonly CatalogNotice[] = [
  'rate-limited',
  'busy',
  'no-report',
  'not-shopify',
];
const SUMMARY_NOTICES: readonly SummaryNotice[] = ['rate-limited', 'no-report'];
const SORT_KEYS: readonly CatalogSortKey[] = [
  'gaps',
  'title',
  'words',
  'images',
];

/** The first value of a parameter, trimmed; null when it is absent or empty. */
export function firstValue(raw: RawParams, key: string): string | null {
  if (!Object.hasOwn(raw, key)) return null;
  const value = raw[key];
  const first = Array.isArray(value) ? value[0] : value;
  if (typeof first !== 'string') return null;
  const trimmed = first.trim();
  return trimmed === '' ? null : trimmed;
}

/** The value when it is one of the five platform ids, spelled exactly; else null. */
export function asPlatform(value: string | null): Platform | null {
  return oneOf(PLATFORMS, value);
}

/** The query of `/report`: anything unknown is ignored, and the table sorts by gaps by default. */
export function readReportParams(raw: RawParams): ReportParams {
  return {
    url: firstValue(raw, 'url'),
    platform: asPlatform(firstValue(raw, 'platform')),
    rescan: firstValue(raw, 'rescan') === '1',
    catalogNotice: oneOf(NOTICES, firstValue(raw, 'catalog')),
    summaryNotice: oneOf(SUMMARY_NOTICES, firstValue(raw, 'summary')),
    sort: oneOf(SORT_KEYS, firstValue(raw, 'sort')) ?? 'gaps',
  };
}

function oneOf<T extends string>(
  values: readonly T[],
  value: string | null,
): T | null {
  return values.find((candidate) => candidate === value) ?? null;
}
