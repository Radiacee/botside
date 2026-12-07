import { expect, test } from '@playwright/test';
import { getCheck } from '../../lib/audit/registry';
import { SOURCES } from '../../lib/data/sources';
import { CHECK_IDS } from '../../lib/ids';
import { checkPath } from '../../lib/pages';
import { expectNoAxeViolations } from './support';

// The methodology page and the 18 check pages: static, complete without JavaScript, and
// whole for a link-preview bot too.

const NO_FIX =
  'Botside offers no fix for this check: it reports what it finds.';
const PREVIEW_BOT = { 'user-agent': 'Twitterbot/1.0' };

test('every check page is static, has one h1 and no axe violations', async ({
  page,
}) => {
  test.setTimeout(120_000);
  for (const id of CHECK_IDS) {
    const response = await page.goto(checkPath(id));
    expect(response?.status(), id).toBe(200);
    expect(response?.headers()['cache-control'], id).toContain('s-maxage');
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toHaveText(getCheck(id).title);
    await expectNoAxeViolations(page);
  }
});

test('an unknown check answers 404', async ({ request }) => {
  const response = await request.get('/checks/not-a-check');
  expect(response.status()).toBe(404);
});

test('a check page shows the fix for every platform it has', async ({
  page,
}) => {
  await page.goto(checkPath('reach.robots-ai'));
  const disclosures = page.locator('#fixes [data-ui="disclosure"]');
  await expect(disclosures).toHaveCount(5);
  const wordpress = disclosures.filter({
    has: page.locator('summary', { hasText: 'WordPress' }),
  });
  await wordpress.locator('summary').click();
  await expect(
    wordpress.locator('[data-ui="code-block"][data-lang="php"]').first(),
  ).toBeVisible();

  await page.goto(checkPath('reach.redirects-canonical'));
  await expect(page.getByText(NO_FIX)).toBeVisible();
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('a check page works without JavaScript', async ({ page }) => {
    await page.goto(checkPath('reach.robots-ai'));
    const first = page.locator('#fixes [data-ui="disclosure"]').first();
    await first.locator('summary').click();
    await expect(first.locator('[data-ui="code-block"]').first()).toBeVisible();
  });
});

test('the methodology page lists 18 checks and 4 levels', async ({ page }) => {
  const response = await page.goto('/methodology');
  expect(response?.status()).toBe(200);
  expect(response?.headers()['cache-control']).toContain('s-maxage');
  const checkLinks = page.locator('main a[href^="/checks/"]');
  await expect(checkLinks).toHaveCount(CHECK_IDS.length);
  expect(
    await checkLinks.evaluateAll((links) =>
      links.map((link) => link.getAttribute('href')),
    ),
  ).toEqual(CHECK_IDS.map(checkPath));
  await expect(
    page.locator('[data-ui="evidence-table"] [data-ui="stamp"]'),
  ).toHaveCount(4);
  const sourceUrls = new Set(
    Object.values(SOURCES).map((source) => source.url),
  );
  const cited = await page
    .locator('[data-ui="cite"] a')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
  expect(cited.length).toBeGreaterThan(0);
  for (const href of cited) expect(sourceUrls.has(href ?? '')).toBe(true);
  await expectNoAxeViolations(page);
});

test('a link-preview bot gets a whole check page', async ({ request }) => {
  const response = await request.get(checkPath('reach.robots-ai'), {
    headers: PREVIEW_BOT,
  });
  expect(response.status()).toBe(200);
  const body = await response.text();
  expect(body).toContain('data-ui="code-block"');
  expect(body).toContain('class="shiki botside"');

  const missing = await request.get('/checks/not-a-check', {
    headers: PREVIEW_BOT,
  });
  expect(missing.status()).toBe(404);
});
