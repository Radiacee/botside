import { randomBytes } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import {
  APP_ORIGIN,
  BOT_USER_AGENT,
  SCANS,
  asClient,
  ensureReport,
  expectNoAxeViolations,
  fixtureLog,
  reportHref,
  resetFixtureLog,
} from './support';

// The Shopify product data sample: asked for by the report's form (a POST that redirects to
// the report), then shown, sorted and downloaded from the cache alone. Only this spec asks for
// tidewater's sample (see "End-to-end scan budget" in the Milestone 3 plan); a test that needs
// it asks for it with `ensureSample`, so each test also passes alone.

const CLIENT = 31;
test.use(asClient(CLIENT));

// The sentence `lib/catalog/tidewater.test.ts` pins for the tidewater sample.
const TIDEWATER_SUMMARY =
  "Botside read 12 products from this store's public product data. 2 have a thin description, 2 have fewer than two images, 2 have a variant without a SKU, 2 have no vendor and 2 have no product type. Barcodes could be read for 3 of them, and 1 of those has a variant without one.";

const CATALOG = '[data-ui="catalog"]';
const SAMPLE_BUTTON = "Sample this store's product data";

// This run's own suffix for addresses that must never have been scanned.
const RUN = randomBytes(4).toString('hex');

/** Opens the tidewater report; asks for its product data sample when it offers one. */
async function ensureSample(page: Page): Promise<void> {
  await ensureReport(page, SCANS.tidewater);
  const offer = page.locator(`${CATALOG}[data-state="offer"]`);
  if ((await offer.count()) > 0) {
    await offer.getByRole('button', { name: SAMPLE_BUTTON }).click();
  }
  await expect(page.locator(`${CATALOG}[data-state="sample"]`)).toBeVisible();
}

/** The product titles of the table, top to bottom. */
async function titles(page: Page): Promise<string[]> {
  return page
    .locator(`${CATALOG} tbody tr td:first-child > :first-child`)
    .allInnerTexts();
}

test('a Shopify report offers the sample, and asking for it shows the table', async ({
  page,
}) => {
  await ensureReport(page, SCANS.tidewater);
  const offer = page.locator(`${CATALOG}[data-state="offer"]`);
  await expect(offer).toBeVisible();
  await resetFixtureLog(page.request);

  await offer.getByRole('button', { name: SAMPLE_BUTTON }).click();
  await page.waitForURL((url) => url.hash === '#product-data');
  const sample = page.locator(`${CATALOG}[data-state="sample"]`);
  await expect(sample).toBeVisible();
  await expect(sample.locator('tbody tr')).toHaveCount(12);
  await expect(sample).toContainText(TIDEWATER_SUMMARY);

  const log = (await fixtureLog(page.request)).filter(
    (entry) => entry.site === 'tidewater',
  );
  expect(log[0].path).toBe('/robots.txt');
  expect(log.map((entry) => entry.path)).toContain('/products.json');
  expect(log.filter((entry) => entry.path.endsWith('.js'))).toHaveLength(10);
});

test('the table, its sorting and the CSV come from the cache', async ({
  page,
}) => {
  await ensureSample(page);
  await resetFixtureLog(page.request);

  await page.goto(reportHref(SCANS.tidewater));
  const sample = page.locator(`${CATALOG}[data-state="sample"]`);
  await expect(sample.locator('tbody tr')).toHaveCount(12);

  await sample.getByRole('link', { name: 'Product', exact: true }).click();
  await page.waitForURL((url) => url.searchParams.get('sort') === 'title');
  const header = page.locator(`${CATALOG} th`, { hasText: 'Product' });
  await expect(header).toHaveAttribute('aria-sort', 'ascending');
  const shown = await titles(page);
  expect(shown).toHaveLength(12);
  expect(shown).toEqual(
    shown.toSorted((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })),
  );

  const href = await page
    .getByRole('link', { name: 'Download CSV' })
    .getAttribute('href');
  expect(href).not.toBeNull();
  const res = await page.request.get(href ?? '');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toBe('text/csv; charset=utf-8');
  const lines = (await res.text()).split('\r\n').filter((line) => line !== '');
  expect(lines).toHaveLength(13);
  const espresso = lines.find((line) => line.startsWith('house-espresso-1kg,'));
  expect(espresso).toContain('missing-sku; missing-barcode');

  expect(await fixtureLog(page.request)).toEqual([]);
});

test('the table works without JavaScript', async ({ page, browser }) => {
  await ensureSample(page);
  const context = await browser.newContext({
    ...asClient(CLIENT),
    baseURL: APP_ORIGIN,
    javaScriptEnabled: false,
  });
  try {
    const plain = await context.newPage();
    await plain.goto(reportHref(SCANS.tidewater));
    const sample = plain.locator(`${CATALOG}[data-state="sample"]`);
    await expect(sample.locator('tbody tr')).toHaveCount(12);
    await expect(
      plain.getByRole('link', { name: 'Download CSV' }),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});

test('the route refuses what it must', async ({ page }) => {
  await ensureReport(page, SCANS.closed);
  await resetFixtureLog(page.request);
  const { request } = page;

  const crossSite = await request.post('/api/catalog', {
    form: { url: SCANS.tidewater },
    headers: { 'sec-fetch-site': 'cross-site' },
    maxRedirects: 0,
  });
  expect(crossSite.status()).toBe(403);

  const ownBot = await request.post('/api/catalog', {
    form: { url: SCANS.tidewater },
    headers: { 'user-agent': BOT_USER_AGENT },
    maxRedirects: 0,
  });
  expect(ownBot.status()).toBe(400);
  expect(((await ownBot.json()) as { code: string }).code).toBe('self-scan');

  const never = await request.post('/api/catalog', {
    form: { url: `https://brightside-ceramics.example/?never=${RUN}` },
    maxRedirects: 0,
  });
  expect(never.status()).toBe(303);
  expect(never.headers()['location']).toContain('catalog=no-report');

  const closed = await request.post('/api/catalog', {
    form: { url: SCANS.closed },
    maxRedirects: 0,
  });
  expect(closed.status()).toBe(303);
  expect(closed.headers()['location']).toContain('catalog=not-shopify');

  expect(await fixtureLog(page.request)).toEqual([]);
});

test('the report with the table has no axe violations, and the table fits 390 pixels', async ({
  page,
}) => {
  await ensureSample(page);
  await expectNoAxeViolations(page);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(reportHref(SCANS.tidewater));
  const region = page.getByRole('region', { name: 'Product data table' });
  await expect(region).toBeVisible();
  // The product data section alone, the rest of the report hidden, fits the width: its table
  // scrolls inside its own region. (The whole tidewater report does not fit yet: the inline code
  // of a fix's steps does not wrap, in a file this task may not change.)
  const overflow = await page.evaluate(() => {
    for (const part of document.querySelectorAll<HTMLElement>(
      '[data-ui="report"] > *:not(#product-data)',
    )) {
      part.style.display = 'none';
    }
    return document.documentElement.scrollWidth - window.innerWidth;
  });
  expect(overflow).toBeLessThanOrEqual(0);
  const scrolls = await region.evaluate(
    (element) => element.scrollWidth > element.clientWidth,
  );
  expect(scrolls).toBe(true);
});
