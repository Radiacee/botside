import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { startFixtureServer, type FixtureServer } from '@/fixtures/server';
import { LIMITS } from '@/lib/config';
import { UNKNOWN_DETECTION } from '@/lib/detect/platform';
import { FETCH_IDS, type FetchId } from '@/lib/ids';
import type {
  AuditInput,
  CollectionPlan,
  FetchResult,
  SafeFetch,
  Snapshot,
} from '@/lib/types';
import { createFixtureFetch } from '@/test/helpers/fixture-fetch';
import { okFetch, vercelChallenge } from '@/test/helpers/snapshot';
import { collect, emptyPage, type CollectDeps } from './collect';
import { buildReport } from '@/lib/report/build-report';
import { readableProductContext } from './facts';
import { scoreChecks } from './score';

const AUX = { maxBytes: LIMITS.maxAuxBytes };
const PAGE = { maxBytes: LIMITS.maxHtmlBytes };
// Every fetch carries the collection's deadline, and every fetch after robots.txt also
// carries robots.txt's verdict on each redirect hop.
const TIMED = { signal: expect.any(AbortSignal) };
const GATED = { ...TIMED, allowUrl: expect.any(Function) };

let server: FixtureServer;
let fixtureFetch: SafeFetch;

beforeAll(async () => {
  server = await startFixtureServer({
    sites: [
      'tidewater',
      'fernhill',
      'closed',
      'flaky',
      'catchall',
      'guarded',
      'behaviors',
    ],
  });
  fixtureFetch = createFixtureFetch(server);
});
afterAll(() => server.close());
beforeEach(() => server.resetRequests());

/** The audit input for an already normalised URL. */
function auditInput(raw: string): AuditInput {
  const url = new URL(raw);
  return {
    raw,
    url: url.href,
    origin: url.origin,
    host: url.host,
    pathAndQuery: `${url.pathname}${url.search}`,
  };
}

/** Collects a fixture site's page through the real `SafeFetch`. */
function collectFixture(url: string, deps?: Omit<CollectDeps, 'fetch'>) {
  return collect(auditInput(url), { fetch: fixtureFetch, ...deps });
}

/** The paths a fixture site was asked for, in the order they arrived. */
function requested(slug: string): string[] {
  return server.requests
    .filter((request) => request.site === slug)
    .map((request) => request.path);
}

/** Each record's outcome: its HTTP status, or the code of its failure. */
function outcomes(s: Snapshot): Partial<Record<FetchId, number | string>> {
  const summary: Partial<Record<FetchId, number | string>> = {};
  for (const id of FETCH_IDS) {
    const result = s.records[id]?.result;
    if (result) summary[id] = result.ok ? result.status : result.code;
  }
  return summary;
}

/**
 * Waits for every task and checks that each settled with its record in the snapshot, or with
 * null when the snapshot has none. A task that never settles times the test out.
 */
async function expectTasksSettled(plan: CollectionPlan, s: Snapshot) {
  for (const id of FETCH_IDS) {
    expect(await plan.tasks[id]).toBe(s.records[id] ?? null);
  }
}

/** A `SafeFetch` over canned responses by URL; any other URL answers 404. */
function stubSite(responses: Record<string, FetchResult>) {
  return vi.fn<SafeFetch>(
    async (url) =>
      responses[url] ??
      okFetch(url, 'Not found', {
        status: 404,
        headers: { 'content-type': 'text/plain' },
      }),
  );
}

/** A Shopify store's home at https://shop.example/ and its `/products.json` body. */
function shopifyStore(productsJson: string): Record<string, FetchResult> {
  return {
    'https://shop.example/': okFetch(
      'https://shop.example/',
      '<!doctype html><html><body><h1>Shop</h1></body></html>',
      { headers: { 'content-type': 'text/html', 'powered-by': 'Shopify' } },
    ),
    'https://shop.example/products.json?limit=5': okFetch(
      'https://shop.example/products.json?limit=5',
      productsJson,
      { headers: { 'content-type': 'application/json' } },
    ),
  };
}

