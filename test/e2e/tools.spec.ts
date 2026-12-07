import { expect, test } from '@playwright/test';
import { SOURCES } from '../../lib/data/sources';
import { HOSTILE } from '../helpers/fix-context';
import {
  asClient,
  expectNoAxeViolations,
  fixtureLog,
  resetFixtureLog,
} from './support';

// The tools are the fix kit without a scan: server-rendered GET forms that fetch nothing.

test.use(asClient(41));

const ROBOTS = '/tools/ai-robots-txt';
const PRODUCT = '/tools/product-json-ld';
const OUTPUT = '[data-ui="tool-output"]';

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the robots tool generates for the chosen platform without JavaScript', async ({
    page,
  }) => {
    await page.goto(ROBOTS);
    await expect(
      page.locator(`${OUTPUT} [data-ui="code-block"][data-lang="txt"]`),
    ).toContainText('User-agent: *');
    await expect(
      page.locator(
        `${OUTPUT} [data-part="why"] [data-ui="cite"] a[href="${SOURCES.rfc9309.url}"]`,
      ),
    ).toHaveCount(1);

    const form = page.locator('[data-ui="tool-form"]');
    await form.getByLabel('WordPress').check();
    await form.getByLabel('Opt out of AI training').check();
    await Promise.all([
      page.waitForURL(/platform=wordpress/),
      form.getByRole('button', { name: 'Generate' }).click(),
    ]);
    const address = new URL(page.url());
    expect(address.pathname).toBe(ROBOTS);
    expect(address.searchParams.get('platform')).toBe('wordpress');
    expect(address.searchParams.get('training')).toBe('block');
    await expect(
      page.locator(`${OUTPUT} [data-ui="code-block"][data-lang="php"]`),
    ).toContainText('robots_txt');
    await expect(form.getByLabel('WordPress')).toBeChecked();
    await expect(form.getByLabel('Opt out of AI training')).toBeChecked();
  });
});

test('a hostile site value never reaches the output', async ({ page }) => {
  let dialogs = 0;
  page.on('dialog', (dialog) => {
    dialogs += 1;
    void dialog.dismiss();
  });
  const hostile = `${ROBOTS}?platform=webflow&site=${encodeURIComponent(HOSTILE)}`;
  await page.goto(hostile);
  const output = page.locator(OUTPUT);
  await expect(output).toContainText('https://your-site.example/robots.txt');
  const text = await output.innerText();
  expect(text).not.toContain('alert(1)');
  expect(text).not.toContain('{{');
  expect(dialogs).toBe(0);
  const refused = page.locator('[data-ui="tool-form"] [data-part="note"]');
  await expect(refused).toHaveText(
    'Botside cannot use this address, so the output uses your-site.example.',
  );

  await page.goto(`${ROBOTS}?platform=webflow&site=tidewater.example`);
  await expect(output).toContainText('https://tidewater.example/robots.txt');
  await expect(refused).toHaveCount(0);

  await page.goto(`${ROBOTS}?platform=html&site=tidewater.example`);
  await expect(output.locator('[data-ui="code-block"]')).toContainText(
    'Sitemap: https://tidewater.example/sitemap.xml',
  );
});

test('the product tool shows Liquid for Shopify and PHP for WordPress', async ({
  page,
}) => {
  await page.goto(PRODUCT);
  const output = page.locator(OUTPUT);
  await expect(
    output.locator('[data-ui="code-block"][data-lang="liquid"]'),
  ).toContainText('botside-product-jsonld.liquid');
  await expect(page.getByText('On WordPress, an SEO plugin')).toHaveCount(0);
  await expect(
    output.locator(
      `[data-part="why"] [data-ui="cite"] a[href="${SOURCES['ahrefs-schema-study'].url}"]`,
    ),
  ).toHaveCount(1);

  await page.goto(`${PRODUCT}?platform=wordpress`);
  await expect(
    output.locator('[data-ui="code-block"][data-lang="php"]'),
  ).toBeVisible();
  await expect(page.getByText('On WordPress, an SEO plugin')).toBeVisible();
  await expect(
    page.getByText('Fill in only what your pages say'),
  ).toBeVisible();
});

test('the tool pages fetch nothing and have no axe violations', async ({
  page,
  request,
}) => {
  await resetFixtureLog(request);
  const pages: [string, string][] = [
    ['/tools', 's-maxage'],
    [ROBOTS, 'no-store'],
    [PRODUCT, 'no-store'],
    [
      `${ROBOTS}?platform=nextjs&training=block&site=tidewater.example`,
      'no-store',
    ],
    [`${PRODUCT}?platform=wordpress`, 'no-store'],
  ];
  for (const [path, cache] of pages) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    expect(response?.headers()['cache-control'], path).toContain(cache);
    await expectNoAxeViolations(page);
  }
  expect(await fixtureLog(request)).toEqual([]);
});
