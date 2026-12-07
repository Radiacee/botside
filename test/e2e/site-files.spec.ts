import { expect, test } from '@playwright/test';
import { countText } from '../../lib/audit/facts';
import { AUTHOR, OWN_SITE } from '../../lib/config';
import { POLICY } from '../../lib/data/policy-facts';
import { indexablePaths } from '../../lib/pages';
import { isAllowed, parseRobots } from '../../lib/parse/robots';
import { APP_ORIGIN, expectNoAxeViolations } from './support';

// Botside's own agent-facing files and its three static text pages.

const SAMPLE = '/report/sample/';

test('robots.txt lets every crawler in and keeps the API out', async ({
  request,
}) => {
  const response = await request.get('/robots.txt');
  expect(response.status()).toBe(200);
  const text = await response.text();
  const file = parseRobots(text);
  for (const token of ['GPTBot', 'Googlebot']) {
    expect(isAllowed(file, token, '/').allowed, token).toBe(true);
    expect(isAllowed(file, token, '/api/audit').allowed, token).toBe(false);
  }
  expect(text.split('\n')).toContain(
    `Content-Signal: ${OWN_SITE.contentSignal}`,
  );
  expect(text).toMatch(/^Sitemap: \S+\/sitemap\.xml$/m);
});

test('sitemap.xml lists the 30 indexable pages, and those that exist answer', async ({
  request,
}) => {
  const response = await request.get('/sitemap.xml');
  expect(response.status()).toBe(200);
  const locs = [
    ...(await response.text()).matchAll(/<loc>([^<]*)<\/loc>/g),
  ].map((match) => match[1]);
  expect(locs).toHaveLength(30);
  expect(locs).toEqual(indexablePaths().map((path) => `${APP_ORIGIN}${path}`));
  for (const path of indexablePaths()) {
    if (path.startsWith(SAMPLE)) continue;
    expect((await request.get(path)).status(), path).toBe(200);
  }
});

test('llms.txt is a titled text file whose links answer', async ({
  request,
}) => {
  const response = await request.get('/llms.txt');
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toMatch(/^text\/plain/);
  const text = await response.text();
  expect(text.startsWith('# Botside')).toBe(true);
  const targets = [...text.matchAll(/\]\(([^)]*)\)/g)].map((match) => match[1]);
  expect(targets).toHaveLength(29);
  for (const target of targets) {
    const { pathname } = new URL(target);
    if (pathname.startsWith(SAMPLE)) continue;
    expect((await request.get(pathname)).status(), target).toBe(200);
  }
});

test('the share image is a 1200 by 630 PNG and pages point at it', async ({
  page,
  request,
}) => {
  const response = await request.get('/opengraph-image');
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toBe('image/png');
  const png = await response.body();
  // The IHDR chunk follows the 8-byte signature and its own 8-byte header.
  expect(png.subarray(12, 16).toString('ascii')).toBe('IHDR');
  expect(png.readUInt32BE(16)).toBe(1200);
  expect(png.readUInt32BE(20)).toBe(630);

  await page.goto('/about');
  expect(
    await page.locator('meta[property="og:image"]').getAttribute('content'),
  ).toMatch(/\/opengraph-image$/);
  expect(
    await page.locator('meta[name="twitter:card"]').getAttribute('content'),
  ).toBe('summary_large_image');
});

test('about, bot and privacy are static, accurate and accessible', async ({
  page,
}) => {
  for (const path of ['/about', '/bot', '/privacy']) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    expect(response?.headers()['cache-control'], path).toContain('s-maxage');
    await expect(page.locator('h1')).toHaveCount(1);
    await expectNoAxeViolations(page);
  }

  await page.goto('/bot');
  const bot = await page.locator('main').innerText();
  expect(bot).toContain('BotsideBot/1.0');
  expect(bot).toContain('User-agent: BotsideBot');
  // Each fetch follows its own redirects, and the timeout covers them; the limiter counts in
  // fixed windows (lib/fetch/budget.ts, lib/fetch/safe-fetch.ts, lib/http/rate-limit.ts).
  for (const phrase of [
    `At most ${POLICY.maxRequests} fetches per scan, each following at most ${POLICY.maxRedirects} redirects, ${POLICY.requestTimeoutSeconds} seconds each (redirects included)`,
    `up to ${POLICY.catalogRequests} more fetches, each following at most ${POLICY.maxRedirects} redirects.`,
    `at most ${POLICY.scansPerSite} times in each ${POLICY.windowMinutes}-minute window. The limits are best effort.`,
  ]) {
    expect(bot).toContain(phrase);
  }

  await page.goto('/privacy');
  const privacy = await page.locator('main').innerText();
  for (const phrase of [
    'pseudonymous',
    'SHA-256',
    '24 hours',
    '10 minutes',
    `up to ${countText(POLICY.botViewChars, 'character')} of the page's visible text`,
    'a few small files, from the same site or where it points',
    `at most ${POLICY.maxRequests} fetches for one report, each following at most ${POLICY.maxRedirects} redirects.`,
    `Botside uses your IP address only to limit how much one address can ask for: scans (${POLICY.scansPerClient} in each ${POLICY.windowMinutes}-minute window) and, where the summary is on, summaries (${POLICY.summariesPerClient} in each window). These limits are best effort.`,
    "It does not send the page's address or any text from the page.",
  ]) {
    expect(privacy).toContain(phrase);
  }
  expect(privacy).not.toContain(`${POLICY.botViewChars} characters`);
  await expect(
    page.locator(`main a[href="${AUTHOR.hireUrl}"]`).first(),
  ).toBeVisible();

  await page.goto('/about');
  await expect(
    page.locator(`main a[href="${AUTHOR.hireUrl}"]`).first(),
  ).toBeVisible();
});

test('the about page gives no personal detail beyond the display name', async ({
  page,
}) => {
  await page.goto('/about');
  const text = await page.locator('body').innerText();
  expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.-]+/);
  expect(text).not.toMatch(/\+?\d[\d\s().-]{7,}\d/);
});
