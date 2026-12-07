import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';
import { startFixtureServer, type FixtureServer } from '@/fixtures/server';
import { memoryStore } from '@/lib/cache/report-cache';
import { sampleCatalog } from '@/lib/catalog/shopify';
import { catalogCsv } from '@/lib/catalog/csv';
import { RATE } from '@/lib/config';
import { createRateLimiter } from '@/lib/http/rate-limit';
import { getRuntime } from '@/lib/server/runtime';
import { BOT_TOKEN } from '@/lib/site';
import type { AuditReport, CatalogOk, CatalogSample } from '@/lib/types';
import { createFixtureFetch } from '@/test/helpers/fixture-fetch';
import { makeReport } from '@/test/helpers/report';
import { DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT } from './route';

/*
 * The catalog route against this process's runtime, with its report cache, its sample cache,
 * its fetch and its scan counters stubbed per test: the fetch reaches the tidewater fixture
 * site, samples live in a map of each test's own, and scans are counted in a store of each
 * test's own on a fixed clock. The gate is the runtime's own.
 */

const ENDPOINT = 'http://127.0.0.1:3100/api/catalog';
const STORE = 'https://tidewater.example/';
const ORIGIN = 'https://tidewater.example';
const runtime = getRuntime();

// The headers a browser sends with a form submitted on Botside: the user's own navigation.
const FORM_NAVIGATION = {
  'sec-fetch-site': 'same-origin',
  'sec-fetch-mode': 'navigate',
  referer: `${ENDPOINT.replace('/api/catalog', '')}/report?url=x`,
};

let server: FixtureServer;
let okSample: CatalogOk;
let samples: Map<string, CatalogSample>;
let peek: MockInstance<typeof runtime.peek>;
let catalogGet: MockInstance<typeof runtime.catalogs.get>;
let catalogSet: MockInstance<typeof runtime.catalogs.set>;
let fetch: MockInstance<typeof runtime.fetch>;
let hit: MockInstance<typeof runtime.limiter.hit>;

/** A report of the tidewater store's home page, detected as `platform`. */
function storeReport(platform: AuditReport['detection']['platform']) {
  const report = makeReport();
  return {
    ...report,
    url: STORE,
    origin: ORIGIN,
    host: 'tidewater.example',
    detection: { ...report.detection, platform },
  };
}

beforeAll(async () => {
  server = await startFixtureServer({ sites: ['tidewater'] });
  const sample = await sampleCatalog(ORIGIN, {
    fetch: createFixtureFetch(server),
  });
  if (!sample.ok) throw new Error(sample.summary);
  okSample = sample;
});
afterAll(() => server.close());

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-06T12:00:30Z'));
  samples = new Map();
  peek = vi.spyOn(runtime, 'peek').mockResolvedValue(null);
  catalogGet = vi
    .spyOn(runtime.catalogs, 'get')
    .mockImplementation(async (origin) => samples.get(origin) ?? null);
  catalogSet = vi
    .spyOn(runtime.catalogs, 'set')
    .mockImplementation(async (origin, sample) => {
      samples.set(origin, sample);
    });
  const fixtureFetch = createFixtureFetch(server);
  fetch = vi
    .spyOn(runtime, 'fetch')
    .mockImplementation((url, options) => fixtureFetch(url, options));
  hit = vi
    .spyOn(runtime.limiter, 'hit')
    .mockImplementation(createRateLimiter(memoryStore()).hit);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** Posts `fields` as a form to the route. */
function post(
  fields: Record<string, string>,
  headers: Record<string, string> = FORM_NAVIGATION,
): Promise<Response> {
  return POST(
    new Request(ENDPOINT, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        ...headers,
      },
      body: new URLSearchParams(fields).toString(),
    }),
  );
}

/** GETs the route with the query `params`. */
function get(
  params: Record<string, string>,
  headers: Record<string, string> = {},
): Promise<Response> {
  const query = new URLSearchParams(params).toString();
  return GET(new Request(`${ENDPOINT}?${query}`, { headers }));
}

