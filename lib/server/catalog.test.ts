import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { startFixtureServer, type FixtureServer } from '@/fixtures/server';
import { createCatalogCache } from '@/lib/cache/catalog-cache';
import { createReportCache, memoryStore } from '@/lib/cache/report-cache';
import { RATE } from '@/lib/config';
import {
  createConcurrencyGate,
  createRateLimiter,
} from '@/lib/http/rate-limit';
import { catalogCsvPath, reportPath } from '@/lib/pages';
import { CATALOG_NOTICES, refusalMessage } from '@/lib/report/labels';
import { BOT_TOKEN } from '@/lib/site';
import type { AuditReport, SafeFetch } from '@/lib/types';
import { createFixtureFetch } from '@/test/helpers/fixture-fetch';
import { takeSlot, type Caller } from './admission';
import { catalogViewFor, runCatalog } from './catalog';
import { createRuntime } from './runtime';

const TIDEWATER = 'https://tidewater.example/';
const TIDEWATER_ORIGIN = 'https://tidewater.example';
const NORTHLIGHT = 'https://northlight-studio.example/';
const ENV = { BOTSIDE_SITE_URL: 'https://botside.example' };
// The host the test requests come in on: not the environment's, so a test can tell the two apart.
const REQUEST_HOST = 'botside-preview.example';
// The start of a ten-minute rate window, so a test's scans never cross into the next one.
const START = Date.parse('2026-12-06T10:00:00.000Z');
// The sentence `lib/catalog/tidewater.test.ts` pins for the tidewater sample.
const TIDEWATER_SUMMARY =
  "Botside read 12 products from this store's public product data. 2 have a thin description, 2 have fewer than two images, 2 have a variant without a SKU, 2 have no vendor and 2 have no product type. Barcodes could be read for 3 of them, and 1 of those has a variant without one.";
const HASH = 'product-data';

let server: FixtureServer;

beforeAll(async () => {
  server = await startFixtureServer({ sites: ['tidewater', 'northlight'] });
});
afterAll(() => server.close());
afterEach(() => vi.restoreAllMocks());

let nextIp = 1;

/** A caller that is the user's own navigation (a form submitted on Botside), from an address of its own. */
function navigation(patch: Partial<Caller> = {}): Caller {
  return {
    ip: `198.51.100.${nextIp++}`,
    host: REQUEST_HOST,
    userAgent: 'Mozilla/5.0',
    fetchSite: 'same-origin',
    fetchMode: 'navigate',
    prefetch: false,
    referred: true,
    ...patch,
  };
}

/**
 * A runtime of its own over the fixture sites: its fetch counted, every store a memory store
 * on one fake clock. `audited` puts the reports of those URLs into the cache first.
 */
async function catalogRuntime(
  audited: string[] = [TIDEWATER],
  gateSize: number = RATE.concurrency,
) {
  const clock = { now: START };
  const now = () => clock.now;
  const fixtureFetch = createFixtureFetch(server);
  const fetch = vi.fn<SafeFetch>((url, options) => fixtureFetch(url, options));
  const limiter = createRateLimiter(memoryStore({ now }), now);
  const gate = createConcurrencyGate(gateSize);
  const runtime = createRuntime(ENV, {
    fetch,
    cache: createReportCache(memoryStore({ now })),
    catalogs: createCatalogCache(memoryStore({ now })),
    limiter,
    gate,
    now: () => new Date(clock.now),
  });
  const reports: Record<string, AuditReport> = {};
  for (const url of audited) {
    const { result } = await runtime.audit(url);
    if (!result.ok) throw new Error(`could not audit ${url}`);
    reports[url] = result.report;
  }
  fetch.mockClear();
  server.resetRequests();
  const hit = vi.spyOn(limiter, 'hit');
  const run = (
    rawUrl: string,
    caller: Caller = navigation(),
    platform: string | null = null,
  ) => runCatalog(runtime, { rawUrl, platform, caller, env: ENV });
  return { runtime, fetch, hit, gate, limiter, run, reports };
}

/** How many places the gate gives before it is full; they are given back after. */
function freePlaces(gate: ReturnType<typeof createConcurrencyGate>): number {
  const releases: (() => void)[] = [];
  for (;;) {
    const release = gate.tryEnter();
    if (release === null) break;
    releases.push(release);
  }
  for (const release of releases) release();
  return releases.length;
}

