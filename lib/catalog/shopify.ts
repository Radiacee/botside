import { z } from 'zod';
import { CATALOG, LIMITS } from '../config';
import { type Budget, withBudget } from '../fetch/budget';
import { checkUrl } from '../fetch/url-policy';
import { CATALOG_GAP_IDS, type CatalogGapId } from '../ids';
import { auxFileResponse } from '../parse/aux-file';
import { parsePage } from '../parse/html';
import { robotsFromFetch } from '../parse/robots';
import { countText, listText } from '../audit/facts';
import {
  concurrencyLimit,
  deadlineAfter,
  disallowed,
  judgeableOrigins,
  neverThrowing,
  robotsGate,
  withinDeadline,
} from '../audit/gate';
import { clip } from '../audit/wording';
import type {
  CatalogFail,
  CatalogFailure,
  CatalogOk,
  CatalogRow,
  CatalogSample,
  FetchResult,
  FieldState,
  SafeFetch,
  SafeFetchOptions,
} from '../types';

export interface CatalogDeps {
  fetch: SafeFetch;
  now?: () => Date; // the clock for `fetchedAt`
  limits?: { maxRequests: number; totalBudgetMs: number }; // default CATALOG
}

const AUX_FILE: SafeFetchOptions = { maxBytes: LIMITS.maxAuxBytes };
const LIST: SafeFetchOptions = { maxBytes: LIMITS.maxHtmlBytes };

const FAILURE_SUMMARIES: Record<CatalogFailure, string> = {
  'invalid-origin':
    'Botside did not read any product data, because the address given is not a plain store address such as https://shop.example.',
  'robots-unreachable':
    "Botside could not read this store's robots.txt, so it did not request its public product data.",
  'robots-disallowed':
    "This store's robots.txt does not allow BotsideBot to read its public product data.",
  'not-found':
    "This store's public product data could not be read, because /products.json answered that it does not exist.",
  'budget-exceeded':
    "Botside ran out of time or fetches before it could read this store's public product data.",
  unreadable:
    "This store's public product data could not be read as a list of products.",
};

/* fetching */

/**
 * A sample of a Shopify store's public product data, read as BotsideBot: robots.txt first,
 * then `/products.json` and the Ajax product (`/products/<handle>.js`) of the first products,
 * each only when robots.txt allows it, within one request and time budget. A field that
 * could not be read is `unknown`, and a rule is judged only on a field that was read.
 * Never rejects: an unexpected throw is an `unreadable` sample.
 */
export async function sampleCatalog(
  origin: string,
  deps: CatalogDeps,
): Promise<CatalogSample> {
  let fetchedAt = new Date().toISOString();
  try {
    if (deps.now) fetchedAt = deps.now().toISOString();
    return await sample(origin, deps, fetchedAt);
  } catch {
    return failure(origin, fetchedAt, 'unreadable');
  }
}

async function sample(
  origin: string,
  deps: CatalogDeps,
  fetchedAt: string,
): Promise<CatalogSample> {
  const fail = (reason: CatalogFailure) => failure(origin, fetchedAt, reason);
  if (!isOrigin(origin)) return fail('invalid-origin');

  const limits = deps.limits ?? CATALOG;
  const budget: Budget = withBudget(
    withinDeadline(
      neverThrowing(deps.fetch),
      deadlineAfter(limits.totalBudgetMs),
    ),
    limits,
  );

  // robots.txt comes first, and is always allowed (RFC 9309 §2.2.2).
  const robotsResult = await budget.fetch(`${origin}/robots.txt`, AUX_FILE);
  const robots = robotsFromFetch(robotsResult);
  if (robots.state === 'unreachable') return fail('robots-unreachable');
  const allowed = robotsGate(robots, judgeableOrigins(origin, robotsResult));

  // A fetch that robots.txt disallows is never sent; each redirect hop is judged too, and a
  // fetch that did not ask about its hops but ended at a disallowed URL is not read.
  const requestIfAllowed = async (
    url: string,
    options: SafeFetchOptions,
  ): Promise<FetchResult> => {
    if (!allowed(url)) return disallowed(url);
    const result = await budget.fetch(url, { ...options, allowUrl: allowed });
    return result.ok && !allowed(result.finalUrl)
      ? disallowed(result.finalUrl, result.ms)
      : result;
  };

  const listResult = await requestIfAllowed(
    `${origin}/products.json?limit=${CATALOG.maxProducts}`,
    LIST,
  );
  const list = readList(listResult);
  if (typeof list === 'string') return fail(list);

  const entries = list.entries.slice(0, CATALOG.maxProducts);
  const inSlot = concurrencyLimit(LIMITS.fetchConcurrency);
  const details = await Promise.all(
    entries.map((entry, index) =>
      index < CATALOG.maxDetails
        ? inSlot(() =>
            requestIfAllowed(
              `${origin}/products/${encodeURIComponent(entry.handle)}.js`,
              AUX_FILE,
            ),
          ).then((result) => readDetail(result, entry.handle))
        : ('not-sampled' as const),
    ),
  );

  const rows = entries.map((entry, index) =>
    judgeRow(readRow(entry, details[index], origin)),
  );
  const counted = {
    rows,
    atLimit: list.total >= CATALOG.maxProducts,
    detailsRead: rows.filter((row) => row.detail === 'read').length,
    gapCounts: gapCounts(rows),
  };
  const ok: CatalogOk = {
    ok: true,
    origin,
    fetchedAt,
    ...counted,
    requestCount: budget.count(),
    summary: catalogSummary(counted),
  };
  return ok;
}

