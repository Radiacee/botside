import type { FetchId } from '@/lib/ids';
import type {
  FetchErrorCode,
  FetchFail,
  FetchOk,
  FetchRecord,
  PageFacts,
  PageSnapshot,
  Snapshot,
} from '@/lib/types';

/** `T` with every property optional at every depth. Arrays are replaced whole, so they stay complete. */
export type DeepPartial<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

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

/** A transport or policy failure. */
export function failFetch(code: FetchErrorCode, status?: number): FetchFail {
  return status === undefined
    ? { ok: false, code, ms: MS }
    : { ok: false, code, status, ms: MS };
}

/**
 * A healthy page (the default `page` of `makeSnapshot()`) with `overrides` deep-merged in:
 * objects merge key by key; arrays, primitives and null replace; undefined is ignored. A
 * `result` whose `ok` differs from the default replaces it whole. Every call returns fresh
 * objects, so a test may also edit the result (for example to delete an `og` key).
 */
export function makePage(
  overrides: DeepPartial<PageSnapshot> = {},
): PageSnapshot {
  return deepMerge(healthyPage(), overrides);
}

/**
 * A healthy content page at https://healthy.example/: plain HTML (platform `html`, `low`
 * confidence), a `site` home page, no robots.txt, a 200 page with its title, description
 * and Open Graph tags in the head, one `h1`, one `main`, `lang` `en`, 400 words, alt text
 * on every image, no JSON-LD, a `urlset` sitemap with `lastmod`, no llms.txt or UCP
 * profile, HTML for the Markdown probe, no review widgets and no bot challenge.
 * Overrides merge as in `makePage()`; `page` and `productPage` overrides are applied to
 * the default page, and `records` are not derived from the other fields.
 */
export function makeSnapshot(overrides: DeepPartial<Snapshot> = {}): Snapshot {
  const { page, productPage, ...rest } = overrides;
  const records = healthyRecords();
  const defaults: Snapshot = {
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
    page: makePage(page),
    productPage: productPage ? makePage(productPage) : null,
    sitemap: {
      kind: 'urlset',
      urlCount: SITEMAP_URLS.length,
      childCount: 0,
      hasLastmod: true,
    },
    llms: { state: 'absent', hasTitle: false, linkCount: 0, bytes: 0 },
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
  return deepMerge(defaults, rest);
}

/* the default page */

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

/* merging */

function deepMerge<T>(
  base: T,
  override: NoInfer<DeepPartial<T>> | undefined,
): T {
  if (override === undefined) return base;
  if (
    !isPlainObject(base) ||
    !isPlainObject(override) ||
    // A FetchResult override with the other `ok` replaces the default, so a failure
    // never inherits the fields of a success.
    ('ok' in override && override.ok !== base.ok)
  ) {
    return override as T;
  }
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value !== undefined) merged[key] = deepMerge(base[key], value);
  }
  return merged as T;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}
