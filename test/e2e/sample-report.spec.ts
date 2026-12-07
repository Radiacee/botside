import { load } from 'cheerio';
import { expect, test } from '@playwright/test';
import { SAMPLE_SLUGS, samplePath } from '../../lib/pages';
import {
  asClient,
  expectNoAxeViolations,
  fixtureLog,
  resetFixtureLog,
} from './support';

// The sample reports: static pages built from the bundled fixtures, with no network at build
// time or at request time, one per platform by path. Nothing here scans.

test.use(asClient(43));

const SHOPIFY = samplePath('shopify-store');
const SHOPIFY_FIX_LIST = [
  'reach.robots-ai',
  'read.key-facts',
  'read.reviews-visible',
  'read.semantic-html',
];
const LUMEN_SUMMARY =
  "Botside read 8 products from this store's public product data. 2 have a thin description, 2 have fewer than two images, 1 has a variant without a SKU, 1 has no vendor and 1 has no product type. Barcodes could be read for 3 of them, and 1 of those has a variant without one.";
const FIX_LIST_CHECKS = '[data-ui="fix-list"] [data-check]';
const TABLE_ROWS = '[data-ui="catalog"] tbody tr';
const HEADER_TABS = 'nav[aria-label="Show fixes for"]';

test('each sample report is static, labelled and accessible', async ({
  page,
}) => {
  for (const slug of SAMPLE_SLUGS) {
    const response = await page.goto(samplePath(slug));
    expect(response?.status(), slug).toBe(200);
    expect(response?.headers()['cache-control'], slug).toContain('s-maxage');
    await expect(page.locator('[data-ui="sample-banner"]')).toContainText(
      'fictional',
    );
    await expect(page.locator('[data-ui="report"]')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Re-scan' })).toHaveCount(0);
    await expect(page.locator('[data-part="markdown"]')).toHaveCount(0);
    await expect(page.locator('a[href^="/api/export"]')).toHaveCount(0);
    await expectNoAxeViolations(page);
  }
});

test('sample pages never call the fixture server', async ({ page }) => {
  await resetFixtureLog(page.request);
  for (const path of [
    ...SAMPLE_SLUGS.map((slug) => samplePath(slug)),
    samplePath('shopify-store', 'wordpress'),
    samplePath('wordpress-store', 'nextjs'),
  ]) {
    expect((await page.goto(path))?.status(), path).toBe(200);
  }
  expect(await fixtureLog(page.request)).toEqual([]);
});

test('a link-preview bot gets the whole sample page', async ({ request }) => {
  await resetFixtureLog(request);
  const headers = { 'user-agent': 'Twitterbot/1.0' };
  const sample = await request.get(SHOPIFY, { headers });
  expect(sample.status()).toBe(200);
  const $ = load(await sample.text());
  expect($('[data-ui="report"]')).toHaveLength(1);
  expect(
    $(FIX_LIST_CHECKS)
      .map((_, card) => $(card).attr('data-check'))
      .get(),
  ).toEqual(SHOPIFY_FIX_LIST);
  expect($(TABLE_ROWS)).toHaveLength(8);
  expect($('meta[property="og:image"]').attr('content')).toBeTruthy();

  const home = await request.get('/', { headers });
  expect(home.status()).toBe(200);
  const $home = load(await home.text());
  expect($home('[data-ui="hero-bot"]').text()).toContain('Amber Glow Candle');
  expect($home('meta[property="og:image"]').attr('content')).toBeTruthy();
  expect(await fixtureLog(request)).toEqual([]);
});

test('the Shopify sample shows what its fixture is about', async ({ page }) => {
  await page.goto(SHOPIFY);
  expect(
    await page
      .locator(FIX_LIST_CHECKS)
      .evaluateAll((cards) => cards.map((card) => card.dataset.check)),
  ).toEqual(SHOPIFY_FIX_LIST);
  await expect(
    page
      .locator('[data-ui="bot-view"] [data-ui="chip"]')
      .filter({ hasText: 'Price' }),
  ).toContainText('only in structured data');
  await expect(
    page
      .locator('[data-ui="code-block"]')
      .filter({ hasText: 'templates/robots.txt.liquid' })
      .first(),
  ).toBeVisible();
  await expect(page.locator(TABLE_ROWS)).toHaveCount(8);
  await expect(page.locator('[data-ui="catalog"]')).toContainText(
    LUMEN_SUMMARY,
  );
  await expect(page.getByRole('link', { name: 'Download CSV' })).toHaveCount(0);
});

test('platform tabs on a sample are static pages', async ({ page }) => {
  await page.goto(SHOPIFY);
  await page
    .locator(HEADER_TABS)
    .getByRole('link', { name: 'WordPress' })
    .click();
  await expect(page).toHaveURL(/\/report\/sample\/shopify-store\/wordpress$/);
  // The page as served: Next.js may keep the page it left in the document, hidden.
  const response = await page.request.get(
    samplePath('shopify-store', 'wordpress'),
  );
  expect(response.headers()['cache-control']).toContain('s-maxage');
  const $ = load(await response.text());
  const platforms = $('[data-ui="snippet"]')
    .map((_, snippet) => $(snippet).attr('data-platform'))
    .get();
  expect(platforms.length).toBeGreaterThan(0);
  expect(new Set(platforms)).toEqual(new Set(['wordpress']));
  expect($('link[rel="canonical"]').attr('href')).toMatch(
    /\/report\/sample\/shopify-store$/,
  );

  for (const path of [
    '/report/sample/shopify-store/not-a-platform',
    '/report/sample/not-a-sample',
  ]) {
    expect((await page.request.get(path)).status(), path).toBe(404);
  }
});

test('a sample works without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({
    ...asClient(43),
    javaScriptEnabled: false,
  });
  const page = await context.newPage();
  await page.goto(SHOPIFY);
  const disclosure = page.locator('[data-ui="disclosure"]').first();
  await disclosure.locator('summary').click();
  await expect(disclosure).toHaveAttribute('open', '');
  await page
    .locator(HEADER_TABS)
    .getByRole('link', { name: 'Webflow' })
    .click();
  await expect(page).toHaveURL(/\/report\/sample\/shopify-store\/webflow$/);
  await expect(page.locator('[data-ui="report"]')).toBeVisible();
  await context.close();
});

test('the printed sample is a clean client document', async ({ page }) => {
  await page.goto(SHOPIFY);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('[data-ui="site-header"]')).toBeHidden();
  await expect(page.locator(HEADER_TABS)).toBeHidden();
  for (const form of await page.locator('form').all()) {
    await expect(form).toBeHidden();
  }
  for (const button of await page
    .locator('[data-ui="copy"], [data-ui="print"]')
    .all()) {
    await expect(button).toBeHidden();
  }
  const pre = page.locator('[data-ui="code-block"] pre').first();
  expect(
    await pre.evaluate((element) => getComputedStyle(element).backgroundColor),
  ).toBe('rgb(255, 255, 255)');
  await expect(page.locator('main')).toMatchAriaSnapshot({
    name: 'sample-shopify-print.aria.yml',
  });
  const pdf = await page.pdf();
  expect(pdf.byteLength).toBeGreaterThan(10_000);
});
