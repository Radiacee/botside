import AxeBuilder from '@axe-core/playwright';
import { randomBytes } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { PLATFORMS } from '../../lib/ids';
import { SAMPLE_SLUGS, indexablePaths, samplePath } from '../../lib/pages';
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

/** Every platform's version of every sample report: 15 paths. */
const SAMPLE_VERSIONS = SAMPLE_SLUGS.flatMap((slug) =>
  PLATFORMS.map((platform) => samplePath(slug, platform)),
);

/** The paths the first test opens, each answering 200. */
const PAGE_PATHS = [
  ...indexablePaths(),
  '/styleguide',
  '/report',
  reportHref(`https://brightside-ceramics.example/?a11y=${RUN}`),
  '/tools/ai-robots-txt?platform=wordpress&training=block',
];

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
  for (const path of PAGE_PATHS) {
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

test("every platform's version of every sample has no axe violations", async ({
  page,
}) => {
  test.setTimeout(120_000);
  expect(SAMPLE_VERSIONS).toHaveLength(15);
  for (const path of SAMPLE_VERSIONS) {
    await open(page, path);
    await expectAccessiblePage(page, path);
  }
});

test('the contrast rule runs, on paper and on the bot side', async ({
  page,
}) => {
  for (const path of ['/', '/report/sample/shopify-store']) {
    await open(page, path);
    const { passes, violations } = await new AxeBuilder({ page })
      .withRules(['color-contrast'])
      .analyze();
    expect(passes.length, path).toBeGreaterThan(0);
    expect(violations, path).toEqual([]);
  }
});

test('printed pages keep AA contrast', async ({ page }) => {
  const visits: [string, () => Promise<void>][] = [
    [
      '/report/sample/shopify-store',
      () => open(page, '/report/sample/shopify-store'),
    ],
    ['/methodology', () => open(page, '/methodology')],
    ['the lumen report', () => ensureReport(page, SCANS.lumen)],
  ];
  for (const [label, visit] of visits) {
    await visit();
    await page.emulateMedia({ media: 'print' });
    const { passes, violations } = await new AxeBuilder({ page })
      .withRules(['color-contrast'])
      .analyze();
    // The rule found text to judge, as on screen: an empty run would prove nothing.
    expect(passes.length, label).toBeGreaterThan(0);
    expect(violations, label).toEqual([]);
    await page.emulateMedia({ media: 'screen' });
  }
});

test('the four busiest pages pass axe at 390 pixels, and no page or sample version overflows', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const expectNoOverflow = async (label: string): Promise<void> => {
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, label).toBeLessThanOrEqual(0);
  };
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
    await expectNoOverflow(label);
  }
  for (const path of [...PAGE_PATHS, ...SAMPLE_VERSIONS]) {
    await open(page, path);
    await expectNoOverflow(path);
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