async function codeOf(res: Response): Promise<unknown> {
  return ((await res.json()) as { code?: unknown }).code;
}

/** The location of a 303, as the browser reads it: a path, query and hash. */
function locationOf(res: Response): URL {
  expect(res.status).toBe(303);
  const location = res.headers.get('location') ?? '';
  expect(location.startsWith('/report?url=')).toBe(true);
  expect(location.endsWith('#product-data')).toBe(true);
  return new URL(location, 'https://botside.example');
}

describe('POST /api/catalog', () => {
  it('refuses a request from another site with 403', async () => {
    const res = await post(
      { url: STORE },
      { ...FORM_NAVIGATION, 'sec-fetch-site': 'cross-site' },
    );
    expect(res.status).toBe(403);
    expect(await codeOf(res)).toBe('cross-site');
    expect(peek).not.toHaveBeenCalled();
  });

  it('refuses a body that is not a form with 415', async () => {
    const res = await POST(
      new Request(ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...FORM_NAVIGATION },
        body: JSON.stringify({ url: STORE }),
      }),
    );
    expect(res.status).toBe(415);
    expect(await codeOf(res)).toBe('invalid-request');
  });

  it('accepts a form content type with parameters', async () => {
    const res = await POST(
      new Request(ENDPOINT, {
        method: 'POST',
        headers: {
          'content-type': 'Application/X-WWW-Form-Urlencoded; charset=UTF-8',
          ...FORM_NAVIGATION,
        },
        body: new URLSearchParams({ url: STORE }).toString(),
      }),
    );
    expect(locationOf(res).searchParams.get('catalog')).toBe('no-report');
  });

  it('refuses a body over 8 KB with 413', async () => {
    const res = await post({ url: `${STORE}?q=${'a'.repeat(9000)}` });
    expect(res.status).toBe(413);
    expect(await codeOf(res)).toBe('invalid-request');
    expect(peek).not.toHaveBeenCalled();
  });

  it('refuses a chunked body over 8 KB with 413, before reading it all', async () => {
    let pulled = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(4096).fill(0x61));
        if (pulled > 10) controller.close();
      },
    });
    const res = await POST(
      new Request(ENDPOINT, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          ...FORM_NAVIGATION,
        },
        body,
        duplex: 'half',
      } as RequestInit),
    );
    expect(res.status).toBe(413);
    expect(pulled).toBeLessThan(10);
  });

  it('refuses a form without a url field with 400', async () => {
    const res = await post({ platform: 'shopify' });
    expect(res.status).toBe(400);
    expect(await codeOf(res)).toBe('invalid-request');
  });

  it("answers runCatalog's problem: a request from BotsideBot is 400 self-scan", async () => {
    const res = await post(
      { url: STORE },
      { ...FORM_NAVIGATION, 'user-agent': `Mozilla/5.0 (${BOT_TOKEN}/1.0)` },
    );
    expect(res.status).toBe(400);
    expect(res.headers.get('content-type')).toBe('application/problem+json');
    expect(await codeOf(res)).toBe('self-scan');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sends an address without a report back to it with no-report and no-store', async () => {
    const res = await post({ url: STORE });
    expect(res.headers.get('cache-control')).toBe('no-store');
    const location = locationOf(res);
    expect(location.searchParams.get('url')).toBe(STORE);
    expect(location.searchParams.get('catalog')).toBe('no-report');
    expect(fetch).not.toHaveBeenCalled();
    expect(hit).not.toHaveBeenCalled();
  });

  it('keeps a chosen platform in the redirect', async () => {
    peek.mockResolvedValue(storeReport('webflow'));
    const location = locationOf(
      await post({ url: STORE, platform: 'shopify' }),
    );
    expect(location.searchParams.get('platform')).toBe('shopify');
    expect(location.searchParams.has('catalog')).toBe(false);
    expect(fetch).toHaveBeenCalled();
  });

  it('samples a Shopify report for a submitted form, caches the sample and sends the browser to the table', async () => {
    peek.mockResolvedValue(storeReport('shopify'));
    const res = await post({ url: STORE });
    const location = locationOf(res);
    expect(location.searchParams.get('url')).toBe(STORE);
    expect(location.searchParams.has('catalog')).toBe(false);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(catalogSet).toHaveBeenCalledTimes(1);
    expect(samples.get(ORIGIN)).toMatchObject({ ok: true });
    expect(hit).toHaveBeenCalledTimes(2);
    expect(runtime.gate.isFull()).toBe(false);
  });

  it('samples nothing for a post that is not a submitted form, and sends it to the offer', async () => {
    peek.mockResolvedValue(storeReport('shopify'));
    const location = locationOf(await post({ url: STORE }, {}));
    expect(location.searchParams.has('catalog')).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect(hit).not.toHaveBeenCalled();
    expect(catalogSet).not.toHaveBeenCalled();
  });

  it('sends the browser back with busy when every slot is taken', async () => {
    peek.mockResolvedValue(storeReport('shopify'));
    const releases = Array.from({ length: RATE.concurrency }, () =>
      runtime.gate.tryEnter(),
    );
    try {
      const location = locationOf(await post({ url: STORE }));
      expect(location.searchParams.get('catalog')).toBe('busy');
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      for (const release of releases) release?.();
    }
  });

  it('answers 405 with Allow to every other method', async () => {
    for (const handler of [HEAD, PUT, PATCH, DELETE, OPTIONS]) {
      const res = handler();
      expect(res.status).toBe(405);
      expect(res.headers.get('allow')).toBe('GET, POST');
    }
  });
});

