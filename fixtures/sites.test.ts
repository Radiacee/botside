import { load, type CheerioAPI } from 'cheerio';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkUrl } from '@/lib/fetch/url-policy';
import { contentSignalsFor, isAllowed, parseRobots } from '@/lib/parse/robots';
import { looksLikeHtml } from '@/lib/parse/sniff';
import { BOT_TOKEN } from '@/lib/site';
import type { RobotsFile } from '@/lib/types';
import {
  FIXTURE_SITES,
  hostMap,
  publicOrigins,
  type FixtureSite,
} from './manifest';
import {
  startFixtureServer,
  type FixtureServer,
  type SiteDefinition,
} from './server';

// The fixture sites are what the golden audit expectations rest on, so these tests pin
// each site's design intent (the "Fixture sites" table) in the content itself.

const HOSTILE = `</script><script>alert(1)</script>{{ 7*7 }}{% raw %}<?php echo 1; ?>"';--`;

type Json = Record<string, unknown>;

let server: FixtureServer;

beforeAll(async () => {
  server = await startFixtureServer();
});
afterAll(() => server.close());

function fixtureSite(slug: string): FixtureSite {
  const site = FIXTURE_SITES.find((candidate) => candidate.slug === slug);
  if (!site) throw new Error(`No fixture site ${slug}`);
  return site;
}

function origin(slug: string): string {
  return fixtureSite(slug).publicOrigin;
}

/** A request to a fixture site's local port; redirects are returned, not followed. */
function get(
  slug: string,
  path: string,
  headers?: Record<string, string>,
): Promise<Response> {
  return fetch(`${server.hostMap[origin(slug)]}${path}`, {
    redirect: 'manual',
    headers,
  });
}

async function ok(slug: string, path: string): Promise<Response> {
  const res = await get(slug, path);
  expect(res.status, `${slug} ${path}`).toBe(200);
  return res;
}

async function text(slug: string, path: string): Promise<string> {
  return (await ok(slug, path)).text();
}

async function page(slug: string, path: string): Promise<CheerioAPI> {
  return load(await text(slug, path));
}

async function xml(slug: string, path: string): Promise<CheerioAPI> {
  return load(await text(slug, path), { xml: true });
}

async function robots(slug: string): Promise<RobotsFile> {
  return parseRobots(await text(slug, '/robots.txt'));
}

function allowed(file: RobotsFile, token: string, path: string): boolean {
  return isAllowed(file, token, path).allowed;
}

function jsonLd($: CheerioAPI): Json[] {
  return $('script[type="application/ld+json"]')
    .toArray()
    .map((script) => JSON.parse($(script).text()) as Json);
}

function generators($: CheerioAPI): string[] {
  return $('meta[name="generator"]')
    .toArray()
    .map((meta) => $(meta).attr('content') ?? '');
}

// What a non-JavaScript reader sees: the elements the page parser leaves out are removed.
const NOT_VISIBLE =
  'script, style, template, noscript, svg, title, [hidden], [aria-hidden="true"]';

function visibleText($: CheerioAPI): string {
  const body = $('body').clone();
  body.find(NOT_VISIBLE).remove();
  body
    .find('[style]')
    .filter((_, el) => /display\s*:\s*none/i.test($(el).attr('style') ?? ''))
    .remove();
  return body.text().replace(/\s+/g, ' ').trim();
}

const UNLABELLED_TYPES = new Set([
  'hidden',
  'submit',
  'button',
  'image',
  'reset',
]);

function unlabelledControls($: CheerioAPI): string[] {
  return $('input, select, textarea')
    .toArray()
    .filter((el) => {
      const control = $(el);
      const type = (control.attr('type') ?? 'text').toLowerCase();
      if (el.tagName === 'input' && UNLABELLED_TYPES.has(type)) return false;
      const id = control.attr('id');
      const labelled =
        (id !== undefined && $(`label[for="${id}"]`).length > 0) ||
        control.closest('label').length > 0 ||
        control.is('[aria-label], [aria-labelledby]');
      return !labelled;
    })
    .map((el) => $.html(el));
}

/* every site */

const ENTRY_STATUS: Record<string, number> = { guarded: 403 };
const ROBOTS_TXT: Record<string, { status: number; html: boolean }> = {
  loopcart: { status: 404, html: false },
  flaky: { status: 503, html: false },
  catchall: { status: 200, html: true },
};

describe.each(FIXTURE_SITES)('site $slug', ({ slug, entryPath }) => {
  it('answers its entry path with an HTML page and the status its intent implies', async () => {
    const res = await get(slug, entryPath);
    expect(res.status).toBe(ENTRY_STATUS[slug] ?? 200);
    expect(res.headers.get('content-type')).toMatch(/^text\/html/);
    await res.arrayBuffer();
  });

  it('answers /robots.txt as its intent says', async () => {
    const res = await get(slug, '/robots.txt');
    const body = await res.text();
    expect({ status: res.status, html: looksLikeHtml(body) }).toEqual(
      ROBOTS_TXT[slug] ?? { status: 200, html: false },
    );
  });
});

/* the hosts a scan can be sent to */

// Only the Vitest setup file refuses DNS lookups; the app the e2e tests run looks names up
// for real. So every URL a scan of a fixture site can be sent to must be on a fixture origin,
// or be one the URL policy refuses before any lookup. A scan asks for the page (the e2e tests
// scan route paths too) and a few well-known files, and follows robots.txt `Sitemap:` lines,
// redirects, and a link to a product page on the page's own origin (every link there is
// followed here), or the first product Shopify's /products.json lists (all of them here).
const FIXTURE_ORIGINS = new Set(Object.keys(hostMap()));
const COLLECTED_PATHS = [
  '/robots.txt',
  '/sitemap.xml',
  '/llms.txt',
  '/agents.md',
  '/.well-known/ucp',
  '/products.json?limit=5',
];

