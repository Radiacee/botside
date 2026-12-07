import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test, type APIResponse } from '@playwright/test';
import { PLATFORMS } from '../../lib/ids';
import {
  API_PATHS,
  SAMPLE_SLUGS,
  indexablePaths,
  samplePath,
} from '../../lib/pages';
import { APP_LOG } from './app-log';
import {
  APP_ORIGIN,
  SCANS,
  asClient,
  ensureReport,
  fixtureLog,
  reportHref,
  resetFixtureLog,
} from './support';

// The response headers of every kind of page, what a page loads, and the request-time render
// that a link-preview bot gets (fact V7). The lumen report is read through `ensureReport`.

test.use(asClient(61));

const SAMPLE = '/report/sample/shopify-store';
const RUN = randomBytes(4).toString('hex');
const EVIL = 'https://evil.example';

/** Expects the headers every answer of Botside carries, and none it must not send. */
function expectSecurityHeaders(response: APIResponse, label: string): void {
  const headers = response.headers();
  expect(headers['content-security-policy'], label).toContain(
    "default-src 'self'",
  );
  expect(headers['content-security-policy'], label).toContain(
    "frame-ancestors 'none'",
  );
  expect(headers['x-content-type-options'], label).toBe('nosniff');
  expect(headers['referrer-policy'], label).toBe(
    'strict-origin-when-cross-origin',
  );
  expect(
    Object.keys(headers).filter((name) => name.startsWith('access-control-')),
    label,
  ).toEqual([]);
  expect(headers['set-cookie'], label).toBeUndefined();
  expect(headers['x-powered-by'], label).toBeUndefined();
}

test('every page sends the security headers and no CORS header', async ({
  page,
}) => {
  await ensureReport(page, SCANS.lumen);
  for (const path of [
    '/',
    '/methodology',
    '/developers',
    SAMPLE,
    '/report',
    reportHref(SCANS.lumen),
  ]) {
    const response = await page.request.get(path);
    expect(response.status(), path).toBe(200);
    const headers = response.headers();
    expect(headers['content-security-policy'], path).toContain(
      "default-src 'self'",
    );
    expect(headers['content-security-policy'], path).toContain(
      "frame-ancestors 'none'",
    );
    expect(headers['x-content-type-options'], path).toBe('nosniff');
    expect(headers['referrer-policy'], path).toBe(
      'strict-origin-when-cross-origin',
    );
    expect(headers['access-control-allow-origin'], path).toBeUndefined();
    expect(headers['set-cookie'], path).toBeUndefined();
  }
});

