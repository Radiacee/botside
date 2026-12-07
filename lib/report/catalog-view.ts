import type { CatalogGapId } from '../ids';
import { safeHref } from '../pages';
import type { CatalogRow, CatalogSample } from '../types';
import { FIELD_STATE_LABELS, GAP_LABELS, formatScannedAt } from './labels';
import type { CatalogRowView, CatalogSortKey, CatalogView } from './view-types';

const SORT_KEYS: readonly CatalogSortKey[] = [
  'gaps',
  'title',
  'words',
  'images',
];

const COMPARE: Readonly<
  Record<CatalogSortKey, (a: CatalogRow, b: CatalogRow) => number>
> = {
  gaps: (a, b) => b.gaps.length - a.gaps.length,
  title: (a, b) =>
    a.title.localeCompare(b.title, 'en', { sensitivity: 'base' }),
  words: (a, b) => ascendingNullLast(a.descriptionWords, b.descriptionWords),
  images: (a, b) => ascendingNullLast(a.images, b.images),
};

/**
 * The rows in a new array, sorted by `key`: `gaps` puts more gaps first, `title` sorts by
 * title ignoring case, `words` and `images` sort ascending with unread values last. Rows that
 * compare equal keep the sample's order.
 */
export function sortCatalogRows(
  rows: readonly CatalogRow[],
  key: CatalogSortKey,
): CatalogRow[] {
  return [...rows].sort(COMPARE[key]);
}

/**
 * The product data section of a sample: a sorted table of text for an ok sample, its
 * summary for a failed one. `sortHref` gives the link of each sort key (null: no sort
 * links); `csvHref` is the CSV download (null: none).
 */
export function catalogView(
  sample: CatalogSample,
  options: {
    sort: CatalogSortKey;
    sortHref: ((key: CatalogSortKey) => string) | null;
    csvHref: string | null;
  },
): CatalogView {
  if (!sample.ok) return { kind: 'unavailable', summary: sample.summary };
  const { sortHref } = options;
  return {
    kind: 'sample',
    summary: sample.summary,
    sampledAt: formatScannedAt(sample.fetchedAt),
    rows: sortCatalogRows(sample.rows, options.sort).map(rowView),
    atLimit: sample.atLimit,
    csvHref: options.csvHref,
    sort:
      sortHref === null
        ? null
        : {
            key: options.sort,
            hrefs: Object.fromEntries(
              SORT_KEYS.map((key) => [key, sortHref(key)]),
            ) as Record<CatalogSortKey, string>,
          },
  };
}

function rowView(row: CatalogRow): CatalogRowView {
  return {
    handle: row.handle,
    title: row.title,
    href: safeHref(row.url),
    words: countText(row.descriptionWords),
    images: countText(row.images),
    variants: countText(row.variants),
    sku: row.sku,
    vendor: row.vendor,
    productType: row.productType,
    barcode: row.barcode,
    gaps: row.gaps.map(gapView),
    unknown: row.unknown.map(gapView),
  };
}

function gapView(id: CatalogGapId): { id: CatalogGapId; label: string } {
  return { id, label: GAP_LABELS[id] };
}

function countText(count: number | null): string {
  return count === null ? FIELD_STATE_LABELS.unknown : String(count);
}

function ascendingNullLast(a: number | null, b: number | null): number {
  if (a === null || b === null)
    return (a === null ? 1 : 0) - (b === null ? 1 : 0);
  return a - b;
}
