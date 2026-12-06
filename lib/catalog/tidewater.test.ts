import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '@/fixtures/server';
import { BOT_TOKEN } from '@/lib/site';
import type { CatalogOk, SafeFetch } from '@/lib/types';
import { createFixtureFetch } from '@/test/helpers/fixture-fetch';
import { catalogCsv } from './csv';
import { sampleCatalog } from './shopify';

// The 12 handles of the plan's "Fixture facts" table, in order.
const HANDLES = [
  'ethiopia-guji-250g',
  'colombia-huila-250g',
  'kenya-nyeri-aa-250g',
  'house-espresso-1kg',
  'decaf-sugarcane-250g',
  'guatemala-huehuetenango-250g',
  'sumatra-wet-hulled-250g',
  'ceramic-pour-over-dripper',
  'paper-filters-100',
  'gooseneck-kettle',
  'cold-brew-bottle',
  'tasting-flight',
];
const TIDEWATER_SUMMARY =
  "Botside read 12 products from this store's public product data. 2 have a thin description, 2 have fewer than two images, 2 have a variant without a SKU, 2 have no vendor and 2 have no product type. Barcodes could be read for 3 of them, and 1 of those has a variant without one.";

let server: FixtureServer;
let sample: CatalogOk;
const requestedUrls: string[] = [];

beforeAll(async () => {
  server = await startFixtureServer({ sites: ['tidewater'] });
  const fixtureFetch = createFixtureFetch(server);
  const recording: SafeFetch = (url, options) => {
    requestedUrls.push(url);
    return fixtureFetch(url, options);
  };
  const result = await sampleCatalog('https://tidewater.example', {
    fetch: recording,
    now: () => new Date('2026-12-06T10:00:00Z'),
  });
  if (!result.ok) throw new Error(result.summary);
  sample = result;
});

afterAll(async () => {
  await server.close();
});

describe('the tidewater catalog sample', () => {
  it('reads every product and judges only what it read', () => {
    expect(sample.rows.map((r) => r.handle)).toEqual(HANDLES);
    expect(sample).toMatchObject({
      atLimit: false,
      detailsRead: 3,
      requestCount: 12,
      fetchedAt: '2026-12-06T10:00:00.000Z',
    });
    expect(
      Object.fromEntries(
        sample.rows
          .filter((r) => r.gaps.length > 0)
          .map((r) => [r.handle, r.gaps]),
      ),
    ).toEqual({
      'colombia-huila-250g': ['single-image'],
      'kenya-nyeri-aa-250g': ['thin-description'],
      'house-espresso-1kg': ['missing-sku', 'missing-barcode'],
      'decaf-sugarcane-250g': ['missing-product-type'],
      'guatemala-huehuetenango-250g': ['missing-vendor'],
      'paper-filters-100': ['thin-description', 'single-image'],
      'gooseneck-kettle': ['missing-sku', 'missing-vendor'],
      'cold-brew-bottle': ['missing-product-type'],
    });
    expect(sample.rows.map((r) => r.detail)).toEqual([
      'read',
      'unreadable',
      'unreadable',
      'read',
      'unreadable',
      'unreadable',
      'unreadable',
      'unreadable',
      'unreadable',
      'read',
      'not-sampled',
      'not-sampled',
    ]);
    for (const row of sample.rows) {
      expect(row.unknown).toEqual(
        row.detail === 'read' ? [] : ['missing-barcode'],
      );
    }
    expect(sample.gapCounts['missing-barcode']).toEqual({
      missing: 1,
      unknown: 9,
    });
    expect(sample.summary).toBe(TIDEWATER_SUMMARY);
  });

  it('asks for robots.txt first and then the product list, as BotsideBot', () => {
    const requests = server.requests.filter((r) => r.site === 'tidewater');
    expect(requests[0].path).toBe('/robots.txt');
    expect(requests[1].path).toBe('/products.json');
    expect(new URL(requestedUrls[1]).search).toBe('?limit=50');
    for (const request of requests) {
      expect(request.headers['user-agent']).toContain(BOT_TOKEN);
    }
  });

  it('reads the first product in full', () => {
    expect(sample.rows[0]).toMatchObject({
      descriptionWords: 63,
      images: 3,
      variants: 3,
    });
  });

  it('exports the sample as CSV', () => {
    const lines = catalogCsv(sample).split('\r\n');
    expect(lines.pop()).toBe('');
    expect(lines).toHaveLength(13);
    const espresso = lines.find((l) => l.startsWith('house-espresso-1kg,'));
    expect(espresso?.endsWith('missing-sku; missing-barcode,')).toBe(true);
  });
});
