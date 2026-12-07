import type { FetchId } from '@/lib/ids';
import { markdownFromFetch, textFileFromFetch } from '@/lib/parse/llms';
import { sitemapFromFetch } from '@/lib/parse/sitemap';
import type {
  FetchErrorCode,
  FetchFail,
  FetchOk,
  FetchRecord,
  PageFacts,
  PageSnapshot,
  ProductFacts,
  RobotsFile,
  Snapshot,
  TextFileFacts,
} from '@/lib/types';

/**
 * An override for `makePage()` and `makeSnapshot()`: every field optional at every depth,
 * except values that replace the default whole and so must be complete: arrays, the
 * key-value maps `og`, `htmlAttrs`, `headers`, `contentSignals` and `records`, and a
 * failed fetch (`FetchFail`).
 */
export type DeepPartial<T> = T extends readonly unknown[] | FetchFail
  ? T
  : T extends object
    ? { [K in keyof T]?: K extends MapKey ? T[K] : DeepPartial<T[K]> }
    : T;

// Key-value maps: an override replaces them whole, so a test can drop keys.
const MAP_KEYS = [
  'og',
  'htmlAttrs',
  'headers',
  'contentSignals',
  'records',
] as const;
type MapKey = (typeof MAP_KEYS)[number];

const ORIGIN = 'https://healthy.example';
const HOME = `${ORIGIN}/`;
const MS = 12;
const HTML_TYPE = 'text/html; charset=utf-8';
const TEXT_TYPE = 'text/plain; charset=utf-8';

/** A fetched response: status 200, `text/html`, 12 ms, unless `init` says otherwise. */
export function okFetch(
  url: string,
  body: string,
  init?: Partial<FetchOk>,
): FetchOk {
  return {
    ok: true,
    finalUrl: url,
    status: 200,
    headers: { 'content-type': HTML_TYPE },
    body,
    bytes: Buffer.byteLength(body),
    truncated: false,
    redirects: [],
    ms: MS,
    ...init,
  };
}

/**
 * A Vercel bot challenge in the shape Vercel answers an unverified client with: HTTP 429,
 * `x-vercel-mitigated: challenge`, a challenge token (a made-up one here) and an HTML page
 * titled "Vercel Security Checkpoint".
 */
export function vercelChallenge(url: string): FetchOk {
  return okFetch(
    url,
    '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Vercel Security Checkpoint</title></head><body><main><p>We are verifying your browser.</p><noscript>Enable JavaScript to continue.</noscript></main></body></html>',
    {
      status: 429,
      headers: {
        'content-type': HTML_TYPE,
        'cache-control': 'private, no-store, max-age=0',
        server: 'Vercel',
        'x-vercel-challenge-token': '2.1700000000.60.ZmljdGlvbmFs.0000',
        'x-vercel-mitigated': 'challenge',
      },
    },
  );
}

/**
 * A snapshot of https://healthy.example/ whose robots.txt Vercel answered with a bot
 * challenge (`vercelChallenge`): robots.txt is unreachable, so the page and every other
 * file were refused as `robots-disallowed` without a request.
 */
export function robotsChallengedSnapshot(): Snapshot {
  const robotsUrl = `${ORIGIN}/robots.txt`;
  const refused = (url: string): FetchFail => ({
    ok: false,
    code: 'robots-disallowed',
    url,
    ms: 0,
  });
  return makeSnapshot({
    robots: { state: 'unreachable', file: null },
    records: {
      robots: {
        id: 'robots',
        url: robotsUrl,
        result: vercelChallenge(robotsUrl),
      },
      page: { id: 'page', url: HOME, result: refused(HOME) },
      sitemap: {
        id: 'sitemap',
        url: `${ORIGIN}/sitemap.xml`,
        result: refused(`${ORIGIN}/sitemap.xml`),
      },
      llms: {
        id: 'llms',
        url: `${ORIGIN}/llms.txt`,
        result: refused(`${ORIGIN}/llms.txt`),
      },
      markdown: { id: 'markdown', url: HOME, result: refused(HOME) },
    },
    page: {
      result: refused(HOME),
      html: null,
      facts: null,
      structured: null,
      product: null,
    },
    sitemap: sitemapFromFetch(refused(`${ORIGIN}/sitemap.xml`)),
    llms: textFileFromFetch(refused(`${ORIGIN}/llms.txt`)),
    markdown: markdownFromFetch(refused(HOME)),
    requestCount: 1,
  });
}

/** A transport or policy failure. */
export function failFetch(code: FetchErrorCode, status?: number): FetchFail {
  return status === undefined
    ? { ok: false, code, ms: MS }
    : { ok: false, code, status, ms: MS };
}

/**
 * A healthy page (the default `page` of `makeSnapshot()`) with `overrides` deep-merged in.
 * Objects merge key by key; arrays, key-value maps, primitives and null replace; undefined
 * is ignored. A failed fetch replaces the default success. A partial object for a field
 * whose default is null (`product`, its `rating`) is merged onto a blank one (null, [] and
 * 0), so the result is always complete. Every call builds the defaults afresh, so a test
 * may edit them in the result. A value that replaces a default (an array, a key-value
 * map, a failed fetch) is the override's own object, not a copy.
 */
