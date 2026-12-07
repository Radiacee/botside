import { expect, test, type Page } from '@playwright/test';
import { API_PATHS } from '../../lib/pages';
import {
  BOT_USER_AGENT,
  SCANS,
  asClient,
  ensureReport,
  expectNoAxeViolations,
  fixtureLog,
  reportHref,
  resetFixtureLog,
} from './support';

// The optional summary: the app under test has it on and names no model (rule A6), so a
// summary is the deterministic text. Only this spec asks for the fernhill report's summary,
// and no spec asks for tidewater's, so tidewater always shows the offer. A full run is
// alphabetical, so a test asserts what holds whether or not fernhill's summary was written.

const CLIENT = 91;
test.use(asClient(CLIENT));

const SUMMARY = '[data-ui="summary"]';
const FALLBACK_NOTE =
  'Written by Botside from the check results, without an AI model.';
// A fixture address that no spec scans.
const NEVER_SCANNED =
  'https://fernhill-botanics.example/never-scanned?e2e=explain';

/** On the fernhill report, asks for its summary when it still shows the offer. */
async function ensureSummary(page: Page): Promise<void> {
  const offer = page.locator(`${SUMMARY}[data-state="offer"]`);
  if ((await offer.count()) > 0) {
    await offer.getByRole('button', { name: 'Write a summary' }).click();
    await page.waitForURL((url) => url.hash === '#summary');
  }
  await expect(page.locator(`${SUMMARY}[data-state="summary"]`)).toBeVisible();
}

test('a report offers a summary, and asking for one works without JavaScript', async ({
  page,
  browser,
}) => {
  await ensureReport(page, SCANS.fernhill);
  await resetFixtureLog(page.request);

  const context = await browser.newContext({
    javaScriptEnabled: false,
    ...asClient(CLIENT),
  });
  try {
    const plain = await context.newPage();
    await plain.goto(reportHref(SCANS.fernhill));
    const section = plain.locator(SUMMARY);
    await expect(section).toBeVisible();
    const state = await section.getAttribute('data-state');
    expect(['offer', 'summary']).toContain(state);
    if (state === 'offer') {
      await section.getByRole('button', { name: 'Write a summary' }).click();
      await plain.waitForURL((url) => url.hash === '#summary');
    }
    await expect(plain.locator(SUMMARY)).toHaveAttribute(
      'data-state',
      'summary',
    );
    await expect(plain.locator('[data-part="text"]')).not.toBeEmpty();
    await expect(plain.locator(SUMMARY)).toContainText(FALLBACK_NOTE);
  } finally {
    await context.close();
  }
  expect(await fixtureLog(page.request)).toEqual([]);
});

test('the JSON route answers the same summary from the cache', async ({
  page,
  request,
}) => {
  await ensureReport(page, SCANS.fernhill);
  await resetFixtureLog(request);

  const first = await request.post(API_PATHS.explain, {
    data: { url: SCANS.fernhill },
  });
  expect(first.status()).toBe(200);
  const body = await first.json();
  expect(body.summary).toMatchObject({ source: 'fallback', model: null });
  expect(['hit', 'miss']).toContain(first.headers()['x-botside-cache']);

  const second = await request.post(API_PATHS.explain, {
    data: { url: SCANS.fernhill },
  });
  expect(second.status()).toBe(200);
  const headers = second.headers();
  expect(headers['x-botside-cache']).toBe('hit');
  expect(headers['x-robots-tag']).toBe('noindex');
  expect(headers['cache-control']).toBe('no-store');
  expect(headers['access-control-allow-origin']).toBeUndefined();
  const again = await second.json();
  expect(again.summary.text).toBe(body.summary.text);

  await page.goto(reportHref(SCANS.fernhill));
  await expect(page.locator('[data-part="text"]')).toHaveText(
    body.summary.text,
  );
  expect(await fixtureLog(request)).toEqual([]);
});

test('the route refuses what it must', async ({ request }) => {
  await resetFixtureLog(request);

  const crossSite = await request.post(API_PATHS.explain, {
    data: { url: SCANS.fernhill },
    headers: { 'sec-fetch-site': 'cross-site' },
  });
  expect(crossSite.status()).toBe(403);

  const json = await request.post(API_PATHS.explain, {
    data: { url: NEVER_SCANNED },
  });
  expect(json.status()).toBe(404);
  expect((await json.json()).code).toBe('not-found');

  const form = await request.post(API_PATHS.explain, {
    form: { url: NEVER_SCANNED },
    maxRedirects: 0,
  });
  expect(form.status()).toBe(303);
  const location = form.headers()['location'];
  expect(location).toContain('summary=no-report');
  expect(location.endsWith('#summary')).toBe(true);

  // A GET of the report address by a client that is nobody's own navigation asks first.
  const report = await request.get(reportHref(NEVER_SCANNED));
  expect(report.status()).toBe(200);
  expect(await report.text()).toContain('data-ui="fresh-scan"');

  const bot = await request.post(API_PATHS.explain, {
    data: { url: SCANS.fernhill },
    headers: { 'user-agent': BOT_USER_AGENT },
  });
  expect(bot.status()).toBe(400);
  expect((await bot.json()).code).toBe('self-scan');

  const get = await request.get(API_PATHS.explain);
  expect(get.status()).toBe(405);

  expect(await fixtureLog(request)).toEqual([]);
});

test('a sample report has no summary', async ({ page }) => {
  await page.goto('/report/sample/shopify-store');
  await expect(page.locator('[data-ui="report"]')).toBeVisible();
  await expect(page.locator(SUMMARY)).toHaveCount(0);
});

test('the summary section is accessible, and a printed report leaves the offer out', async ({
  page,
}) => {
  await ensureReport(page, SCANS.fernhill);
  await ensureSummary(page);
  await expectNoAxeViolations(page);

  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('#summary')).toBeVisible();

  await page.emulateMedia({ media: 'screen' });
  await ensureReport(page, SCANS.tidewater);
  await expect(page.locator(`${SUMMARY}[data-state="offer"]`)).toBeVisible();
  await expectNoAxeViolations(page);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('#summary')).toBeHidden();
});
