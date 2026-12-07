import { describe, expect, it } from 'vitest';
import { CATALOG, LIMITS } from '@/lib/config';
import { CATALOG_GAP_IDS, type CatalogGapId } from '@/lib/ids';
import type {
  CatalogFail,
  CatalogOk,
  CatalogRow,
  FetchResult,
  SafeFetch,
  SafeFetchOptions,
} from '@/lib/types';
import { HOSTILE } from '@/test/helpers/fix-context';
import { failFetch, okFetch, vercelChallenge } from '@/test/helpers/snapshot';
import { catalogSummary, sampleCatalog } from './shopify';

const ORIGIN = 'https://shop.example';
const ROBOTS = `${ORIGIN}/robots.txt`;
const LIST = `${ORIGIN}/products.json?limit=50`;
const NOW = new Date('2026-12-06T10:00:00Z');
const FORTY_WORDS = `<p>${Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ')}</p>`;

interface Call {
  url: string;
  options: SafeFetchOptions | undefined;
}

/** A SafeFetch over a map of URL → result; any other URL answers 404. Records every call. */
function stubFetch(responses: Record<string, FetchResult>) {
  const calls: Call[] = [];
  const fetch: SafeFetch = (url, options) => {
    calls.push({ url, options });
    return Promise.resolve(
      responses[url] ?? okFetch(url, 'Not found', { status: 404 }),
    );
  };
  return { fetch, calls };
}

function json(url: string, value: unknown): FetchResult {
  return okFetch(url, JSON.stringify(value), {
    headers: { 'content-type': 'application/json' },
  });
}

function detailUrl(handle: string): string {
  return `${ORIGIN}/products/${encodeURIComponent(handle)}.js`;
}

/** A list entry with every field set and no gap. */
function product(
  handle: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 1,
    title: `Product ${handle}`,
    handle,
    body_html: FORTY_WORDS,
    vendor: 'Shop Example',
    product_type: 'Coffee',
    images: [{ id: 1 }, { id: 2 }],
    variants: [{ sku: `${handle}-1` }],
    ...overrides,
  };
}

/** A copy of a list entry without one key. */
function without(
  entry: Record<string, unknown>,
  key: string,
): Record<string, unknown> {
  const copy = { ...entry };
  delete copy[key];
  return copy;
}

function detail(
  handle: string,
  variants: unknown[] = [{ barcode: '2004123001010' }],
): Record<string, unknown> {
  return { handle, variants };
}

async function sampleOk(
  responses: Record<string, FetchResult>,
  limits?: { maxRequests: number; totalBudgetMs: number },
) {
  const stub = stubFetch(responses);
  const sample = await sampleCatalog(ORIGIN, {
    fetch: stub.fetch,
    now: () => NOW,
    limits,
  });
  if (!sample.ok) throw new Error(`expected a sample, got ${sample.reason}`);
  return { sample, calls: stub.calls };
}

async function sampleFail(
  responses: Record<string, FetchResult>,
  origin = ORIGIN,
) {
  const stub = stubFetch(responses);
  const sample = await sampleCatalog(origin, {
    fetch: stub.fetch,
    now: () => NOW,
  });
  if (sample.ok) throw new Error('expected a failure');
  return { sample, calls: stub.calls };
}

/** The row of one list entry, sampled with its list alone (no details). */
async function rowOf(entry: Record<string, unknown>): Promise<CatalogRow> {
  const { sample } = await sampleOk({
    [LIST]: json(LIST, { products: [entry] }),
  });
  return sample.rows[0];
}

function counts(
  values: Partial<Record<CatalogGapId, [number, number]>>,
): CatalogOk['gapCounts'] {
  return Object.fromEntries(
    CATALOG_GAP_IDS.map((id) => {
      const [missing, unknown] = values[id] ?? [0, 0];
      return [id, { missing, unknown }];
    }),
  ) as CatalogOk['gapCounts'];
}