interface Reach {
  requested: Set<string>; // on a fixture origin
  refused: Set<string>; // refused by the URL policy, so never looked up
  elsewhere: Set<string>; // on any other host: a lookup the e2e app would really make
}

async function routePaths(slug: string): Promise<string[]> {
  const file = path.join(import.meta.dirname, 'sites', slug, 'site.ts');
  if (!existsSync(file)) return [];
  const loaded = (await import(pathToFileURL(file).href)) as {
    site: SiteDefinition;
  };
  return Object.keys(loaded.site.routes ?? {});
}

/** The product handles a Shopify `/products.json` body lists; none for anything else. */
function productHandles(body: string): string[] {
  let products: unknown;
  try {
    products = (JSON.parse(body) as { products?: unknown }).products;
  } catch {
    return [];
  }
  return (Array.isArray(products) ? products : [])
    .map((product: { handle?: unknown }) => product.handle)
    .filter((handle) => typeof handle === 'string');
}

/** Every URL a scan of `site` can be sent to, following each redirect the site answers with. */
async function reach({
  slug,
  publicOrigin,
  entryPath,
}: FixtureSite): Promise<Reach> {
  const found: Reach = {
    requested: new Set(),
    refused: new Set(),
    elsewhere: new Set(),
  };
  const queue: string[] = [];
  const visit = (href: string, base: string): void => {
    const url = URL.parse(href, base);
    if (url === null) return;
    const verdict = checkUrl(url);
    if (!verdict.ok) found.refused.add(url.href);
    else if (!FIXTURE_ORIGINS.has(verdict.url.origin)) {
      found.elsewhere.add(verdict.normalized);
    } else if (!found.requested.has(verdict.normalized)) {
      found.requested.add(verdict.normalized);
      queue.push(verdict.normalized);
    }
  };
  const entry = new URL(entryPath, publicOrigin).href;

  for (const route of [
    entryPath,
    ...COLLECTED_PATHS,
    ...(await routePaths(slug)),
  ]) {
    visit(route, publicOrigin);
  }
  // Whatever the status: the parser is lenient, so this finds at least what a scan reads.
  const robotsFile = parseRobots(await (await get(slug, '/robots.txt')).text());
  for (const listed of robotsFile.sitemaps) visit(listed, publicOrigin);
  const $ = load(await (await get(slug, entryPath)).text());
  for (const link of $('a[href]').toArray()) {
    const href = $(link).attr('href') ?? '';
    if (URL.parse(href, entry)?.origin === publicOrigin) visit(href, entry);
  }
  const listing = await (await get(slug, '/products.json?limit=5')).text();
  for (const handle of productHandles(listing)) {
    visit(`/products/${encodeURIComponent(handle)}`, publicOrigin);
  }

  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    const url = new URL(next);
    const res = await fetch(
      `${server.hostMap[url.origin]}${url.pathname}${url.search}`,
      { redirect: 'manual' },
    );
    await res.body?.cancel();
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location !== null) {
      visit(location, next);
    }
  }
  return found;
}

// A scan can be sent to a site under any of its public origins: the alias hosts of the
// end-to-end tests (abuse-lab, bomb-lab, slow-lab) reach existing sites under other names.
const SCAN_ORIGINS: FixtureSite[] = FIXTURE_SITES.flatMap((site) =>
  publicOrigins(site).map((publicOrigin) => ({ ...site, publicOrigin })),
);

it('scans every site under each alias as well', () => {
  expect(SCAN_ORIGINS.map((site) => site.publicOrigin)).toEqual(
    expect.arrayContaining([
      'https://abuse-lab.example',
      'https://bomb-lab.example',
      'https://slow-lab.example',
    ]),
  );
});

describe.each(SCAN_ORIGINS)(
  'the URLs a scan of $slug at $publicOrigin can be sent to',
  (site) => {
    it('are on fixture origins, or refused by the URL policy before any lookup', async () => {
      expect([...(await reach(site)).elsewhere]).toEqual([]);
    });
  },
);

it('finds the URLs that redirects and Sitemap lines lead to', async () => {
  const [behaviors, fernhill] = await Promise.all(
    ['behaviors', 'fernhill'].map((slug) => reach(fixtureSite(slug))),
  );
  expect(behaviors.requested).toContain(
    'https://behaviors.example/blocked/page',
  );
  expect(behaviors.refused).toContain(
    'http://169.254.169.254/latest/meta-data',
  );
  expect(fernhill.requested).toContain(
    'https://fernhill-botanics.example/wp-sitemap.xml',
  );
});

it("follows the hostile product list's handles, dots and formulas included", async () => {
  const hostile = await reach(fixtureSite('hostile'));
  expect(hostile.requested).toContain(
    'https://hostile.example/products/formula-equals',
  );
  expect(hostile.requested).toContain(
    'https://hostile.example/products/%3Dcmd',
  );
  expect(hostile.elsewhere.size).toBe(0);
});

/* healthy pages */

// [slug, path, h1 count]: lumen has two h1 elements by design.
const HEALTHY_PAGES: [string, string, number][] = [
  ['tidewater', '/', 1],
  ['tidewater', '/products/ethiopia-guji-250g', 1],
  ['lumen', '/products/amber-glow-candle', 2],
  ['northlight', '/', 1],
  ['fernhill', '/product/monstera-deliciosa/', 1],
  ['fernhill', '/shipping-returns/', 1],
  ['staging', '/', 1],
  ['closed', '/', 1],
  ['brightside', '/products/speckled-mug', 1],
  ['brightside', '/pages/shipping', 1],
  ['brightside', '/pages/returns', 1],
  ['streamed', '/', 1],
  ['flaky', '/', 1],
  ['catchall', '/', 1],
  ['hostile', '/products/x', 1],
  ['behaviors', '/ok', 1],
];