describe('collect', () => {
  it('reads a Shopify store home robots-first, fetches all nine files and samples a product (tidewater)', async () => {
    const plan = collectFixture('https://tidewater.example/', {
      now: () => new Date('2026-12-05T12:00:00.000Z'),
    });
    const s = await plan.snapshot;

    expect(s.fetchedAt).toBe('2026-12-05T12:00:00.000Z');
    const urls = Object.fromEntries(
      FETCH_IDS.map((id) => [id, s.records[id]?.url]),
    );
    expect(urls).toEqual({
      robots: 'https://tidewater.example/robots.txt',
      page: 'https://tidewater.example/',
      sitemap: 'https://tidewater.example/sitemap.xml',
      llms: 'https://tidewater.example/llms.txt',
      agentsMd: 'https://tidewater.example/agents.md',
      ucp: 'https://tidewater.example/.well-known/ucp',
      markdown: 'https://tidewater.example/',
      productsJson: 'https://tidewater.example/products.json?limit=5',
      productPage: 'https://tidewater.example/products/ethiopia-guji-250g',
    });
    for (const id of FETCH_IDS) {
      expect(await plan.tasks[id]).toBe(s.records[id]);
    }
    expect(requested('tidewater')[0]).toBe('/robots.txt');
    expect(s.detection.platform).toBe('shopify');
    expect([s.siteType, s.pageType]).toEqual(['store', 'home']);
    expect(s.productPage?.url).toBe(
      'https://tidewater.example/products/ethiopia-guji-250g',
    );
    expect(s.productPage?.product?.nodeType).toBe('ProductGroup');
    // Both pages keep their HTML for later widget detection.
    expect(s.page.html).toContain('<title>Tidewater Coffee Roasters');
    expect(s.productPage?.html).toContain('"@type": "ProductGroup"');
    expect(s.agentsMd).not.toBeNull();
    expect(s.requestCount).toBe(9);
    expect(s.budgetExhausted).toBe(false);
  });

  it('caps auxiliary files at maxAuxBytes and pages at maxHtmlBytes, asks for Markdown on the probe, holds every fetch to one deadline, and has robots.txt judge the redirects of every later fetch', async () => {
    const fetch = vi.fn<SafeFetch>(fixtureFetch);
    await collect(auditInput('https://tidewater.example/'), { fetch }).snapshot;

    const [robotsCall, ...laterCalls] = fetch.mock.calls;
    expect(robotsCall).toEqual([
      'https://tidewater.example/robots.txt',
      { ...AUX, ...TIMED },
    ]);
    const deadlines = new Set(
      fetch.mock.calls.map(([, options]) => options?.signal),
    );
    expect(deadlines.size).toBe(1);
    expect(laterCalls).toHaveLength(8);
    expect(laterCalls).toEqual(
      expect.arrayContaining([
        ['https://tidewater.example/', { ...PAGE, ...GATED }],
        ['https://tidewater.example/sitemap.xml', { ...AUX, ...GATED }],
        ['https://tidewater.example/llms.txt', { ...AUX, ...GATED }],
        ['https://tidewater.example/agents.md', { ...AUX, ...GATED }],
        ['https://tidewater.example/.well-known/ucp', { ...AUX, ...GATED }],
        [
          'https://tidewater.example/',
          { accept: 'text/markdown', ...PAGE, ...GATED },
        ],
        [
          'https://tidewater.example/products.json?limit=5',
          { ...AUX, ...GATED },
        ],
        [
          'https://tidewater.example/products/ethiopia-guji-250g',
          { ...PAGE, ...GATED },
        ],
      ]),
    );
    // Each gate is tidewater's robots.txt, which disallows /cart.
    for (const [, options] of laterCalls) {
      expect(options?.allowUrl?.('https://tidewater.example/cart')).toBe(false);
      expect(options?.allowUrl?.('https://tidewater.example/pages/about')).toBe(
        true,
      );
    }
  });

  it('samples nothing for a product page and fetches no agents.md off Shopify (fernhill)', async () => {
    const plan = collectFixture(
      'https://fernhill-botanics.example/product/monstera-deliciosa/',
    );
    const s = await plan.snapshot;

    expect(s.pageType).toBe('product');
    expect(requested('fernhill').sort()).toEqual([
      '/.well-known/ucp',
      '/llms.txt',
      '/product/monstera-deliciosa/',
      '/product/monstera-deliciosa/',
      '/robots.txt',
      '/wp-sitemap.xml',
    ]);
    for (const id of ['productsJson', 'productPage', 'agentsMd'] as const) {
      expect(await plan.tasks[id]).toBeNull();
      expect(s.records).not.toHaveProperty(id);
    }
    expect(s.productPage).toBeNull();
    expect(s.agentsMd).toBeNull();
  });

  it('fetches nothing robots.txt disallows, names what it declined, and does not count it (closed)', async () => {
    const s = await collectFixture('https://closed-door.example/').snapshot;

    expect(s.records.page?.result).toEqual({
      ok: false,
      code: 'robots-disallowed',
      url: 'https://closed-door.example/',
      ms: 0,
    });
    expect(requested('closed')).toEqual(['/robots.txt']);
    expect(s.page.facts).toBeNull();
    expect(outcomes(s)).toEqual({
      robots: 200,
      page: 'robots-disallowed',
      sitemap: 'robots-disallowed',
      llms: 'robots-disallowed',
      markdown: 'robots-disallowed',
    });
    // Each refusal names the URL robots.txt disallowed: here, the one not requested.
    for (const { url, result } of Object.values(s.records)) {
      if (!result.ok) expect(result.url).toBe(url);
    }
    expect(s.requestCount).toBe(1);
  });

  it('fetches nothing else when robots.txt is unreachable (flaky)', async () => {
    const s = await collectFixture('https://flaky-robots.example/').snapshot;

    expect(s.robots.state).toBe('unreachable');
    expect(requested('flaky')).toEqual(['/robots.txt']);
    expect(outcomes(s)).toEqual({
      robots: 503,
      page: 'robots-disallowed',
      sitemap: 'robots-disallowed',
      llms: 'robots-disallowed',
      markdown: 'robots-disallowed',
    });
  });

  it('fetches nothing else when a bot challenge answers for robots.txt', async () => {
    // A headless store on Vercel challenges BotsideBot's first request (calibration, first run).
    const fetch = stubSite({
      'https://shop.example/robots.txt': vercelChallenge(
        'https://shop.example/robots.txt',
      ),
    });
    const plan = collect(auditInput('https://shop.example/'), { fetch });
    const s = await plan.snapshot;

    expect(s.robots).toEqual({ state: 'unreachable', file: null });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(outcomes(s)).toEqual({
      robots: 429,
      page: 'robots-disallowed',
      sitemap: 'robots-disallowed',
      llms: 'robots-disallowed',
      markdown: 'robots-disallowed',
    });
    expect(s.requestCount).toBe(1);
    await expectTasksSettled(plan, s);
  });

  it('reads HTML served at every path as no robots.txt, no llms.txt and no valid sitemap (catchall)', async () => {
    const s = await collectFixture('https://catchall-spa.example/').snapshot;

    expect(s.robots.state).toBe('absent');
    expect(s.llms.state).toBe('absent');
    expect(s.sitemap?.kind).toBe('invalid');
  });

  it('notes a bot challenge without reading the page (guarded)', async () => {
    const s = await collectFixture('https://guarded-shop.example/').snapshot;

    expect(s.page.challenge.challenged).toBe(true);
    expect(s.page.facts).toBeNull();
    expect(s.detection).toEqual(UNKNOWN_DETECTION);
  });

  it.each([
    [
      'a 404 page',
      okFetch(
        'https://shop.example/',
        '<!doctype html><html><body><h1>Not found</h1></body></html>',
        { status: 404 },
      ),
    ],
    [
      // A 3xx without a Location header is a final answer, not a redirect.
      'a 304 answer',
      okFetch(
        'https://shop.example/',
        '<!doctype html><html><body><h1>Not modified</h1></body></html>',
        { status: 304 },
      ),
    ],
    [
      'a 2xx answer that is not HTML',
      okFetch('https://shop.example/', 'Plain text, not a page.', {
        headers: { 'content-type': 'text/plain' },
      }),
    ],
    [
      'a 2xx bot challenge',
      okFetch(
        'https://shop.example/',
        '<!doctype html><html><head><title>Just a moment...</title></head><body><h1>Checking your browser</h1></body></html>',
        {
          headers: { 'content-type': 'text/html', 'cf-mitigated': 'challenge' },
        },
      ),
    ],
  ])('does not read %s', async (_, result) => {
    const fetch = stubSite({ 'https://shop.example/': result });
    const s = await collect(auditInput('https://shop.example/'), { fetch })
      .snapshot;

    expect(s.records.page?.result).toBe(result);
    expect(s.page).toEqual(emptyPage('https://shop.example/', result));
  });

  describe('redirects (Review Focus 2)', () => {
    it('does not request a redirect target robots.txt disallows, and does not ask for it again', async () => {
      const s = await collectFixture('https://behaviors.example/go').snapshot;

      // SafeFetch names the hop it refused.
      expect(s.page.result).toEqual({
        ok: false,
        code: 'robots-disallowed',
        url: 'https://behaviors.example/blocked/page',
        ms: expect.any(Number),
      });
      expect(s.records.page?.result).toBe(s.page.result);
      expect(s.page.html).toBeNull();
      expect(s.page.facts).toBeNull();
      // /go redirects to /blocked/page, which is never requested. The Markdown probe goes
      // where the page ended, which robots.txt disallows.
      expect(requested('behaviors').sort()).toEqual([
        '/go',
        '/llms.txt',
        '/robots.txt',
        '/sitemap.xml',
      ]);
      expect(s.records.markdown).toEqual({
        id: 'markdown',
        url: 'https://behaviors.example/blocked/page',
        result: {
          ok: false,
          code: 'robots-disallowed',
          url: 'https://behaviors.example/blocked/page',
          ms: 0,
        },
      });
    });

    it('keeps the input path while reading the page at its final URL', async () => {
      const s = await collectFixture(
        'https://behaviors.example/redirect-chain-3',
      ).snapshot;

      expect(s.input.pathAndQuery).toBe('/redirect-chain-3');
      expect(s.page.url).toBe('https://behaviors.example/redirect-chain-3');
      expect(s.page.result).toMatchObject({
        ok: true,
        finalUrl: 'https://behaviors.example/ok',
        redirects: [
          'https://behaviors.example/redirect-chain-2',
          'https://behaviors.example/redirect-chain-1',
          'https://behaviors.example/ok',
        ],
      });
      expect(s.page.facts?.title).toBe(
        'Who eats first at a winter feeder | Behaviors',
      );
      // Two letters read as a locale root such as /en, so /ok is `home`; the input
      // path, /redirect-chain-3, would be `other`.
      expect(s.pageType).toBe('home');
      expect(s.records.markdown?.url).toBe('https://behaviors.example/ok');
    });

    it('classifies and parses the page at its final URL', async () => {
      // A retired product's URL that now redirects to the home page.
      const home =
        '<!doctype html><html lang="en"><body><h1>Shop</h1><a href="journal">Journal</a></body></html>';
      const fetch = stubSite({
        'https://shop.example/products/retired': okFetch(
          'https://shop.example/',
          home,
          { redirects: ['https://shop.example/'] },
        ),
      });
      const s = await collect(
        auditInput('https://shop.example/products/retired'),
        { fetch },
      ).snapshot;

      expect(s.input.pathAndQuery).toBe('/products/retired');
      expect(s.pageType).toBe('home');
      expect(s.page.facts?.links).toEqual([
        { href: 'https://shop.example/journal', text: 'Journal' },
      ]);
    });

    it.each([
      ['asks about the hop, as SafeFetch does', true],
      ['follows the hop without asking', false],
    ])(
      'classifies a page by the redirect target robots.txt disallows when the fetch %s',
      async (_, asks) => {
        const target = 'https://shop.example/products/mug';
        // /p/1 redirects to the product, which robots.txt disallows.
        const fetch = vi.fn<SafeFetch>(async (url, options) => {
          if (url === 'https://shop.example/robots.txt') {
            return okFetch(url, 'User-agent: *\nDisallow: /products/\n', {
              headers: { 'content-type': 'text/plain' },
            });
          }
          if (url !== 'https://shop.example/p/1') {
            return okFetch(url, 'Not found', {
              status: 404,
              headers: { 'content-type': 'text/plain' },
            });
          }
          // Like SafeFetch, it names a hop it refuses, and follows one that no allowUrl is
          // there to ask about.
          const allowUrl = asks ? options?.allowUrl : undefined;
          if (allowUrl !== undefined && allowUrl(target) !== true) {
            return { ok: false, code: 'robots-disallowed', url: target, ms: 3 };
          }
          return okFetch(
            target,
            '<!doctype html><html><body><h1>Mug</h1></body></html>',
            { redirects: [target] },
          );
        });
        const s = await collect(auditInput('https://shop.example/p/1'), {
          fetch,
        }).snapshot;

        expect(s.records.page?.result).toMatchObject({
          ok: false,
          code: 'robots-disallowed',
          url: target,
        });
        expect(s.page.facts).toBeNull();
        // /p/1 would be `other`.
        expect(s.pageType).toBe('product');
        // The Markdown probe would go where the page ended: robots.txt disallows it.
        expect(s.records.markdown).toEqual({
          id: 'markdown',
          url: target,
          result: { ok: false, code: 'robots-disallowed', url: target, ms: 0 },
        });
        expect(fetch).not.toHaveBeenCalledWith(target, expect.anything());
      },
    );
  });

  it('refuses fetches past the request budget and still resolves the snapshot', async () => {
    const plan = collectFixture('https://tidewater.example/', {
      limits: { maxRequests: 3, totalBudgetMs: 25_000 },
    });
    const s = await plan.snapshot;

    expect(s.requestCount).toBe(3);
    expect(s.budgetExhausted).toBe(true);
    expect(outcomes(s)).toEqual({
      robots: 200,
      page: 200,
      productsJson: 200,
      productPage: 'budget-exceeded',
      sitemap: 'budget-exceeded',
      llms: 'budget-exceeded',
      agentsMd: 'budget-exceeded',
      ucp: 'budget-exceeded',
      markdown: 'budget-exceeded',
    });
    expect((await plan.tasks.llms)?.result).toEqual({
      ok: false,
      code: 'budget-exceeded',
      ms: 0,
    });
  });

  it('does not call the budget exhausted when every fetch fitted in it', async () => {
    const s = await collectFixture('https://tidewater.example/', {
      limits: { maxRequests: 9, totalBudgetMs: 25_000 },
    }).snapshot;

    expect(s.requestCount).toBe(9);
    expect(s.budgetExhausted).toBe(false);
  });

  it('cuts a fetch short at the time budget, however slow the site', async () => {
    const started = performance.now();
    // /slow-body sends its headers, then stalls for 30 s.
    const plan = collectFixture('https://behaviors.example/slow-body', {
      limits: { maxRequests: 10, totalBudgetMs: 1_000 },
    });
    const s = await plan.snapshot;

    // Well before the 8 s that the fetch itself would wait.
    expect(performance.now() - started).toBeLessThan(
      LIMITS.requestTimeoutMs / 2,
    );
    expect(s.page.result).toMatchObject({
      ok: false,
      code: 'budget-exceeded',
    });
    expect(outcomes(s)).toEqual({
      robots: 200,
      page: 'budget-exceeded',
      sitemap: 'budget-exceeded',
      llms: 'budget-exceeded',
      markdown: 'budget-exceeded',
    });
    expect(s.budgetExhausted).toBe(true);
    expect(requested('behaviors')).toEqual(['/robots.txt', '/slow-body']);
  }, 15_000);

  it.each([25_000.5, -1, Number.NaN])(
    'resolves the whole plan with a time budget of %s ms, which no timer takes as it is',
    async (totalBudgetMs) => {
      const plan = collect(auditInput('https://shop.example/'), {
        fetch: stubSite({}),
        limits: { maxRequests: 10, totalBudgetMs },
      });
      const s = await plan.snapshot;

      expect(s.records.robots?.url).toBe('https://shop.example/robots.txt');
      await expectTasksSettled(plan, s);
    },
  );

  it('resolves when every fetch fails, after asking only for robots.txt', async () => {
    const fetch = vi.fn<SafeFetch>(async () => ({
      ok: false,
      code: 'network',
      ms: 1,
    }));
    const s = await collect(auditInput('https://down.example/'), { fetch })
      .snapshot;

    expect(s.robots.state).toBe('unreachable');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('https://down.example/robots.txt', {
      ...AUX,
      ...TIMED,
    });
  });

  describe('with a collaborator that breaks its contract', () => {
    it.each([
      [
        'throws',
        () => {
          throw new Error('the fetch broke');
        },
      ],
      [
        'rejects',
        async () => {
          throw new Error('the fetch broke');
        },
      ],
    ])(
      'reads a fetch that %s as a network failure and settles every task',
      async (_, broken: () => Promise<FetchResult>) => {
        const fetch = vi.fn<SafeFetch>(broken);
        const plan = collect(auditInput('https://down.example/'), { fetch });
        const s = await plan.snapshot;

        expect(s.records.robots?.result).toEqual({
          ok: false,
          code: 'network',
          ms: expect.any(Number),
        });
        expect(s.robots.state).toBe('unreachable');
        expect(fetch).toHaveBeenCalledTimes(1);
        await expectTasksSettled(plan, s);
      },
    );

    it('resolves with what it found and settles every task when gathering itself fails', async () => {
      // robots.txt is fine; the page's fetch resolves something that is not a FetchResult.
      const fetch = vi.fn<SafeFetch>(async (url) =>
        url === 'https://shop.example/robots.txt'
          ? okFetch(url, 'User-agent: *\nDisallow: /private/\n', {
              headers: { 'content-type': 'text/plain' },
            })
          : (undefined as unknown as FetchResult),
      );
      const plan = collect(auditInput('https://shop.example/'), { fetch });
      const s = await plan.snapshot;

      expect(s.robots.state).toBe('ok');
      expect(Object.keys(s.records)).toEqual(['robots']);
      expect(s.page).toEqual(
        emptyPage('https://shop.example/', {
          ok: false,
          code: 'network',
          ms: 0,
        }),
      );
      expect(s.detection).toEqual(UNKNOWN_DETECTION);
      expect([s.sitemap, s.productPage, s.agentsMd]).toEqual([
        null,
        null,
        null,
      ]);
      expect([s.llms.state, s.ucp.state, s.markdown.state]).toEqual([
        'unknown',
        'unknown',
        'unknown',
      ]);
      expect(s.requestCount).toBe(2);
      await expectTasksSettled(plan, s);
    });
  });

  it.each([
    ['is not JSON', '<!doctype html><html><body>Shop</body></html>'],
    ['lists no product', '{"products":[]}'],
    ['gives no handle as text', '{"products":[{"handle":7}]}'],
    ['gives an empty handle', '{"products":[{"handle":""}]}'],
    // A lone surrogate, which no URL can encode.
    ['gives a malformed handle', '{"products":[{"handle":"\\ud800"}]}'],
  ])(
    'samples no product when Shopify’s products.json %s',
    async (_, productsJson) => {
      const fetch = stubSite(shopifyStore(productsJson));
      const plan = collect(auditInput('https://shop.example/'), { fetch });
      const s = await plan.snapshot;

      expect(s.records.productsJson?.result).toMatchObject({ status: 200 });
      expect(await plan.tasks.productPage).toBeNull();
      expect(s.records).not.toHaveProperty('productPage');
      expect(s.productPage).toBeNull();
    },
  );

  describe('a sampled product page that is noindex', () => {
    /** The fetch log of the report built from `s`: the rows of requests that were sent. */
    function sentRows(s: Snapshot) {
      return buildReport(s, [], scoreChecks([]), {
        region: null,
      }).fetches.filter((row) => row.ms > 0);
    }

    const PRODUCTS =
      '{"products":[{"handle":"hidden-bundle"},{"handle":"gift-wrap"},{"handle":"mug"}]}';

    /** A product page, marked noindex in its robots meta tag or its X-Robots-Tag header. */
    function productPage(
      url: string,
      noindex: false | 'meta' | 'header',
    ): FetchResult {
      const robots =
        noindex === 'meta'
          ? '<meta name="robots" content="noindex,nofollow">'
          : '';
      return okFetch(
        url,
        `<!doctype html><html><head>${robots}<script type="application/ld+json">{"@type":"Product","name":"Mug"}</script></head><body><h1>Mug</h1></body></html>`,
        {
          headers: {
            'content-type': 'text/html',
            ...(noindex === 'header' ? { 'x-robots-tag': 'noindex' } : {}),
          },
        },
      );
    }

    it('passes over it for the next product, within the request budget', async () => {
      const fetch = stubSite({
        ...shopifyStore(PRODUCTS),
        'https://shop.example/products/hidden-bundle': productPage(
          'https://shop.example/products/hidden-bundle',
          'meta',
        ),
        'https://shop.example/products/gift-wrap': productPage(
          'https://shop.example/products/gift-wrap',
          false,
        ),
      });
      const plan = collect(auditInput('https://shop.example/'), { fetch });
      const s = await plan.snapshot;

      expect(s.records.productPage?.url).toBe(
        'https://shop.example/products/gift-wrap',
      );
      expect(s.productPage?.facts?.robotsDirectives).toEqual([]);
      expect(await plan.tasks.productPage).toBe(s.records.productPage);
      expect(s.noindexSamples).toEqual([
        'https://shop.example/products/hidden-bundle',
      ]);
      expect(s.requestCount).toBe(LIMITS.maxRequests);
      expect(s.budgetExhausted).toBe(false);
      // Every request is in the report's fetch log, the page passed over beside the sample.
      const rows = sentRows(s);
      expect(rows).toHaveLength(s.requestCount);
      expect(
        rows
          .filter((row) => row.id === 'productPage')
          .map(({ url, use }) => [url, use]),
      ).toEqual([
        ['https://shop.example/products/hidden-bundle', 'passed-over-noindex'],
        ['https://shop.example/products/gift-wrap', undefined],
      ]);
    });

    it('keeps the last one it read when every product it may read is noindex', async () => {
      const fetch = stubSite({
        ...shopifyStore(PRODUCTS),
        'https://shop.example/products/hidden-bundle': productPage(
          'https://shop.example/products/hidden-bundle',
          'meta',
        ),
        'https://shop.example/products/gift-wrap': productPage(
          'https://shop.example/products/gift-wrap',
          'meta',
        ),
      });
      const s = await collect(auditInput('https://shop.example/'), { fetch })
        .snapshot;

      expect(s.records.productPage?.url).toBe(
        'https://shop.example/products/gift-wrap',
      );
      expect(s.noindexSamples).toEqual([
        'https://shop.example/products/hidden-bundle',
      ]);
      expect(fetch).not.toHaveBeenCalledWith(
        'https://shop.example/products/mug',
        expect.anything(),
      );
      expect(s.requestCount).toBe(LIMITS.maxRequests);
    });

    it('passes over a page that the X-Robots-Tag header marks noindex, off Shopify', async () => {
      const home = `<!doctype html><html><body>
        <a href="/cart">Cart</a>
        <a href="/products/hidden">Hidden</a>
        <a href="/products/hidden#reviews">Hidden again</a>
        <a href="/products/shown">Shown</a>
      </body></html>`;
      const fetch = stubSite({
        'https://shop.example/': okFetch('https://shop.example/', home),
        'https://shop.example/products/hidden': productPage(
          'https://shop.example/products/hidden',
          'header',
        ),
        'https://shop.example/products/shown': productPage(
          'https://shop.example/products/shown',
          false,
        ),
      });
      const s = await collect(auditInput('https://shop.example/'), { fetch })
        .snapshot;

      expect(s.records.productPage?.url).toBe(
        'https://shop.example/products/shown',
      );
      expect(s.noindexSamples).toEqual([
        'https://shop.example/products/hidden',
      ]);
    });

    it('keeps the noindex sample when the budget refuses the next one', async () => {
      const fetch = stubSite({
        ...shopifyStore(PRODUCTS),
        'https://shop.example/products/hidden-bundle': productPage(
          'https://shop.example/products/hidden-bundle',
          'meta',
        ),
        'https://shop.example/products/gift-wrap': productPage(
          'https://shop.example/products/gift-wrap',
          false,
        ),
      });
      const s = await collect(auditInput('https://shop.example/'), {
        fetch,
        limits: { maxRequests: 9, totalBudgetMs: LIMITS.totalBudgetMs },
      }).snapshot;

      expect(s.records.productPage?.url).toBe(
        'https://shop.example/products/hidden-bundle',
      );
      expect(s.productPage?.facts?.robotsDirectives).toContain('noindex');
      expect(s.noindexSamples).toEqual([]);
      expect(s.requestCount).toBe(9);
      expect(sentRows(s)).toHaveLength(9);
    });

    it('keeps the noindex sample when the next one cannot be read', async () => {
      // stubSite answers 404 for the second product.
      const fetch = stubSite({
        ...shopifyStore(PRODUCTS),
        'https://shop.example/products/hidden-bundle': productPage(
          'https://shop.example/products/hidden-bundle',
          'meta',
        ),
      });
      const s = await collect(auditInput('https://shop.example/'), { fetch })
        .snapshot;

      expect(fetch).toHaveBeenCalledWith(
        'https://shop.example/products/gift-wrap',
        expect.anything(),
      );
      expect(s.records.productPage?.url).toBe(
        'https://shop.example/products/hidden-bundle',
      );
      expect(s.noindexSamples).toEqual([]);
      const rows = sentRows(s);
      expect(rows).toHaveLength(s.requestCount);
      expect(
        rows
          .filter((row) => row.id === 'productPage')
          .map(({ url, status, use }) => [url, status, use]),
      ).toEqual([
        ['https://shop.example/products/hidden-bundle', 200, undefined],
        ['https://shop.example/products/gift-wrap', 404, 'not-used-unreadable'],
      ]);
      const listing = readableProductContext(s, 'product facts');
      expect(!listing.ok && listing.outcome.summary).toMatch(
        /^The sampled product page \(https:\/\/shop\.example\/products\/hidden-bundle\) asks search engines not to index it \(noindex\)/,
      );
    });

    it('reads one product page when the first is not noindex', async () => {
      const fetch = stubSite({
        ...shopifyStore(PRODUCTS),
        'https://shop.example/products/hidden-bundle': productPage(
          'https://shop.example/products/hidden-bundle',
          false,
        ),
      });
      const s = await collect(auditInput('https://shop.example/'), { fetch })
        .snapshot;

      expect(s.records.productPage?.url).toBe(
        'https://shop.example/products/hidden-bundle',
      );
      expect(s.noindexSamples).toEqual([]);
      expect(s.requestCount).toBe(9);
    });
  });

  it('asks robots.txt about the query too, so a disallowed products.json samples no product', async () => {
    const fetch = stubSite({
      ...shopifyStore('{"products":[{"handle":"mug"}]}'),
      'https://shop.example/robots.txt': okFetch(
        'https://shop.example/robots.txt',
        'User-agent: *\nDisallow: /*?\n',
        { headers: { 'content-type': 'text/plain' } },
      ),
    });
    const plan = collect(auditInput('https://shop.example/'), { fetch });
    const s = await plan.snapshot;

    expect(s.records.productsJson?.result).toEqual({
      ok: false,
      code: 'robots-disallowed',
      url: 'https://shop.example/products.json?limit=5',
      ms: 0,
    });
    expect(await plan.tasks.productPage).toBeNull();
    expect(fetch).not.toHaveBeenCalledWith(
      'https://shop.example/products.json?limit=5',
      expect.anything(),
    );
  });

  it(`keeps at most ${LIMITS.fetchConcurrency} fetches in flight`, async () => {
    const site = stubSite(shopifyStore('{"products":[{"handle":"mug"}]}'));
    let inFlight = 0;
    let peak = 0;
    const fetch: SafeFetch = async (url, options) => {
      peak = Math.max(peak, ++inFlight);
      await new Promise((resolve) => setTimeout(resolve, 10));
      inFlight--;
      return site(url, options);
    };
    const s = await collect(auditInput('https://shop.example/'), { fetch })
      .snapshot;

    expect(s.requestCount).toBe(9);
    expect(peak).toBe(LIMITS.fetchConcurrency);
  });

  it('samples the first product link on the page’s own origin that the fetch can request, off Shopify', async () => {
    const home = `<!doctype html><html><body>
      <a href="https://elsewhere.example/products/borrowed">Elsewhere</a>
      <a href="/cart">Cart</a>
      <a href="/about">About</a>
      <a href="/products/${'x'.repeat(LIMITS.maxUrlLength)}">Too long</a>
      <a href="/product/first-thing/#reviews">First</a>
      <a href="/products/second-thing">Second</a>
    </body></html>`;
    const fetch = stubSite({
      'https://shop.example/': okFetch('https://shop.example/', home),
    });
    const plan = collect(auditInput('https://shop.example/'), { fetch });
    const s = await plan.snapshot;

    expect([s.detection.platform, s.siteType, s.pageType]).toEqual([
      'html',
      'store',
      'home',
    ]);
    expect(await plan.tasks.productsJson).toBeNull();
    expect(s.records.productPage?.url).toBe(
      'https://shop.example/product/first-thing/',
    );
    expect(s.productPage?.url).toBe(
      'https://shop.example/product/first-thing/',
    );
  });

  it('samples nothing on a site whose only sign of a store is links under /products/', async () => {
    // A software company's marketing site, built with Next.js, names its offerings so.
    const home = `<!doctype html><html><head><script src="/_next/static/chunks/main.js"></script></head><body>
      <a href="/products/analytics">Analytics</a>
      <a href="/products/hosting">Hosting</a>
      <a href="/pricing">Pricing</a>
    </body></html>`;
    const fetch = stubSite({
      'https://saas.example/': okFetch('https://saas.example/', home),
    });
    const plan = collect(auditInput('https://saas.example/'), { fetch });
    const s = await plan.snapshot;

    expect([s.detection.ecommerce, s.siteType, s.pageType]).toEqual([
      false,
      'site',
      'home',
    ]);
    expect(await plan.tasks.productPage).toBeNull();
    expect(s.productPage).toBeNull();
    expect(fetch).not.toHaveBeenCalledWith(
      'https://saas.example/products/analytics',
      expect.anything(),
    );
  });

  it('reads the first sitemap robots.txt lists by a full URL, skipping relative and over-long ones', async () => {
    const robots = [
      'User-agent: *',
      'Disallow:',
      'Sitemap: /sitemap-relative.xml',
      `Sitemap: https://shop.example/${'x'.repeat(LIMITS.maxUrlLength)}.xml`,
      'Sitemap: https://shop.example/sitemap-index.xml',
      '',
    ].join('\n');
    const fetch = stubSite({
      'https://shop.example/robots.txt': okFetch(
        'https://shop.example/robots.txt',
        robots,
        { headers: { 'content-type': 'text/plain' } },
      ),
    });
    const s = await collect(auditInput('https://shop.example/'), { fetch })
      .snapshot;

    expect(s.records.sitemap?.url).toBe(
      'https://shop.example/sitemap-index.xml',
    );
  });

  describe('across origins (robots.txt governs only its own)', () => {
    /** A stub site at https://shop.example whose robots.txt came from `servedFrom`. */
    function siteWithRobots(servedFrom: string, robots: string) {
      return stubSite({
        'https://shop.example/robots.txt': okFetch(servedFrom, robots, {
          headers: { 'content-type': 'text/plain' },
        }),
      });
    }

    it.each([
      [
        'the input origin',
        'https://shop.example/robots.txt',
        {
          'https://shop.example/blocked/x': false,
          'https://shop.example/open': true,
          'https://www.shop.example/blocked/x': true,
          'http://shop.example/blocked/x': true,
          'https://elsewhere.example/blocked/x': true,
        },
      ],
      [
        'www, after a redirect',
        'https://www.shop.example/robots.txt',
        {
          'https://shop.example/blocked/x': false,
          'https://www.shop.example/blocked/x': false,
          'https://www.shop.example/open': true,
          'https://elsewhere.example/blocked/x': true,
        },
      ],
    ])(
      'judges only URLs on the origins robots.txt governs when it was served from %s',
      async (_, servedFrom, verdicts) => {
        const fetch = siteWithRobots(
          servedFrom,
          'User-agent: *\nDisallow: /blocked/\n',
        );
        await collect(auditInput('https://shop.example/'), { fetch }).snapshot;

        const llmsCall = fetch.mock.calls.find(
          ([url]) => url === 'https://shop.example/llms.txt',
        );
        const allowUrl = llmsCall?.[1]?.allowUrl;
        expect(allowUrl).toBeTypeOf('function');
        const judged = Object.fromEntries(
          Object.keys(verdicts).map((url) => [url, allowUrl?.(url)]),
        );
        expect(judged).toEqual(verdicts);
      },
    );

    it.each([
      [
        'a first line on another host, such as a CDN',
        'https://shop.example/robots.txt',
        [
          'https://cdn.example/sitemap.xml',
          'https://shop.example/sitemap-2.xml',
        ],
        'https://cdn.example/sitemap.xml',
      ],
      [
        'a line on the other origin of an apex and www pair',
        'https://shop.example/robots.txt',
        ['https://www.shop.example/sitemap.xml'],
        'https://www.shop.example/sitemap.xml',
      ],
      [
        'a line on the origin robots.txt was served from',
        'https://www.shop.example/robots.txt',
        ['https://www.shop.example/sitemap.xml'],
        'https://www.shop.example/sitemap.xml',
      ],
      [
        'the next line after one the URL policy refuses',
        'https://shop.example/robots.txt',
        ['https://127.0.0.1/sitemap.xml', 'https://cdn.example/sitemap.xml'],
        'https://cdn.example/sitemap.xml',
      ],
    ])(
      'reads the first sitemap robots.txt lists, on any host: %s',
      async (_, servedFrom, sitemaps, expected) => {
        const robots = [
          'User-agent: *',
          'Disallow:',
          ...sitemaps.map((url) => `Sitemap: ${url}`),
          '',
        ].join('\n');
        const fetch = siteWithRobots(servedFrom, robots);
        const s = await collect(auditInput('https://shop.example/'), { fetch })
          .snapshot;

        expect(s.records.sitemap?.url).toBe(expected);
      },
    );

    it('omits the Markdown probe and a linked product sample when the page ends on an origin robots.txt does not govern', async () => {
      const home =
        '<!doctype html><html><body><a href="/cart">Cart</a><a href="/products/thing">Thing</a></body></html>';
      const fetch = stubSite({
        'https://shop.example/': okFetch('https://elsewhere.example/', home, {
          redirects: ['https://elsewhere.example/'],
        }),
      });
      const plan = collect(auditInput('https://shop.example/'), { fetch });
      const s = await plan.snapshot;

      expect([s.detection.platform, s.siteType, s.pageType]).toEqual([
        'html',
        'store',
        'home',
      ]);
      for (const id of ['markdown', 'productsJson', 'productPage'] as const) {
        expect(await plan.tasks[id]).toBeNull();
        expect(s.records).not.toHaveProperty(id);
      }
      expect(s.markdown.state).toBe('unknown');
      expect(
        fetch.mock.calls.filter(([url]) => url.includes('elsewhere.example')),
      ).toEqual([]);
      // The audited origin's own files are still read.
      expect(s.records.ucp?.url).toBe('https://shop.example/.well-known/ucp');
    });
  });
});

describe('emptyPage', () => {
  it('keeps the fetch result and whether it was a bot challenge, and reads nothing', () => {
    const result = okFetch(
      'https://a.example/',
      '<title>Just a moment...</title>',
      {
        status: 403,
        headers: { 'content-type': 'text/html', 'cf-mitigated': 'challenge' },
      },
    );

    expect(emptyPage('https://a.example/', result)).toEqual({
      url: 'https://a.example/',
      result,
      html: null,
      facts: null,
      structured: null,
      product: null,
      challenge: {
        challenged: true,
        vendor: 'Cloudflare',
        signal: 'header cf-mitigated: challenge',
      },
    });
  });
});