describe('runCatalog', () => {
  it('row 1: refuses a URL the policy refuses, with its refusal, fetching nothing', async () => {
    const { fetch, hit, run } = await catalogRuntime([]);
    expect(await run('ftp://tidewater.example/')).toEqual({
      kind: 'problem',
      status: 400,
      code: 'invalid-url',
      message: expect.any(String),
    });
    const outcome = await run('http://127.0.0.1/');
    expect(outcome).toMatchObject({ kind: 'problem', status: 400 });
    expect(fetch).not.toHaveBeenCalled();
    expect(hit).not.toHaveBeenCalled();
  });

  it("row 1: refuses Botside's own pages", async () => {
    const { fetch, run } = await catalogRuntime([]);
    expect(await run(`https://${REQUEST_HOST}/report?url=x`)).toEqual({
      kind: 'problem',
      status: 400,
      code: 'self-scan',
      message: refusalMessage({ code: 'self-scan', reason: 'own-pages' }),
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("row 1 (Review Focus 5): refuses BotsideBot's user agent, fetching nothing", async () => {
    const { fetch, hit, run } = await catalogRuntime();
    const caller = navigation({ userAgent: `Mozilla/5.0 (${BOT_TOKEN}/1.0)` });
    expect(await run(TIDEWATER, caller)).toEqual({
      kind: 'problem',
      status: 400,
      code: 'self-scan',
      message: refusalMessage({ code: 'self-scan', reason: 'own-bot' }),
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(hit).not.toHaveBeenCalled();
  });

  it('row 2: sends a URL without a cached report back with no-report', async () => {
    const { fetch, hit, run } = await catalogRuntime([]);
    expect(await run('https://tidewater.example/?utm_source=x')).toEqual({
      kind: 'redirect',
      location: reportPath(TIDEWATER, { catalog: 'no-report', hash: HASH }),
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(hit).not.toHaveBeenCalled();
  });

  it('row 2: a URL without a report is sent back with no-report even when its origin has a sample', async () => {
    const { fetch, hit, run } = await catalogRuntime();
    await run(TIDEWATER);
    fetch.mockClear();
    hit.mockClear();
    expect(await run('https://tidewater.example/?e2e=other')).toEqual({
      kind: 'redirect',
      location: reportPath('https://tidewater.example/?e2e=other', {
        catalog: 'no-report',
        hash: HASH,
      }),
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(hit).not.toHaveBeenCalled();
  });

  it('row 3: sends a report that is not Shopify back with not-shopify, fetching nothing', async () => {
    const { fetch, hit, run } = await catalogRuntime([NORTHLIGHT]);
    expect(await run(NORTHLIGHT)).toEqual({
      kind: 'redirect',
      location: reportPath(NORTHLIGHT, { catalog: 'not-shopify', hash: HASH }),
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(hit).not.toHaveBeenCalled();
  });

  it('row 3: a chosen platform that is not Shopify wins over a detected Shopify', async () => {
    const { fetch, run } = await catalogRuntime();
    expect(await run(TIDEWATER, navigation(), 'webflow')).toEqual({
      kind: 'redirect',
      location: reportPath(TIDEWATER, {
        platform: 'webflow',
        catalog: 'not-shopify',
        hash: HASH,
      }),
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('row 6: samples the store as BotsideBot, caches it and frees the gate', async () => {
    const { runtime, gate, run } = await catalogRuntime();
    expect(await run(TIDEWATER)).toEqual({
      kind: 'redirect',
      location: reportPath(TIDEWATER, { hash: HASH }),
    });

    const requests = server.requests.filter((r) => r.site === 'tidewater');
    expect(requests[0].path).toBe('/robots.txt');
    expect(requests[1].path).toBe('/products.json');
    expect(requests.slice(2).map((r) => r.path)).toHaveLength(10);
    for (const request of requests.slice(2)) {
      expect(request.path).toMatch(/^\/products\/[a-z0-9-]+\.js$/);
    }
    for (const request of requests) {
      expect(request.headers['user-agent']).toContain(BOT_TOKEN);
    }
    const sample = await runtime.catalogs.get(TIDEWATER_ORIGIN);
    expect(sample).toMatchObject({ ok: true, summary: TIDEWATER_SUMMARY });
    expect(freePlaces(gate)).toBe(RATE.concurrency);
  });

  it('row 6: asks for the product list with limit=50', async () => {
    const { fetch, run } = await catalogRuntime();
    await run(TIDEWATER);
    const list = fetch.mock.calls
      .map(([url]) => new URL(url))
      .find((url) => url.pathname === '/products.json');
    expect(list?.search).toBe('?limit=50');
  });

  it("row 6 (Review Focus 5): every fetch carries Botside's own origins with the request's host", async () => {
    const { fetch, run } = await catalogRuntime();
    await run(TIDEWATER);
    expect(fetch).toHaveBeenCalled();
    for (const [, options] of fetch.mock.calls) {
      expect(options?.selfOrigins).toEqual(
        expect.arrayContaining([
          'https://botside.example',
          `https://${REQUEST_HOST}`,
        ]),
      );
    }
  });

  it('row 6: counts one scan against the client and the site', async () => {
    const { hit, run } = await catalogRuntime();
    const caller = navigation();
    await run(TIDEWATER, caller);
    expect(hit.mock.calls.map(([key]) => key)).toEqual([
      `ip:${caller.ip}`,
      'host:tidewater.example',
    ]);
  });

  it('row 4 (Review Focus 5): another URL on the same origin reuses the sample, fetching and counting nothing', async () => {
    const other = 'https://tidewater.example/?e2e=other';
    const { runtime, fetch, hit, run, reports } = await catalogRuntime([
      TIDEWATER,
      other,
    ]);
    await run(TIDEWATER);
    fetch.mockClear();
    hit.mockClear();
    expect(await run(other)).toEqual({
      kind: 'redirect',
      location: reportPath(other, { hash: HASH }),
    });
    expect(
      await catalogViewFor(runtime, {
        report: reports[other],
        shown: 'shopify',
        platform: null,
        notice: null,
        sort: 'gaps',
      }),
    ).toMatchObject({ kind: 'sample', summary: TIDEWATER_SUMMARY });
    expect(await run(TIDEWATER)).toEqual({
      kind: 'redirect',
      location: reportPath(TIDEWATER, { hash: HASH }),
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(hit).not.toHaveBeenCalled();
  });

  it('row 5 (Review Focus 5): a full gate sends the browser back with busy, fetching and counting nothing', async () => {
    const { fetch, hit, gate, run } = await catalogRuntime([TIDEWATER], 1);
    const release = gate.tryEnter();
    expect(release).not.toBeNull();
    expect(await run(TIDEWATER)).toEqual({
      kind: 'redirect',
      location: reportPath(TIDEWATER, { catalog: 'busy', hash: HASH }),
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(hit).not.toHaveBeenCalled();
    release?.();
  });

  it("row 5 (Review Focus 5): with the site's scans of the window used up, rate-limited, fetching nothing", async () => {
    const { runtime, fetch, run } = await catalogRuntime();
    for (let n = 0; n < RATE.perHostScans; n++) {
      const slot = await takeSlot(runtime, navigation(), 'tidewater.example');
      expect(slot.ok).toBe(true);
      if (slot.ok) slot.release();
    }
    expect(await run(TIDEWATER)).toEqual({
      kind: 'redirect',
      location: reportPath(TIDEWATER, { catalog: 'rate-limited', hash: HASH }),
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("row 5: with the client's scans of the window used up, rate-limited, fetching nothing", async () => {
    const { runtime, fetch, hit, run } = await catalogRuntime();
    const caller = navigation();
    // Each on a host of its own, so only the client's count runs out.
    for (let n = 0; n < RATE.perIpScans; n++) {
      const slot = await takeSlot(runtime, caller, `site-${n}.example`);
      expect(slot.ok).toBe(true);
      if (slot.ok) slot.release();
    }
    hit.mockClear();
    expect(await run(TIDEWATER, caller)).toEqual({
      kind: 'redirect',
      location: reportPath(TIDEWATER, { catalog: 'rate-limited', hash: HASH }),
    });
    expect(fetch).not.toHaveBeenCalled();
    // Another client is not held back by this one's count.
    expect(await run(TIDEWATER)).toEqual({
      kind: 'redirect',
      location: reportPath(TIDEWATER, { hash: HASH }),
    });
  });

  it('samples only for an own navigation: any other caller is sent back to the offer, fetching and counting nothing', async () => {
    const { runtime, fetch, hit, run } = await catalogRuntime();
    const strangers = [
      navigation({ fetchSite: null, fetchMode: null, referred: false }),
      navigation({ fetchSite: 'none' }),
      navigation({ fetchMode: 'cors' }),
      navigation({ prefetch: true }),
      navigation({ referred: false }),
    ];
    for (const caller of strangers) {
      expect(await run(TIDEWATER, caller)).toEqual({
        kind: 'redirect',
        location: reportPath(TIDEWATER, { hash: HASH }),
      });
    }
    expect(fetch).not.toHaveBeenCalled();
    expect(hit).not.toHaveBeenCalled();
    expect(await runtime.catalogs.get(TIDEWATER_ORIGIN)).toBeNull();
  });

  it('a chosen Shopify platform samples a store that is not Shopify, and caches its failure', async () => {
    const { runtime, fetch, run, reports } = await catalogRuntime([NORTHLIGHT]);
    expect(await run(NORTHLIGHT, navigation(), 'shopify')).toEqual({
      kind: 'redirect',
      location: reportPath(NORTHLIGHT, { platform: 'shopify', hash: HASH }),
    });
    expect(fetch).toHaveBeenCalled();
    const origin = 'https://northlight-studio.example';
    const sample = await runtime.catalogs.get(origin);
    expect(sample).toMatchObject({ ok: false, reason: 'not-found' });

    const view = await catalogViewFor(runtime, {
      report: reports[NORTHLIGHT],
      shown: 'shopify',
      platform: 'shopify',
      notice: null,
      sort: 'gaps',
    });
    expect(view).toEqual({
      kind: 'unavailable',
      summary: sample?.summary,
    });
  });

  it('logs a throw as catalog-failed and answers it as busy', async () => {
    const { runtime, run } = await catalogRuntime();
    vi.spyOn(runtime, 'peek').mockRejectedValue(new Error('store exploded'));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await run(TIDEWATER)).toEqual({
      kind: 'redirect',
      location: reportPath(TIDEWATER, { catalog: 'busy', hash: HASH }),
    });
    expect(logged).toHaveBeenCalledTimes(1);
    expect(String(logged.mock.calls[0][0])).toContain('"catalog-failed"');
  });

  it('releases the slot when the sample throws', async () => {
    const { runtime, gate, run } = await catalogRuntime([TIDEWATER], 1);
    vi.spyOn(runtime.catalogs, 'set').mockRejectedValue(new Error('full'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await run(TIDEWATER)).toMatchObject({ kind: 'redirect' });
    expect(freePlaces(gate)).toBe(1);
  });
});

describe('catalogViewFor', () => {
  async function viewRuntime() {
    const setup = await catalogRuntime();
    const report = setup.reports[TIDEWATER];
    const view = (patch: Partial<Parameters<typeof catalogViewFor>[1]> = {}) =>
      catalogViewFor(setup.runtime, {
        report,
        shown: 'shopify',
        platform: null,
        notice: null,
        sort: 'gaps',
        ...patch,
      });
    return { ...setup, report, view };
  }

  it('shows nothing for a report shown on another platform', async () => {
    const { view } = await viewRuntime();
    expect(await view({ shown: 'webflow', platform: 'webflow' })).toEqual({
      kind: 'none',
    });
  });

  it('shows a cached sample as a table sorted on the server', async () => {
    const { run, view } = await viewRuntime();
    await run(TIDEWATER);
    const shown = await view({ sort: 'title', notice: 'busy' });
    if (shown.kind !== 'sample') throw new Error(shown.kind);
    expect(shown.summary).toBe(TIDEWATER_SUMMARY);
    expect(shown.rows).toHaveLength(12);
    const titles = shown.rows.map((row) => row.title);
    expect(titles).toEqual(
      titles.toSorted((a, b) =>
        a.localeCompare(b, 'en', { sensitivity: 'base' }),
      ),
    );
    expect(shown.csvHref).toBe(catalogCsvPath(TIDEWATER));
    expect(shown.sort?.key).toBe('title');
    for (const [key, href] of Object.entries(shown.sort?.hrefs ?? {})) {
      expect(href).toContain(`sort=${key}`);
      expect(href.endsWith('#product-data')).toBe(true);
    }
  });

  it('keeps the chosen platform in the sort links', async () => {
    const { run, view } = await viewRuntime();
    await run(TIDEWATER);
    const shown = await view({ platform: 'shopify' });
    if (shown.kind !== 'sample') throw new Error(shown.kind);
    expect(shown.sort?.hrefs.words).toBe(
      reportPath(TIDEWATER, {
        platform: 'shopify',
        sort: 'words',
        hash: HASH,
      }),
    );
  });

  it('shows the notice with the offer when there is no sample', async () => {
    const { view } = await viewRuntime();
    expect(await view({ notice: 'rate-limited', platform: 'shopify' })).toEqual(
      {
        kind: 'refused',
        message: CATALOG_NOTICES['rate-limited'],
        url: TIDEWATER,
        platform: 'shopify',
      },
    );
  });

  it('offers the sample otherwise', async () => {
    const { view } = await viewRuntime();
    expect(await view()).toEqual({
      kind: 'offer',
      url: TIDEWATER,
      platform: null,
    });
  });

  it('reads a cache that fails as no sample', async () => {
    const { runtime, view } = await viewRuntime();
    vi.spyOn(runtime.catalogs, 'get').mockRejectedValue(new Error('down'));
    expect(await view()).toEqual({
      kind: 'offer',
      url: TIDEWATER,
      platform: null,
    });
  });
});