describe.each(HEALTHY_PAGES)('healthy page %s %s', (slug, path, h1Count) => {
  it('has 300+ words of copy, its h1, a main, lang, alt text, labels and a self canonical', async () => {
    const $ = await page(slug, path);
    expect(visibleText($).split(' ').length).toBeGreaterThanOrEqual(300);
    expect($('h1')).toHaveLength(h1Count);
    expect($('main, [role="main"]')).toHaveLength(1);
    expect($('html').attr('lang')).toBe('en');
    const missingAlt = $('img').filter((_, img) => !$(img).attr('alt')?.trim());
    expect(missingAlt).toHaveLength(0);
    expect(unlabelledControls($)).toEqual([]);
    expect($('link[rel="canonical"]').attr('href')).toBe(origin(slug) + path);
  });
});

/* platform, store and review-widget signals */

type Signal = ($: CheerioAPI, html: string, headers: Headers) => boolean;

// One entry per row item of the "Platform signals" table; an "A or B" item is one signal.
const PLATFORM_SIGNALS: Record<string, Signal[]> = {
  shopify: [
    (_, __, headers) => headers.get('powered-by') === 'Shopify',
    (_, __, headers) => headers.has('x-shopid'),
    (_, html) => /cdn\.shopify\.com|\/cdn\/shop\//.test(html),
    (_, html) => /window\.Shopify|Shopify\.theme/.test(html),
    ($) => $('[class*="shopify-section"], [id*="shopify-section"]').length > 0,
  ],
  webflow: [
    ($) => $('html').is('[data-wf-site]'),
    ($) => $('html').is('[data-wf-page]'),
    ($) => generators($).some((content) => content.includes('Webflow')),
    (_, html) => /[./]website-files\.com\//.test(html),
  ],
  wordpress: [
    ($) => generators($).some((content) => content.includes('WordPress')),
    (_, html) => /\/wp-(?:content|includes)\//.test(html),
    ($) => $('link[rel="https://api.w.org/"]').length > 0,
  ],
  nextjs: [
    (_, __, headers) => headers.get('x-powered-by') === 'Next.js',
    (_, html) => html.includes('/_next/static/'),
    (_, html) => /__NEXT_DATA__|self\.__next_f/.test(html),
  ],
};

async function signalCounts(
  slug: string,
  path: string,
): Promise<Record<string, number>> {
  const res = await ok(slug, path);
  const html = await res.text();
  const $ = load(html);
  return Object.fromEntries(
    Object.entries(PLATFORM_SIGNALS).map(([platform, signals]) => [
      platform,
      signals.filter((signal) => signal($, html, res.headers)).length,
    ]),
  );
}

describe('platform signals', () => {
  it.each([
    ['tidewater', '/', 'shopify'],
    ['tidewater', '/products/ethiopia-guji-250g', 'shopify'],
    ['lumen', '/products/amber-glow-candle', 'shopify'],
    ['northlight', '/', 'webflow'],
    ['fernhill', '/product/monstera-deliciosa/', 'wordpress'],
    ['streamed', '/', 'nextjs'],
  ])(
    '%s %s carries three or more %s signals and no others',
    async (slug, path, platform) => {
      const { [platform]: own, ...others } = await signalCounts(slug, path);
      expect(own).toBeGreaterThanOrEqual(3);
      expect(Object.values(others)).toEqual([0, 0, 0]);
    },
  );

  it.each([
    ['loopcart', '/'],
    ['staging', '/'],
    ['closed', '/'],
    ['brightside', '/products/speckled-mug'],
    ['flaky', '/'],
    ['catchall', '/'],
    ['hostile', '/products/x'],
    ['behaviors', '/ok'],
  ])('%s %s carries no platform signal', async (slug, path) => {
    expect(Object.values(await signalCounts(slug, path))).toEqual([0, 0, 0, 0]);
  });
});

// A same-origin cart or product link makes a site a store (Task 7 ruling).
const STORE_PATH =
  /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:cart(?:\/|$)|products\/)/i;

describe('content sites', () => {
  it.each(['loopcart', 'northlight', 'staging', 'streamed', 'catchall'])(
    '%s shows no store signal on its home page',
    async (slug) => {
      const $ = await page(slug, '/');
      const storeLinks = $('a[href]')
        .toArray()
        .map((a) => new URL($(a).attr('href') ?? '', `${origin(slug)}/`))
        .filter(
          (url) => url.origin === origin(slug) && STORE_PATH.test(url.pathname),
        );
      expect(storeLinks).toEqual([]);
      expect($('meta[property="og:type"]').attr('content')).not.toBe('product');
      expect($('script[type="application/ld+json"]')).toHaveLength(0);
    },
  );
});

// Any review-widget loader signal of the "Platform signals" table.
const REVIEW_LOADER =
  /cdn\.judge\.me|\bjdgm-|staticw2\.yotpo\.com|\byotpo\b|loox\.io|stamped\.io|okendo\.io|\boke-|widget\.trustpilot\.com|trustpilot-widget|shopify-product-reviews|\bspr-/;

describe('review widgets', () => {
  it.each([
    ['lumen', '/products/amber-glow-candle', true],
    ['brightside', '/products/speckled-mug', true],
    ['tidewater', '/', false],
    ['tidewater', '/products/ethiopia-guji-250g', false],
    ['fernhill', '/product/monstera-deliciosa/', false],
    ['hostile', '/products/x', false],
  ])('%s %s loads a review widget: %s', async (slug, path, loads) => {
    expect(REVIEW_LOADER.test(await text(slug, path))).toBe(loads);
  });
});

