import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { expect, test, type Page } from '@playwright/test';
import { PLATFORMS } from '../../lib/ids';
import { exportPath } from '../../lib/pages';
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
  submitScan,
} from './support';

// The report page: the scan trigger rule (U1), the cached report as complete HTML (fact V1),
// the streamed scan, and the page's rules for hostile text, headers and accessibility.
// Scans happen only where a test says so, and only of the URLs in `SCANS` this spec owns
// (see "End-to-end scan budget" in the Milestone 3 plan); a test that needs the lumen report
// asks for it with `ensureReport`, so each test also passes alone.

const CLIENT = 21;
test.use(asClient(CLIENT));

// This run's own suffix for addresses that must never have been scanned.
const RUN = randomBytes(4).toString('hex');
let nextAddress = 0;

/** An address on a fixture site that no test scans: "never scanned". */
function neverScanned(): string {
  nextAddress += 1;
  return `https://brightside-ceramics.example/?never=${RUN}-${nextAddress}`;
}

const HEADER_TABS = 'nav[aria-label="Show fixes for"]';

/** Opens the cached lumen report and empties the fixture log. */
async function cachedLumen(page: Page): Promise<void> {
  await ensureReport(page, SCANS.lumen);
  await resetFixtureLog(page.request);
}

test('a cold direct hit shows the fresh-scan form and fetches nothing', async ({
  page,
  browser,
}) => {
  await resetFixtureLog(page.request);
  const response = await page.goto(reportHref(neverScanned()));
  expect(response?.status()).toBe(200);
  expect(response?.headers()['x-robots-tag']).toBe('noindex');
  await expect(page.locator('[data-ui="fresh-scan"]')).toBeVisible();
  await expect(page.locator('[data-ui="report"]')).toHaveCount(0);
  expect(await fixtureLog(page.request)).toEqual([]);

  // The reload of a typed address sends no Referer. With JavaScript on, the Next.js router
  // replaces the history entry's state on load, and Chromium then reloads it as `same-origin`
  // + `navigate` (fact V4, as amended): the missing Referer is what keeps it from scanning.
  await page.reload();
  await expect(page.locator('[data-ui="fresh-scan"]')).toBeVisible();
  expect(await fixtureLog(page.request)).toEqual([]);

  // Without JavaScript nothing touches the entry, and the reload repeats `Sec-Fetch-Site: none`.
  const context = await browser.newContext({
    ...asClient(CLIENT),
    baseURL: APP_ORIGIN,
    javaScriptEnabled: false,
  });
  try {
    const plain = await context.newPage();
    await plain.goto(reportHref(neverScanned()));
    await plain.reload();
    await expect(plain.locator('[data-ui="fresh-scan"]')).toBeVisible();
  } finally {
    await context.close();
  }
  expect(await fixtureLog(page.request)).toEqual([]);
});

