import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXTURE_SITES } from '@/fixtures/manifest';
import { startFixtureServer, type FixtureServer } from '@/fixtures/server';
import { getCheck } from '@/lib/audit/registry';
import { runAudit } from '@/lib/audit/run-audit';
import { scoreChecks } from '@/lib/audit/score';
import { LIMITS } from '@/lib/config';
import type { CheckId } from '@/lib/ids';
import type {
  AuditReport,
  CheckOutcome,
  CheckResult,
  FetchRecord,
  OfferFacts,
  SafeFetch,
  SitemapFacts,
  Snapshot,
} from '@/lib/types';
import { createFixtureFetch } from '@/test/helpers/fixture-fetch';
import { failFetch, makeSnapshot, okFetch } from '@/test/helpers/snapshot';
import {
  buildBotView,
  buildFixContext,
  buildReport,
  fetchSummary,
} from './build-report';

const HOME = 'https://healthy.example/';
const PRODUCT_URL = 'https://healthy.example/products/speckled-mug';
// The visible text of the sampled product page: name, price and availability.
const SAMPLED_TEXT = 'Speckled mug. €18.00. In stock.';
const FACT_LABELS = ['Product name', 'Price', 'Availability', 'Description'];
const OFFER: OfferFacts = {
  type: 'Offer',
  price: 18,
  priceCurrency: 'EUR',
  availability: 'https://schema.org/InStock',
  hasShippingDetails: false,
  hasReturnPolicy: false,
};
const LONG = 'x'.repeat(10_000);
// 10,000 UTF-16 code units, every character a surrogate pair.
const EMOJI = '\u{1F600}'.repeat(5_000);

/** A result for `id` with the registry's metadata: `pass` unless `outcome` says otherwise. */
function result(id: CheckId, outcome: Partial<CheckOutcome> = {}): CheckResult {
  const { group, title, evidence, weight } = getCheck(id);
  return {
    id,
    group,
    title,
    evidence,
    weight,
    status: 'pass',
    summary: 'A summary.',
    ...outcome,
  };
}

function reportOn(
  results: CheckResult[],
  snapshot = makeSnapshot(),
): AuditReport {
  return buildReport(snapshot, results, scoreChecks(results), {
    region: null,
  });
}

/** A product page that Botside sampled from a store's home page. */
function sampledProduct(visibleText: string) {
  const html = `<!doctype html><title>Speckled mug</title><h1>Speckled mug</h1><p>${visibleText}</p>`;
  return {
    url: PRODUCT_URL,
    result: okFetch(PRODUCT_URL, html),
    html,
    facts: {
      title: 'Speckled mug',
      h1: ['Speckled mug'],
      visibleText,
      wordCount: visibleText.split(' ').length,
    },
  };
}

describe('fetchSummary', () => {
  const url = 'https://healthy.example/';

  it('summarises a fetch that got an answer, without its body or headers', () => {
    const result = okFetch(url, '<html>x</html>');
    const summary = fetchSummary({ id: 'page', url, result });
    expect(summary).toEqual({
      id: 'page',
      url,
      status: 200,
      code: null,
      ms: 12,
      bytes: result.bytes,
    });
    expect(summary).not.toHaveProperty('body');
    expect(summary).not.toHaveProperty('headers');
  });

  it('summarises a failed fetch by its code', () => {
    const summary = fetchSummary({
      id: 'page',
      url,
      result: failFetch('timeout'),
    });
    expect(summary).toEqual({
      id: 'page',
      url,
      status: null,
      code: 'timeout',
      ms: 12,
      bytes: null,
    });
    expect(summary).not.toHaveProperty('body');
    expect(summary).not.toHaveProperty('headers');
  });
});

