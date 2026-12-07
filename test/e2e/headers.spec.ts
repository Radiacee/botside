import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { indexablePaths } from '../../lib/pages';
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