test('a same-origin fetch that is not a navigation fetches nothing', async ({
  request,
}) => {
  await resetFixtureLog(request);
  const headerSets: Record<string, string>[] = [
    { 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' },
    { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' },
    {
      'sec-fetch-site': 'same-origin',
      'sec-fetch-mode': 'navigate',
      'sec-purpose': 'prefetch',
    },
    // A same-origin navigation without a Referer: the reload of a typed address.
    { 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'navigate' },
    {},
  ];
  for (const headers of headerSets) {
    const res = await request.get(reportHref(neverScanned()), { headers });
    expect(res.status()).toBe(200);
    expect(await res.text()).toContain('data-ui="fresh-scan"');
  }
  expect(await fixtureLog(request)).toEqual([]);
});

test('a request from BotsideBot is refused', async ({ request }) => {
  await resetFixtureLog(request);
  const res = await request.get(reportHref(neverScanned()), {
    headers: {
      'user-agent': BOT_USER_AGENT,
      'sec-fetch-site': 'same-origin',
      'sec-fetch-mode': 'navigate',
    },
  });
  expect(res.status()).toBe(200);
  const body = await res.text();
  expect(body).toMatch(/data-ui="refusal"[^>]*data-code="self-scan"/);
  expect(await fixtureLog(request)).toEqual([]);
});

test('a same-origin submit streams the rows, then the report', async ({
  page,
}) => {
  await resetFixtureLog(page.request);
  await submitScan(page, SCANS.slow);
  await expect(
    page.locator('[data-row="robots"][data-state="done"]'),
  ).toBeVisible();
  // robots.txt answers at once and the page 1.5 seconds later.
  await expect(page.locator('[data-ui="report"]')).toHaveCount(0);
  await expect(
    page.locator('[data-row="page"][data-state="pending"]'),
  ).toBeVisible();

  await expect(page.locator('[data-ui="report"]')).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.locator('[data-state="pending"]')).toHaveCount(0);
  const paths = (await fixtureLog(page.request)).map((entry) => entry.path);
  expect(paths[0]).toBe('/robots.txt');
  expect(paths).toContain('/slow-page');
});

test('a cached report is in the HTML before any streamed segment', async ({
  page,
}) => {
  await cachedLumen(page);
  const res = await page.request.get(reportHref(SCANS.lumen));
  const body = await res.text();
  const report = body.indexOf('data-ui="report"');
  expect(report).toBeGreaterThan(-1);
  expect(body).toContain('data-ui="fix"');
  const streamed = body.indexOf('<div hidden id="S:');
  if (streamed !== -1) expect(report).toBeLessThan(streamed);
  expect(await fixtureLog(page.request)).toEqual([]);
});

test('a cached report renders with JavaScript disabled', async ({
  page,
  browser,
}) => {
  await cachedLumen(page);
  const context = await browser.newContext({
    ...asClient(CLIENT),
    baseURL: APP_ORIGIN,
    javaScriptEnabled: false,
  });
  try {
    const plain = await context.newPage();
    await plain.goto(reportHref(SCANS.lumen));
    await expect(plain.locator('[data-ui="report"]')).toBeVisible();
    await expect(plain.locator('[data-ui="score"]')).toBeVisible();
    await expect(plain.locator('pre.shiki').first()).toBeAttached();

    const details = plain
      .locator('details')
      .filter({ has: plain.locator('summary', { hasText: /^Details$/ }) })
      .first();
    await details.locator('summary').click();
    await expect(details).toHaveAttribute('open', '');

    await plain
      .locator(HEADER_TABS)
      .getByRole('link', { name: 'Webflow' })
      .click();
    await expect(plain).toHaveURL(/[?&]platform=webflow(&|#|$)/);
    const platforms = await plain
      .locator('[data-ui="snippet"]')
      .evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute('data-platform')),
      );
    expect(platforms.length).toBeGreaterThan(0);
    expect(new Set(platforms)).toEqual(new Set(['webflow']));
    await expect(plain.locator('[data-ui="copy"]').first()).toBeHidden();
  } finally {
    await context.close();
  }
  expect(await fixtureLog(page.request)).toEqual([]);
});

test('switching platform fetches nothing and changes the snippets', async ({
  page,
}) => {
  await cachedLumen(page);
  for (const platform of ['wordpress', 'webflow', 'nextjs', 'html']) {
    await page.goto(reportHref(SCANS.lumen, platform));
    const current = page.locator(`${HEADER_TABS} a[aria-current="true"]`);
    await expect(current).toHaveCount(1);
    expect(await current.getAttribute('href')).toContain(
      `platform=${platform}`,
    );
    const platforms = await page
      .locator('[data-ui="snippet"]')
      .evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute('data-platform')),
      );
    expect(platforms.length).toBeGreaterThan(0);
    expect(new Set(platforms)).toEqual(new Set([platform]));
    if (platform === 'wordpress') {
      expect(await page.locator('[data-lang="php"]').count()).toBeGreaterThan(
        0,
      );
    }
  }

  await page.goto(reportHref(SCANS.lumen, 'evil'));
  const current = page.locator(`${HEADER_TABS} a[aria-current="true"]`);
  await expect(current).toHaveCount(1);
  await expect(current.locator('[data-part="detected"]')).toHaveCount(1);
  expect(await current.getAttribute('href')).not.toContain('platform=');
  expect(await fixtureLog(page.request)).toEqual([]);
});