export function makePage(
  overrides: DeepPartial<PageSnapshot> = {},
): PageSnapshot {
  return merge(healthyPage(), overrides);
}

/**
 * A healthy content page at https://healthy.example/: plain HTML (platform `html`, `low`
 * confidence), a `site` home page, no robots.txt, a 200 page with its title, description
 * and Open Graph tags in the head, one `h1`, one `main`, `lang` `en`, 400 words, alt text
 * on every image, no JSON-LD, a `urlset` sitemap with `lastmod`, no llms.txt or UCP
 * profile, HTML for the Markdown probe, no review widgets and no bot challenge.
 * Overrides merge as in `makePage()`. A partial `productPage` is built on the default
 * page, a partial `robots.file` on `{ groups: [], sitemaps: [] }` and a partial `agentsMd`
 * on an absent file. `records` are replaced whole and are not derived from the other
 * fields; to change one record, spread the defaults:
 * `records: { ...makeSnapshot().records, llms: record }`. A failed fetch, in a record or
 * as a page's `result`, is passed whole, normally as `failFetch(code)`.
 */
export function makeSnapshot(overrides: DeepPartial<Snapshot> = {}): Snapshot {
  return merge(healthySnapshot(), overrides);
}

/* the default snapshot */

const TITLE = 'Healthy Example: plain pages that every crawler can read';
const DESCRIPTION =
  'A healthy example page with its title, description and Open Graph tags in the head.';
const OG = {
  'og:title': TITLE,
  'og:description': DESCRIPTION,
  'og:image': `${ORIGIN}/images/share.jpg`,
  'og:type': 'website',
  'og:url': HOME,
  'og:site_name': 'Healthy Example',
};
const NAV = ['About', 'Journal', 'Contact'];
const H1 = 'A healthy example page';
const PARAGRAPHS: string[] = Array(16).fill(
  'This page is rendered on the server, so a crawler that never runs JavaScript still receives every heading, paragraph and link in the HTML.',
);
const FOOTER = 'Healthy Example is a fictional site made for tests.';
const VISIBLE_TEXT = [...NAV, H1, ...PARAGRAPHS, FOOTER].join(' ');
const IMAGES = [
  { src: '/images/workbench.jpg', alt: 'A workbench with hand tools' },
  { src: '/images/studio.jpg', alt: 'The studio at noon' },
  { src: '/images/notes.jpg', alt: 'Handwritten notes on a desk' },
];
const SITEMAP_URLS = [HOME, `${ORIGIN}/about`, `${ORIGIN}/journal`];

function healthySnapshot(): Snapshot {
  const records = healthyRecords();
  return {
    input: {
      raw: HOME,
      url: HOME,
      origin: ORIGIN,
      host: 'healthy.example',
      pathAndQuery: '/',
    },
    fetchedAt: '2026-12-05T12:00:00.000Z',
    records,
    robots: { state: 'absent', file: null },
    page: healthyPage(),
    productPage: null,
    noindexSamples: [],
    productSampleReads: [],
    sitemap: {
      kind: 'urlset',
      urlCount: SITEMAP_URLS.length,
      childCount: 0,
      hasLastmod: true,
    },
    llms: absentTextFile(),
    agentsMd: null,
    ucp: {
      state: 'absent',
      valid: false,
      version: null,
      capabilities: [],
      transports: [],
    },
    markdown: { state: 'unsupported', contentType: HTML_TYPE },
    detection: {
      platform: 'html',
      confidence: 'low',
      signals: [],
      theme: null,
      ecommerce: false,
      woocommerce: false,
      seoPlugin: null,
    },
    siteType: 'site',
    pageType: 'home',
    widgets: { reviewLoaders: [] },
    requestCount: Object.keys(records).length,
    budgetExhausted: false,
  };
}

function healthyPage(): PageSnapshot {
  const html = healthyHtml();
  return {
    url: HOME,
    result: okFetch(HOME, html),
    html,
    facts: healthyFacts(),
    structured: { blocks: [], nodes: [], microdataTypes: [] },
    product: null,
    challenge: { challenged: false, vendor: null, signal: null },
  };
}

function healthyFacts(): PageFacts {
  return {
    title: TITLE,
    metaDescription: DESCRIPTION,
    og: { ...OG },
    metaInBody: [],
    canonical: HOME,
    lang: 'en',
    robotsDirectives: [],
    generator: null,
    htmlAttrs: { lang: 'en' },
    bodyClasses: [],
    h1: [H1],
    headingCount: 1,
    landmarks: { main: 1, nav: 1, header: 1, footer: 1 },
    images: { total: IMAGES.length, withAlt: IMAGES.length },
    formControls: { total: 0, labelled: 0 },
    links: NAV.map((text) => ({
      href: `${ORIGIN}/${text.toLowerCase()}`,
      text,
    })),
    scripts: [],
    visibleText: VISIBLE_TEXT,
    wordCount: VISIBLE_TEXT.split(/\s+/).length,
    noscriptText: '',
    appShell: { detected: false, root: null },
  };
}

