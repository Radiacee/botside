import { expect, test, type Page } from '@playwright/test';
import { AUTHOR } from '../../lib/config';
import { PAGES } from '../../lib/pages';
import {
  SCANS,
  asClient,
  ensureReport,
  expectNoAxeViolations,
  fixtureLog,
  resetFixtureLog,
} from './support';

// The landing page: static, built from the Shopify sample with no network, and the door to a
// scan through its one form. Only `SCANS.fernhill` is scanned here, once per run.

const CLIENT = 41;
test.use(asClient(CLIENT));

const TAGLINE = 'See your site from the bot side.';
const NOTHING_TO_FIX =
  'Nothing in the checks that count toward the score needs fixing.';

/** Fills the landing form with `url` and submits it; resolves once `/report?url=…` commits. */
async function scanFromLanding(page: Page, url: string): Promise<void> {
  const form = page.locator('[data-ui="url-form"]');
  await form.getByRole('textbox', { name: 'Page to check' }).fill(url);
  await Promise.all([
    page.waitForURL(
      (target) =>
        target.pathname === '/report' && target.searchParams.has('url'),
      { waitUntil: 'commit' },
    ),
    form.getByRole('button', { name: 'Scan this page' }).click(),
  ]);
}

test('the landing page is static and complete', async ({ page, browser }) => {
  await resetFixtureLog(page.request);
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  expect(response?.headers()['cache-control']).toContain('s-maxage');
  await expect(page).toHaveTitle(PAGES.home.title);
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.locator('h1')).toHaveText(TAGLINE);
  await expect(page.locator('[data-ui="hero-human"]')).toBeVisible();
  await expect(page.locator('[data-ui="hero-bot"]')).toBeVisible();
  await expect(page.locator('form[action="/report"]')).toHaveCount(1);

  const samples = page.locator('[data-ui="sample-link"] a');
  await expect(samples).toHaveCount(3);
  for (const href of await samples.evaluateAll((links) =>
    links.map((link) => link.getAttribute('href') ?? ''),
  )) {
    expect((await page.request.get(href)).status(), href).toBe(200);
  }
  await expect(page.locator('#questions details')).toHaveCount(8);
  await expect(
    page.locator(`a[href="${AUTHOR.hireUrl}"]`).first(),
  ).toBeVisible();
  await expectNoAxeViolations(page);

  // No sideways scrolling on a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(0);

  // With reduced motion, nothing moves.
  const still = await browser.newContext({
    ...asClient(CLIENT),
    reducedMotion: 'reduce',
  });
  const stillPage = await still.newPage();
  await stillPage.goto('/');
  expect(await stillPage.evaluate(() => document.getAnimations().length)).toBe(
    0,
  );
  await still.close();

  // And with motion allowed, on a fresh page, the bot panel types in, and nothing else moves.
  const moves = await browser.newContext({
    ...asClient(CLIENT),
    reducedMotion: 'no-preference',
  });
  const movingPage = await moves.newPage();
  await movingPage.goto('/');
  const moving = await movingPage.evaluate(() =>
    document
      .getAnimations()
      .map((animation) =>
        animation.effect instanceof KeyframeEffect
          ? (animation.effect.target
              ?.closest('[data-ui="bot-panel"]')
              ?.getAttribute('data-motion') ?? 'elsewhere')
          : 'elsewhere',
      ),
  );
  await moves.close();
  expect(moving.length).toBeGreaterThan(0);
  expect(moving.every((motion) => motion === 'type')).toBe(true);

  expect(await fixtureLog(page.request)).toEqual([]);
});

test("the hero shows the sample's real finding", async ({ page }) => {
  await page.goto('/');
  const bot = page.locator('[data-ui="hero-bot"]');
  await expect(bot).toContainText('Amber Glow Candle');
  await expect(bot).not.toContainText('34.00');
  await expect(
    bot.locator('[data-ui="chip"]').filter({ hasText: 'Price' }),
  ).toContainText('only in structured data');
  const human = page.locator('[data-ui="hero-human"]');
  await expect(human).toContainText('Amber Glow Candle');
  await expect(human).toContainText('$34.00');
});

test('scanning from the landing form reaches a report', async ({ page }) => {
  await page.goto('/');
  await scanFromLanding(page, SCANS.fernhill);
  const report = page.locator('[data-ui="report"]');
  await expect(report).toBeVisible({ timeout: 40_000 });
  await expect(report.locator('[data-ui="fix-list"]')).toContainText(
    NOTHING_TO_FIX,
  );
});

test('the landing page works without JavaScript', async ({ page, browser }) => {
  await ensureReport(page, SCANS.fernhill);
  const context = await browser.newContext({
    ...asClient(CLIENT),
    javaScriptEnabled: false,
  });
  const noScript = await context.newPage();
  await noScript.goto('/');
  const question = noScript.locator('#questions details').first();
  await question.locator('summary').click();
  await expect(question).toHaveAttribute('open', '');
  await expect(question.locator('[data-part="content"]')).toBeVisible();
  await scanFromLanding(noScript, SCANS.fernhill);
  await expect(noScript.locator('[data-ui="report"]')).toBeVisible();
  await context.close();
});