describe('buildBotView', () => {
  it("shows the input page's text when there is no product page", () => {
    const s = makeSnapshot();
    const { page } = s;
    expect(buildBotView(s)).toEqual({
      excerpt: page.facts?.visibleText,
      truncated: false,
      wordCount: page.facts?.wordCount,
      htmlBytes: page.result.ok && page.result.bytes,
      facts: [],
    });
  });

  it("shows the sampled product page's text on a store's home page", () => {
    const product = sampledProduct(SAMPLED_TEXT);
    const s = makeSnapshot({
      siteType: 'store',
      productPage: product,
    });
    expect(buildBotView(s)).toMatchObject({
      excerpt: SAMPLED_TEXT,
      truncated: false,
      wordCount: 5,
      htmlBytes: product.result.bytes,
    });
  });

  it("shows the input page's text when the sampled product page cannot be read", () => {
    const s = makeSnapshot({
      siteType: 'store',
      productPage: {
        url: PRODUCT_URL,
        result: failFetch('timeout'),
        html: null,
        facts: null,
        structured: null,
      },
    });
    expect(buildBotView(s).excerpt).toBe(s.page.facts?.visibleText);
  });

  it('cuts a long text at the excerpt limit and says so', () => {
    const text = Array(5_000).fill('word').join(' ');
    const s = makeSnapshot({
      page: { facts: { visibleText: text, wordCount: 5_000 } },
    });
    const view = buildBotView(s);
    expect(view.excerpt.length).toBeLessThanOrEqual(LIMITS.botViewMaxChars);
    expect(view.excerpt.endsWith('…')).toBe(true);
    expect(text.startsWith(view.excerpt.slice(0, -1))).toBe(true);
    expect(view.truncated).toBe(true);
    expect(view.wordCount).toBe(5_000);
  });

  it('never cuts a character in half', () => {
    const s = makeSnapshot({
      page: { facts: { visibleText: EMOJI, wordCount: 1 } },
    });
    const { excerpt } = buildBotView(s);
    expect(excerpt.length).toBeLessThanOrEqual(LIMITS.botViewMaxChars);
    expect(excerpt.isWellFormed()).toBe(true);
  });

  it('is empty, with every fact unknown, for a page that could not be read', () => {
    const s = makeSnapshot({
      siteType: 'store',
      page: {
        result: failFetch('timeout'),
        html: null,
        facts: null,
        structured: null,
      },
    });
    expect(buildBotView(s)).toEqual({
      excerpt: '',
      truncated: false,
      wordCount: 0,
      htmlBytes: 0,
      facts: FACT_LABELS.map((label) => ({ label, state: 'unknown' })),
    });
  });

  it('counts a bot challenge as a page that could not be read', () => {
    const s = makeSnapshot({
      siteType: 'store',
      page: {
        result: okFetch(HOME, '<title>Just a moment...</title>', {
          status: 403,
        }),
        challenge: {
          challenged: true,
          vendor: 'Cloudflare',
          signal: 'title "Just a moment..." (status 403)',
        },
      },
    });
    const view = buildBotView(s);
    expect(view.excerpt).toBe('');
    expect(view.facts.map((fact) => fact.state)).toEqual(
      Array(4).fill('unknown'),
    );
  });

  it('lists the four product facts of a store page, where a crawler finds each', () => {
    // No heading or product name; price and availability only in the structured data; a
    // page of 400 words describes its product.
    const s = makeSnapshot({
      siteType: 'store',
      pageType: 'product',
      page: {
        facts: { h1: [] },
        product: { name: null, offers: [OFFER] },
      },
    });
    expect(buildBotView(s).facts).toEqual([
      { label: 'Product name', state: 'missing' },
      { label: 'Price', state: 'jsonld-only' },
      { label: 'Availability', state: 'jsonld-only' },
      { label: 'Description', state: 'found' },
    ]);
  });

  it("reads the product facts from the sampled product page on a store's home page", () => {
    const s = makeSnapshot({
      siteType: 'store',
      productPage: sampledProduct(SAMPLED_TEXT),
    });
    expect(buildBotView(s).facts).toEqual([
      { label: 'Product name', state: 'found' },
      { label: 'Price', state: 'found' },
      { label: 'Availability', state: 'found' },
      { label: 'Description', state: 'missing' },
    ]);
  });

  it('marks every product fact unknown when a store has no product page to read', () => {
    const s = makeSnapshot({ siteType: 'store' });
    expect(buildBotView(s).facts).toEqual(
      FACT_LABELS.map((label) => ({ label, state: 'unknown' })),
    );
  });
});