function healthyHtml(): string {
  const og = Object.entries(OG).map(
    ([property, content]) =>
      `<meta property="${property}" content="${content}">`,
  );
  const nav = NAV.map((text) => `<a href="/${text.toLowerCase()}">${text}</a>`);
  const images = IMAGES.map(
    ({ src, alt }) => `<img src="${src}" alt="${alt}">`,
  );
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    `<title>${TITLE}</title>`,
    `<meta name="description" content="${DESCRIPTION}">`,
    ...og,
    `<link rel="canonical" href="${HOME}">`,
    '</head>',
    '<body>',
    `<header><nav>${nav.join(' ')}</nav></header>`,
    '<main>',
    `<h1>${H1}</h1>`,
    ...PARAGRAPHS.map((text) => `<p>${text}</p>`),
    ...images,
    '</main>',
    `<footer><p>${FOOTER}</p></footer>`,
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

// What the collector fetched for the default snapshot: no robots.txt, the page, a sitemap,
// no llms.txt or UCP profile, and an HTML answer to the Markdown probe.
function healthyRecords(): Partial<Record<FetchId, FetchRecord>> {
  const html = healthyHtml();
  const sitemapUrl = `${ORIGIN}/sitemap.xml`;
  const sitemap = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...SITEMAP_URLS.map(
      (loc) => `<url><loc>${loc}</loc><lastmod>2026-11-30</lastmod></url>`,
    ),
    '</urlset>',
    '',
  ].join('\n');
  const notFound = (id: FetchId, path: string): FetchRecord => ({
    id,
    url: `${ORIGIN}${path}`,
    result: okFetch(`${ORIGIN}${path}`, 'Not found', {
      status: 404,
      headers: { 'content-type': TEXT_TYPE },
    }),
  });
  return {
    robots: notFound('robots', '/robots.txt'),
    page: { id: 'page', url: HOME, result: okFetch(HOME, html) },
    sitemap: {
      id: 'sitemap',
      url: sitemapUrl,
      result: okFetch(sitemapUrl, sitemap, {
        headers: { 'content-type': 'application/xml' },
      }),
    },
    llms: notFound('llms', '/llms.txt'),
    ucp: notFound('ucp', '/.well-known/ucp'),
    markdown: { id: 'markdown', url: HOME, result: okFetch(HOME, html) },
  };
}

/* blanks */

// For each field whose default is null: the complete value a partial override is merged onto.
// Looked up by field name. The names are unique outside `records`, which is replaced whole.
const BLANKS = new Map<string, () => object>([
  ['product', blankProduct],
  ['rating', blankRating],
  ['productPage', healthyPage],
  ['file', blankRobotsFile],
  ['agentsMd', absentTextFile],
]);

function blankProduct(): ProductFacts {
  return {
    nodeType: 'Product',
    name: null,
    images: [],
    description: null,
    brand: null,
    sku: null,
    gtin: null,
    mpn: null,
    offers: [],
    rating: null,
    reviewCount: 0,
  };
}

function blankRating(): NonNullable<ProductFacts['rating']> {
  return { value: null, count: null };
}

function blankRobotsFile(): RobotsFile {
  return { groups: [], sitemaps: [] };
}

function absentTextFile(): TextFileFacts {
  return { state: 'absent', hasTitle: false, linkCount: 0, bytes: 0 };
}

/* merging */

function merge<T>(base: T, override: NoInfer<DeepPartial<T>>): T {
  return mergeValue(base, override) as T;
}

function mergeValue(base: unknown, override: unknown, key?: string): unknown {
  if (override === undefined) return base;
  if (!isPlainObject(override) || (key !== undefined && isMapKey(key))) {
    return override;
  }
  const target = base ?? blankFor(key);
  if (
    !isPlainObject(target) ||
    // A FetchResult override with the other `ok` replaces the default, so a failure
    // never inherits the fields of a success. An undefined `ok` sets nothing.
    ('ok' in target && override.ok !== undefined && target.ok !== override.ok)
  ) {
    return override;
  }
  const merged: Record<string, unknown> = { ...target };
  for (const [name, value] of Object.entries(override)) {
    if (value === undefined) continue;
    merged[name] = mergeValue(target[name], value, name);
  }
  return merged;
}

// Refuses rather than return an incomplete object.
function blankFor(key: string | undefined): object {
  const blank = key === undefined ? undefined : BLANKS.get(key);
  if (!blank) {
    throw new Error(`No default to complete the partial "${key}" override`);
  }
  return blank();
}

function isMapKey(key: string): key is MapKey {
  return (MAP_KEYS as readonly string[]).includes(key);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}
