import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { asClient } from '../e2e/support';

// The three screenshots of the README (`pnpm screenshots:readme`), committed under
// `docs/screenshots/`. They show the landing page and the sample report of the fictional
// Shopify fixture store at its fixed clock, so they hold no real site and no personal data.
// Each file must stay under MAX_BYTES (fact K15 of the Milestone 5 plan).

const MAX_BYTES = 400 * 1024;
const SAMPLE = '/report/sample/shopify-store';

test.use({
  ...asClient(171),
  viewport: { width: 1280, height: 960 },
  deviceScaleFactor: 1,
});

// The repository's docs/screenshots/, from this file's folder: Playwright loads specs as
// CommonJS, so `repoPath` (test/helpers/repo.ts), which reads `import.meta.url`, cannot load here.
const SHOTS_DIR = resolve(__dirname, '../../docs/screenshots');

function shotPath(name: string): string {
  return resolve(SHOTS_DIR, `${name}.png`);
}

async function fontsReady(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

function expectSmall(name: string): void {
  expect(statSync(shotPath(name)).size, name).toBeLessThan(MAX_BYTES);
}

test('landing.png: the viewport of the landing page', async ({ page }) => {
  await page.goto('/');
  await fontsReady(page);
  await page.screenshot({ path: shotPath('landing') });
  expectSmall('landing');
});

test('report.png and fix.png: the Shopify sample report and its first fix', async ({
  page,
}) => {
  await page.goto(SAMPLE);
  await fontsReady(page);
  await page.screenshot({ path: shotPath('report') });
  expectSmall('report');

  const fix = page.locator('[data-ui="fix"]').first();
  await expect(fix).toBeVisible();
  await fix.scrollIntoViewIfNeeded();
  await fontsReady(page);
  await fix.screenshot({ path: shotPath('fix') });
  expectSmall('fix');
});