function failure(
  origin: string,
  fetchedAt: string,
  reason: CatalogFailure,
): CatalogFail {
  return {
    ok: false,
    origin,
    fetchedAt,
    reason,
    summary: FAILURE_SUMMARIES[reason],
  };
}

/** Whether `input` is exactly an origin the URL policy accepts: no path, query or slash. */
function isOrigin(input: string): boolean {
  const verdict = checkUrl(input);
  return verdict.ok && verdict.url.origin === input;
}

/* reading */

// The shapes of `/products.json` and of the Ajax product are unverified (spec Appendix B), so
// every field is optional, and a value of the wrong type reads as absent.
const optionalString = z.string().optional().catch(undefined);
const optionalArray = z.array(z.unknown()).optional().catch(undefined);

const LIST_ENTRY = z.looseObject({
  handle: optionalString,
  title: optionalString,
  body_html: z.string().nullable().optional().catch(undefined),
  vendor: optionalString,
  product_type: optionalString,
  images: optionalArray,
  variants: optionalArray,
});
const DETAIL = z.looseObject({
  handle: optionalString,
  variants: optionalArray,
});
const VARIANT = z.looseObject({
  sku: z.string().nullable().optional().catch(undefined),
  barcode: z.string().nullable().optional().catch(undefined),
});

type ListEntry = z.infer<typeof LIST_ENTRY> & { handle: string };
type Detail =
  { state: 'read'; variants: unknown[] | undefined } | { state: 'unreadable' };
type RowFields = Omit<CatalogRow, 'gaps' | 'unknown'>;

// Handles that are dot segments: a row's page, `/products/..`, would name another path.
const DOT_SEGMENTS = new Set(['.', '..']);

/**
 * The product list's entries that have a handle a URL can hold (not empty, not `.` or `..`),
 * with the number of products the list held, or why the list could not be read.
 */
function readList(
  result: FetchResult,
): { entries: ListEntry[]; total: number } | CatalogFailure {
  if (!result.ok) {
    if (result.code === 'robots-disallowed') return 'robots-disallowed';
    return result.code === 'budget-exceeded' ? 'budget-exceeded' : 'unreadable';
  }
  const response = auxFileResponse(result);
  if (response === 'absent') return 'not-found';
  if (response === 'unknown' || response.truncated) return 'unreadable';
  const products = z
    .object({ products: z.array(z.unknown()) })
    .safeParse(parseJson(response.body));
  if (!products.success) return 'unreadable';
  const entries = products.data.products.flatMap((value) => {
    const entry = LIST_ENTRY.safeParse(value);
    const handle = entry.data?.handle;
    return entry.success &&
      handle !== undefined &&
      handle !== '' &&
      !DOT_SEGMENTS.has(handle) &&
      handle.isWellFormed()
      ? [{ ...entry.data, handle }]
      : [];
  });
  return { entries, total: products.data.products.length };
}

/** The Ajax product, read when it answered 2xx with JSON for the same handle. */
function readDetail(result: FetchResult, handle: string): Detail {
  const response = auxFileResponse(result);
  if (typeof response === 'string' || response.truncated) {
    return { state: 'unreadable' };
  }
  const detail = DETAIL.safeParse(parseJson(response.body));
  return detail.success && detail.data.handle === handle
    ? { state: 'read', variants: detail.data.variants }
    : { state: 'unreadable' };
}

function readRow(
  entry: ListEntry,
  detail: Detail | 'not-sampled',
  origin: string,
): RowFields {
  const url = `${origin}/products/${encodeURIComponent(entry.handle)}`;
  const { body_html: body, images, variants } = entry;
  return {
    handle: entry.handle,
    title:
      entry.title === undefined ? '' : clip(entry.title, CATALOG.maxTitleChars),
    url,
    descriptionWords:
      body === undefined
        ? null
        : body === null
          ? 0
          : parsePage(body, url).wordCount,
    images: images?.length ?? null,
    variants: variants && variants.length > 0 ? variants.length : null,
    sku: overVariants(variants, 'sku'),
    vendor: textField(entry.vendor),
    productType: textField(entry.product_type),
    barcode:
      typeof detail === 'object' && detail.state === 'read'
        ? overVariants(detail.variants, 'barcode')
        : 'unknown',
    detail: typeof detail === 'string' ? detail : detail.state,
  };
}

/** A text field: blank after trimming is missing; a field that was not read is unknown. */
function textField(value: string | undefined): FieldState {
  if (value === undefined) return 'unknown';
  return value.trim() === '' ? 'missing' : 'present';
}

