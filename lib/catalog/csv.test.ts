import { describe, expect, it } from 'vitest';
import { CATALOG_GAP_IDS } from '@/lib/ids';
import type { CatalogOk, CatalogRow } from '@/lib/types';
import { HOSTILE } from '@/test/helpers/fix-context';
import { catalogCsv, csvCell } from './csv';

const TAB = String.fromCharCode(9);
const LF = String.fromCharCode(10);
const CR = String.fromCharCode(13);
const CRLF = CR + LF;

/** A small RFC 4180 reader: records of fields, quoted fields may hold commas, quotes and line breaks. */
function readCsv(text: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"' && field === '') {
      quoted = true;
    } else if (char === ',') {
      record.push(field);
      field = '';
    } else if (char === CR && text[i + 1] === LF) {
      record.push(field);
      records.push(record);
      record = [];
      field = '';
      i++;
    } else {
      field += char;
    }
  }
  if (field !== '' || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  return records;
}

/** The text outside quoted fields. */
function unquoted(text: string): string {
  let outside = '';
  let quoted = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if (!quoted) outside += char;
  }
  return outside;
}

function row(overrides: Partial<CatalogRow> = {}): CatalogRow {
  return {
    handle: 'ethiopia-guji-250g',
    title: 'Ethiopia Guji',
    url: 'https://shop.example/products/ethiopia-guji-250g',
    descriptionWords: 63,
    images: 3,
    variants: 3,
    sku: 'present',
    vendor: 'present',
    productType: 'present',
    barcode: 'present',
    detail: 'read',
    gaps: [],
    unknown: [],
    ...overrides,
  };
}

function sample(rows: CatalogRow[]): CatalogOk {
  return {
    ok: true,
    origin: 'https://shop.example',
    fetchedAt: '2026-12-06T10:00:00.000Z',
    rows,
    atLimit: false,
    detailsRead: 1,
    requestCount: 3,
    gapCounts: Object.fromEntries(
      CATALOG_GAP_IDS.map((id) => [id, { missing: 0, unknown: 0 }]),
    ) as CatalogOk['gapCounts'],
    summary: '',
  };
}

describe('csvCell', () => {
  it('leaves plain text as it is', () => {
    expect(csvCell('Ethiopia Guji')).toBe('Ethiopia Guji');
  });

  it.each(['=1+1', '+SUM(A1)', '-2+3', '@cmd'])(
    'puts an apostrophe in front of the formula %s',
    (input) => {
      expect(csvCell(input)).toBe(`'${input}`);
    },
  );

  it('puts the apostrophe in front of leading spaces', () => {
    expect(csvCell('  =1+1')).toBe("'  =1+1");
  });

  it('puts an apostrophe in front of a leading tab or carriage return', () => {
    expect(csvCell(`${TAB}=1`)).toBe(`'${TAB}=1`);
    expect(csvCell(`${CR}x`)).toBe(`"'${CR}x"`);
  });

  it.each(['a=b', '5-pack', 'user@shop.example'])(
    'leaves %s unchanged',
    (input) => {
      expect(csvCell(input)).toBe(input);
    },
  );

  it('quotes a comma and doubles the quotes inside', () => {
    expect(csvCell('Mug, "Speckled"')).toBe('"Mug, ""Speckled"""');
  });

  it('quotes a line break and keeps it', () => {
    expect(csvCell(`line one${LF}line two`)).toBe(`"line one${LF}line two"`);
  });

  it('quotes leading or trailing white space', () => {
    expect(csvCell(' padded')).toBe('" padded"');
    expect(csvCell('padded ')).toBe('"padded "');
  });

  it('quotes the hostile string so that it reads back unchanged', () => {
    const cell = csvCell(HOSTILE);
    expect(cell.startsWith('"')).toBe(true);
    expect(cell.endsWith('"')).toBe(true);
    expect(readCsv(cell)).toEqual([[HOSTILE]]);
  });

  it('writes numbers as digits and null as unknown', () => {
    expect(csvCell(38)).toBe('38');
    expect(csvCell(0)).toBe('0');
    expect(csvCell(null)).toBe('unknown');
  });
});

describe('catalogCsv', () => {
  const formula = '=HYPERLINK("http://x.example","click")';
  const text = catalogCsv(
    sample([
      row(),
      row({
        handle: 'house-espresso-1kg',
        title: formula,
        url: 'https://shop.example/products/house-espresso-1kg',
        descriptionWords: null,
        images: null,
        variants: null,
        sku: 'missing',
        barcode: 'unknown',
        detail: 'unreadable',
        gaps: ['missing-sku'],
        unknown: ['thin-description', 'single-image', 'missing-barcode'],
      }),
    ]),
  );
  const records = readCsv(text);

  it('starts with the header', () => {
    expect(text.split(CRLF)[0]).toBe(
      'handle,title,url,description_words,images,variants,sku,vendor,product_type,barcode,gaps,could_not_check',
    );
  });

  it('writes one line of 12 fields per row', () => {
    expect(records).toHaveLength(3);
    for (const record of records) expect(record).toHaveLength(12);
    expect(records[1]).toEqual([
      'ethiopia-guji-250g',
      'Ethiopia Guji',
      'https://shop.example/products/ethiopia-guji-250g',
      '63',
      '3',
      '3',
      'present',
      'present',
      'present',
      'present',
      '',
      '',
    ]);
    expect(records[2]).toEqual([
      'house-espresso-1kg',
      `'${formula}`,
      'https://shop.example/products/house-espresso-1kg',
      'unknown',
      'unknown',
      'unknown',
      'missing',
      'present',
      'present',
      'unknown',
      'missing-sku',
      'thin-description; single-image; missing-barcode',
    ]);
  });

  it('ends every line with CR LF and has no bare LF outside quotes', () => {
    expect(text.endsWith(CRLF)).toBe(true);
    expect(unquoted(text).replaceAll(CRLF, '')).not.toContain(LF);
  });
});