test('noindex is on the report, the API and the style guide, and nowhere else', async ({
  request,
}) => {
  const noindex = [
    await request.get('/report'),
    await request.get(reportHref(SCANS.lumen)),
    await request.get('/styleguide'),
    await request.get('/api/export'),
    await request.get('/api/catalog'),
    await request.post('/api/audit', {
      data: { url: 'not a url' },
      headers: { 'content-type': 'application/json' },
    }),
    await request.get('/api/mcp'),
    await request.post('/api/explain', {
      data: {},
      headers: { 'content-type': 'application/json' },
    }),
  ];
  expect(noindex[3].status()).toBe(400);
  expect(noindex[4].status()).toBe(400);
  expect(noindex[6].status()).toBe(405);
  expect(noindex[7].status()).toBe(400);
  for (const response of noindex) {
    expect(response.headers()['x-robots-tag'], response.url()).toBe('noindex');
  }
  for (const path of [
    '/',
    '/methodology',
    '/developers',
    '/checks/reach.fetch',
    SAMPLE,
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expect(response.headers()['x-robots-tag'], path).toBeUndefined();
  }
});

test('pages load nothing from another origin', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await ensureReport(page, SCANS.lumen);
  await page.goto('/');
  await page.goto(SAMPLE);
  await page.goto(reportHref(SCANS.lumen));
  await expect(page.locator('[data-ui="report"]')).toBeVisible();
  // Not `networkidle`: the router's prefetches of the header links can stay open.
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForTimeout(1_000);

  expect(requests.length).toBeGreaterThan(0);
  const foreign = requests.filter(
    (url) => !url.startsWith(`${APP_ORIGIN}/`) && !url.startsWith('data:'),
  );
  expect(foreign).toEqual([]);
  const fonts = requests.filter((url) => /\.(woff2?|ttf|otf)(\?|$)/.test(url));
  expect(fonts.length).toBeGreaterThan(0);
  for (const url of fonts) {
    expect(new URL(url).pathname, url).toMatch(/^\/_next\/static\//);
  }
});

test('every indexable page answers a link-preview bot', async ({ request }) => {
  test.setTimeout(120_000);
  const logBefore = readFileSync(APP_LOG, 'utf8').length;
  await resetFixtureLog(request);
  for (const path of indexablePaths()) {
    const response = await request.get(path, {
      headers: { 'user-agent': 'Twitterbot/1.0' },
    });
    expect(response.status(), path).toBe(200);
    const body = await response.text();
    expect(body.match(/<h1[\s>]/g) ?? [], path).toHaveLength(1);
    expect(body, path).toMatch(/<meta property="og:image" content="[^"]+"/);
  }
  expect(await fixtureLog(request)).toEqual([]);
  const added = readFileSync(APP_LOG, 'utf8').slice(logBefore);
  expect(added.split('\n').filter((line) => /error/i.test(line))).toEqual([]);
});

test('every route sends the security headers, and noindex is only where it belongs', async ({
  request,
}) => {
  test.setTimeout(120_000);
  await resetFixtureLog(request);

  const landing = await (await request.get('/')).text();
  const sheet = landing.match(/<link rel="stylesheet" href="([^"]+)"/)?.[1];
  expect(sheet, 'a style sheet on the landing page').toBeDefined();
  const css = await (await request.get(sheet ?? '')).text();
  const font = css.match(/url\(\s*["']?([^"')]+\.woff2?)["']?\s*\)/)?.[1];
  expect(font, 'a font in the style sheet').toBeDefined();
  const fontPath = new URL(font ?? '', new URL(sheet ?? '', APP_ORIGIN))
    .pathname;

  const gets = [
    ...indexablePaths(),
    ...SAMPLE_SLUGS.flatMap((slug) =>
      PLATFORMS.map((platform) => samplePath(slug, platform)),
    ),
    '/styleguide',
    '/report',
    reportHref(`https://brightside-ceramics.example/?headers=${RUN}`),
    `/no-such-page-${RUN}`,
    '/robots.txt',
    '/sitemap.xml',
    '/llms.txt',
    '/opengraph-image',
    '/icon.svg',
    sheet ?? '',
    fontPath,
    ...Object.values(API_PATHS),
    '/api/no-such-route',
  ];
  const answers: [string, string, APIResponse][] = [];
  for (const path of gets) {
    answers.push([
      `GET ${path}`,
      path,
      await request.get(path, { maxRedirects: 0 }),
    ]);
  }
  for (const path of Object.values(API_PATHS)) {
    answers.push([
      `POST ${path}`,
      path,
      await request.post(path, {
        data: {},
        headers: { 'content-type': 'application/json' },
        maxRedirects: 0,
      }),
    ]);
  }

  expect(answers.length).toBe(67);
  for (const [label, path, response] of answers) {
    expect(response.status(), label).toBeLessThan(500);
    expectSecurityHeaders(response, label);
    const pathname = new URL(path, APP_ORIGIN).pathname;
    const notIndexed =
      pathname === '/report' ||
      pathname === '/styleguide' ||
      pathname.startsWith('/api/');
    expect(response.headers()['x-robots-tag'], label).toBe(
      notIndexed ? 'noindex' : undefined,
    );
  }
  expect(
    answers
      .find(([label]) => label === `GET /no-such-page-${RUN}`)?.[2]
      .status(),
  ).toBe(404);
  expect(await fixtureLog(request)).toEqual([]);
});

test('browsers on another site get no CORS answer', async ({ request }) => {
  await resetFixtureLog(request);
  const preflight = {
    Origin: EVIL,
    'Access-Control-Request-Method': 'POST',
    'Access-Control-Request-Headers': 'content-type',
  };
  const answers: [string, APIResponse][] = [
    [
      'OPTIONS /api/audit',
      await request.fetch(API_PATHS.audit, {
        method: 'OPTIONS',
        headers: preflight,
      }),
    ],
    [
      'OPTIONS /api/mcp',
      await request.fetch(API_PATHS.mcp, {
        method: 'OPTIONS',
        headers: preflight,
      }),
    ],
    [
      'POST /api/audit',
      await request.post(API_PATHS.audit, {
        data: {},
        headers: { origin: EVIL, 'content-type': 'application/json' },
      }),
    ],
  ];
  for (const [label, response] of answers) {
    expect(
      Object.keys(response.headers()).filter((name) =>
        name.startsWith('access-control-'),
      ),
      label,
    ).toEqual([]);
  }
  expect(await fixtureLog(request)).toEqual([]);
});