describe('buildFixContext', () => {
  it('describes the site from the snapshot', () => {
    expect(buildFixContext(makeSnapshot(), [])).toEqual({
      platform: 'html',
      origin: 'https://healthy.example',
      host: 'healthy.example',
      siteName: 'Healthy Example',
      theme: null,
      siteType: 'site',
      pageType: 'home',
      woocommerce: false,
      seoPlugin: null,
      sitemapUrl: 'https://healthy.example/sitemap.xml',
      robots: {
        hasFile: false,
        blockedSearch: [],
        blockedUser: [],
        blockedTraining: [],
        policiesBlocked: false,
      },
      indexability: { metaNoindex: false, headerNoindex: false },
      product: null,
      metadata: { missing: [], inBodyOnly: [] },
      reviews: { vendors: [] },
      appShell: false,
      challengeVendor: null,
    });
  });

  it("takes the platform's details from the detection", () => {
    const s = makeSnapshot({
      detection: {
        platform: 'wordpress',
        theme: 'Storefront',
        woocommerce: true,
        seoPlugin: 'yoast',
      },
      siteType: 'store',
      pageType: 'product',
    });
    expect(buildFixContext(s, [])).toMatchObject({
      platform: 'wordpress',
      theme: 'Storefront',
      woocommerce: true,
      seoPlugin: 'yoast',
      siteType: 'store',
      pageType: 'product',
    });
  });

  it("copies each check's data into the matching fields", () => {
    const results = [
      result('reach.robots-ai', {
        status: 'warn',
        data: {
          blockedSearch: ['PerplexityBot'],
          blockedUser: ['Claude-User'],
          blockedTraining: ['GPTBot', 'ClaudeBot'],
        },
      }),
      result('read.key-facts', {
        status: 'warn',
        data: { policyLinks: [], policiesBlocked: true },
      }),
      result('reach.indexability', {
        status: 'fail',
        data: { metaNoindex: true, headerNoindex: false },
      }),
      result('google.product-listing', {
        status: 'fail',
        data: { missingRequired: ['image'] },
      }),
      result('google.product-recommended', {
        status: 'warn',
        data: { missingRecommended: ['brand', 'gtin'] },
      }),
      result('read.metadata-in-head', {
        status: 'warn',
        data: { missing: ['og:image'], inBodyOnly: ['title'] },
      }),
      result('read.reviews-visible', {
        status: 'warn',
        data: { vendors: ['Judge.me'] },
      }),
    ];
    expect(buildFixContext(makeSnapshot(), results)).toMatchObject({
      robots: {
        blockedSearch: ['PerplexityBot'],
        blockedUser: ['Claude-User'],
        blockedTraining: ['GPTBot', 'ClaudeBot'],
        policiesBlocked: true,
      },
      indexability: { metaNoindex: true, headerNoindex: false },
      product: {
        missingRequired: ['image'],
        missingRecommended: ['brand', 'gtin'],
      },
      metadata: { missing: ['og:image'], inBodyOnly: ['title'] },
      reviews: { vendors: ['Judge.me'] },
    });
  });

  it('builds the product gaps when only one product check produced data', () => {
    const results = [
      result('google.product-listing', {
        status: 'fail',
        data: { missingRequired: ['Product'] },
      }),
      result('google.product-recommended', { status: 'na' }),
    ];
    expect(buildFixContext(makeSnapshot(), results).product).toEqual({
      missingRequired: ['Product'],
      missingRecommended: [],
    });
  });

  it('reads an app shell from the raw-text check failing', () => {
    const shell = [result('read.raw-text', { status: 'fail' })];
    const thin = [result('read.raw-text', { status: 'warn' })];
    expect(buildFixContext(makeSnapshot(), shell).appShell).toBe(true);
    expect(buildFixContext(makeSnapshot(), thin).appShell).toBe(false);
  });

  it('sets no app shell for a page cut off at the size limit', () => {
    const cutOff = makeSnapshot({
      page: {
        result: { truncated: true },
        facts: { wordCount: 3, appShell: { detected: true, root: '#root' } },
      },
    });
    const rawText = getCheck('read.raw-text').run(cutOff);
    expect(
      buildFixContext(cutOff, [result('read.raw-text', rawText)]).appShell,
    ).toBe(false);
  });

  it("takes the site name from the input page's og:site_name", () => {
    const named = makeSnapshot({
      page: { facts: { og: { 'og:site_name': '  Speckled \n Studio ' } } },
    });
    const unnamed = makeSnapshot({
      page: { facts: { og: { 'og:title': 'A page' } } },
    });
    expect(buildFixContext(named, []).siteName).toBe('Speckled Studio');
    expect(buildFixContext(unnamed, []).siteName).toBeNull();
  });

  it('cuts a long site name at 100 characters', () => {
    const s = makeSnapshot({
      page: { facts: { og: { 'og:site_name': LONG } } },
    });
    const { siteName } = buildFixContext(s, []);
    expect(siteName?.length).toBeLessThanOrEqual(100);
    expect(siteName?.endsWith('…')).toBe(true);
  });

  it('has no site name when the page could not be read', () => {
    const s = makeSnapshot({
      page: { result: failFetch('dns'), html: null, facts: null },
    });
    expect(buildFixContext(s, []).siteName).toBeNull();
  });

  describe('the sitemap a Sitemap: line should name', () => {
    const CDN_SITEMAP = 'https://cdn.healthy.example/sitemaps/main.xml';
    const EMPTY_URLSET: SitemapFacts = {
      kind: 'urlset',
      urlCount: 0,
      childCount: 0,
      hasLastmod: false,
    };
    const INVALID_SITEMAP: SitemapFacts = {
      kind: 'invalid',
      urlCount: 0,
      childCount: 0,
      hasLastmod: false,
    };

    /** A snapshot whose robots.txt lists `sitemaps` and whose sitemap fetch is `record`. */
    function withSitemaps(
      sitemaps: string[],
      record: FetchRecord,
      sitemap: SitemapFacts | null,
    ): Snapshot {
      return makeSnapshot({
        robots: { state: 'ok', file: { sitemaps } },
        records: { ...makeSnapshot().records, sitemap: record },
        sitemap,
      });
    }

    it('is the sitemap collection read when it lists URLs, at /sitemap.xml', () => {
      expect(buildFixContext(makeSnapshot(), []).sitemapUrl).toBe(
        'https://healthy.example/sitemap.xml',
      );
    });

    it('is the sitemap collection read when it lists sitemaps, on another host', () => {
      const s = withSitemaps(
        ['/sitemap.xml', CDN_SITEMAP],
        {
          id: 'sitemap',
          url: CDN_SITEMAP,
          result: okFetch(CDN_SITEMAP, '<sitemapindex/>'),
        },
        { kind: 'index', urlCount: 0, childCount: 2, hasLastmod: false },
      );
      expect(buildFixContext(s, []).sitemapUrl).toBe(CDN_SITEMAP);
      expect(buildFixContext(s, []).robots.hasFile).toBe(true);
    });

    it.for([
      ['failed', failFetch('timeout'), null],
      ['lists nothing', okFetch(CDN_SITEMAP, '<urlset/>'), EMPTY_URLSET],
      ['is not a sitemap', okFetch(CDN_SITEMAP, '<html/>'), INVALID_SITEMAP],
    ] as const)(
      'is the first Sitemap: line the URL policy accepts when the sitemap read %s',
      ([, result, sitemap]) => {
        const s = withSitemaps(
          [
            'sitemap.xml',
            `https://healthy.example/${LONG}`,
            'https://healthy.example:8443/sitemap.xml',
            `${CDN_SITEMAP}#top`,
            'https://healthy.example/sitemap.xml',
          ],
          { id: 'sitemap', url: CDN_SITEMAP, result },
          sitemap,
        );
        expect(buildFixContext(s, []).sitemapUrl).toBe(CDN_SITEMAP);
      },
    );

    it('is null when no sitemap was read and robots.txt lists none the policy accepts', () => {
      const s = withSitemaps(
        [`https://healthy.example/${LONG}`, '/sitemap.xml'],
        {
          id: 'sitemap',
          url: 'https://healthy.example/sitemap.xml',
          result: okFetch('https://healthy.example/sitemap.xml', 'Not found', {
            status: 404,
          }),
        },
        INVALID_SITEMAP,
      );
      expect(buildFixContext(s, []).sitemapUrl).toBeNull();
    });
  });

  it('names the vendor of a bot challenge on the page', () => {
    const s = makeSnapshot({
      page: {
        challenge: { challenged: true, vendor: 'Cloudflare', signal: 'x' },
      },
    });
    expect(buildFixContext(s, []).challengeVendor).toBe('Cloudflare');
  });
});