test("a fix's own tab keeps the reader at that fix", async ({ page }) => {
  await cachedLumen(page);
  await page.goto(reportHref(SCANS.lumen));
  const fix = page.locator('#fix-product-jsonld');
  const tab = fix.locator('[data-ui="tabs"] a:not([aria-current])').first();
  await tab.click();
  await expect(page).toHaveURL(/#fix-product-jsonld$/);
  await expect(page.locator('#fix-product-jsonld')).toBeInViewport();
  expect(await fixtureLog(page.request)).toEqual([]);
});

test('a site that cannot be assessed says so, and a re-scan inside the cooldown waits', async ({
  page,
}) => {
  // This test makes the scan itself, so the cooldown is running.
  await ensureReport(page, SCANS.cooldown);
  const score = page.locator('[data-ui="score"][data-assessable="false"]');
  await expect(score).toBeVisible();
  await expect(score).toContainText('Not assessable');
  await resetFixtureLog(page.request);

  // The wait is shown in seconds once it is under a minute: let the first second pass.
  await sleep(1_500);
  await Promise.all([
    page.waitForURL((url) => url.searchParams.get('rescan') === '1'),
    page.getByRole('button', { name: 'Re-scan' }).click(),
  ]);
  await expect(page.locator('[data-ui="report"]')).toBeVisible();
  await expect(page.locator('[data-ui="report-actions"]')).toContainText(
    /You can re-scan in \d+ seconds?\./,
  );
  expect(await fixtureLog(page.request)).toEqual([]);
});

test('the hostile fixture renders inert', async ({ page }) => {
  const dialogs: string[] = [];
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  await ensureReport(page, SCANS.hostile);
  for (const platform of PLATFORMS) {
    await page.goto(reportHref(SCANS.hostile, platform));
    const report = page.locator('[data-ui="report"]');
    await expect(report).toBeVisible();
    await expect(report.locator('script')).toHaveCount(0);
    const handlers = await report.evaluate((root) =>
      [root, ...root.querySelectorAll('*')].flatMap((element) =>
        element
          .getAttributeNames()
          .filter((name) => name.toLowerCase().startsWith('on'))
          .map((name) => `${element.tagName}[${name}]`),
      ),
    );
    expect(handlers).toEqual([]);
    expect(await report.textContent()).toContain(
      '</script><script>alert(1)</script>',
    );
  }
  expect(dialogs).toEqual([]);

  const res = await page.request.get(exportPath(SCANS.hostile));
  expect(res.status()).toBe(200);
  const markdown = await res.text();
  for (const payload of ['<script>alert', '{{ 7*7 }}', '<?php echo 1']) {
    expect(markdown).not.toContain(payload);
  }
});

test('the report sends the security headers and no CORS header', async ({
  page,
}) => {
  await cachedLumen(page);
  const response = await page.goto(reportHref(SCANS.lumen));
  const headers = response?.headers() ?? {};
  expect(headers['x-robots-tag']).toBe('noindex');
  expect(headers['content-security-policy']).toContain("default-src 'self'");
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBeTruthy();
  expect(headers['cache-control']).toContain('no-store');
  expect(headers['access-control-allow-origin']).toBeUndefined();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    'content',
    /noindex/,
  );
});

test('copying the Markdown and the client e-mail works', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: APP_ORIGIN,
  });
  await cachedLumen(page);
  await page.goto(reportHref(SCANS.lumen));
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());

  await page.getByRole('button', { name: 'Copy as Markdown' }).click();
  await expect
    .poll(clipboard)
    .toMatch(/^# AI-readiness report: lumen-candle\.example/);

  await page.locator('summary', { hasText: 'E-mail for your client' }).click();
  await page.getByRole('button', { name: 'Copy the e-mail' }).click();
  await expect.poll(clipboard).toMatch(/^Subject: /);
});

test('the empty state and a refused address', async ({ page }) => {
  await resetFixtureLog(page.request);
  await page.goto('/report');
  await expect(page.locator('[data-ui="empty-state"]')).toBeVisible();
  await submitScan(page, 'http://127.0.0.1/');
  await expect(
    page.locator('[data-ui="refusal"][data-code="blocked-url"]'),
  ).toBeVisible();
  expect(await fixtureLog(page.request)).toEqual([]);
});

test('the report states have no axe violations', async ({ page }) => {
  await page.goto('/report');
  await expect(page.locator('[data-ui="empty-state"]')).toBeVisible();
  await expectNoAxeViolations(page);

  await page.goto(reportHref(neverScanned()));
  await expect(page.locator('[data-ui="fresh-scan"]')).toBeVisible();
  await expectNoAxeViolations(page);

  await submitScan(page, 'http://127.0.0.1/');
  await expect(
    page.locator('[data-ui="refusal"][data-code="blocked-url"]'),
  ).toBeVisible();
  await expectNoAxeViolations(page);

  await cachedLumen(page);
  await page.goto(reportHref(SCANS.lumen));
  await expectNoAxeViolations(page);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.locator('[data-ui="report"]')).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