/**
 * A field every variant should have: missing when a variant has it null or blank, present
 * when every variant has text, and unknown when there is no variant to read or one does not
 * carry the field.
 */
function overVariants(
  variants: unknown[] | undefined,
  key: 'sku' | 'barcode',
): FieldState {
  if (variants === undefined || variants.length === 0) return 'unknown';
  const values = variants.map((variant) => {
    const parsed = VARIANT.safeParse(variant);
    return parsed.success ? parsed.data[key] : undefined;
  });
  if (values.some((value) => value === null || value?.trim() === '')) {
    return 'missing';
  }
  return values.every((value) => value !== undefined) ? 'present' : 'unknown';
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/* judging */

type Verdict = 'gap' | 'unknown' | 'ok';

const RULES: Record<CatalogGapId, (row: RowFields) => Verdict> = {
  'thin-description': ({ descriptionWords: words }) =>
    words === null
      ? 'unknown'
      : words < CATALOG.thinDescriptionWords
        ? 'gap'
        : 'ok',
  'single-image': ({ images }) =>
    images === null ? 'unknown' : images < 2 ? 'gap' : 'ok',
  'missing-sku': ({ sku }) => fieldVerdict(sku),
  'missing-vendor': ({ vendor }) => fieldVerdict(vendor),
  'missing-product-type': ({ productType }) => fieldVerdict(productType),
  'missing-barcode': ({ barcode }) => fieldVerdict(barcode),
};

function fieldVerdict(state: FieldState): Verdict {
  return state === 'missing' ? 'gap' : state === 'unknown' ? 'unknown' : 'ok';
}

function judgeRow(fields: RowFields): CatalogRow {
  const verdicts = CATALOG_GAP_IDS.map(
    (id) => [id, RULES[id](fields)] as const,
  );
  return {
    ...fields,
    gaps: verdicts.filter(([, v]) => v === 'gap').map(([id]) => id),
    unknown: verdicts.filter(([, v]) => v === 'unknown').map(([id]) => id),
  };
}

function gapCounts(rows: CatalogRow[]): CatalogOk['gapCounts'] {
  const counts = Object.fromEntries(
    CATALOG_GAP_IDS.map((id) => [id, { missing: 0, unknown: 0 }]),
  ) as CatalogOk['gapCounts'];
  for (const row of rows) {
    for (const id of row.gaps) counts[id].missing++;
    for (const id of row.unknown) counts[id].unknown++;
  }
  return counts;
}

/* summary */

// The rules of the second sentence: every rule but the barcode's, with its finding.
const LISTED_GAPS: [CatalogGapId, string][] = [
  ['thin-description', 'a thin description'],
  ['single-image', 'fewer than two images'],
  ['missing-sku', 'a variant without a SKU'],
  ['missing-vendor', 'no vendor'],
  ['missing-product-type', 'no product type'],
];

/**
 * At most three sentences about a sample, from its counts alone: how many products were
 * read, how many break each rule (and how many could not be checked for every rule), and
 * what the barcodes of the products whose details were read show.
 */
export function catalogSummary(
  sample: Pick<CatalogOk, 'rows' | 'atLimit' | 'detailsRead' | 'gapCounts'>,
): string {
  const { rows, atLimit, detailsRead, gapCounts: counts } = sample;
  if (rows.length === 0) {
    return "This store's public product data lists no products.";
  }
  const opening = !atLimit
    ? `Botside read ${countText(rows.length, 'product')} from this store's public product data.`
    : rows.length < CATALOG.maxProducts
      ? `Botside read ${rows.length} of the first ${CATALOG.maxProducts} products of this store's public product data.`
      : `Botside read the first ${rows.length} products of this store's public product data.`;

  const found = LISTED_GAPS.filter(([id]) => counts[id].missing > 0).map(
    ([id, finding]) =>
      `${counts[id].missing} ${verb(counts[id].missing)} ${finding}`,
  );
  const listedIds = LISTED_GAPS.map(([id]) => id);
  const unchecked = rows.filter((row) =>
    row.unknown.some((id) => listedIds.includes(id)),
  ).length;
  const gaps =
    (found.length > 0
      ? listText(found)
      : 'None has a thin description, fewer than two images, or a missing SKU, vendor or product type') +
    (listedIds.some((id) => counts[id].unknown > 0)
      ? `; ${unchecked} could not be checked for every rule`
      : '');

  const missingBarcodes = counts['missing-barcode'].missing;
  const barcodes =
    detailsRead === 0
      ? 'Barcodes could not be read for any product.'
      : `Barcodes could be read for ${detailsRead} of them, and ${
          missingBarcodes === 0
            ? 'none of those lacks one'
            : `${missingBarcodes} of those ${verb(missingBarcodes)} a variant without one`
        }.`;

  return `${opening} ${gaps}. ${barcodes}`;
}

function verb(count: number): 'has' | 'have' {
  return count === 1 ? 'has' : 'have';
}
