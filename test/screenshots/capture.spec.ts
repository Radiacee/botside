import { mkdirSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { test, type Page } from '@playwright/test';
import { SCANS, asClient, ensureReport } from '../e2e/support';

// Screenshots for the owner (`pnpm screenshots`). They go to BOTSIDE_SHOTS_DIR, which must be
// a folder outside the repository.

const DIR = shotsDir();

function shotsDir(): string {
  const dir = process.env.BOTSIDE_SHOTS_DIR;
  if (!dir) {
    throw new Error(
      'Set BOTSIDE_SHOTS_DIR to a folder outside the repository.',
    );
  }
  const absolute = resolve(dir);
  const inside = relative(resolve(__dirname, '../..'), absolute);
  if (inside === '' || (!inside.startsWith('..') && !isAbsolute(inside))) {
    throw new Error(
      `BOTSIDE_SHOTS_DIR (${absolute}) is inside the repository; choose a folder outside it.`,
    );
  }
  mkdirSync(absolute, { recursive: true });
  return absolute;
}

const VIEWPORTS = {
  mobile: { width: 390, height: 844 },
  tablet: { width: 820, height: 1180 },
  desktop: { width: 1440, height: 900 },
} as const;

test.use(asClient(71));

async function shoot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: join(DIR, `${name}.png`), fullPage: true });
}

for (const [viewport, size] of Object.entries(VIEWPORTS)) {
  test(`${viewport}: landing, sample report, live report and developers`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await page.goto('/');
    await shoot(page, `landing-${viewport}`);
    await page.goto('/report/sample/shopify-store');
    await shoot(page, `sample-report-${viewport}`);
    await ensureReport(page, SCANS.lumen);
    // A fresh app has written no summary, so the live report shows the summary offer.
    await shoot(page, `live-report-${viewport}`);
    await page.goto('/developers');
    await shoot(page, `developers-${viewport}`);
  });
}

test('the sample report in print', async ({ page }) => {
  await page.goto('/report/sample/shopify-store');
  await page.emulateMedia({ media: 'print' });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.pdf({
    path: join(DIR, 'sample-report-print.pdf'),
    printBackground: true,
  });
});