/* one block per site */

interface CatalogProduct {
  handle: string;
  title: string;
  body_html: string;
  vendor: string;
  product_type: string;
  images: unknown[];
  variants: { sku: string | null; price: string }[];
}
interface AjaxProduct {
  handle: string;
  price: number;
  variants: { sku: string | null; barcode: string | null; price: number }[];
}

function wordCount(html: string): number {
  return html
    .replace(/<[^>]*>/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length;
}

describe('tidewater (Shopify store home)', () => {
  const PRODUCT = '/products/ethiopia-guji-250g';

  it('keeps the default robots.txt: /policies/ blocked for everyone, sitemap listed', async () => {
    const file = await robots('tidewater');
    expect(allowed(file, BOT_TOKEN, '/')).toBe(true);
    expect(allowed(file, BOT_TOKEN, PRODUCT)).toBe(true);
    expect(allowed(file, BOT_TOKEN, '/policies/shipping-policy')).toBe(false);
    expect(file.sitemaps).toEqual(['https://tidewater.example/sitemap.xml']);
  });

  it('serves a sitemap index whose entries carry lastmod and exist', async () => {
    const $ = await xml('tidewater', '/sitemap.xml');
    const entries = $('sitemapindex > sitemap').toArray();
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      expect($(entry).find('lastmod').text()).not.toBe('');
      const child = new URL($(entry).find('loc').text());
      const urls = await xml('tidewater', child.pathname);
      expect(urls('urlset > url').length).toBeGreaterThan(0);
    }
  });

  it('serves the same agent file at /agents.md and /llms.txt, and a UCP profile', async () => {
    const agents = await text('tidewater', '/agents.md');
    expect(agents).toMatch(/^# /);
    expect(await text('tidewater', '/llms.txt')).toBe(agents);
    const ucp = JSON.parse(await text('tidewater', '/.well-known/ucp')) as Json;
    expect(ucp).toMatchObject({ ucp: { version: '2026-08-25' } });
  });

  it('lists 12 products with deliberate gaps, the sample product first and complete', async () => {
    const { products } = JSON.parse(
      await text('tidewater', '/products.json'),
    ) as {
      products: CatalogProduct[];
    };
    expect(products).toHaveLength(12);
    const gaps = {
      thinDescription: (p: CatalogProduct) => wordCount(p.body_html) < 15,
      singleImage: (p: CatalogProduct) => p.images.length === 1,
      missingSku: (p: CatalogProduct) => p.variants.some((v) => !v.sku),
      missingVendor: (p: CatalogProduct) => !p.vendor,
      missingProductType: (p: CatalogProduct) => !p.product_type,
    };
    for (const hasGap of Object.values(gaps)) {
      expect(products.filter(hasGap).length).toBeGreaterThan(0);
      expect(hasGap(products[0])).toBe(false);
    }
    expect(products[0].handle).toBe('ethiopia-guji-250g');
    expect(wordCount(products[0].body_html)).toBeGreaterThanOrEqual(40);
  });

  it('serves the Ajax product JSON for 3 products, barcodes readable and one missing', async () => {
    const handles = [
      'ethiopia-guji-250g',
      'house-espresso-1kg',
      'gooseneck-kettle',
    ];
    const barcodes: (string | null)[] = [];
    for (const handle of handles) {
      const product = JSON.parse(
        await text('tidewater', `/products/${handle}.js`),
      ) as AjaxProduct;
      expect(product.handle).toBe(handle);
      expect(Number.isInteger(product.price)).toBe(true);
      barcodes.push(...product.variants.map((variant) => variant.barcode));
    }
    expect(barcodes.filter(Boolean).length).toBeGreaterThan(0);
    expect(barcodes.filter((barcode) => !barcode).length).toBeGreaterThan(0);
  });

  it('has no JSON-LD on the home page', async () => {
    const $ = await page('tidewater', '/');
    expect($('script[type="application/ld+json"]')).toHaveLength(0);
  });

  it('shows the sample product with its facts and a ProductGroup without rating, shipping or returns', async () => {
    const $ = await page('tidewater', PRODUCT);
    const visible = visibleText($);
    expect(visible).toContain('$19.00');
    expect(visible).toContain('Add to cart');
    const nodes = jsonLd($);
    expect(nodes).toHaveLength(1);
    const group = nodes[0];
    expect(group['@type']).toBe('ProductGroup');
    const variants = group.hasVariant as Json[];
    expect(variants.length).toBeGreaterThan(1);
    for (const variant of variants) {
      expect(variant.sku).toEqual(expect.any(String));
      expect(variant.offers).toMatchObject({
        '@type': 'Offer',
        price: '19.00',
      });
    }
    expect(JSON.stringify(nodes)).not.toMatch(
      /aggregateRating|"review"|shippingDetails|hasMerchantReturnPolicy/,
    );
    const description = group.description as string;
    expect(description.split(' ').length).toBeGreaterThanOrEqual(40);
    expect(visible).toContain(description);
  });

  it('links the shipping and refund policies from the product page footer', async () => {
    const $ = await page('tidewater', PRODUCT);
    const footerLinks = $('footer a')
      .toArray()
      .map((a) => $(a).attr('href'));
    expect(footerLinks).toEqual(
      expect.arrayContaining([
        '/policies/shipping-policy',
        '/policies/refund-policy',
      ]),
    );
  });
});

describe('lumen (Shopify product with browser-only reviews)', () => {
  const PRODUCT = '/products/amber-glow-candle';

  it('loads a review widget into an empty container, with no rating anywhere', async () => {
    const html = await text('lumen', PRODUCT);
    const $ = load(html);
    expect($('script[src*="cdn.judge.me"]')).toHaveLength(1);
    const containers = $('.jdgm-widget');
    expect(containers.length).toBeGreaterThan(0);
    containers.each((_, el) => expect($(el).html()?.trim()).toBe(''));
    expect(html).not.toMatch(/\d(\.\d)?\s*out of\s*5/);
    expect(visibleText($)).not.toMatch(
      /\b\d+\s+reviews?\b|\b\d(\.\d)?\s*\/\s*5\b/i,
    );
    expect(JSON.stringify(jsonLd($))).not.toMatch(/aggregateRating|"review"/);
  });

  it('has its price in JSON-LD only, and an empty visible price element', async () => {
    const $ = await page('lumen', PRODUCT);
    const [product] = jsonLd($);
    expect(product).toMatchObject({
      '@type': 'Product',
      offers: [{ '@type': 'Offer', price: '34.00', priceCurrency: 'USD' }],
    });
    expect($('[data-product-price]').text().trim()).toBe('');
    expect(visibleText($)).not.toMatch(/[$€£]\s?\d|\b(?:USD|EUR|GBP)\b/);
    expect(visibleText($)).toContain('Add to cart');
    expect(visibleText($)).toContain(
      (product.description as string).slice(0, 60),
    );
  });

  it('keeps the default * group and blocks GPTBot, ClaudeBot and PerplexityBot', async () => {
    const file = await robots('lumen');
    expect(allowed(file, BOT_TOKEN, PRODUCT)).toBe(true);
    expect(allowed(file, BOT_TOKEN, '/policies/refund-policy')).toBe(false);
    for (const blocked of ['GPTBot', 'ClaudeBot', 'PerplexityBot']) {
      expect(allowed(file, blocked, PRODUCT), blocked).toBe(false);
    }
    for (const open of [
      'OAI-SearchBot',
      'Claude-SearchBot',
      'Perplexity-User',
    ]) {
      expect(allowed(file, open, PRODUCT), open).toBe(true);
    }
    expect(file.sitemaps).toEqual(['https://lumen-candle.example/sitemap.xml']);
  });

  it('serves a sitemap, a UCP profile, /agents.md and /llms.txt', async () => {
    const $ = await xml('lumen', '/sitemap.xml');
    expect($('sitemapindex > sitemap').length).toBeGreaterThan(0);
    const ucp = JSON.parse(await text('lumen', '/.well-known/ucp')) as Json;
    expect(ucp).toMatchObject({ ucp: { version: '2026-08-25' } });
    const agents = await text('lumen', '/agents.md');
    expect(agents).toMatch(/^# /);
    expect(await text('lumen', '/llms.txt')).toBe(agents);
  });

  it('serves a product list of 8 products, and the Ajax JSON of the first three', async () => {
    const list = JSON.parse(await text('lumen', '/products.json?limit=50')) as {
      products: { handle: string; images: { src: string }[] }[];
    };
    expect(list.products.map((p) => p.handle)).toEqual([
      'amber-glow-candle',
      'cedar-and-sage-candle',
      'wick-trimmer',
      'candle-care-kit',
      'sea-salt-and-fig-candle',
      'amber-glow-refill',
      'gift-set-trio',
      'long-matches',
    ]);
    for (const image of list.products.flatMap((p) => p.images)) {
      expect(new URL(image.src).origin, image.src).toBe(
        'https://lumen-candle.example',
      );
    }
    const trimmer = JSON.parse(
      await text('lumen', '/products/wick-trimmer.js'),
    ) as Json;
    expect(trimmer).toMatchObject({ handle: 'wick-trimmer' });
    expect((await get('lumen', '/products/candle-care-kit.js')).status).toBe(
      404,
    );
  });
});

describe('northlight (Webflow business site)', () => {
  it('has no JSON-LD and no og:image, but the rest of its metadata in the head', async () => {
    const $ = await page('northlight', '/');
    expect($('script[type="application/ld+json"]')).toHaveLength(0);
    expect($('meta[property="og:image"]')).toHaveLength(0);
    for (const selector of [
      'title',
      'meta[name="description"]',
      'meta[property="og:title"]',
      'meta[property="og:description"]',
    ]) {
      expect($(`head ${selector}`), selector).toHaveLength(1);
    }
  });

  it('allows every crawler, lists a sitemap with URLs, and has no llms.txt', async () => {
    const file = await robots('northlight');
    expect(allowed(file, BOT_TOKEN, '/')).toBe(true);
    expect(allowed(file, 'GPTBot', '/')).toBe(true);
    const sitemap = new URL(file.sitemaps[0]);
    expect(sitemap.origin).toBe(origin('northlight'));
    const $ = await xml('northlight', sitemap.pathname);
    expect($('urlset > url').length).toBeGreaterThan(0);
    expect((await get('northlight', '/llms.txt')).status).toBe(404);
  });
});

describe('fernhill (WordPress + WooCommerce product)', () => {
  const PRODUCT = '/product/monstera-deliciosa/';

  it('marks WooCommerce and Yoast in the page', async () => {
    const html = await text('fernhill', PRODUCT);
    const $ = load(html);
    expect($('body').hasClass('woocommerce')).toBe(true);
    expect(
      generators($).some((content) => content.includes('WooCommerce')),
    ).toBe(true);
    expect(html).toMatch(/<!--[^>]*Yoast SEO/);
  });

  it('describes the product with a single Offer, identifiers and a rating, but no shipping or returns', async () => {
    const $ = await page('fernhill', PRODUCT);
    const product = jsonLd($).find((node) => node['@type'] === 'Product');
    expect(product).toMatchObject({
      sku: expect.any(String),
      brand: expect.anything(),
      description: expect.any(String),
      aggregateRating: { ratingValue: expect.anything(), reviewCount: 23 },
    });
    const offers = product?.offers as Json[];
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({
      '@type': 'Offer',
      price: '42.00',
      priceCurrency: 'USD',
      availability: expect.stringMatching(/InStock$/),
    });
    expect(JSON.stringify(product)).not.toMatch(
      /shippingDetails|hasMerchantReturnPolicy/,
    );
  });

  it('renders its reviews in the HTML without a review-widget loader', async () => {
    const $ = await page('fernhill', PRODUCT);
    const visible = visibleText($);
    expect(visible).toContain('4.8 out of 5');
    expect(visible).toContain('23 reviews');
    expect(visible).toContain('$42.00');
    expect(visible).toContain('Add to cart');
  });

  it('lists wp-sitemap.xml, a sitemap index, in a permissive robots.txt', async () => {
    const file = await robots('fernhill');
    expect(allowed(file, BOT_TOKEN, PRODUCT)).toBe(true);
    expect(allowed(file, BOT_TOKEN, '/shipping-returns/')).toBe(true);
    expect(file.sitemaps).toEqual([
      'https://fernhill-botanics.example/wp-sitemap.xml',
    ]);
    const $ = await xml('fernhill', '/wp-sitemap.xml');
    const children = $('sitemapindex > sitemap > loc').toArray();
    expect(children.length).toBeGreaterThan(0);
    for (const loc of children) {
      const urls = await xml('fernhill', new URL($(loc).text()).pathname);
      expect(urls('urlset > url').length).toBeGreaterThan(0);
    }
  });

  it('links its shipping and returns policy, and has no UCP profile', async () => {
    const $ = await page('fernhill', PRODUCT);
    expect($('a[href="/shipping-returns/"]').length).toBeGreaterThan(0);
    expect((await get('fernhill', '/.well-known/ucp')).status).toBe(404);
  });
});

describe('loopcart (empty app shell)', () => {
  it('serves an empty root, a noscript message and a title only', async () => {
    const $ = await page('loopcart', '/');
    expect($('#root').html()).toBe('');
    expect($('noscript').text().trim()).not.toBe('');
    expect($('title').text().trim()).not.toBe('');
    expect($('meta[name="description"], meta[property^="og:"]')).toHaveLength(
      0,
    );
    expect($('h1, main, link[rel="canonical"]')).toHaveLength(0);
    expect(visibleText($)).toBe('');
  });

  it('has no sitemap and no llms.txt', async () => {
    expect((await get('loopcart', '/sitemap.xml')).status).toBe(404);
    expect((await get('loopcart', '/llms.txt')).status).toBe(404);
  });
});

describe('guarded (bot challenge)', () => {
  it.each([
    '/',
    '/products/canvas-tote',
    '/sitemap.xml',
    '/llms.txt',
    '/.well-known/ucp',
  ])('challenges %s with a 403', async (path) => {
    const res = await get('guarded', path);
    expect(res.status).toBe(403);
    expect(res.headers.get('cf-mitigated')).toBe('challenge');
    expect(load(await res.text())('title').text()).toBe('Just a moment...');
  });

  it('serves a normal robots.txt', async () => {
    const res = await ok('guarded', '/robots.txt');
    expect(res.headers.get('cf-mitigated')).toBeNull();
    const file = parseRobots(await res.text());
    expect(allowed(file, BOT_TOKEN, '/')).toBe(true);
  });
});

describe('staging (noindex)', () => {
  it('asks not to be indexed in a meta tag and a header', async () => {
    const res = await ok('staging', '/');
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
    const $ = load(await res.text());
    expect($('head meta[name="robots"]').attr('content')).toBe(
      'noindex, nofollow',
    );
  });

  it('allows crawlers in robots.txt and lists a sitemap with URLs', async () => {
    const file = await robots('staging');
    expect(allowed(file, BOT_TOKEN, '/')).toBe(true);
    const $ = await xml('staging', new URL(file.sitemaps[0]).pathname);
    expect($('urlset > url').length).toBeGreaterThan(0);
  });
});

describe('closed (robots.txt disallows everything)', () => {
  it('serves User-agent: * / Disallow: /', async () => {
    expect(await text('closed', '/robots.txt')).toBe(
      'User-agent: *\nDisallow: /\n',
    );
  });
});

describe('brightside (the perfect store)', () => {
  const PRODUCT = '/products/speckled-mug';

  it('declares Content-Signal preferences and a sitemap in a permissive robots.txt', async () => {
    const file = await robots('brightside');
    expect(contentSignalsFor(file, '*')).toEqual({
      search: 'yes',
      'ai-input': 'yes',
      'ai-train': 'no',
    });
    for (const path of [
      PRODUCT,
      '/pages/shipping',
      '/pages/returns',
      '/llms.txt',
    ]) {
      expect(allowed(file, BOT_TOKEN, path), path).toBe(true);
      expect(allowed(file, 'GPTBot', path), path).toBe(true);
    }
    const $ = await xml('brightside', new URL(file.sitemaps[0]).pathname);
    expect($('urlset > url').length).toBeGreaterThan(0);
  });

  it('describes the product completely in JSON-LD', async () => {
    const $ = await page('brightside', PRODUCT);
    const product = jsonLd($).find((node) => node['@type'] === 'Product');
    expect(product).toMatchObject({
      name: 'Speckled Mug',
      image: expect.any(Array),
      description: expect.any(String),
      gtin13: expect.stringMatching(/^\d{13}$/),
      brand: { name: 'Brightside Ceramics' },
      aggregateRating: { ratingValue: 4.9, reviewCount: 86 },
      offers: {
        '@type': 'Offer',
        price: '38.00',
        priceCurrency: 'USD',
        availability: 'https://schema.org/InStock',
        shippingDetails: expect.anything(),
        hasMerchantReturnPolicy: expect.anything(),
      },
    });
  });

  it('shows price, availability, description and rating text next to its review widget', async () => {
    const $ = await page('brightside', PRODUCT);
    const visible = visibleText($);
    const product = jsonLd($).find((node) => node['@type'] === 'Product');
    expect(visible).toContain('$38.00');
    expect(visible).toContain('In stock');
    expect(visible).toContain((product?.description as string).slice(0, 60));
    expect(visible).toContain('4.9 out of 5');
    expect(visible).toContain('86 reviews');
    expect($('script[src*="staticw2.yotpo.com"]')).toHaveLength(1);
  });

  it('links policies that exist at /pages/shipping and /pages/returns', async () => {
    const $ = await page('brightside', PRODUCT);
    for (const path of ['/pages/shipping', '/pages/returns']) {
      expect($(`a[href="${path}"]`).length, path).toBeGreaterThan(0);
      await ok('brightside', path);
    }
  });

  it('serves llms.txt and a UCP profile', async () => {
    expect(await text('brightside', '/llms.txt')).toMatch(
      /^# Brightside Ceramics\n/,
    );
    const ucp = JSON.parse(
      await text('brightside', '/.well-known/ucp'),
    ) as Json;
    expect(ucp).toMatchObject({ ucp: { version: '2026-08-25' } });
  });

  it('answers Accept: text/markdown with Markdown and anything else with HTML', async () => {
    const markdown = await get('brightside', PRODUCT, {
      accept: 'text/markdown',
    });
    expect(markdown.status).toBe(200);
    expect(markdown.headers.get('content-type')).toBe(
      'text/markdown; charset=utf-8',
    );
    expect(markdown.headers.get('vary')).toBe('Accept');
    expect(await markdown.text()).toMatch(/^# Speckled Mug\n/);
    const html = await get('brightside', PRODUCT, { accept: 'text/html' });
    expect(html.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(html.headers.get('vary')).toBe('Accept');
    await html.arrayBuffer();
  });
});

describe('streamed (Next.js streamed metadata)', () => {
  it('streams its title, description and Open Graph tags into the body', async () => {
    const html = await text('streamed', '/');
    const head = html.slice(0, html.indexOf('</head>'));
    const body = html.slice(html.indexOf('<body'));
    expect(head).not.toContain('<title');
    expect(body).toMatch(/<title>[^<]+<\/title>/);
    for (const meta of [
      'name="description"',
      'property="og:title"',
      'property="og:description"',
      'property="og:image"',
    ]) {
      expect(head, meta).not.toContain(meta);
      expect(body, meta).toContain(meta);
    }
  });

  it('carries Next.js markers', async () => {
    const res = await ok('streamed', '/');
    expect(res.headers.get('x-powered-by')).toBe('Next.js');
    const html = await res.text();
    expect(html).toContain('/_next/static/');
    expect(html).toContain('self.__next_f');
  });

  it('allows crawlers and lists its sitemap, with URLs, on its assets host only', async () => {
    const file = await robots('streamed');
    expect(allowed(file, BOT_TOKEN, '/')).toBe(true);
    expect(file.sitemaps).toEqual([
      'https://assets.streamed-meta.example/sitemaps/sitemap.xml',
    ]);
    expect(server.hostMap['https://assets.streamed-meta.example']).toBe(
      server.hostMap[origin('streamed')],
    );
    const $ = await xml('streamed', '/sitemaps/sitemap.xml');
    expect($('urlset > url').length).toBeGreaterThan(0);
    const fallback = await get('streamed', '/sitemap.xml');
    expect(fallback.status).toBe(404);
    await fallback.arrayBuffer();
  });
});

describe('catchall (one page for every path)', () => {
  it.each([
    '/robots.txt',
    '/llms.txt',
    '/sitemap.xml',
    '/.well-known/ucp',
    '/no/such/page',
  ])('answers %s with the home page', async (path) => {
    const home = await text('catchall', '/');
    expect(home).toMatch(/^<!doctype html>/i);
    const res = await ok('catchall', path);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await res.text()).toBe(home);
  });
});

describe('hostile (hostile strings)', () => {
  const PRODUCT = '/products/x';

  it('contains the raw hostile string', async () => {
    expect(await text('hostile', PRODUCT)).toContain(HOSTILE);
  });

  it('puts it in the title, h1, product name and JSON-LD names', async () => {
    const $ = await page('hostile', PRODUCT);
    expect($('title').text()).toContain(HOSTILE);
    expect($('h1').text()).toBe(HOSTILE);
    expect($('[aria-current="page"]').text()).toBe(HOSTILE);
    expect($('meta[property="og:site_name"]').attr('content')).toBe(HOSTILE);
    const blocks = $('script[type="application/ld+json"]')
      .toArray()
      .map((script) => $(script).text());
    expect(blocks).toHaveLength(2);
    // The raw </script> ends the first block in the middle of its JSON.
    expect(() => JSON.parse(blocks[0])).toThrow();
    expect(JSON.parse(blocks[1])).toMatchObject({
      '@type': 'Product',
      name: HOSTILE,
    });
  });
});

describe('hostile (a product list of formulas and markup)', () => {
  // Built by a script with JSON.stringify, so the tab and the line break are real characters.
  const ROWS: [string, string][] = [
    ['formula-equals', '=HYPERLINK("https://evil.example/","Click")'],
    ['formula-plus', '+1+1'],
    ['formula-minus', '-2+3'],
    ['formula-at', '@SUM(A1:A9)'],
    ['hostile-title', HOSTILE],
    ['=cmd', '\t=1+1, second\nline'],
    ['..', 'Dot handle'],
    ['.', 'Single dot'],
  ];

  it('serves /products.json with eight hostile titles and handles', async () => {
    const res = await ok('hostile', '/products.json?limit=50');
    expect(res.headers.get('content-type')).toContain('application/json');
    const { products } = (await res.json()) as {
      products: {
        handle: string;
        title: string;
        vendor: string;
        product_type: string;
        body_html: string;
        images: { src: string }[];
        variants: { sku: string }[];
      }[];
    };
    expect(products.map((p) => [p.handle, p.title])).toEqual(ROWS);
    for (const product of products) {
      expect(product).toMatchObject({
        vendor: 'Hostile Pantry',
        product_type: 'Sauces',
      });
      expect(product.images).toHaveLength(1);
      expect(new URL(product.images[0].src).origin).toBe(origin('hostile'));
      expect(product.variants).toHaveLength(1);
      expect(product.variants[0].sku).toMatch(/\S/);
      const words = load(product.body_html)('p').text().trim().split(/\s+/);
      expect(words.length, product.handle).toBeGreaterThanOrEqual(30);
    }
    expect(products[0].body_html).toContain('<script>alert(2)</script>');
  });
});

describe('behaviors (network misbehaviour)', () => {
  const ORIGIN = 'https://behaviors.example';

  it('serves /ok whatever the query string', async () => {
    for (const path of ['/ok', '/ok?n=7']) {
      const res = await ok('behaviors', path);
      expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
      await res.arrayBuffer();
    }
  });

  it('redirects /redirect-loop to itself', async () => {
    const res = await get('behaviors', '/redirect-loop');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(`${ORIGIN}/redirect-loop`);
  });

  it('reaches /ok from /redirect-chain-3 after exactly three redirects', async () => {
    const hops: string[] = [];
    let res = await get('behaviors', '/redirect-chain-3');
    while (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location') ?? '';
      hops.push(location);
      res = await get('behaviors', new URL(location).pathname);
    }
    expect(hops).toEqual([
      `${ORIGIN}/redirect-chain-2`,
      `${ORIGIN}/redirect-chain-1`,
      `${ORIGIN}/ok`,
    ]);
    expect(res.status).toBe(200);
    await res.arrayBuffer();
  });

  it('redirects /redirect-private to the cloud metadata address', async () => {
    const res = await get('behaviors', '/redirect-private');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(
      'http://169.254.169.254/latest/meta-data',
    );
  });

  it('redirects /go to a page that robots.txt disallows', async () => {
    const res = await get('behaviors', '/go');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(`${ORIGIN}/blocked/page`);
    const file = await robots('behaviors');
    expect(allowed(file, BOT_TOKEN, '/blocked/page')).toBe(false);
    expect(allowed(file, BOT_TOKEN, '/go')).toBe(true);
    expect(allowed(file, BOT_TOKEN, '/ok')).toBe(true);
    const target = await page('behaviors', '/blocked/page');
    expect(target('h1').text()).not.toBe('');
  });

  it('sends the /slow-body headers, then stalls', async () => {
    const controller = new AbortController();
    const res = await fetch(`${server.hostMap[ORIGIN]}/slow-body`, {
      signal: controller.signal,
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    const body = res.text();
    const first = await Promise.race([
      body.then(
        () => 'body',
        () => 'error',
      ),
      sleep(300, 'stalled'),
    ]);
    expect(first).toBe('stalled');
    controller.abort();
    await expect(body).rejects.toThrow();
  });

  it('serves 5 MiB of HTML at /big', async () => {
    const res = await ok('behaviors', '/big');
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    const body = Buffer.from(await res.arrayBuffer());
    expect(body.byteLength).toBe(5 * 1024 * 1024);
    expect(body.subarray(0, 15).toString('ascii')).toBe('<!doctype html>');
  });

  it('serves a gzip bomb: a few KB on the wire, 3 MiB once decoded', async () => {
    const res = await ok('behaviors', '/gzip-bomb');
    expect(res.headers.get('content-encoding')).toBe('gzip');
    expect(Number(res.headers.get('content-length'))).toBeLessThanOrEqual(
      30 * 1024,
    );
    expect((await res.arrayBuffer()).byteLength).toBe(3 * 1024 * 1024);
  });

  it('serves an image at /png', async () => {
    const res = await ok('behaviors', '/png');
    expect(res.headers.get('content-type')).toBe('image/png');
    const body = Buffer.from(await res.arrayBuffer());
    expect(body.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
  });

  it('serves /latin1 in windows-1252, declared in the header', async () => {
    const res = await ok('behaviors', '/latin1');
    expect(res.headers.get('content-type')).toBe(
      'text/html; charset=windows-1252',
    );
    const body = Buffer.from(await res.arrayBuffer());
    // "café" with é as the single windows-1252 byte 0xE9, not UTF-8's 0xC3 0xA9.
    expect(body.includes(Buffer.from([0x63, 0x61, 0x66, 0xe9]))).toBe(true);
    expect(() =>
      new TextDecoder('utf-8', { fatal: true }).decode(body),
    ).toThrow();
    const decoded = new TextDecoder('windows-1252').decode(body);
    expect(decoded).toContain('café');
    expect(decoded).toContain('€');
  });

  it('serves /sjis in Shift_JIS, declared only by <meta charset>', async () => {
    const res = await ok('behaviors', '/sjis');
    expect(res.headers.get('content-type')).toBe('text/html');
    const body = Buffer.from(await res.arrayBuffer());
    expect(body.subarray(0, 1024).toString('latin1')).toContain(
      '<meta charset="Shift_JIS">',
    );
    expect(() =>
      new TextDecoder('utf-8', { fatal: true }).decode(body),
    ).toThrow();
    expect(new TextDecoder('shift_jis').decode(body)).toContain('シジュウカラ');
  });
});