describe('GET /api/catalog', () => {
  afterEach(() => {
    expect(fetch).not.toHaveBeenCalled();
    expect(hit).not.toHaveBeenCalled();
  });

  it('refuses a request from another site with 403', async () => {
    const res = await get({ url: STORE }, { 'sec-fetch-site': 'same-site' });
    expect(res.status).toBe(403);
    expect(await codeOf(res)).toBe('cross-site');
  });

  it('refuses a request without a url with 400', async () => {
    const res = await get({});
    expect(res.status).toBe(400);
    expect(await codeOf(res)).toBe('invalid-request');
  });

  it('refuses a URL the policy refuses with 400', async () => {
    const res = await get({ url: 'http://127.0.0.1/' });
    expect(res.status).toBe(400);
    expect(peek).not.toHaveBeenCalled();
  });

  it('answers 404 when no report is cached', async () => {
    const res = await get({ url: STORE });
    expect(res.status).toBe(404);
    expect(await codeOf(res)).toBe('not-found');
  });

  it('answers 404 when no sample that read the data is cached', async () => {
    peek.mockResolvedValue(storeReport('shopify'));
    expect((await get({ url: STORE })).status).toBe(404);
    samples.set(ORIGIN, {
      ok: false,
      origin: ORIGIN,
      fetchedAt: '2026-12-06T12:00:00.000Z',
      reason: 'not-found',
      summary: 'Not read.',
    });
    const res = await get({ url: STORE });
    expect(res.status).toBe(404);
    expect(await codeOf(res)).toBe('not-found');
  });

  it('answers the cached sample as a CSV file', async () => {
    peek.mockResolvedValue(storeReport('shopify'));
    samples.set(ORIGIN, okSample);
    const res = await get({ url: STORE });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="botside-products-tidewater.example.csv"',
    );
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.text();
    expect(body).toBe(catalogCsv(okSample));
    expect(body.split('\r\n')[0]).toBe(
      'handle,title,url,description_words,images,variants,sku,vendor,product_type,barcode,gaps,could_not_check',
    );
    expect(catalogGet).toHaveBeenCalledWith(ORIGIN);
  });

  it('logs a failure and answers 500', async () => {
    peek.mockRejectedValue(new Error('store exploded'));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await get({ url: STORE });
    expect(res.status).toBe(500);
    expect(await codeOf(res)).toBe('internal');
    expect(logged).toHaveBeenCalledTimes(1);
  });
});