describe('sampleCatalog', () => {
  it('reads robots.txt, the product list and then each product', async () => {
    const { sample, calls } = await sampleOk({
      [LIST]: json(LIST, {
        products: [
          product('ethiopia-guji-250g'),
          product('house-espresso-1kg', {
            body_html: '<p>Strong.</p>',
            images: [{ id: 1 }],
            variants: [{ sku: '' }, { sku: 'HE-2' }],
          }),
        ],
      }),
      [detailUrl('ethiopia-guji-250g')]: json(
        detailUrl('ethiopia-guji-250g'),
        detail('ethiopia-guji-250g'),
      ),
      [detailUrl('house-espresso-1kg')]: json(
        detailUrl('house-espresso-1kg'),
        detail('house-espresso-1kg', [{ barcode: '' }, { barcode: '1' }]),
      ),
    });

    expect(calls.map((c) => c.url)).toEqual([
      ROBOTS,
      LIST,
      detailUrl('ethiopia-guji-250g'),
      detailUrl('house-espresso-1kg'),
    ]);
    expect(calls[0].options?.maxBytes).toBe(LIMITS.maxAuxBytes);
    expect(calls[1].options?.maxBytes).toBe(LIMITS.maxHtmlBytes);
    expect(calls[2].options?.maxBytes).toBe(LIMITS.maxAuxBytes);
    for (const call of calls.slice(1)) {
      expect(call.options?.allowUrl).toBeTypeOf('function');
    }
    expect(sample.rows).toEqual([
      {
        handle: 'ethiopia-guji-250g',
        title: 'Product ethiopia-guji-250g',
        url: `${ORIGIN}/products/ethiopia-guji-250g`,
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
      },
      {
        handle: 'house-espresso-1kg',
        title: 'Product house-espresso-1kg',
        url: `${ORIGIN}/products/house-espresso-1kg`,
        descriptionWords: 1,
        images: 1,
        variants: 2,
        sku: 'missing',
        vendor: 'present',
        productType: 'present',
        barcode: 'missing',
        detail: 'read',
        gaps: [
          'thin-description',
          'single-image',
          'missing-sku',
          'missing-barcode',
        ],
        unknown: [],
      },
    ]);
    expect(sample.gapCounts).toEqual(
      counts({
        'thin-description': [1, 0],
        'single-image': [1, 0],
        'missing-sku': [1, 0],
        'missing-barcode': [1, 0],
      }),
    );
    expect(sample).toMatchObject({
      origin: ORIGIN,
      atLimit: false,
      detailsRead: 2,
      requestCount: 4,
      fetchedAt: '2026-12-06T10:00:00.000Z',
    });
  });

  describe('failures', () => {
    it.each([`${ORIGIN}/`, `${ORIGIN}/x`, `${ORIGIN}?a=1`, 'not a url'])(
      'refuses %s as an origin without fetching',
      async (origin) => {
        const { sample, calls } = await sampleFail({}, origin);
        expect(sample.reason).toBe('invalid-origin');
        expect(calls).toEqual([]);
      },
    );

    it('stops when robots.txt is unreachable', async () => {
      const { sample, calls } = await sampleFail({
        [ROBOTS]: okFetch(ROBOTS, 'busy', { status: 503 }),
      });
      expect(sample.reason).toBe('robots-unreachable');
      expect(calls).toHaveLength(1);
    });

    // A challenge page is not the site's robots.txt: its rules could not be read, so the
    // sample stops as the scan does (first calibration run).
    it.each<[string, FetchResult]>([
      [
        'a 200 Cloudflare challenge',
        okFetch(ROBOTS, '<title>Just a moment...</title>', {
          headers: { 'content-type': 'text/html', 'cf-mitigated': 'challenge' },
        }),
      ],
      ['a 429 Vercel challenge', vercelChallenge(ROBOTS)],
    ])('stops when %s answers for robots.txt', async (_, result) => {
      const { sample, calls } = await sampleFail({ [ROBOTS]: result });
      expect(sample.reason).toBe('robots-unreachable');
      expect(calls).toHaveLength(1);
    });

    it('does not request a product list that robots.txt disallows', async () => {
      const { sample, calls } = await sampleFail({
        [ROBOTS]: okFetch(
          ROBOTS,
          'User-agent: BotsideBot\nDisallow: /products.json\n',
          { headers: { 'content-type': 'text/plain' } },
        ),
      });
      expect(sample.reason).toBe('robots-disallowed');
      expect(calls).toHaveLength(1);
    });

    it('reports a list fetch that ends as robots-disallowed', async () => {
      const { sample } = await sampleFail({
        [LIST]: failFetch('robots-disallowed'),
      });
      expect(sample.reason).toBe('robots-disallowed');
    });

    it('reports a list fetch that ends at a URL robots.txt disallows', async () => {
      const { sample } = await sampleFail({
        [ROBOTS]: okFetch(ROBOTS, 'User-agent: *\nDisallow: /blocked/\n', {
          headers: { 'content-type': 'text/plain' },
        }),
        [LIST]: okFetch(LIST, JSON.stringify({ products: [product('p')] }), {
          headers: { 'content-type': 'application/json' },
          finalUrl: `${ORIGIN}/blocked/products.json`,
        }),
      });
      expect(sample.reason).toBe('robots-disallowed');
    });

    it.each([404, 410])(
      'reports a list that answers %i as not found',
      async (status) => {
        const { sample } = await sampleFail({
          [LIST]: okFetch(LIST, 'Not found', { status }),
        });
        expect(sample.reason).toBe('not-found');
      },
    );

    it('reports a list fetch over budget', async () => {
      const { sample } = await sampleFail({
        [LIST]: failFetch('budget-exceeded'),
      });
      expect(sample.reason).toBe('budget-exceeded');
    });

    it.each<[string, FetchResult]>([
      ['an HTML body', okFetch(LIST, '<!doctype html><title>Shop</title>')],
      ['JSON without products', json(LIST, { items: [] })],
      ['invalid JSON', okFetch(LIST, '{"products": [')],
      [
        'a cut-off body',
        okFetch(LIST, JSON.stringify({ products: [] }), { truncated: true }),
      ],
      ['a timeout', failFetch('timeout')],
      ['a 500', okFetch(LIST, 'error', { status: 500 })],
    ])('reports %s as unreadable', async (_, result) => {
      const { sample } = await sampleFail({ [LIST]: result });
      expect(sample.reason).toBe('unreadable');
    });

    it('gives every failure a one-sentence summary that calls nothing missing', async () => {
      const failures: CatalogFail[] = [
        (await sampleFail({}, `${ORIGIN}/`)).sample,
        (await sampleFail({ [ROBOTS]: failFetch('network') })).sample,
        (await sampleFail({ [LIST]: failFetch('robots-disallowed') })).sample,
        (await sampleFail({ [LIST]: okFetch(LIST, '', { status: 404 }) }))
          .sample,
        (await sampleFail({ [LIST]: failFetch('budget-exceeded') })).sample,
        (await sampleFail({ [LIST]: failFetch('timeout') })).sample,
      ];
      expect(failures.map((f) => f.reason)).toEqual([
        'invalid-origin',
        'robots-unreachable',
        'robots-disallowed',
        'not-found',
        'budget-exceeded',
        'unreadable',
      ]);
      expect(new Set(failures.map((f) => f.summary)).size).toBe(6);
      for (const { summary, fetchedAt } of failures) {
        expect(summary).toMatch(/^[A-Z][^.]*(?:\.[a-z][^.]*)*\.$/);
        expect(summary.toLowerCase()).not.toContain('missing');
        expect(fetchedAt).toBe('2026-12-06T10:00:00.000Z');
      }
    });

    it('never rejects when the fetch throws', async () => {
      const sample = await sampleCatalog(ORIGIN, {
        fetch: () => {
          throw new Error('boom');
        },
      });
      expect(sample).toMatchObject({ ok: false, reason: 'robots-unreachable' });
    });
  });

  it('reads an empty list as a store with no products', async () => {
    const { sample } = await sampleOk({
      [LIST]: json(LIST, { products: [] }),
    });
    expect(sample.rows).toEqual([]);
    expect(sample.summary).toBe(
      "This store's public product data lists no products.",
    );
  });

  describe('Review Focus 5: a field that was not read is unknown', () => {
    it.each<[string, string, 'vendor' | 'productType', CatalogGapId]>([
      ['vendor', 'vendor', 'vendor', 'missing-vendor'],
      ['product_type', 'product_type', 'productType', 'missing-product-type'],
    ])('judges %s only when it is a string', async (_, key, field, gap) => {
      const absent = await rowOf(without(product('p'), key));
      expect(absent[field]).toBe('unknown');
      expect(absent.unknown).toContain(gap);
      expect(absent.gaps).not.toContain(gap);

      for (const blank of ['', '   ']) {
        const row = await rowOf(product('p', { [key]: blank }));
        expect(row[field]).toBe('missing');
        expect(row.gaps).toContain(gap);
        expect(row.unknown).not.toContain(gap);
      }

      const wrongType = await rowOf(product('p', { [key]: 7 }));
      expect(wrongType[field]).toBe('unknown');
      expect(wrongType.unknown).toContain(gap);
    });

    it('judges the description only when body_html was read', async () => {
      const absent = await rowOf(without(product('p'), 'body_html'));
      expect(absent.descriptionWords).toBeNull();
      expect(absent.unknown).toContain('thin-description');
      expect(absent.gaps).not.toContain('thin-description');

      const empty = await rowOf(product('p', { body_html: null }));
      expect(empty.descriptionWords).toBe(0);
      expect(empty.gaps).toContain('thin-description');

      const full = await rowOf(product('p', { body_html: FORTY_WORDS }));
      expect(full.descriptionWords).toBe(40);
      expect(full.gaps).not.toContain('thin-description');
      expect(full.unknown).not.toContain('thin-description');
    });

    it('judges images only when they were read', async () => {
      const absent = await rowOf(without(product('p'), 'images'));
      expect(absent.images).toBeNull();
      expect(absent.unknown).toContain('single-image');

      for (const images of [[], [{ id: 1 }]]) {
        const row = await rowOf(product('p', { images }));
        expect(row.images).toBe(images.length);
        expect(row.gaps).toContain('single-image');
      }

      const two = await rowOf(product('p', { images: [{ id: 1 }, { id: 2 }] }));
      expect(two.gaps).not.toContain('single-image');
      expect(two.unknown).not.toContain('single-image');
    });

    it('judges SKUs over every variant', async () => {
      const blank = await rowOf(
        product('p', { variants: [{ sku: 'A' }, { sku: '' }] }),
      );
      expect(blank.sku).toBe('missing');
      expect(blank.gaps).toContain('missing-sku');

      const nulled = await rowOf(
        product('p', { variants: [{ sku: 'A' }, { sku: null }] }),
      );
      expect(nulled.sku).toBe('missing');

      const keyless = await rowOf(
        product('p', { variants: [{ sku: 'A' }, {}] }),
      );
      expect(keyless.sku).toBe('unknown');
      expect(keyless.unknown).toContain('missing-sku');
      expect(keyless.gaps).not.toContain('missing-sku');

      const absent = await rowOf(without(product('p'), 'variants'));
      expect(absent.sku).toBe('unknown');
      expect(absent.variants).toBeNull();
      expect(absent.unknown).toContain('missing-sku');
    });

    it('judges barcodes only from a product detail that was read', async () => {
      const handles = [
        'detail-404',
        'detail-timeout',
        'detail-other',
        'detail-keyless',
        'blocked-one',
        'detail-blank',
        'detail-null',
        'detail-full-1',
        'detail-full-2',
        'detail-full-3',
        'beyond-11',
        'beyond-12',
      ];
      const details: Record<string, FetchResult> = {
        [detailUrl('detail-timeout')]: failFetch('timeout'),
        [detailUrl('detail-other')]: json(
          detailUrl('detail-other'),
          detail('another-product'),
        ),
        [detailUrl('detail-keyless')]: json(
          detailUrl('detail-keyless'),
          detail('detail-keyless', [{ barcode: '1' }, { sku: 'x' }]),
        ),
        [detailUrl('blocked-one')]: json(
          detailUrl('blocked-one'),
          detail('blocked-one'),
        ),
        [detailUrl('detail-blank')]: json(
          detailUrl('detail-blank'),
          detail('detail-blank', [{ barcode: '1' }, { barcode: '' }]),
        ),
        [detailUrl('detail-null')]: json(
          detailUrl('detail-null'),
          detail('detail-null', [{ barcode: null }]),
        ),
      };
      for (const handle of [
        'detail-full-1',
        'detail-full-2',
        'detail-full-3',
      ]) {
        details[detailUrl(handle)] = json(
          detailUrl(handle),
          detail(handle, [{ barcode: '1' }, { barcode: '2' }]),
        );
      }
      const { sample, calls } = await sampleOk({
        [ROBOTS]: okFetch(
          ROBOTS,
          'User-agent: *\nDisallow: /products/blocked-one.js\n',
          { headers: { 'content-type': 'text/plain' } },
        ),
        [LIST]: json(LIST, { products: handles.map((h) => product(h)) }),
        ...details,
      });

      expect(calls.map((c) => c.url)).not.toContain(detailUrl('blocked-one'));
      expect(calls.map((c) => c.url)).not.toContain(detailUrl('beyond-11'));
      const byHandle = Object.fromEntries(
        sample.rows.map((r) => [r.handle, [r.barcode, r.detail]]),
      );
      expect(byHandle).toEqual({
        'detail-404': ['unknown', 'unreadable'],
        'detail-timeout': ['unknown', 'unreadable'],
        'detail-other': ['unknown', 'unreadable'],
        'detail-keyless': ['unknown', 'read'],
        'blocked-one': ['unknown', 'unreadable'],
        'detail-blank': ['missing', 'read'],
        'detail-null': ['missing', 'read'],
        'detail-full-1': ['present', 'read'],
        'detail-full-2': ['present', 'read'],
        'detail-full-3': ['present', 'read'],
        'beyond-11': ['unknown', 'not-sampled'],
        'beyond-12': ['unknown', 'not-sampled'],
      });
      for (const row of sample.rows) {
        if (row.barcode === 'unknown') {
          expect(row.unknown).toContain('missing-barcode');
          expect(row.gaps).not.toContain('missing-barcode');
        }
        if (row.gaps.includes('missing-barcode')) {
          expect(row.detail).toBe('read');
        }
      }
      expect(sample.detailsRead).toBe(6);
      expect(sample.gapCounts['missing-barcode']).toEqual({
        missing: 2,
        unknown: 7,
      });
    });
  });

  describe('robots.txt and the product details', () => {
    const robots = okFetch(ROBOTS, 'User-agent: *\nDisallow: /blocked/\n', {
      headers: { 'content-type': 'text/plain' },
    });

    it('does not read a detail that ends at a URL robots.txt disallows', async () => {
      const { sample } = await sampleOk({
        [ROBOTS]: robots,
        [LIST]: json(LIST, { products: [product('p')] }),
        [detailUrl('p')]: okFetch(detailUrl('p'), JSON.stringify(detail('p')), {
          headers: { 'content-type': 'application/json' },
          finalUrl: `${ORIGIN}/blocked/p.js`,
        }),
      });
      expect(sample.rows[0].detail).toBe('unreadable');
      expect(sample.rows[0].barcode).toBe('unknown');
    });

    it('asks the fetch to judge each redirect hop with robots.txt', async () => {
      const { calls } = await sampleOk({
        [ROBOTS]: robots,
        [LIST]: json(LIST, { products: [product('p')] }),
      });
      const allowUrl = calls.find((c) => c.url === detailUrl('p'))?.options
        ?.allowUrl;
      expect(allowUrl).toBeTypeOf('function');
      expect(allowUrl?.(`${ORIGIN}/blocked/p.js`)).toBe(false);
      expect(allowUrl?.(`${ORIGIN}/products/p.js`)).toBe(true);
    });
  });

  describe('limits', () => {
    const sixty = Array.from({ length: 60 }, (_, i) => product(`p-${i + 1}`));
    const allDetails = Object.fromEntries(
      sixty.map((p) => {
        const url = detailUrl(p.handle as string);
        return [url, json(url, detail(p.handle as string))];
      }),
    );

    it('keeps the first 50 products and requests 10 details', async () => {
      const { sample, calls } = await sampleOk({
        [LIST]: json(LIST, { products: sixty }),
        ...allDetails,
      });
      expect(sample.rows).toHaveLength(CATALOG.maxProducts);
      expect(sample.rows[49].handle).toBe('p-50');
      expect(sample.atLimit).toBe(true);
      expect(calls.filter((c) => c.url.endsWith('.js'))).toHaveLength(10);
      expect(
        sample.rows.slice(10).every((r) => r.detail === 'not-sampled'),
      ).toBe(true);
      expect(sample.requestCount).toBe(CATALOG.maxRequests);
    });

    it('is at the limit when the list holds 50 products, one without a handle', async () => {
      const fifty = [
        without(product('no-handle'), 'handle'),
        ...sixty.slice(0, 49),
      ];
      const { sample } = await sampleOk({
        [LIST]: json(LIST, { products: fifty }),
        ...allDetails,
      });
      expect(sample.rows).toHaveLength(49);
      expect(sample.atLimit).toBe(true);
      expect(catalogSummary(sample)).toMatch(
        new RegExp(
          `^Botside read ${sample.rows.length} of the first ${CATALOG.maxProducts} products of this store's public product data\\. `,
        ),
      );
    });

    it('says it read the first 50 products when the list at the limit left none out', async () => {
      const { sample } = await sampleOk({
        [LIST]: json(LIST, { products: sixty.slice(0, CATALOG.maxProducts) }),
        ...allDetails,
      });
      expect(sample.rows).toHaveLength(CATALOG.maxProducts);
      expect(sample.atLimit).toBe(true);
      expect(catalogSummary(sample)).toMatch(
        new RegExp(
          `^Botside read the first ${CATALOG.maxProducts} products of this store's public product data\\. `,
        ),
      );
    });

    it('gives no row for a handle of dots, counts it toward the limit and requests nothing for it', async () => {
      const fifty = [
        product('.'),
        product('..'),
        ...sixty.slice(0, CATALOG.maxProducts - 2),
      ];
      const { sample, calls } = await sampleOk({
        [LIST]: json(LIST, { products: fifty }),
        ...allDetails,
      });
      expect(sample.rows).toHaveLength(CATALOG.maxProducts - 2);
      expect(sample.rows.map((row) => row.handle)).not.toContain('.');
      expect(sample.rows.map((row) => row.handle)).not.toContain('..');
      expect(sample.atLimit).toBe(true);
      const urls = calls.map((call) => call.url);
      expect(urls).not.toContain(detailUrl('.'));
      expect(urls).not.toContain(detailUrl('..'));
      expect(urls.filter((url) => url.endsWith('.js'))).toHaveLength(
        CATALOG.maxDetails,
      );
    });

    it('stays within a smaller request budget and still gives a sample', async () => {
      const limits = { maxRequests: 5, totalBudgetMs: 20_000 };
      const { sample, calls } = await sampleOk(
        { [LIST]: json(LIST, { products: sixty }), ...allDetails },
        limits,
      );
      expect(sample.rows.slice(0, 10).map((r) => r.detail)).toEqual([
        ...Array<string>(3).fill('read'),
        ...Array<string>(7).fill('unreadable'),
      ]);
      expect(sample.detailsRead).toBe(3);
      expect(sample.requestCount).toBe(5);
      expect(calls.length).toBeLessThanOrEqual(limits.maxRequests);
    });
  });

  describe('hostile data', () => {
    it('encodes a handle in the URLs it requests and reports', async () => {
      const handle = 'a b/../c';
      const { sample, calls } = await sampleOk({
        [LIST]: json(LIST, { products: [product(handle, { title: HOSTILE })] }),
      });
      expect(calls.map((c) => c.url)).toContain(
        `${ORIGIN}/products/a%20b%2F..%2Fc.js`,
      );
      expect(sample.rows[0].url).toBe(`${ORIGIN}/products/a%20b%2F..%2Fc`);
      expect(sample.rows[0].title).toBe(HOSTILE);
      expect(sample.summary).not.toContain(HOSTILE);
    });

    it('skips entries without a usable handle', async () => {
      const loneSurrogate = String.fromCharCode(0xd800);
      const { sample } = await sampleOk({
        [LIST]: json(LIST, {
          products: [
            product(''),
            product(loneSurrogate),
            { ...product('x'), handle: 7 },
            null,
            'a string',
            product('kept'),
          ],
        }),
      });
      expect(sample.rows.map((r) => r.handle)).toEqual(['kept']);
    });

    it('cuts a long title', async () => {
      const row = await rowOf(product('p', { title: 'x'.repeat(5_000) }));
      expect(row.title).toHaveLength(CATALOG.maxTitleChars);
    });
  });
});