describe('buildReport', () => {
  it('describes the audited URL, not the one it redirected to', () => {
    const s = makeSnapshot({
      page: {
        result: okFetch('https://healthy.example/en/', '<p>Hi</p>', {
          redirects: ['https://healthy.example/en/'],
        }),
      },
    });
    const results = [result('reach.fetch')];
    const score = scoreChecks(results);
    expect(buildReport(s, results, score, { region: 'fra1' })).toMatchObject({
      reportVersion: 1,
      url: HOME,
      origin: 'https://healthy.example',
      host: 'healthy.example',
      fetchedAt: '2026-12-05T12:00:00.000Z',
      region: 'fra1',
      detection: s.detection,
      siteType: 'site',
      pageType: 'home',
      samplePage: null,
      score,
    });
  });

  it('names the sampled product page', () => {
    const s = makeSnapshot({
      siteType: 'store',
      productPage: sampledProduct(SAMPLED_TEXT),
    });
    expect(reportOn([], s).samplePage).toBe(PRODUCT_URL);
  });

  it('builds the bot view and the fix context', () => {
    const s = makeSnapshot();
    const results = [result('read.raw-text', { status: 'fail' })];
    const report = reportOn(results, s);
    expect(report.botView).toEqual(buildBotView(s));
    expect(report.fixContext).toEqual(buildFixContext(s, results));
  });

  it('keeps each check as its result, without its data', () => {
    const outcome: Partial<CheckOutcome> = {
      status: 'warn',
      summary: 'This page has no Open Graph image.',
      details: [
        { label: 'Open Graph image', value: 'not found', status: 'warn' },
      ],
      page: 'input',
      handledByPlatform: false,
      fixIds: ['meta-open-graph'],
    };
    const report = reportOn([
      result('read.metadata-in-head', {
        ...outcome,
        data: { missing: ['og:image'], inBodyOnly: [] },
      }),
    ]);
    expect(report.checks).toEqual([result('read.metadata-in-head', outcome)]);
  });

  it('copies the evidence, so changing a report cannot change the check', () => {
    const report = reportOn([result('reach.fetch')]);
    report.checks[0].evidence.sourceIds.push('rfc9309');
    expect(getCheck('reach.fetch').evidence.sourceIds).not.toContain('rfc9309');
  });

  it("cuts a check's summary at 300 characters and its details at 50 of 200 characters", () => {
    const flood = result('reach.content-signals', {
      status: 'info',
      summary: LONG,
      details: Array.from({ length: 500 }, () => ({
        label: LONG,
        value: LONG,
        status: 'info' as const,
      })),
    });
    const [check] = reportOn([flood]).checks;
    expect(check.summary.length).toBeLessThanOrEqual(300);
    expect(check.summary.endsWith('…')).toBe(true);
    expect(check.details).toHaveLength(50);
    for (const detail of check.details ?? []) {
      expect(detail.label.length).toBeLessThanOrEqual(200);
      expect(detail.value.length).toBeLessThanOrEqual(200);
      expect(detail.value.endsWith('…')).toBe(true);
      expect(detail.status).toBe('info');
    }
  });

  it('never cuts a character of a summary or detail in half', () => {
    const flood = result('reach.content-signals', {
      summary: EMOJI,
      details: [{ label: EMOJI, value: EMOJI }],
    });
    const [check] = reportOn([flood]).checks;
    expect(check.summary.isWellFormed()).toBe(true);
    expect(check.details?.[0].label.isWellFormed()).toBe(true);
    expect(check.details?.[0].value.isWellFormed()).toBe(true);
  });

  it('lists the fetches in FETCH_IDS order, leaving out those not made', () => {
    const blocked = 'https://healthy.example/blocked/llms.txt';
    const s = makeSnapshot({
      records: {
        markdown: {
          id: 'markdown',
          url: HOME,
          result: okFetch(HOME, '# Hi', { ms: 7, bytes: 4 }),
        },
        llms: {
          id: 'llms',
          url: 'https://healthy.example/llms.txt',
          result: { ok: false, code: 'robots-disallowed', url: blocked, ms: 0 },
        },
        robots: {
          id: 'robots',
          url: 'https://healthy.example/robots.txt',
          result: { ok: false, code: 'bad-content-type', status: 200, ms: 31 },
        },
      },
    });
    expect(reportOn([], s).fetches).toEqual([
      {
        id: 'robots',
        url: 'https://healthy.example/robots.txt',
        status: 200,
        code: 'bad-content-type',
        ms: 31,
        bytes: null,
      },
      {
        id: 'llms',
        url: 'https://healthy.example/llms.txt',
        status: null,
        code: 'robots-disallowed',
        ms: 0,
        bytes: null,
      },
      { id: 'markdown', url: HOME, status: 200, code: null, ms: 7, bytes: 4 },
    ]);
  });
});

