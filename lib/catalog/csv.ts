import type { CatalogOk, CatalogRow } from '../types';

const COLUMNS = [
  'handle',
  'title',
  'url',
  'description_words',
  'images',
  'variants',
  'sku',
  'vendor',
  'product_type',
  'barcode',
  'gaps',
  'could_not_check',
] as const;

const LINE_END = '\r\n';

// A spreadsheet reads a cell that starts with one of these, after any white space and control
// characters, as a formula; one that starts with a tab or carriage return may be one too.
const FORMULA_START = /^(?:[\t\r]|[\s\p{Cc}]*[=+\-@])/u;
const NEEDS_QUOTES = /["\r\n,]|^\s|\s$/;

/**
 * One CSV field (RFC 4180) that a spreadsheet shows as text (spec §9.1 rule 4): a number as
 * its digits, null as `unknown`, and a string that could start a formula behind an apostrophe,
 * quoted when it holds a quote, a comma, a line break or white space at either end.
 */
export function csvCell(value: string | number | null): string {
  if (value === null) return 'unknown';
  if (typeof value === 'number') return String(value);
  const text = FORMULA_START.test(value) ? `'${value}` : value;
  return NEEDS_QUOTES.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** The catalog sample as CSV: a header, then one line per product, each ending in CR LF. */
export function catalogCsv(sample: CatalogOk): string {
  const lines = [COLUMNS.join(','), ...sample.rows.map(rowLine)];
  return lines.map((line) => `${line}${LINE_END}`).join('');
}

function rowLine(row: CatalogRow): string {
  return [
    row.handle,
    row.title,
    row.url,
    row.descriptionWords,
    row.images,
    row.variants,
    row.sku,
    row.vendor,
    row.productType,
    row.barcode,
    row.gaps.join('; '),
    row.unknown.join('; '),
  ]
    .map(csvCell)
    .join(',');
}