describe('catalogSummary', () => {
  const TIDEWATER_SUMMARY =
    "Botside read 12 products from this store's public product data. 2 have a thin description, 2 have fewer than two images, 2 have a variant without a SKU, 2 have no vendor and 2 have no product type. Barcodes could be read for 3 of them, and 1 of those has a variant without one.";

  function rows(n: number, unknown: CatalogGapId[][] = []): CatalogRow[] {
    return Array.from({ length: n }, (_, i) => ({
      handle: `p-${i}`,
      title: '',
      url: `${ORIGIN}/products/p-${i}`,
      descriptionWords: 40,
      images: 2,
      variants: 1,
      sku: 'present',
      vendor: 'present',
      productType: 'present',
      barcode: 'unknown',
      detail: 'not-sampled',
      gaps: [],
      unknown: unknown[i] ?? ['missing-barcode'],
    }));
  }

  it('writes the tidewater sentence from counts', () => {
    expect(
      catalogSummary({
        rows: rows(12),
        atLimit: false,
        detailsRead: 3,
        gapCounts: counts({
          'thin-description': [2, 0],
          'single-image': [2, 0],
          'missing-sku': [2, 0],
          'missing-vendor': [2, 0],
          'missing-product-type': [2, 0],
          'missing-barcode': [1, 9],
        }),
      }),
    ).toBe(TIDEWATER_SUMMARY);
  });

  it('uses the singular for one product', () => {
    expect(
      catalogSummary({
        rows: rows(1),
        atLimit: false,
        detailsRead: 1,
        gapCounts: counts({
          'thin-description': [1, 0],
          'missing-barcode': [0, 0],
        }),
      }),
    ).toBe(
      "Botside read 1 product from this store's public product data. 1 has a thin description. Barcodes could be read for 1 of them, and none of those lacks one.",
    );
  });

  it('says when no rule found a gap, and counts the products it could not check', () => {
    expect(
      catalogSummary({
        rows: rows(4, [
          ['thin-description'],
          [],
          ['missing-vendor', 'single-image'],
          [],
        ]),
        atLimit: false,
        detailsRead: 0,
        gapCounts: counts({
          'thin-description': [0, 1],
          'single-image': [0, 1],
          'missing-vendor': [0, 1],
        }),
      }),
    ).toBe(
      "Botside read 4 products from this store's public product data. None has a thin description, fewer than two images, or a missing SKU, vendor or product type; 2 could not be checked for every rule. Barcodes could not be read for any product.",
    );
  });

  it('adds the count of unchecked products to a list of gaps', () => {
    expect(
      catalogSummary({
        rows: rows(3, [['missing-sku'], [], []]),
        atLimit: false,
        detailsRead: 2,
        gapCounts: counts({
          'single-image': [1, 0],
          'missing-sku': [0, 1],
          'missing-barcode': [2, 0],
        }),
      }),
    ).toBe(
      "Botside read 3 products from this store's public product data. 1 has fewer than two images; 1 could not be checked for every rule. Barcodes could be read for 2 of them, and 2 of those have a variant without one.",
    );
  });

  it('says when it read only the first products', () => {
    expect(
      catalogSummary({
        rows: rows(50),
        atLimit: true,
        detailsRead: 0,
        gapCounts: counts({}),
      }),
    ).toMatch(
      /^Botside read the first 50 products of this store's public product data\. None has .* Barcodes could not be read for any product\.$/,
    );
  });

  it('is one sentence for an empty store', () => {
    expect(
      catalogSummary({
        rows: [],
        atLimit: false,
        detailsRead: 0,
        gapCounts: counts({}),
      }),
    ).toBe("This store's public product data lists no products.");
  });
});
