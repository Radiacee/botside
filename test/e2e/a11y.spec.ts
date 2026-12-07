import { randomBytes } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { indexablePaths } from '../../lib/pages';
import {
  APP_ORIGIN,
  SCANS,
  asClient,
  ensureReport,
  expectNoAxeViolations,
  reportHref,
} from './support';

// The accessibility and link sweep of every page (Milestone 3, Task 14). The lumen report is
// read through `ensureReport`, and this file asks for lumen's product data sample, never
// tidewater's: `catalog.spec.ts` runs after it and must find tidewater unsampled (see
// "End-to-end scan budget" in the Milestone 3 plan).

test.use(asClient(51));

const RUN = randomBytes(4).toString('hex');
const CATALOG = '[data-ui="catalog"]';
const SAMPLE_BUTTON = "Sample this store's product data";
const SUMMARY = '[data-ui="summary"]';
const SUMMARY_BUTTON = 'Write a summary';

/** The internal links of every page the first test visits, collected for the third. */
const internalLinks = new Set<string>();

/** Expects the page-wide rules of U8 and records the page's internal links. */
async function expectAccessiblePage(page: Page, label: string): Promise<void> {
  await expectNoAxeViolations(page);
  await expect(page.locator('h1'), label).toHaveCount(1);
  await expect(page.locator('main'), label).toHaveCount(1);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  const first = await page.evaluate(() => {
    const focusable = document.querySelector<HTMLElement>(
      'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])',
    );
    return focusable?.dataset.ui ?? focusable?.outerHTML.slice(0, 80) ?? null;
  });
  expect(first, label).toBe('skip-link');
  for (const href of await page
    .locator('a[href^="/"]')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')))) {
    if (href !== null && !href.startsWith('/api/')) internalLinks.add(href);
  }
}

/** Opens `path` and expects it to answer `status`. */
async function open(page: Page, path: string, status = 200): Promise<void> {
  const response = await page.goto(path);
  expect(response?.status(), path).toBe(status);
}

test('every page has no axe violations, one h1, a main landmark and a skip link', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const paths = [
    ...indexablePaths(),
    '/styleguide',
    '/report',
    reportHref(`https://brightside-ceramics.example/?a11y=${RUN}`),
    '/tools/ai-robots-txt?platform=wordpress&training=block',
  ];
  for (const path of paths) {
    await open(page, path);
    await expectAccessiblePage(page, path);
  }

  await open(page, `/no-such-page-${RUN}`, 404);
  await expectAccessiblePage(page, 'the 404 page');

  await ensureReport(page, SCANS.lumen);
  await expectAccessiblePage(page, 'the lumen report');

  await open(page, reportHref(SCANS.lumen, 'webflow'));
  await expect(page.locator('[data-ui="report"]')).toBeVisible();
  await expectAccessiblePage(page, 'the lumen report for Webflow');

  await ensureReport(page, SCANS.lumen);
  const offer = page.locator(`${CATALOG}[data-state="offer"]`);
  if ((await offer.count()) > 0) {
    await offer.getByRole('button', { name: SAMPLE_BUTTON }).click();
  }
  const table = page.locator(`${CATALOG}[data-state="sample"] table`);
  await expect(table).toBeVisible();
  await expect(table.locator('tbody tr')).toHaveCount(8);
  await expectAccessiblePage(page, 'the lumen report with its product data');

  const summaryOffer = page.locator(`${SUMMARY}[data-state="offer"]`);
  if ((await summaryOffer.count()) > 0) {
    await summaryOffer.getByRole('button', { name: SUMMARY_BUTTON }).click();
    await page.waitForURL((url) => url.hash === '#summary');
  }
  await expect(page.locator(`${SUMMARY}[data-state="summary"]`)).toBeVisible();
  await expectAccessiblePage(page, 'the lumen report with its summary');
});

test('the four busiest pages pass at 390 pixels too', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const visits: [string, () => Promise<void>][] = [
    ['/', () => open(page, '/')],
    ['the lumen report', () => ensureReport(page, SCANS.lumen)],
    [
      '/report/sample/shopify-store',
      () => open(page, '/report/sample/shopify-store'),
    ],
    ['/developers', () => open(page, '/developers')],
  ];
  for (const [label, visit] of visits) {
    await visit();
    await expectNoAxeViolations(page);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, label).toBeLessThanOrEqual(0);
  }
});

test('every internal link answers', async ({ page, request }) => {
  test.setTimeout(180_000);
  if (internalLinks.size === 0) {
    // Run alone: collect the links of the indexable pages here.
    for (const path of indexablePaths()) {
      await open(page, path);
      for (const href of await page
        .locator('a[href^="/"]')
        .evaluateAll((links) =>
          links.map((link) => link.getAttribute('href')),
        )) {
        if (href !== null && !href.startsWith('/api/')) internalLinks.add(href);
      }
    }
  }
  const targets = new Set<string>();
  for (const href of internalLinks) targets.add(href.split('#')[0]);

  const sitemap = await (await request.get('/sitemap.xml')).text();
  for (const [, loc] of sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)) {
    targets.add(new URL(loc).pathname);
  }
  const llms = await (await request.get('/llms.txt')).text();
  for (const [, target] of llms.matchAll(/\]\(([^)]*)\)/g)) {
    const url = new URL(target, APP_ORIGIN);
    targets.add(url.pathname + url.search);
  }

  expect(targets.size).toBeGreaterThan(30);
  const broken: string[] = [];
  for (const target of targets) {
    // A plain GET from the test's request context is never the user's own navigation, so a
    // `/report?url=…` link answers from the cache or asks: it starts no scan.
    const status = (await request.get(target, { maxRedirects: 0 })).status();
    if (status >= 400) broken.push(`${target} ${status}`);
  }
  expect(broken).toEqual([]);
});
