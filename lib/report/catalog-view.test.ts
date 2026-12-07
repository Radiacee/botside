import { describe, expect, it } from 'vitest';
import type { CatalogGapId } from '@/lib/ids';
import type { CatalogFail, CatalogOk, CatalogRow } from '@/lib/types';
import { HOSTILE } from '@/test/helpers/fix-context';
import { catalogView, sortCatalogRows } from './catalog-view';
import type { CatalogSortKey } from './view-types';

const NO_GAPS: Record<CatalogGapId, { missing: number; unknown: number }> = {
  'thin-description': { missing: 0, unknown: 0 },
  'single-image': { missing: 0, unknown: 0 },
  'missing-sku': { missing: 0, unknown: 0 },
  'missing-vendor': { missing: 0, unknown: 0 },
  'missing-product-type': { missing: 0, unknown: 0 },
  'missing-barcode': { missing: 0, unknown: 0 },
};

function row(handle: string, patch: Partial<CatalogRow>): CatalogRow {
  return {
    handle,
    title: handle,
    url: `https://lumen-candle.example/products/${handle}`,
    descriptionWords: 40,
    images: 2,
    variants: 1,
    sku: 'present',
    vendor: 'present',
    productType: 'present',
    barcode: 'present',
    detail: 'read',
    gaps: [],
    unknown: [],
    ...patch,
  };
}

function sample(): CatalogOk {
  return {
    ok: true,
    origin: 'https://lumen-candle.example',
    fetchedAt: '2026-12-06T10:00:00.000Z',
    rows: [
      row('amber', {
        title: 'Amber Glow Candle',
        descriptionWords: 64,
        images: 3,
        variants: 2,
      }),
      row('wick', {
        title: 'wick trimmer',
        descriptionWords: 12,
        images: 1,
        barcode: 'missing',
        gaps: ['thin-description', 'single-image', 'missing-barcode'],
      }),
      row('gift', {
        title: 'Gift Set Trio',
        descriptionWords: null,
        images: null,
        variants: null,
        sku: 'unknown',
        barcode: 'unknown',
        unknown: ['missing-sku', 'missing-barcode'],
      }),
      row('beeswax', {
        title: 'Beeswax Taper',
        descriptionWords: 30,
        images: 1,
        gaps: ['single-image'],
      }),
    ],
    atLimit: false,
    detailsRead: 3,
    requestCount: 6,
    gapCounts: NO_GAPS,
    summary: "Botside read 4 products from this store's public product data.",
  };
}

const handles = (rows: readonly CatalogRow[]) => rows.map((r) => r.handle);

describe('sortCatalogRows', () => {
  it('puts the rows with more gaps first, in the sample order among equals', () => {
    const rows = sample().rows;
    const before = [...rows];

    expect(handles(sortCatalogRows(rows, 'gaps'))).toEqual([
      'wick',
      'beeswax',
      'amber',
      'gift',
    ]);
    expect(rows).toEqual(before);
  });

  it('sorts by title, ignoring case', () => {
    expect(handles(sortCatalogRows(sample().rows, 'title'))).toEqual([
      'amber',
      'beeswax',
      'gift',
      'wick',
    ]);
  });

  it('sorts by words and by images, ascending, with unread values last', () => {
    expect(handles(sortCatalogRows(sample().rows, 'words'))).toEqual([
      'wick',
      'beeswax',
      'amber',
      'gift',
    ]);
    expect(handles(sortCatalogRows(sample().rows, 'images'))).toEqual([
      'wick',
      'beeswax',
      'amber',
      'gift',
    ]);
  });

  it('returns a new array', () => {
    const rows = sample().rows;

    expect(sortCatalogRows(rows, 'gaps')).not.toBe(rows);
  });
});

describe('catalogView', () => {
  const OPTIONS = {
    sort: 'gaps' as CatalogSortKey,
    sortHref: (key: CatalogSortKey) => '/r?sort=' + key,
    csvHref: '/api/catalog?url=x',
  };

  it('shows an ok sample as a sorted table of text', () => {
    const ok = sample();

    const view = catalogView(ok, OPTIONS);

    if (view.kind !== 'sample') throw new Error(`kind ${view.kind}`);
    expect(view.summary).toBe(ok.summary);
    expect(view.sampledAt).toBe('2026-12-06 10:00 UTC');
    expect(view.atLimit).toBe(false);
    expect(view.csvHref).toBe('/api/catalog?url=x');
    expect(view.rows.map((r) => r.handle)).toEqual([
      'wick',
      'beeswax',
      'amber',
      'gift',
    ]);
    expect(view.rows[0]).toStrictEqual({
      handle: 'wick',
      title: 'wick trimmer',
      href: 'https://lumen-candle.example/products/wick',
      words: '12',
      images: '1',
      variants: '1',
      sku: 'present',
      vendor: 'present',
      productType: 'present',
      barcode: 'missing',
      gaps: [
        { id: 'thin-description', label: 'thin description' },
        { id: 'single-image', label: 'fewer than two images' },
        { id: 'missing-barcode', label: 'a variant without a barcode' },
      ],
      unknown: [],
    });
    expect(view.rows[3]).toMatchObject({
      words: 'not read',
      images: 'not read',
      variants: 'not read',
      unknown: [
        { id: 'missing-sku', label: 'a variant without a SKU' },
        { id: 'missing-barcode', label: 'a variant without a barcode' },
      ],
    });
    expect(view.sort).toStrictEqual({
      key: 'gaps',
      hrefs: {
        gaps: '/r?sort=gaps',
        title: '/r?sort=title',
        words: '/r?sort=words',
        images: '/r?sort=images',
      },
    });
    expect(JSON.parse(JSON.stringify(view))).toStrictEqual(view);
  });

  it('sorts by the key it is given, and offers no sort links without sortHref', () => {
    const view = catalogView(sample(), {
      sort: 'title',
      sortHref: null,
      csvHref: null,
    });

    if (view.kind !== 'sample') throw new Error(`kind ${view.kind}`);
    expect(view.rows.map((r) => r.handle)).toEqual([
      'amber',
      'beeswax',
      'gift',
      'wick',
    ]);
    expect(view.sort).toBeNull();
    expect(view.csvHref).toBeNull();
  });

  it('keeps a hostile title as text, and links only public addresses', () => {
    const ok = sample();
    ok.rows[0].title = HOSTILE;
    ok.rows[0].url = 'javascript:alert(1)';

    const view = catalogView(ok, OPTIONS);

    if (view.kind !== 'sample') throw new Error(`kind ${view.kind}`);
    const amber = view.rows.find((r) => r.handle === 'amber');
    expect(amber?.title).toBe(HOSTILE);
    expect(amber?.href).toBeNull();
  });

  it('says a failed sample is unavailable, with its summary', () => {
    const failed: CatalogFail = {
      ok: false,
      origin: 'https://lumen-candle.example',
      fetchedAt: '2026-12-06T10:00:00.000Z',
      reason: 'robots-disallowed',
      summary: "robots.txt disallows the store's product list.",
    };

    expect(catalogView(failed, OPTIONS)).toStrictEqual({
      kind: 'unavailable',
      summary: failed.summary,
    });
  });
});