describe('buildReport on the fixture sites', () => {
  // The golden sites, and the one whose strings are built to break things.
  const SITES = [
    'tidewater',
    'lumen',
    'northlight',
    'fernhill',
    'loopcart',
    'guarded',
    'staging',
    'closed',
    'brightside',
    'streamed',
    'flaky',
    'catchall',
    'hostile',
  ];
  // Where page HTML, parsed pages and response bodies live in a snapshot.
  const RAW_PROPERTIES = new Set(['html', 'facts', 'structured', 'body']);
  // The one property of the report contract with such a name: the bot view's fact chips.
  const FACT_CHIPS = 'report.botView.facts';

  let server: FixtureServer;
  let fetch: SafeFetch;

  beforeAll(async () => {
    server = await startFixtureServer({ sites: SITES });
    fetch = createFixtureFetch(server);
  });
  afterAll(() => server.close());

  async function reportOf(slug: string): Promise<AuditReport> {
    const site = FIXTURE_SITES.find((candidate) => candidate.slug === slug);
    if (site === undefined) throw new Error(`Unknown fixture site: ${slug}`);
    const audit = await runAudit(`${site.publicOrigin}${site.entryPath}`, {
      fetch,
      selfOrigins: ['https://botside.example'],
    });
    if (!audit.ok) throw new Error(`${slug}: ${audit.error.code}`);
    return audit.report;
  }

  /** The paths of every property, at any depth, named like raw page content. */
  function rawProperties(value: unknown, path = 'report'): string[] {
    if (typeof value !== 'object' || value === null) return [];
    return Object.entries(value).flatMap(([key, child]) => {
      const at = Array.isArray(value) ? `${path}[${key}]` : `${path}.${key}`;
      const own = RAW_PROPERTIES.has(key) && at !== FACT_CHIPS ? [at] : [];
      return [...own, ...rawProperties(child, at)];
    });
  }

  it.each(SITES)(
    '%s: holds no page HTML, parsed page or body, in under 500 KB',
    async (slug) => {
      const report = await reportOf(slug);
      expect(rawProperties(report)).toEqual([]);
      for (const chip of report.botView.facts) {
        expect(Object.keys(chip).sort()).toEqual(['label', 'state']);
      }
      expect(Buffer.byteLength(JSON.stringify(report))).toBeLessThan(
        500 * 1024,
      );
    },
  );

  it("keeps the hostile page's text within the caps", async () => {
    const report = await reportOf('hostile');
    expect(report.botView.excerpt.length).toBeLessThanOrEqual(
      LIMITS.botViewMaxChars,
    );
    expect(report.fixContext.siteName?.length).toBeLessThanOrEqual(100);
    for (const check of report.checks) {
      expect(check.summary.length).toBeLessThanOrEqual(300);
      expect(check.details?.length ?? 0).toBeLessThanOrEqual(50);
      for (const { label, value } of check.details ?? []) {
        expect(label.length).toBeLessThanOrEqual(200);
        expect(value.length).toBeLessThanOrEqual(200);
      }
    }
  });
});
